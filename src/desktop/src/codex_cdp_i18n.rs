//! Runtime CDP Fetch interception service for Codex Desktop i18n unlocking.

mod asar_scan;

use std::collections::HashMap;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use anyhow::{anyhow, bail, Context, Result};
use base64::Engine as _;
use futures::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot, Semaphore};
use tokio::task::JoinSet;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message;

pub(crate) use asar_scan::{
    locate_codex_asar_archive, patch_i18n_js_source, scan_i18n_chunk_paths,
};

// Codex chunk `509236` is ~16.3 MiB raw (~21.7 MiB base64), exceeding tungstenite's 16 MiB default.
const MAX_CDP_MESSAGE_BYTES: usize = 64 * 1024 * 1024;
const CDP_CONNECT_BUDGET: Duration = Duration::from_secs(25);
const CDP_RETRY_INTERVAL: Duration = Duration::from_millis(80);
const CDP_COMMAND_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_CONCURRENT_PAUSED: usize = 2;

static NEXT_CDP_ID: AtomicU64 = AtomicU64::new(1);
static SERVICE_SLOT: OnceLock<Mutex<Option<ServiceHandle>>> = OnceLock::new();

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CdpI18nRuntimeStatus {
    pub active: bool,
    pub debug_port: Option<u16>,
    pub patched_chunks: u64,
}

struct ServiceHandle {
    debug_port: u16,
    patched_chunks: Arc<AtomicU64>,
    task: tokio::task::JoinHandle<()>,
}

fn service_slot() -> &'static Mutex<Option<ServiceHandle>> {
    SERVICE_SLOT.get_or_init(|| Mutex::new(None))
}

pub(crate) fn runtime_status() -> CdpI18nRuntimeStatus {
    let slot = service_slot().lock().expect("cdp i18n slot poisoned");
    match slot.as_ref() {
        Some(handle) if !handle.task.is_finished() => CdpI18nRuntimeStatus {
            active: true,
            debug_port: Some(handle.debug_port),
            patched_chunks: handle.patched_chunks.load(Ordering::Relaxed),
        },
        _ => CdpI18nRuntimeStatus::default(),
    }
}

pub(crate) fn stop_service() {
    let previous = service_slot()
        .lock()
        .expect("cdp i18n slot poisoned")
        .take();
    if let Some(handle) = previous {
        handle.task.abort();
    }
}

pub(crate) fn reserve_debug_port() -> Result<u16> {
    let listener = TcpListener::bind("127.0.0.1:0").context("分配本地调试端口失败")?;
    let port = listener.local_addr()?.port();
    Ok(port)
}

fn fetch_patterns(candidates: Option<&[String]>) -> Value {
    let items: Vec<Value> = match candidates {
        Some(paths) if !paths.is_empty() => paths
            .iter()
            .map(|rel| {
                json!({
                    "urlPattern": format!("app://*/assets/{rel}*"),
                    "resourceType": "Script",
                    "requestStage": "Response",
                })
            })
            .collect(),
        _ => vec![
            json!({
                "urlPattern": "app://*/assets/async/*.js*",
                "resourceType": "Script",
                "requestStage": "Response",
            }),
            json!({
                "urlPattern": "app://*/assets/*.js*",
                "resourceType": "Script",
                "requestStage": "Response",
            }),
        ],
    };
    Value::Array(items)
}

fn fresh_response_headers(headers: Option<&Vec<Value>>) -> Vec<Value> {
    const STALE: [&str; 6] = [
        "content-encoding",
        "content-length",
        "content-md5",
        "digest",
        "etag",
        "last-modified",
    ];
    let mut out = Vec::new();
    let mut has_content_type = false;
    if let Some(items) = headers {
        for header in items {
            let Some(name) = header.get("name").and_then(Value::as_str) else {
                continue;
            };
            let lower = name.to_ascii_lowercase();
            if STALE.contains(&lower.as_str()) {
                continue;
            }
            if lower == "content-type" {
                has_content_type = true;
            }
            out.push(header.clone());
        }
    }
    if !has_content_type {
        out.push(json!({
            "name": "content-type",
            "value": "text/javascript; charset=utf-8",
        }));
    }
    out
}

#[derive(Serialize)]
struct CdpFrame<'a> {
    id: u64,
    method: &'a str,
    params: &'a Value,
    #[serde(skip_serializing_if = "Option::is_none", rename = "sessionId")]
    session_id: Option<&'a str>,
}

type PendingMap = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>>;

#[derive(Clone)]
struct BrowserConnection {
    outgoing: mpsc::UnboundedSender<Message>,
    pending: PendingMap,
}

impl BrowserConnection {
    fn frame(id: u64, method: &str, params: &Value, session_id: Option<&str>) -> Message {
        let encoded = serde_json::to_string(&CdpFrame {
            id,
            method,
            params,
            session_id,
        })
        .expect("CDP frame must serialize");
        Message::Text(encoded.into())
    }

    async fn call(&self, method: &str, params: Value, session_id: Option<&str>) -> Result<Value> {
        let id = NEXT_CDP_ID.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.pending
            .lock()
            .expect("cdp pending poisoned")
            .insert(id, tx);
        if self
            .outgoing
            .send(Self::frame(id, method, &params, session_id))
            .is_err()
        {
            self.pending
                .lock()
                .expect("cdp pending poisoned")
                .remove(&id);
            bail!("CDP 连接已关闭");
        }
        match tokio::time::timeout(CDP_COMMAND_TIMEOUT, rx).await {
            Ok(Ok(Ok(val))) => Ok(val),
            Ok(Ok(Err(err))) => bail!("CDP {method} failed: {err}"),
            Ok(Err(_)) => bail!("CDP 连接已关闭"),
            Err(_) => {
                self.pending
                    .lock()
                    .expect("cdp pending poisoned")
                    .remove(&id);
                bail!("CDP {method} timed out")
            }
        }
    }

    fn notify(&self, method: &str, params: Value, session_id: Option<&str>) {
        let id = NEXT_CDP_ID.fetch_add(1, Ordering::Relaxed);
        let _ = self
            .outgoing
            .send(Self::frame(id, method, &params, session_id));
    }
}

struct ServiceContext {
    patterns: Mutex<Value>,
    sessions: Mutex<HashMap<String, String>>,
    permits: Semaphore,
    patched_chunks: Arc<AtomicU64>,
}

impl ServiceContext {
    fn new(initial_patterns: Value, patched_chunks: Arc<AtomicU64>) -> Self {
        Self {
            patterns: Mutex::new(initial_patterns),
            sessions: Mutex::new(HashMap::new()),
            permits: Semaphore::new(MAX_CONCURRENT_PAUSED),
            patched_chunks,
        }
    }

    fn current_patterns(&self) -> Value {
        self.patterns.lock().expect("cdp patterns poisoned").clone()
    }
}

fn continue_response(conn: &BrowserConnection, session_id: &str, request_id: &str) {
    conn.notify(
        "Fetch.continueResponse",
        json!({ "requestId": request_id }),
        Some(session_id),
    );
}

async fn refresh_fetch_patterns(conn: &BrowserConnection, ctx: &ServiceContext) {
    let patterns = ctx.current_patterns();
    let sessions: Vec<String> = ctx
        .sessions
        .lock()
        .expect("cdp sessions poisoned")
        .keys()
        .cloned()
        .collect();
    for session in sessions {
        let _ = conn
            .call(
                "Fetch.enable",
                json!({ "patterns": patterns }),
                Some(session.as_str()),
            )
            .await;
    }
}

async fn on_target_attached(conn: BrowserConnection, ctx: Arc<ServiceContext>, params: Value) {
    let Some(session_id) = params["sessionId"].as_str() else {
        return;
    };
    let target = &params["targetInfo"];
    let target_id = target["targetId"].as_str().unwrap_or_default();
    let waiting = params["waitingForDebugger"].as_bool().unwrap_or(false);
    let resume = || {
        if waiting {
            conn.notify(
                "Runtime.runIfWaitingForDebugger",
                json!({}),
                Some(session_id),
            );
        }
    };
    if target["type"] != "page" {
        resume();
        conn.notify(
            "Target.detachFromTarget",
            json!({ "sessionId": session_id }),
            None,
        );
        return;
    }

    {
        let mut sessions = ctx.sessions.lock().expect("cdp sessions poisoned");
        if sessions.values().any(|tid| tid == target_id) {
            drop(sessions);
            resume();
            conn.notify(
                "Target.detachFromTarget",
                json!({ "sessionId": session_id }),
                None,
            );
            return;
        }
        sessions.insert(session_id.to_string(), target_id.to_string());
    }

    let patterns = ctx.current_patterns();
    if let Err(err) = conn
        .call("Fetch.enable", json!({ "patterns": patterns }), Some(session_id))
        .await
    {
        tracing::warn!("[codex-i18n] Fetch.enable failed for {target_id}: {err}");
    }
    resume();
}

async fn on_request_paused(
    conn: BrowserConnection,
    ctx: Arc<ServiceContext>,
    session_id: String,
    params: Value,
) {
    let Some(request_id) = params["requestId"].as_str() else {
        return;
    };
    let url = params["request"]["url"].as_str().unwrap_or_default();
    let status_code = params["responseStatusCode"].as_u64();
    let has_error = params.get("responseErrorReason").is_some();

    if has_error || status_code != Some(200) || !url.starts_with("app://") {
        continue_response(&conn, &session_id, request_id);
        return;
    }

    let Ok(_permit) = ctx.permits.acquire().await else {
        continue_response(&conn, &session_id, request_id);
        return;
    };

    let body_res = conn
        .call(
            "Fetch.getResponseBody",
            json!({ "requestId": request_id }),
            Some(session_id.as_str()),
        )
        .await;
    let Ok(body_payload) = body_res else {
        continue_response(&conn, &session_id, request_id);
        return;
    };

    let Some(raw_body) = body_payload["result"]["body"].as_str() else {
        continue_response(&conn, &session_id, request_id);
        return;
    };
    let is_base64 = body_payload["result"]["base64Encoded"]
        .as_bool()
        .unwrap_or(false);
    let source = if is_base64 {
        match base64::engine::general_purpose::STANDARD.decode(raw_body) {
            Ok(bytes) => match String::from_utf8(bytes) {
                Ok(s) => s,
                Err(_) => {
                    continue_response(&conn, &session_id, request_id);
                    return;
                }
            },
            Err(_) => {
                continue_response(&conn, &session_id, request_id);
                return;
            }
        }
    } else {
        raw_body.to_string()
    };

    let Some(patched) = patch_i18n_js_source(&source) else {
        continue_response(&conn, &session_id, request_id);
        return;
    };

    let response_headers = fresh_response_headers(params["responseHeaders"].as_array());
    let encoded_body = base64::engine::general_purpose::STANDARD.encode(patched.as_bytes());
    match conn
        .call(
            "Fetch.fulfillRequest",
            json!({
                "requestId": request_id,
                "responseCode": 200,
                "responseHeaders": response_headers,
                "body": encoded_body,
            }),
            Some(session_id.as_str()),
        )
        .await
    {
        Ok(_) => {
            ctx.patched_chunks.fetch_add(1, Ordering::Relaxed);
            tracing::info!("[codex-i18n] patched {url} in memory");
        }
        Err(err) => {
            tracing::warn!("[codex-i18n] Fetch.fulfillRequest failed for {url}: {err}");
            continue_response(&conn, &session_id, request_id);
        }
    }
}

async fn attach_pages(conn: BrowserConnection, ctx: Arc<ServiceContext>) {
    if let Err(err) = conn
        .call(
            "Target.setAutoAttach",
            json!({ "autoAttach": true, "waitForDebuggerOnStart": true, "flatten": true }),
            None,
        )
        .await
    {
        tracing::warn!("[codex-i18n] Target.setAutoAttach failed: {err}");
    }
    let Ok(targets) = conn.call("Target.getTargets", json!({}), None).await else {
        return;
    };
    let target_ids: Vec<String> = targets["result"]["targetInfos"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|t| t["type"] == "page")
        .filter_map(|t| t["targetId"].as_str().map(str::to_string))
        .collect();
    for target_id in target_ids {
        let already = ctx
            .sessions
            .lock()
            .expect("cdp sessions poisoned")
            .values()
            .any(|id| id == &target_id);
        if !already {
            let _ = conn
                .call(
                    "Target.attachToTarget",
                    json!({ "targetId": target_id, "flatten": true }),
                    None,
                )
                .await;
        }
    }
}

async fn serve_cdp_socket<S>(
    socket: S,
    scan_handle: Option<tokio::task::JoinHandle<Result<Vec<String>>>>,
    patched_chunks: Arc<AtomicU64>,
) -> Result<()>
where
    S: futures::Stream<Item = std::result::Result<Message, tokio_tungstenite::tungstenite::Error>>
        + futures::Sink<Message, Error = tokio_tungstenite::tungstenite::Error>
        + Send
        + 'static,
{
    let (mut writer, mut reader) = socket.split();
    let (outgoing, mut outgoing_rx) = mpsc::unbounded_channel::<Message>();
    let writer_task = tokio::spawn(async move {
        while let Some(msg) = outgoing_rx.recv().await {
            if writer.send(msg).await.is_err() {
                break;
            }
        }
        let _ = writer.close().await;
    });

    let conn = BrowserConnection {
        outgoing,
        pending: PendingMap::default(),
    };
    let mut initial_candidates: Option<Vec<String>> = None;
    let mut deferred_scan = None;
    if let Some(handle) = scan_handle {
        if handle.is_finished() {
            if let Ok(Ok(paths)) = handle.await {
                if !paths.is_empty() {
                    initial_candidates = Some(paths);
                }
            }
        } else {
            deferred_scan = Some(handle);
        }
    }

    let ctx = Arc::new(ServiceContext::new(
        fetch_patterns(initial_candidates.as_deref()),
        patched_chunks,
    ));
    let mut tasks = JoinSet::new();

    if let Some(handle) = deferred_scan {
        let conn_clone = conn.clone();
        let ctx_clone = Arc::clone(&ctx);
        tasks.spawn(async move {
            if let Ok(Ok(paths)) = handle.await {
                if !paths.is_empty() {
                    *ctx_clone.patterns.lock().expect("cdp patterns poisoned") =
                        fetch_patterns(Some(&paths));
                    refresh_fetch_patterns(&conn_clone, &ctx_clone).await;
                }
            }
        });
    }

    tasks.spawn(attach_pages(conn.clone(), Arc::clone(&ctx)));

    let result = loop {
        tokio::select! {
            incoming = reader.next() => {
                let text = match incoming {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Close(_))) | None => break Ok(()),
                    Some(Ok(_)) => continue,
                    Some(Err(err)) => break Err(err).context("读取 CDP 消息失败"),
                };
                let Ok(payload) = serde_json::from_str::<Value>(text.as_str()) else {
                    continue;
                };
                if let Some(id) = payload.get("id").and_then(Value::as_u64) {
                    if let Some(tx) = conn
                        .pending
                        .lock()
                        .expect("cdp pending poisoned")
                        .remove(&id)
                    {
                        let _ = tx.send(match payload.get("error") {
                            Some(err) => Err(err.to_string()),
                            None => Ok(payload),
                        });
                    }
                    continue;
                }
                match payload.get("method").and_then(Value::as_str) {
                    Some("Target.attachedToTarget") => {
                        tasks.spawn(on_target_attached(
                            conn.clone(),
                            Arc::clone(&ctx),
                            payload["params"].clone(),
                        ));
                    }
                    Some("Target.detachedFromTarget") => {
                        if let Some(sid) = payload["params"]["sessionId"].as_str() {
                            ctx.sessions
                                .lock()
                                .expect("cdp sessions poisoned")
                                .remove(sid);
                        }
                    }
                    Some("Fetch.requestPaused") => {
                        if let Some(sid) = payload["sessionId"].as_str().map(str::to_string) {
                            tasks.spawn(on_request_paused(
                                conn.clone(),
                                Arc::clone(&ctx),
                                sid,
                                payload["params"].clone(),
                            ));
                        }
                    }
                    _ => {}
                }
            }
            Some(_) = tasks.join_next(), if !tasks.is_empty() => {}
        }
    };

    for (_, tx) in conn.pending.lock().expect("cdp pending poisoned").drain() {
        let _ = tx.send(Err("cdp service closed".to_string()));
    }
    tasks.shutdown().await;
    drop(conn);
    let _ = writer_task.await;
    result
}

async fn discover_browser_ws_url(debug_port: u16) -> Result<String> {
    // Bypass system/TUN HTTP proxies so loopback CDP discovery never gets hijacked.
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(2))
        .build()
        .context("初始化本地调试客户端失败")?;
    let version_url = format!("http://127.0.0.1:{debug_port}/json/version");
    let deadline = tokio::time::Instant::now() + CDP_CONNECT_BUDGET;
    loop {
        let attempt = async {
            let payload: Value = client
                .get(&version_url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            payload["webSocketDebuggerUrl"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .ok_or_else(|| anyhow!("missing webSocketDebuggerUrl"))
        };
        match attempt.await {
            Ok(ws_url) => return Ok(ws_url),
            Err(err) if tokio::time::Instant::now() >= deadline => {
                return Err(err).context("等待 Codex 调试端口就绪超时");
            }
            Err(_) => tokio::time::sleep(CDP_RETRY_INTERVAL).await,
        }
    }
}

/// Starts the background CDP interception loop before spawning Codex Desktop.
pub(crate) fn start_service(debug_port: u16, desktop_path: Option<PathBuf>) {
    stop_service();
    let patched_chunks = Arc::new(AtomicU64::new(0));
    let counter_clone = Arc::clone(&patched_chunks);

    let task = tokio::spawn(async move {
        let scan_handle = desktop_path.map(|path| {
            tokio::task::spawn_blocking(move || scan_i18n_chunk_paths(&path))
        });

        let ws_url = match discover_browser_ws_url(debug_port).await {
            Ok(url) => url,
            Err(err) => {
                tracing::warn!("[codex-i18n] {err:#}");
                return;
            }
        };

        let mut request = match ws_url.into_client_request() {
            Ok(req) => req,
            Err(err) => {
                tracing::warn!("[codex-i18n] invalid CDP ws url: {err}");
                return;
            }
        };
        let origin = format!("http://127.0.0.1:{debug_port}");
        if let Ok(val) = HeaderValue::from_str(&origin) {
            request.headers_mut().insert("Origin", val);
        }

        let mut ws_config = WebSocketConfig::default();
        ws_config.max_message_size = Some(MAX_CDP_MESSAGE_BYTES);
        ws_config.max_frame_size = Some(MAX_CDP_MESSAGE_BYTES);

        let socket = match tokio_tungstenite::connect_async_with_config(
            request,
            Some(ws_config),
            false,
        )
        .await
        {
            Ok((ws, _)) => ws,
            Err(err) => {
                tracing::warn!("[codex-i18n] failed to connect CDP socket: {err}");
                return;
            }
        };

        if let Err(err) = serve_cdp_socket(socket, scan_handle, counter_clone).await {
            tracing::warn!("[codex-i18n] CDP service stopped with error: {err:#}");
        }
    });

    *service_slot().lock().expect("cdp i18n slot poisoned") = Some(ServiceHandle {
        debug_port,
        patched_chunks,
        task,
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener as AsyncTcpListener;

    #[tokio::test]
    async fn cdp_service_fulfills_patched_chunk_and_continues_unrelated_chunk() {
        let listener = AsyncTcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (done_tx, done_rx) = oneshot::channel::<()>();

        let server_task = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();

            let mut saw_fetch_enable = false;
            let mut saw_resume = false;
            let mut fulfilled_body: Option<String> = None;
            let mut fulfilled_headers: Vec<String> = Vec::new();
            let mut saw_continue_unrelated = false;
            let mut done_tx = Some(done_tx);

            while let Some(Ok(Message::Text(text))) = ws.next().await {
                let msg: Value = serde_json::from_str(text.as_str()).unwrap();
                let id = msg["id"].as_u64().unwrap();
                let method = msg["method"].as_str().unwrap_or_default();

                match method {
                    "Target.setAutoAttach" => {
                        ws.send(Message::Text(json!({ "id": id, "result": {} }).to_string().into()))
                            .await
                            .unwrap();
                        ws.send(Message::Text(
                            json!({
                                "method": "Target.attachedToTarget",
                                "params": {
                                    "sessionId": "s1",
                                    "waitingForDebugger": true,
                                    "targetInfo": { "targetId": "t1", "type": "page", "url": "app://-/index.html" }
                                }
                            })
                            .to_string()
                            .into(),
                        ))
                        .await
                        .unwrap();
                    }
                    "Target.getTargets" => {
                        ws.send(
                            Message::Text(
                                json!({ "id": id, "result": { "targetInfos": [] } })
                                    .to_string()
                                    .into(),
                            ),
                        )
                        .await
                        .unwrap();
                    }
                    "Fetch.enable" => {
                        saw_fetch_enable = true;
                        ws.send(Message::Text(json!({ "id": id, "result": {} }).to_string().into()))
                            .await
                            .unwrap();
                    }
                    "Runtime.runIfWaitingForDebugger" => {
                        saw_resume = true;
                        ws.send(Message::Text(json!({ "id": id, "result": {} }).to_string().into()))
                            .await
                            .unwrap();
                        ws.send(Message::Text(
                            json!({
                                "method": "Fetch.requestPaused",
                                "sessionId": "s1",
                                "params": {
                                    "requestId": "req-i18n",
                                    "request": { "url": "app://-/assets/async/509236.abc12345.js" },
                                    "responseStatusCode": 200,
                                    "responseHeaders": [
                                        { "name": "content-length", "value": "50" },
                                        { "name": "content-encoding", "value": "gzip" },
                                        { "name": "content-type", "value": "text/javascript" }
                                    ]
                                }
                            })
                            .to_string()
                            .into(),
                        ))
                        .await
                        .unwrap();
                        ws.send(Message::Text(
                            json!({
                                "method": "Fetch.requestPaused",
                                "sessionId": "s1",
                                "params": {
                                    "requestId": "req-other",
                                    "request": { "url": "app://-/assets/async/999.js" },
                                    "responseStatusCode": 200,
                                    "responseHeaders": []
                                }
                            })
                            .to_string()
                            .into(),
                        ))
                        .await
                        .unwrap();
                    }
                    "Fetch.getResponseBody" => {
                        let req_id = msg["params"]["requestId"].as_str().unwrap();
                        let body = if req_id == "req-i18n" {
                            base64::engine::general_purpose::STANDARD
                                .encode(br#"let L=D?.get("enable_i18n",!1);"#)
                        } else {
                            base64::engine::general_purpose::STANDARD
                                .encode(br#"console.log("plain");"#)
                        };
                        ws.send(
                            Message::Text(
                                json!({
                                    "id": id,
                                    "result": { "body": body, "base64Encoded": true }
                                })
                                .to_string()
                                .into(),
                            ),
                        )
                        .await
                        .unwrap();
                    }
                    "Fetch.fulfillRequest" => {
                        let raw_b64 = msg["params"]["body"].as_str().unwrap();
                        let decoded = base64::engine::general_purpose::STANDARD
                            .decode(raw_b64)
                            .unwrap();
                        fulfilled_body = Some(String::from_utf8(decoded).unwrap());
                        fulfilled_headers = msg["params"]["responseHeaders"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .filter_map(|h| h["name"].as_str().map(|s| s.to_ascii_lowercase()))
                            .collect();
                        ws.send(Message::Text(json!({ "id": id, "result": {} }).to_string().into()))
                            .await
                            .unwrap();
                    }
                    "Fetch.continueResponse" => {
                        if msg["params"]["requestId"] == "req-other" {
                            saw_continue_unrelated = true;
                        }
                        ws.send(Message::Text(json!({ "id": id, "result": {} }).to_string().into()))
                            .await
                            .unwrap();
                    }
                    _ => {}
                }

                if fulfilled_body.is_some() && saw_continue_unrelated {
                    if let Some(tx) = done_tx.take() {
                        let _ = tx.send(());
                    }
                    // Keep the socket open until the client finishes processing the fulfill ACK.
                    while let Some(Ok(_)) = ws.next().await {}
                    break;
                }
            }

            (
                saw_fetch_enable,
                saw_resume,
                fulfilled_body,
                fulfilled_headers,
                saw_continue_unrelated,
            )
        });

        let (client_ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}"))
            .await
            .unwrap();
        let patched_counter = Arc::new(AtomicU64::new(0));
        let counter_for_client = Arc::clone(&patched_counter);
        let scan_ready = tokio::spawn(async { Ok(vec!["async/509236.abc12345.js".to_string()]) });
        let client_task = tokio::spawn(async move {
            let _ = serve_cdp_socket(client_ws, Some(scan_ready), counter_for_client).await;
        });

        tokio::time::timeout(Duration::from_secs(5), done_rx)
            .await
            .unwrap()
            .unwrap();
        // Wait for the client task to observe the fulfillRequest ACK and increment the counter.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
        while patched_counter.load(Ordering::Relaxed) < 1 && tokio::time::Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        client_task.abort();

        let (saw_fetch_enable, saw_resume, fulfilled_body, fulfilled_headers, saw_continue_unrelated) =
            server_task.await.unwrap();
        assert!(saw_fetch_enable);
        assert!(saw_resume);
        assert_eq!(fulfilled_body.as_deref(), Some("let L=!0;"));
        assert!(!fulfilled_headers.contains(&"content-length".to_string()));
        assert!(!fulfilled_headers.contains(&"content-encoding".to_string()));
        assert!(fulfilled_headers.contains(&"content-type".to_string()));
        assert!(saw_continue_unrelated);
        assert_eq!(patched_counter.load(Ordering::Relaxed), 1);
    }
}
