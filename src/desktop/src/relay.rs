//! New API relay station client (login, registration, balance, tokens, route latency).
//!
//! Uses standard New API user-level endpoints (`/api/status`, `/api/verification`,
//! `/api/user/register`, `/api/user/login`, `/api/user/self`, `/api/token/`).
//! Never requires or stores admin credentials.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Context, Result};
use reqwest::header::{COOKIE, ORIGIN, REFERER, SET_COOKIE};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;

static REFRESH_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn refresh_mutex() -> &'static tokio::sync::Mutex<()> {
    REFRESH_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

pub const DEFAULT_RELAY_BASE_URL: &str = "https://ai.doysin.com";
const DEFAULT_QUOTA_PER_UNIT: f64 = 500_000.0;
const NEW_API_USER_HEADER: &str = "New-Api-User";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayRouteInfo {
    pub id: i64,
    pub route: String,
    pub description: String,
    pub url: String,
    #[serde(default)]
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayAnnouncement {
    pub id: i64,
    pub content: String,
    #[serde(default)]
    pub publish_date: String,
    #[serde(default, rename = "type")]
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelaySiteStatus {
    pub base_url: String,
    pub system_name: String,
    pub register_enabled: bool,
    pub password_login_enabled: bool,
    pub password_register_enabled: bool,
    pub email_verification: bool,
    pub turnstile_check: bool,
    pub quota_per_unit: f64,
    pub quota_display_type: String,
    pub display_in_currency: bool,
    pub custom_currency_symbol: String,
    pub routes: Vec<RelayRouteInfo>,
    pub announcements: Vec<RelayAnnouncement>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayUserProfile {
    pub id: i64,
    pub username: String,
    pub display_name: String,
    pub email: String,
    pub group: String,
    pub role: i64,
    pub status: i64,
    pub quota: i64,
    pub used_quota: i64,
    pub request_count: i64,
    pub aff_code: String,
    pub balance_usd: f64,
    pub used_usd: f64,
    pub balance_formatted: String,
    pub used_formatted: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelaySessionSnapshot {
    pub logged_in: bool,
    pub base_url: String,
    pub auth_mode: String,
    pub user: Option<RelayUserProfile>,
    pub quota_per_unit: f64,
    pub quota_display_type: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayTokenInfo {
    pub id: i64,
    pub name: String,
    pub key: String,
    pub masked_key: String,
    pub status: i64,
    pub remain_quota: i64,
    pub used_quota: i64,
    pub unlimited_quota: bool,
    pub group: String,
    pub expired_time: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayRouteLatency {
    pub route: String,
    pub description: String,
    pub url: String,
    pub ok: bool,
    pub latency_ms: Option<u64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredRelaySession {
    base_url: String,
    auth_mode: String,
    cookie: Option<String>,
    access_token: Option<String>,
    user_id: i64,
    quota_per_unit: f64,
    quota_display_type: String,
    display_in_currency: bool,
    user: RelayUserProfile,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayLoginOutcome {
    pub require_2fa: bool,
    pub message: Option<String>,
    pub session: Option<RelaySessionSnapshot>,
}

#[derive(Debug, Clone)]
struct Pending2faSession {
    base_url: String,
    cookie: Option<String>,
    flow_token: Option<String>,
    quota_per_unit: f64,
    quota_display_type: String,
    display_in_currency: bool,
}

#[derive(Default)]
pub struct Pending2faState(Mutex<Option<Pending2faSession>>);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayLoginRequest {
    pub base_url: Option<String>,
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayVerify2faRequest {
    pub code: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayTokenLoginRequest {
    pub base_url: Option<String>,
    pub user_id: i64,
    pub access_token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayRegisterRequest {
    pub base_url: Option<String>,
    pub username: String,
    pub password: String,
    pub email: String,
    pub verification_code: String,
    pub aff_code: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayCreateTokenRequest {
    pub name: String,
    pub group: Option<String>,
}

fn http_client() -> Result<Client> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(10))
        .user_agent(format!("VibeWbz/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .context("failed to build HTTP client")
}

pub fn normalize_base_url(raw: Option<&str>) -> String {
    let trimmed = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_RELAY_BASE_URL);
    trimmed.trim_end_matches('/').to_string()
}

fn session_file_path() -> Result<PathBuf> {
    Ok(crate::codex_tools::user_home_dir()?
        .join(".vibewbz")
        .join("relay-session.json"))
}

pub fn has_stored_session() -> bool {
    load_stored_session().is_some()
}

/// Returns whether a stored relay base URL matches the active default relay endpoint.
pub fn is_current_relay_base_url(base_url: &str) -> bool {
    normalize_base_url(Some(base_url)).eq_ignore_ascii_case(DEFAULT_RELAY_BASE_URL)
}

fn load_stored_session() -> Option<StoredRelaySession> {
    let path = session_file_path().ok()?;
    let content = std::fs::read_to_string(path).ok()?;
    let session: StoredRelaySession = serde_json::from_str(&content).ok()?;
    if !is_current_relay_base_url(&session.base_url) {
        tracing::info!(
            old_base_url = %session.base_url,
            new_base_url = DEFAULT_RELAY_BASE_URL,
            "[relay] clearing legacy relay session to migrate to new endpoint"
        );
        let _ = clear_stored_session();
        return None;
    }
    Some(session)
}

fn save_stored_session(session: &StoredRelaySession) -> Result<()> {
    let path = session_file_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).context("failed to create ~/.vibewbz directory")?;
    }
    let payload = serde_json::to_string_pretty(session)?;
    std::fs::write(&path, payload).context("failed to write relay session file")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn clear_stored_session() -> Result<()> {
    let path = session_file_path()?;
    if path.exists() {
        std::fs::remove_file(path).context("failed to remove relay session file")?;
    }
    Ok(())
}

pub fn format_quota_amount(quota: i64, quota_per_unit: f64, display_type: &str) -> (f64, String) {
    let divisor = if quota_per_unit > 0.0 {
        quota_per_unit
    } else {
        DEFAULT_QUOTA_PER_UNIT
    };
    let amount = (quota as f64) / divisor;
    let formatted = match display_type.to_ascii_uppercase().as_str() {
        "CNY" => format!("¥{:.2}", amount),
        "TOKENS" => format!("{} tokens", quota),
        _ => format!("${:.2}", amount),
    };
    (amount, formatted)
}

fn parse_user_profile(data: &Value, quota_per_unit: f64, display_type: &str) -> Result<RelayUserProfile> {
    let id = data
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| anyhow!("中转站返回的用户信息缺少 id"))?;
    let username = data
        .get("username")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let display_name = data
        .get("display_name")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&username)
        .to_string();
    let email = data
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let group = data
        .get("group")
        .and_then(Value::as_str)
        .unwrap_or("default")
        .to_string();
    let role = data.get("role").and_then(Value::as_i64).unwrap_or(1);
    let status = data.get("status").and_then(Value::as_i64).unwrap_or(1);
    let quota = data.get("quota").and_then(Value::as_i64).unwrap_or(0);
    let used_quota = data.get("used_quota").and_then(Value::as_i64).unwrap_or(0);
    let request_count = data
        .get("request_count")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let aff_code = data
        .get("aff_code")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();

    let (balance_usd, balance_formatted) = format_quota_amount(quota, quota_per_unit, display_type);
    let (used_usd, used_formatted) = format_quota_amount(used_quota, quota_per_unit, display_type);

    Ok(RelayUserProfile {
        id,
        username,
        display_name,
        email,
        group,
        role,
        status,
        quota,
        used_quota,
        request_count,
        aff_code,
        balance_usd,
        used_usd,
        balance_formatted,
        used_formatted,
    })
}

fn extract_cookies(headers: &reqwest::header::HeaderMap) -> Option<String> {
    let mut pairs = BTreeMap::<String, String>::new();
    for val in headers.get_all(SET_COOKIE) {
        if let Ok(raw) = val.to_str() {
            if let Some(first) = raw.split(';').next() {
                if let Some((k, v)) = first.split_once('=') {
                    let key = k.trim();
                    let value = v.trim();
                    if !key.is_empty() {
                        pairs.insert(key.to_string(), value.to_string());
                    }
                }
            }
        }
    }
    if pairs.is_empty() {
        return None;
    }
    Some(
        pairs
            .into_iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; "),
    )
}

fn mask_api_key(raw: &str) -> String {
    let normalized = ensure_sk_prefix(raw);
    let chars: Vec<char> = normalized.chars().collect();
    if chars.len() <= 12 {
        return normalized;
    }
    let head: String = chars.iter().take(7).collect();
    let tail: String = chars.iter().rev().take(4).copied().collect::<Vec<_>>().into_iter().rev().collect();
    format!("{head}••••{tail}")
}

pub fn ensure_sk_prefix(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with("sk-") {
        trimmed.to_string()
    } else {
        format!("sk-{trimmed}")
    }
}

fn is_masked_key(key: &str) -> bool {
    key.is_empty() || key.contains('*') || key.contains('•') || key.len() < 16
}

fn apply_auth_headers(
    mut req: reqwest::RequestBuilder,
    session: &StoredRelaySession,
) -> reqwest::RequestBuilder {
    req = req.header(NEW_API_USER_HEADER, session.user_id.to_string());
    if let Some(token) = session
        .access_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        req = req.bearer_auth(token);
    }
    if let Some(cookie) = session
        .cookie
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        req = req.header(COOKIE, cookie);
    }
    req
}

async fn refresh_jwt_access_token(session: &mut StoredRelaySession) -> Result<bool> {
    let _guard = refresh_mutex().lock().await;

    // Reload latest stored session in case a sibling request already refreshed and rotated the cookie.
    if let Some(latest) = load_stored_session() {
        if latest.user_id == session.user_id
            && latest.access_token.is_some()
            && latest.access_token != session.access_token
        {
            *session = latest;
            return Ok(true);
        }
        if latest.user_id == session.user_id && latest.cookie.is_some() {
            session.cookie = latest.cookie;
        }
    }

    let Some(cookie) = session.cookie.as_deref().filter(|s| !s.trim().is_empty()) else {
        return Ok(false);
    };

    let client = http_client()?;
    let resp = client
        .post(format!("{}/api/user/auth/refresh", session.base_url))
        .header(COOKIE, cookie)
        .header(ORIGIN, &session.base_url)
        .header(REFERER, format!("{}/", session.base_url))
        .json(&json!({}))
        .send()
        .await
        .context("刷新登录令牌失败")?;

    let status = resp.status();
    let new_cookie = extract_cookies(resp.headers());
    let body: Value = resp.json().await.context("解析刷新响应失败")?;
    if !status.is_success() || body.get("success").and_then(Value::as_bool) != Some(true) {
        return Ok(false);
    }

    let data = body.get("data").unwrap_or(&Value::Null);
    let new_token = data
        .get("access_token")
        .or_else(|| data.get("token"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if let Some(merged) = merge_cookie_strings(session.cookie.as_deref(), new_cookie.as_deref()) {
        session.cookie = Some(merged);
    }
    if let Some(tok) = new_token {
        session.access_token = Some(tok);
        session.auth_mode = "jwt_cookie".to_string();
    }
    if let Some(user_obj) = extract_user_object(data) {
        if let Ok(profile) =
            parse_user_profile(user_obj, session.quota_per_unit, &session.quota_display_type)
        {
            session.user = profile;
        }
    }
    session.updated_at = chrono::Utc::now().to_rfc3339();
    let _ = save_stored_session(session);
    Ok(session.access_token.is_some())
}

async fn send_authed_json(
    session: &mut StoredRelaySession,
    method: reqwest::Method,
    path: &str,
    json_body: Option<Value>,
) -> Result<(reqwest::StatusCode, Value)> {
    // If we only have a refresh cookie and no access_token yet, proactively refresh once first.
    if session.access_token.is_none()
        && session
            .cookie
            .as_deref()
            .map(|c| c.contains("new_api_refresh"))
            .unwrap_or(false)
    {
        let _ = refresh_jwt_access_token(session).await;
    }

    let client = http_client()?;
    let url = format!("{}{}", session.base_url, path);

    for attempt in 0..2 {
        let mut req = client.request(method.clone(), &url);
        if let Some(body) = &json_body {
            req = req.json(body);
        }
        let resp = apply_auth_headers(req, session)
            .send()
            .await
            .with_context(|| format!("请求 {path} 失败"))?;
        let status = resp.status();
        let body: Value = resp
            .json()
            .await
            .with_context(|| format!("解析 {path} 响应失败"))?;

        let is_unauth = status == reqwest::StatusCode::UNAUTHORIZED
            || body.get("code").and_then(Value::as_str) == Some("AUTH_UNAUTHORIZED");
        if is_unauth && attempt == 0 && session.cookie.is_some() {
            if refresh_jwt_access_token(session).await.unwrap_or(false) {
                continue;
            }
        }
        return Ok((status, body));
    }

    Err(anyhow!("登录态已失效，请重新登录"))
}

fn extract_api_error(body: &Value, fallback: &str) -> String {
    body.get("message")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

pub async fn fetch_site_status(base_url: Option<&str>) -> Result<RelaySiteStatus> {
    let base = normalize_base_url(base_url);
    let client = http_client()?;
    let url = format!("{base}/api/status");
    let resp = client
        .get(&url)
        .send()
        .await
        .with_context(|| format!("无法连接中转站 {base}"))?;
    let status = resp.status();
    let body: Value = resp
        .json()
        .await
        .context("中转站 /api/status 返回格式异常")?;

    if !status.is_success() || body.get("success").and_then(Value::as_bool) == Some(false) {
        return Err(anyhow!(extract_api_error(&body, "获取中转站状态失败")));
    }

    let data = body.get("data").unwrap_or(&body);
    let routes = data
        .get("api_info")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let url = item.get("url")?.as_str()?.trim_end_matches('/').to_string();
                    if url.is_empty() {
                        return None;
                    }
                    Some(RelayRouteInfo {
                        id: item.get("id").and_then(Value::as_i64).unwrap_or(0),
                        route: item
                            .get("route")
                            .and_then(Value::as_str)
                            .unwrap_or("默认线路")
                            .to_string(),
                        description: item
                            .get("description")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        url,
                        color: item
                            .get("color")
                            .and_then(Value::as_str)
                            .unwrap_or("blue")
                            .to_string(),
                    })
                })
                .collect::<Vec<_>>()
        })
        .filter(|list| !list.is_empty())
        .unwrap_or_else(|| {
            vec![RelayRouteInfo {
                id: 1,
                route: "默认主线".to_string(),
                description: "中转站默认入口".to_string(),
                url: base.clone(),
                color: "blue".to_string(),
            }]
        });

    let announcements = data
        .get("announcements")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .take(8)
                .filter_map(|item| {
                    let content = item.get("content")?.as_str()?.trim().to_string();
                    if content.is_empty() {
                        return None;
                    }
                    Some(RelayAnnouncement {
                        id: item.get("id").and_then(Value::as_i64).unwrap_or(0),
                        content,
                        publish_date: item
                            .get("publishDate")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        kind: item
                            .get("type")
                            .and_then(Value::as_str)
                            .unwrap_or("default")
                            .to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(RelaySiteStatus {
        base_url: base,
        system_name: data
            .get("system_name")
            .and_then(Value::as_str)
            .unwrap_or("知行Ai 中转站")
            .to_string(),
        register_enabled: data
            .get("register_enabled")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        password_login_enabled: data
            .get("password_login_enabled")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        password_register_enabled: data
            .get("password_register_enabled")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        email_verification: data
            .get("email_verification")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        turnstile_check: data
            .get("turnstile_check")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        quota_per_unit: data
            .get("quota_per_unit")
            .and_then(Value::as_f64)
            .unwrap_or(DEFAULT_QUOTA_PER_UNIT),
        quota_display_type: data
            .get("quota_display_type")
            .and_then(Value::as_str)
            .unwrap_or("CNY")
            .to_string(),
        display_in_currency: data
            .get("display_in_currency")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        custom_currency_symbol: data
            .get("custom_currency_symbol")
            .and_then(Value::as_str)
            .unwrap_or("$")
            .to_string(),
        routes,
        announcements,
    })
}

async fn fetch_self_with_session(session: &mut StoredRelaySession) -> Result<RelayUserProfile> {
    let (status, body) = send_authed_json(session, reqwest::Method::GET, "/api/user/self", None).await?;
    if !status.is_success() || body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(anyhow!(extract_api_error(
            &body,
            "登录态已失效，请重新登录"
        )));
    }
    let data = body
        .get("data")
        .and_then(extract_user_object)
        .ok_or_else(|| anyhow!("中转站未返回用户数据"))?;
    parse_user_profile(data, session.quota_per_unit, &session.quota_display_type)
}

fn snapshot_from_stored(session: StoredRelaySession) -> RelaySessionSnapshot {
    RelaySessionSnapshot {
        logged_in: true,
        base_url: session.base_url,
        auth_mode: session.auth_mode,
        user: Some(session.user),
        quota_per_unit: session.quota_per_unit,
        quota_display_type: session.quota_display_type,
        updated_at: session.updated_at,
    }
}

fn empty_snapshot(base_url: String) -> RelaySessionSnapshot {
    RelaySessionSnapshot {
        logged_in: false,
        base_url,
        auth_mode: String::new(),
        user: None,
        quota_per_unit: DEFAULT_QUOTA_PER_UNIT,
        quota_display_type: "USD".to_string(),
        updated_at: chrono::Utc::now().to_rfc3339(),
    }
}

#[tauri::command]
pub async fn relay_get_status(base_url: Option<String>) -> Result<RelaySiteStatus, String> {
    fetch_site_status(base_url.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn relay_send_verification_code(
    base_url: Option<String>,
    email: String,
) -> Result<String, String> {
    let email = email.trim();
    if email.is_empty() || !email.contains('@') {
        return Err("请输入有效的邮箱地址".to_string());
    }
    let base = normalize_base_url(base_url.as_deref());
    let client = http_client().map_err(|e| e.to_string())?;
    let mut url = url::Url::parse(&format!("{base}/api/verification"))
        .map_err(|e| format!("中转站地址无效: {e}"))?;
    url.query_pairs_mut().append_pair("email", email);

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("发送验证码失败: {e}"))?;
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("验证码响应解析失败: {e}"))?;
    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "发送验证码失败，请稍后重试"));
    }
    Ok("验证码已发送至邮箱，请注意查收".to_string())
}

fn extract_user_object<'a>(data: &'a Value) -> Option<&'a Value> {
    if data.get("id").and_then(Value::as_i64).is_some() {
        return Some(data);
    }
    if let Some(nested) = data.get("user") {
        if nested.get("id").and_then(Value::as_i64).is_some() {
            return Some(nested);
        }
    }
    None
}

fn is_2fa_required(data: &Value) -> bool {
    if data
        .get("require_2fa")
        .or_else(|| data.get("require2fa"))
        .and_then(Value::as_bool)
        == Some(true)
    {
        return true;
    }
    data.get("flow_token")
        .and_then(Value::as_str)
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
        && extract_user_object(data).is_none()
}

fn merge_cookie_strings(existing: Option<&str>, incoming: Option<&str>) -> Option<String> {
    let mut pairs = BTreeMap::<String, String>::new();
    for raw in [existing, incoming].into_iter().flatten() {
        for part in raw.split(';') {
            if let Some((k, v)) = part.split_once('=') {
                let key = k.trim();
                let value = v.trim();
                if !key.is_empty() {
                    pairs.insert(key.to_string(), value.to_string());
                }
            }
        }
    }
    if pairs.is_empty() {
        None
    } else {
        Some(
            pairs
                .into_iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; "),
        )
    }
}

async fn fetch_self_bootstrap(
    base_url: &str,
    cookie: Option<&str>,
    bearer: Option<&str>,
    quota_per_unit: f64,
    display_type: &str,
) -> Result<RelayUserProfile> {
    let client = http_client()?;
    let mut req = client.get(format!("{base_url}/api/user/self"));
    if let Some(token) = bearer.filter(|s| !s.is_empty()) {
        req = req.bearer_auth(token);
    }
    if let Some(c) = cookie.filter(|s| !s.is_empty()) {
        req = req.header(COOKIE, c);
    }
    let resp = req.send().await.context("请求 /api/user/self 失败")?;
    let status = resp.status();
    let body: Value = resp
        .json()
        .await
        .context("解析 /api/user/self 响应失败")?;
    if !status.is_success() || body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(anyhow!(extract_api_error(
            &body,
            "无法读取登录后的用户信息"
        )));
    }
    let data = body
        .get("data")
        .and_then(extract_user_object)
        .ok_or_else(|| anyhow!("中转站 /api/user/self 未返回用户 ID"))?;
    parse_user_profile(data, quota_per_unit, display_type)
}

async fn finalize_login_response(
    base_url: String,
    cookie: Option<String>,
    body: &Value,
    quota_per_unit: f64,
    quota_display_type: String,
    display_in_currency: bool,
) -> Result<RelaySessionSnapshot> {
    let data = body.get("data").unwrap_or(&Value::Null);
    let data_token = data
        .get("access_token")
        .or_else(|| data.get("token"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut user = if let Some(user_obj) = extract_user_object(data) {
        parse_user_profile(user_obj, quota_per_unit, &quota_display_type)?
    } else if cookie.is_some() || data_token.is_some() {
        fetch_self_bootstrap(
            &base_url,
            cookie.as_deref(),
            data_token.as_deref(),
            quota_per_unit,
            &quota_display_type,
        )
        .await?
    } else {
        let keys = data
            .as_object()
            .map(|m| m.keys().cloned().collect::<Vec<_>>().join(", "))
            .unwrap_or_else(|| "empty".to_string());
        return Err(anyhow!("中转站返回的用户信息格式不兼容（字段：{keys}）"));
    };

    let auth_mode = match (data_token.is_some(), cookie.is_some()) {
        (true, true) => "jwt_cookie",
        (true, false) => "access_token",
        _ => "cookie",
    }
    .to_string();

    let mut stored = StoredRelaySession {
        base_url,
        auth_mode,
        cookie,
        access_token: data_token,
        user_id: user.id,
        quota_per_unit,
        quota_display_type,
        display_in_currency,
        user: user.clone(),
        updated_at: chrono::Utc::now().to_rfc3339(),
    };

    if let Ok(fresh) = fetch_self_with_session(&mut stored).await {
        user = fresh;
        stored.user = user;
    }

    save_stored_session(&stored)?;
    if let Err(err) = provision_default_key_for_bundled_skills().await {
        tracing::warn!("[skills] auto-provision after login skipped: {err}");
    }
    Ok(snapshot_from_stored(stored))
}

#[tauri::command]
pub async fn relay_login(
    pending_2fa: State<'_, Pending2faState>,
    request: RelayLoginRequest,
) -> Result<RelayLoginOutcome, String> {
    let username = request.username.trim();
    if username.is_empty() || request.password.is_empty() {
        return Err("请输入用户名和密码".to_string());
    }
    let base = normalize_base_url(request.base_url.as_deref());
    let site = fetch_site_status(Some(&base)).await.ok();
    let quota_per_unit = site
        .as_ref()
        .map(|s| s.quota_per_unit)
        .unwrap_or(DEFAULT_QUOTA_PER_UNIT);
    let quota_display_type = site
        .as_ref()
        .map(|s| s.quota_display_type.clone())
        .unwrap_or_else(|| "USD".to_string());
    let display_in_currency = site.as_ref().map(|s| s.display_in_currency).unwrap_or(true);

    let client = http_client().map_err(|e| e.to_string())?;
    let resp = client
        .post(format!("{base}/api/user/login"))
        .json(&json!({
            "username": username,
            "password": request.password,
        }))
        .send()
        .await
        .map_err(|e| format!("登录请求失败: {e}"))?;

    let cookie = extract_cookies(resp.headers());
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("登录响应解析失败: {e}"))?;

    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "用户名或密码错误"));
    }

    let data = body.get("data").unwrap_or(&Value::Null);
    if is_2fa_required(data) {
        let flow_token = data
            .get("flow_token")
            .and_then(Value::as_str)
            .map(str::to_string);
        if let Ok(mut guard) = pending_2fa.0.lock() {
            *guard = Some(Pending2faSession {
                base_url: base,
                cookie,
                flow_token,
                quota_per_unit,
                quota_display_type,
                display_in_currency,
            });
        }
        let message = body
            .get("message")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("该账号已开启两步验证（2FA），请输入验证器中的 6 位动态码")
            .to_string();
        return Ok(RelayLoginOutcome {
            require_2fa: true,
            message: Some(message),
            session: None,
        });
    }

    let snapshot = finalize_login_response(
        base,
        cookie,
        &body,
        quota_per_unit,
        quota_display_type,
        display_in_currency,
    )
    .await
    .map_err(|e| e.to_string())?;

    Ok(RelayLoginOutcome {
        require_2fa: false,
        message: None,
        session: Some(snapshot),
    })
}

#[tauri::command]
pub async fn relay_verify_2fa(
    pending_2fa: State<'_, Pending2faState>,
    request: RelayVerify2faRequest,
) -> Result<RelaySessionSnapshot, String> {
    let code = request.code.trim();
    if code.is_empty() {
        return Err("请输入两步验证码".to_string());
    }
    let pending = pending_2fa
        .0
        .lock()
        .map_err(|_| "两步验证状态异常".to_string())?
        .clone()
        .ok_or_else(|| "两步验证会话已过期，请重新输入账号密码登录".to_string())?;

    let client = http_client().map_err(|e| e.to_string())?;
    let payload = if let Some(flow_token) = &pending.flow_token {
        json!({
            "flow_token": flow_token,
            "method": "2fa",
            "code": code,
        })
    } else {
        json!({ "code": code })
    };

    let mut req = client
        .post(format!("{}/api/user/login/2fa", pending.base_url))
        .json(&payload);
    if let Some(cookie) = &pending.cookie {
        req = req.header(COOKIE, cookie);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("提交两步验证失败: {e}"))?;
    let new_cookie = extract_cookies(resp.headers());
    let merged_cookie = merge_cookie_strings(pending.cookie.as_deref(), new_cookie.as_deref());
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析两步验证响应失败: {e}"))?;

    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "两步验证码错误或已过期"));
    }

    let snapshot = finalize_login_response(
        pending.base_url,
        merged_cookie,
        &body,
        pending.quota_per_unit,
        pending.quota_display_type,
        pending.display_in_currency,
    )
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut guard) = pending_2fa.0.lock() {
        *guard = None;
    }

    Ok(snapshot)
}

#[tauri::command]
pub async fn relay_login_with_token(
    request: RelayTokenLoginRequest,
) -> Result<RelaySessionSnapshot, String> {
    let token = request.access_token.trim();
    if request.user_id <= 0 || token.is_empty() {
        return Err("请填写有效的用户 ID 和个人访问令牌".to_string());
    }
    let base = normalize_base_url(request.base_url.as_deref());
    let site = fetch_site_status(Some(&base)).await.ok();
    let quota_per_unit = site
        .as_ref()
        .map(|s| s.quota_per_unit)
        .unwrap_or(DEFAULT_QUOTA_PER_UNIT);
    let quota_display_type = site
        .as_ref()
        .map(|s| s.quota_display_type.clone())
        .unwrap_or_else(|| "USD".to_string());
    let display_in_currency = site.as_ref().map(|s| s.display_in_currency).unwrap_or(true);

    let mut probe = StoredRelaySession {
        base_url: base.clone(),
        auth_mode: "access_token".to_string(),
        cookie: None,
        access_token: Some(token.to_string()),
        user_id: request.user_id,
        quota_per_unit,
        quota_display_type: quota_display_type.clone(),
        display_in_currency,
        user: RelayUserProfile {
            id: request.user_id,
            username: String::new(),
            display_name: String::new(),
            email: String::new(),
            group: "default".to_string(),
            role: 1,
            status: 1,
            quota: 0,
            used_quota: 0,
            request_count: 0,
            aff_code: String::new(),
            balance_usd: 0.0,
            used_usd: 0.0,
            balance_formatted: "$0.00".to_string(),
            used_formatted: "$0.00".to_string(),
        },
        updated_at: chrono::Utc::now().to_rfc3339(),
    };

    let user = fetch_self_with_session(&mut probe)
        .await
        .map_err(|e| format!("访问令牌验证失败: {e}"))?;

    let stored = StoredRelaySession {
        user,
        updated_at: chrono::Utc::now().to_rfc3339(),
        ..probe
    };
    save_stored_session(&stored).map_err(|e| e.to_string())?;
    if let Err(err) = provision_default_key_for_bundled_skills().await {
        tracing::warn!("[skills] auto-provision after token login skipped: {err}");
    }
    Ok(snapshot_from_stored(stored))
}

#[tauri::command]
pub async fn relay_register(
    pending_2fa: State<'_, Pending2faState>,
    request: RelayRegisterRequest,
) -> Result<RelayLoginOutcome, String> {
    let username = request.username.trim();
    let email = request.email.trim();
    let verification_code = request.verification_code.trim();
    if username.is_empty() || request.password.len() < 8 {
        return Err("请输入用户名，且密码长度不少于 8 位".to_string());
    }

    let base = normalize_base_url(request.base_url.as_deref());
    let email_verification_required = fetch_site_status(Some(&base))
        .await
        .map(|s| s.email_verification)
        .unwrap_or(false);

    if email_verification_required {
        if email.is_empty() || !email.contains('@') {
            return Err("请输入有效的邮箱地址".to_string());
        }
        if verification_code.is_empty() {
            return Err("请输入邮箱收到的验证码".to_string());
        }
    } else if !email.is_empty() && !email.contains('@') {
        return Err("请输入有效的邮箱地址".to_string());
    }

    let client = http_client().map_err(|e| e.to_string())?;
    let mut payload = json!({
        "username": username,
        "password": request.password,
        "email": email,
        "verification_code": verification_code,
    });
    if let Some(aff) = request
        .aff_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        payload["aff_code"] = Value::String(aff.to_string());
    }

    let resp = client
        .post(format!("{base}/api/user/register"))
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("注册请求失败: {e}"))?;
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("注册响应解析失败: {e}"))?;
    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "注册失败，请检查输入信息"));
    }

    // Automatically log in after successful registration.
    relay_login(
        pending_2fa,
        RelayLoginRequest {
            base_url: Some(base),
            username: username.to_string(),
            password: request.password,
        },
    )
    .await
}

#[tauri::command]
pub async fn relay_get_session(refresh: Option<bool>) -> Result<RelaySessionSnapshot, String> {
    let Some(mut stored) = load_stored_session() else {
        return Ok(empty_snapshot(DEFAULT_RELAY_BASE_URL.to_string()));
    };

    if refresh.unwrap_or(true) {
        if let Ok(site) = fetch_site_status(Some(&stored.base_url)).await {
            stored.quota_per_unit = site.quota_per_unit;
            stored.quota_display_type = site.quota_display_type;
            stored.display_in_currency = site.display_in_currency;
        }
        match fetch_self_with_session(&mut stored).await {
            Ok(user) => {
                stored.user = user;
                stored.updated_at = chrono::Utc::now().to_rfc3339();
                let _ = save_stored_session(&stored);
            }
            Err(err) => {
                tracing::warn!("[relay] session refresh failed: {err}");
                let lower = err.to_string().to_ascii_lowercase();
                if lower.contains("unauthorized")
                    || lower.contains("invalid access token")
                    || lower.contains("401")
                    || err.to_string().contains("无权")
                    || err.to_string().contains("未登录")
                    || err.to_string().contains("失效")
                {
                    let base = stored.base_url.clone();
                    let _ = clear_stored_session();
                    return Ok(empty_snapshot(base));
                }
            }
        }
    }

    Ok(snapshot_from_stored(stored))
}

#[tauri::command]
pub async fn relay_logout() -> Result<(), String> {
    if let Some(stored) = load_stored_session() {
        if let Ok(client) = http_client() {
            let _ = apply_auth_headers(
                client
                    .post(format!("{}/api/user/auth/logout", stored.base_url))
                    .header(ORIGIN, &stored.base_url)
                    .header(REFERER, format!("{}/", stored.base_url)),
                &stored,
            )
            .send()
            .await;
            let _ = apply_auth_headers(
                client.get(format!("{}/api/user/logout", stored.base_url)),
                &stored,
            )
            .send()
            .await;
        }
    }
    clear_stored_session().map_err(|e| e.to_string())
}

fn parse_token_list(data: &Value) -> Vec<RelayTokenInfo> {
    let items = if let Some(arr) = data.as_array() {
        arr
    } else if let Some(arr) = data.get("items").and_then(Value::as_array) {
        arr
    } else {
        return Vec::new();
    };

    items
        .iter()
        .filter_map(|item| {
            let id = item.get("id")?.as_i64()?;
            let name = item
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("未命名令牌")
                .to_string();
            let raw_key = item
                .get("key")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim();
            let key = if raw_key.is_empty() || is_masked_key(raw_key) {
                raw_key.to_string()
            } else {
                ensure_sk_prefix(raw_key)
            };
            let masked_key = if raw_key.is_empty() {
                "点击一键应用自动获取".to_string()
            } else if is_masked_key(raw_key) {
                raw_key.to_string()
            } else {
                mask_api_key(&key)
            };
            Some(RelayTokenInfo {
                id,
                name,
                key,
                masked_key,
                status: item.get("status").and_then(Value::as_i64).unwrap_or(1),
                remain_quota: item
                    .get("remain_quota")
                    .and_then(Value::as_i64)
                    .unwrap_or(0),
                used_quota: item.get("used_quota").and_then(Value::as_i64).unwrap_or(0),
                unlimited_quota: item
                    .get("unlimited_quota")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
                group: item
                    .get("group")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("default")
                    .to_string(),
                expired_time: item
                    .get("expired_time")
                    .and_then(Value::as_i64)
                    .unwrap_or(-1),
            })
        })
        .collect()
}

#[tauri::command]
pub async fn relay_list_tokens() -> Result<Vec<RelayTokenInfo>, String> {
    let mut session = load_stored_session().ok_or_else(|| "请先登录中转站账号".to_string())?;
    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::GET,
        "/api/token/?p=0&size=50",
        None,
    )
    .await
    .map_err(|e| format!("获取令牌列表失败: {e}"))?;
    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "获取令牌列表失败"));
    }
    Ok(parse_token_list(body.get("data").unwrap_or(&Value::Null)))
}

pub const DEFAULT_CODEX_GROUP: &str = "default";
pub const DEFAULT_CODEX_TOKEN_NAME: &str = "知行Ai-Codex";

#[tauri::command]
pub async fn relay_create_token(
    request: RelayCreateTokenRequest,
) -> Result<Vec<RelayTokenInfo>, String> {
    let mut session = load_stored_session().ok_or_else(|| "请先登录中转站账号".to_string())?;
    let name = request.name.trim();
    let name = if name.is_empty() {
        DEFAULT_CODEX_TOKEN_NAME
    } else {
        name
    };
    let group_raw = request.group.unwrap_or_default();
    let group = if group_raw.trim().is_empty() {
        DEFAULT_CODEX_GROUP.to_string()
    } else {
        group_raw.trim().to_string()
    };

    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::POST,
        "/api/token/",
        Some(json!({
            "name": name,
            "remain_quota": 500000,
            "expired_time": -1,
            "unlimited_quota": true,
            "model_limits_enabled": false,
            "model_limits": "",
            "allow_ips": "",
            "group": group,
        })),
    )
    .await
    .map_err(|e| format!("创建令牌失败: {e}"))?;

    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "创建令牌失败"));
    }
    relay_list_tokens().await
}

/// Ensures an active relay token exists for the requested `group`.
/// Reuses an existing active token in that group when available; otherwise creates one automatically.
/// Returns `(token_info, full_sk_key, created_new)`.
pub async fn ensure_group_token(
    group: &str,
    token_name: &str,
) -> Result<(RelayTokenInfo, String, bool)> {
    let target_group = if group.trim().is_empty() {
        DEFAULT_CODEX_GROUP
    } else {
        group.trim()
    };
    let desired_name = if token_name.trim().is_empty() {
        DEFAULT_CODEX_TOKEN_NAME
    } else {
        token_name.trim()
    };

    let existing = relay_list_tokens().await.map_err(|e| anyhow!(e))?;
    let now_ts = chrono::Utc::now().timestamp();
    if let Some(matched) = existing
        .iter()
        .filter(|t| {
            let group = t.group.trim();
            let not_expired = t.expired_time <= 0 || t.expired_time > now_ts;
            let has_quota = t.unlimited_quota || t.remain_quota > 0;
            t.status == 1 && not_expired && has_quota && group == target_group
        })
        .max_by_key(|t| (t.name.contains("知行"), t.unlimited_quota, t.id))
        .cloned()
    {
        let full_key = resolve_full_token_key(matched.id, Some(&matched.key)).await?;
        return Ok((matched, full_key, false));
    }

    let updated = relay_create_token(RelayCreateTokenRequest {
        name: desired_name.to_string(),
        group: Some(target_group.to_string()),
    })
    .await
    .map_err(|e| anyhow!(e))?;

    let created = updated
        .iter()
        .filter(|t| t.status == 1 && t.group.trim() == target_group)
        .max_by_key(|t| (t.name == desired_name, t.id))
        .or_else(|| updated.iter().filter(|t| t.status == 1).max_by_key(|t| t.id))
        .cloned()
        .ok_or_else(|| anyhow!("已创建令牌但未能读取列表，请稍后重试"))?;

    let full_key = resolve_full_token_key(created.id, Some(&created.key)).await?;
    Ok((created, full_key, true))
}

pub async fn provision_default_key_for_bundled_skills() -> Result<(RelayTokenInfo, bool)> {
    let base_url = load_stored_session()
        .map(|s| s.base_url)
        .unwrap_or_else(|| DEFAULT_RELAY_BASE_URL.to_string());
    let (tok, full_key, created) =
        ensure_group_token(DEFAULT_CODEX_GROUP, DEFAULT_CODEX_TOKEN_NAME).await?;
    crate::bundled_skills::sync_bundled_skills_api_key(&base_url, &full_key)?;
    Ok((tok, created))
}

pub async fn resolve_full_token_key(token_id: i64, fallback_key: Option<&str>) -> Result<String> {
    if let Some(key) = fallback_key.map(str::trim).filter(|k| !is_masked_key(k)) {
        return Ok(ensure_sk_prefix(key));
    }
    let mut session = load_stored_session().ok_or_else(|| anyhow!("请先登录中转站账号"))?;
    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::POST,
        &format!("/api/token/{token_id}/key"),
        None,
    )
    .await
    .context("获取完整令牌 Key 失败")?;
    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(anyhow!(extract_api_error(
            &body,
            "中转站未返回完整令牌，请在中转站控制台复制后粘贴"
        )));
    }
    let raw_key = body
        .get("data")
        .and_then(|d| {
            d.as_str()
                .or_else(|| d.get("key").and_then(Value::as_str))
        })
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| anyhow!("返回数据中缺少令牌 Key"))?;
    Ok(ensure_sk_prefix(raw_key))
}

#[tauri::command]
pub async fn relay_reveal_token_key(
    token_id: i64,
    fallback_key: Option<String>,
) -> Result<String, String> {
    resolve_full_token_key(token_id, fallback_key.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayRedeemResult {
    pub added_quota: i64,
    pub added_formatted: String,
    pub session: RelaySessionSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayPayMethod {
    pub name: String,
    #[serde(rename = "type")]
    pub method_type: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub min_topup: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayTopupInfo {
    pub enable_online_topup: bool,
    pub enable_stripe_topup: bool,
    pub enable_redemption: bool,
    pub pay_methods: Vec<RelayPayMethod>,
    pub min_topup: i64,
    pub stripe_min_topup: i64,
    pub amount_options: Vec<i64>,
    pub topup_link: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayPayStartResult {
    pub mode: String, // "qrcode" | "redirect"
    pub checkout_url: Option<String>,
    pub qr_code_url: Option<String>,
    pub trade_no: Option<String>,
    pub payment_method: String,
    pub amount: i64,
    pub money: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayStartPayRequest {
    pub amount: i64,
    pub payment_method: String,
}

#[tauri::command]
pub async fn relay_get_topup_info() -> Result<RelayTopupInfo, String> {
    let mut session = load_stored_session().ok_or_else(|| "请先登录中转站账号".to_string())?;
    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::GET,
        "/api/user/topup/info",
        None,
    )
    .await
    .map_err(|e| format!("获取充值配置失败: {e}"))?;

    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "登录已过期，请重新登录中转站"));
    }

    let data = body.get("data").unwrap_or(&Value::Null);
    let enable_online_topup = data
        .get("enable_online_topup")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let enable_stripe_topup = data
        .get("enable_stripe_topup")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let enable_wechatpay_direct = data
        .get("enable_wechatpay_direct_topup")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let enable_alipay_direct = data
        .get("enable_alipay_direct_topup")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let wechatpay_min = data
        .get("wechatpay_min_topup")
        .and_then(Value::as_i64)
        .unwrap_or(1);
    let alipay_min = data
        .get("alipay_min_topup")
        .and_then(Value::as_i64)
        .unwrap_or(1);

    let pay_methods = data
        .get("pay_methods")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let method_type = item.get("type")?.as_str()?.trim().to_string();
                    if method_type.is_empty() {
                        return None;
                    }
                    // Only surface payment methods that are actually enabled on this site.
                    let enabled = match method_type.as_str() {
                        "wechat_direct" => enable_wechatpay_direct,
                        "alipay_direct" => enable_alipay_direct,
                        "stripe" => enable_stripe_topup,
                        _ => enable_online_topup,
                    };
                    if !enabled {
                        return None;
                    }
                    let name = item
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or(&method_type)
                        .to_string();
                    let raw_color = item.get("color").and_then(Value::as_str).unwrap_or("");
                    let color = if raw_color.starts_with('#') {
                        raw_color.to_string()
                    } else if method_type.contains("wechat") || method_type == "wxpay" {
                        "#07C160".to_string()
                    } else if method_type.contains("alipay") {
                        "#1677FF".to_string()
                    } else if method_type == "stripe" {
                        "#635BFF".to_string()
                    } else {
                        "#2563EB".to_string()
                    };
                    let min_topup = item.get("min_topup").and_then(|v| {
                        v.as_i64()
                            .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                    });
                    Some(RelayPayMethod {
                        name,
                        method_type,
                        color,
                        min_topup,
                    })
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let amount_options = data
        .get("amount_options")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .filter(|&n| n > 0)
                .collect::<Vec<_>>()
        })
        .filter(|list| !list.is_empty())
        .unwrap_or_else(|| vec![10, 20, 50, 100]);

    let min_topup = if enable_wechatpay_direct {
        wechatpay_min
    } else if enable_alipay_direct {
        alipay_min
    } else {
        data.get("min_topup").and_then(Value::as_i64).unwrap_or(1)
    };

    Ok(RelayTopupInfo {
        enable_online_topup: enable_online_topup || enable_wechatpay_direct || enable_alipay_direct,
        enable_stripe_topup,
        enable_redemption: data
            .get("enable_redemption")
            .and_then(Value::as_bool)
            .unwrap_or(true),
        pay_methods,
        min_topup,
        stripe_min_topup: data
            .get("stripe_min_topup")
            .and_then(Value::as_i64)
            .unwrap_or(1),
        amount_options,
        topup_link: data
            .get("topup_link")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
    })
}

#[tauri::command]
pub async fn relay_calc_topup_amount(
    amount: i64,
    payment_method: Option<String>,
) -> Result<String, String> {
    if amount <= 0 {
        return Err("充值额度必须大于 0".to_string());
    }
    let mut session = load_stored_session().ok_or_else(|| "请先登录中转站账号".to_string())?;
    let path = match payment_method.as_deref().unwrap_or("") {
        "stripe" => "/api/user/stripe/amount",
        "wechat_direct" => "/api/user/wechatpay/amount",
        "alipay_direct" => "/api/user/alipay/amount",
        _ => "/api/user/amount",
    };

    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::POST,
        path,
        Some(json!({ "amount": amount })),
    )
    .await
    .map_err(|e| format!("计算应付金额失败: {e}"))?;

    let ok = body.get("message").and_then(Value::as_str) == Some("success")
        || body.get("success").and_then(Value::as_bool) == Some(true);
    if !ok {
        let msg = body
            .get("data")
            .and_then(Value::as_str)
            .or_else(|| body.get("message").and_then(Value::as_str))
            .unwrap_or("计算金额失败");
        return Err(msg.to_string());
    }
    let value = body
        .get("data")
        .and_then(|d| {
            d.as_str()
                .map(str::to_string)
                .or_else(|| d.as_f64().map(|f| format!("{f:.2}")))
                .or_else(|| d.as_i64().map(|n| format!("{n:.2}")))
        })
        .unwrap_or_else(|| format!("{amount:.2}"));
    Ok(value)
}

#[tauri::command]
pub async fn relay_start_online_pay(
    request: RelayStartPayRequest,
) -> Result<RelayPayStartResult, String> {
    if request.amount <= 0 {
        return Err("请输入大于 0 的充值额度".to_string());
    }
    let method = request.payment_method.trim();
    if method.is_empty() {
        return Err("请选择支付方式".to_string());
    }
    let mut session = load_stored_session().ok_or_else(|| "请先登录中转站账号".to_string())?;

    // 1. WeChat Pay Official Direct (returns Native QR `code_url` for in-app scanning!)
    if method == "wechat_direct" {
        let (_, body) = send_authed_json(
            &mut session,
            reqwest::Method::POST,
            "/api/user/wechatpay/pay",
            Some(json!({
                "amount": request.amount,
                "payment_method": "wechat_direct",
            })),
        )
        .await
        .map_err(|e| format!("创建微信支付订单失败: {e}"))?;

        let ok = body.get("message").and_then(Value::as_str) == Some("success")
            || body.get("success").and_then(Value::as_bool) == Some(true);
        if !ok {
            let msg = body
                .get("data")
                .and_then(Value::as_str)
                .or_else(|| body.get("message").and_then(Value::as_str))
                .unwrap_or("发起微信支付失败");
            return Err(msg.to_string());
        }

        let code_url = body
            .pointer("/data/code_url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "微信支付未返回有效收款二维码".to_string())?
            .to_string();
        let trade_no = body
            .pointer("/data/trade_no")
            .and_then(Value::as_str)
            .map(str::to_string);
        let money = body
            .pointer("/data/money")
            .and_then(|v| {
                v.as_str()
                    .map(str::to_string)
                    .or_else(|| v.as_f64().map(|f| format!("{f:.2}")))
            });

        return Ok(RelayPayStartResult {
            mode: "qrcode".to_string(),
            checkout_url: None,
            qr_code_url: Some(code_url),
            trade_no,
            payment_method: "wechat_direct".to_string(),
            amount: request.amount,
            money,
        });
    }

    // 2. Alipay Direct
    if method == "alipay_direct" {
        let (_, body) = send_authed_json(
            &mut session,
            reqwest::Method::POST,
            "/api/user/alipay/pay",
            Some(json!({
                "amount": request.amount,
                "payment_method": "alipay_direct",
            })),
        )
        .await
        .map_err(|e| format!("创建支付宝直连订单失败: {e}"))?;

        let ok = body.get("message").and_then(Value::as_str) == Some("success")
            || body.get("success").and_then(Value::as_bool) == Some(true);
        if !ok {
            let msg = body
                .get("data")
                .and_then(Value::as_str)
                .or_else(|| body.get("message").and_then(Value::as_str))
                .unwrap_or("发起支付宝支付失败");
            return Err(msg.to_string());
        }

        if let Some(pay_url) = body
            .pointer("/data/pay_url")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
        {
            open::that(pay_url).map_err(|e| format!("拉起支付宝页面失败: {e}"))?;
            return Ok(RelayPayStartResult {
                mode: "redirect".to_string(),
                checkout_url: Some(pay_url.to_string()),
                qr_code_url: None,
                trade_no: body
                    .pointer("/data/trade_no")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                payment_method: "alipay_direct".to_string(),
                amount: request.amount,
                money: None,
            });
        }
        return Err("支付宝接口未返回有效支付链接".to_string());
    }

    // 3. Stripe
    if method.eq_ignore_ascii_case("stripe") {
        let (_, body) = send_authed_json(
            &mut session,
            reqwest::Method::POST,
            "/api/user/stripe/pay",
            Some(json!({
                "amount": request.amount,
                "payment_method": "stripe",
            })),
        )
        .await
        .map_err(|e| format!("创建 Stripe 支付订单失败: {e}"))?;
        let ok = body.get("message").and_then(Value::as_str) == Some("success")
            || body.get("success").and_then(Value::as_bool) == Some(true);
        if !ok {
            let msg = body
                .get("data")
                .and_then(Value::as_str)
                .or_else(|| body.get("message").and_then(Value::as_str))
                .unwrap_or("发起 Stripe 支付失败");
            return Err(msg.to_string());
        }
        let pay_link = body
            .pointer("/data/pay_link")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
            .ok_or_else(|| "中转站未返回有效的 Stripe 支付链接".to_string())?
            .to_string();
        open::that(&pay_link).map_err(|e| format!("拉起浏览器支付失败: {e}"))?;
        return Ok(RelayPayStartResult {
            mode: "redirect".to_string(),
            checkout_url: Some(pay_link),
            qr_code_url: None,
            trade_no: None,
            payment_method: "stripe".to_string(),
            amount: request.amount,
            money: None,
        });
    }

    // 4. Standard New API EPay (Alipay / WeChat Pay / custom aggregated channels)
    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::POST,
        "/api/user/pay",
        Some(json!({
            "amount": request.amount,
            "payment_method": method,
        })),
    )
    .await
    .map_err(|e| format!("创建支付订单失败: {e}"))?;

    let ok = body.get("message").and_then(Value::as_str) == Some("success")
        || body.get("success").and_then(Value::as_bool) == Some(true);
    if !ok {
        let msg = body
            .get("data")
            .and_then(Value::as_str)
            .or_else(|| body.get("message").and_then(Value::as_str))
            .unwrap_or("发起在线支付失败");
        return Err(msg.to_string());
    }

    let base_pay_url = body
        .get("url")
        .or_else(|| body.pointer("/data/pay_link"))
        .or_else(|| body.pointer("/data/pay_url"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
        .ok_or_else(|| "中转站未返回有效的支付网关地址".to_string())?;

    let mut checkout = url::Url::parse(base_pay_url)
        .map_err(|e| format!("支付网关地址格式异常: {e}"))?;
    let mut money: Option<String> = None;

    if let Some(params) = body.get("data").and_then(Value::as_object) {
        money = params
            .get("money")
            .and_then(Value::as_str)
            .map(str::to_string);
        let mut pairs = checkout.query_pairs_mut();
        for (k, v) in params {
            if let Some(val_str) = v.as_str() {
                pairs.append_pair(k, val_str);
            } else if let Some(n) = v.as_i64() {
                pairs.append_pair(k, &n.to_string());
            } else if let Some(f) = v.as_f64() {
                pairs.append_pair(k, &f.to_string());
            }
        }
    }

    let checkout_url = checkout.to_string();
    open::that(&checkout_url).map_err(|e| format!("拉起支付页面失败: {e}"))?;

    Ok(RelayPayStartResult {
        mode: "redirect".to_string(),
        checkout_url: Some(checkout_url),
        qr_code_url: None,
        trade_no: None,
        payment_method: method.to_string(),
        amount: request.amount,
        money,
    })
}

#[tauri::command]
pub async fn relay_redeem_code(key: String) -> Result<RelayRedeemResult, String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("请输入兑换码 / 激活码".to_string());
    }
    let mut session = load_stored_session().ok_or_else(|| "请先登录中转站账号".to_string())?;
    let (_, body) = send_authed_json(
        &mut session,
        reqwest::Method::POST,
        "/api/user/topup",
        Some(json!({ "key": key })),
    )
    .await
    .map_err(|e| format!("兑换请求失败: {e}"))?;

    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(extract_api_error(&body, "兑换失败，请检查激活码是否有效或已被使用"));
    }

    let added_quota = body.get("data").and_then(Value::as_i64).unwrap_or(0);
    let (_, added_formatted) = format_quota_amount(
        added_quota,
        session.quota_per_unit,
        &session.quota_display_type,
    );

    if let Ok(fresh_user) = fetch_self_with_session(&mut session).await {
        session.user = fresh_user;
        session.updated_at = chrono::Utc::now().to_rfc3339();
        let _ = save_stored_session(&session);
    } else if added_quota > 0 {
        session.user.quota += added_quota;
        let (usd, formatted) = format_quota_amount(
            session.user.quota,
            session.quota_per_unit,
            &session.quota_display_type,
        );
        session.user.balance_usd = usd;
        session.user.balance_formatted = formatted;
        let _ = save_stored_session(&session);
    }

    Ok(RelayRedeemResult {
        added_quota,
        added_formatted,
        session: snapshot_from_stored(session),
    })
}

#[tauri::command]
pub async fn relay_check_routes(base_url: Option<String>) -> Result<Vec<RelayRouteLatency>, String> {
    let base = normalize_base_url(base_url.as_deref());
    let routes = match fetch_site_status(Some(&base)).await {
        Ok(site) => site.routes,
        Err(_) => vec![RelayRouteInfo {
            id: 1,
            route: "默认主线".to_string(),
            description: "中转主站".to_string(),
            url: base,
            color: "blue".to_string(),
        }],
    };

    let client = http_client().map_err(|e| e.to_string())?;
    let mut results = Vec::with_capacity(routes.len());
    for route in routes {
        let probe_url = format!("{}/api/status", route.url.trim_end_matches('/'));
        let started = Instant::now();
        match client.get(&probe_url).timeout(Duration::from_secs(6)).send().await {
            Ok(resp) if resp.status().is_success() => {
                results.push(RelayRouteLatency {
                    route: route.route,
                    description: route.description,
                    url: route.url,
                    ok: true,
                    latency_ms: Some(started.elapsed().as_millis() as u64),
                    error: None,
                });
            }
            Ok(resp) => {
                results.push(RelayRouteLatency {
                    route: route.route,
                    description: route.description,
                    url: route.url,
                    ok: false,
                    latency_ms: None,
                    error: Some(format!("HTTP {}", resp.status().as_u16())),
                });
            }
            Err(err) => {
                results.push(RelayRouteLatency {
                    route: route.route,
                    description: route.description,
                    url: route.url,
                    ok: false,
                    latency_ms: None,
                    error: Some(err.to_string()),
                });
            }
        }
    }
    results.sort_by_key(|item| item.latency_ms.unwrap_or(u64::MAX));
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_formatting_converts_using_unit() {
        let (usd, label) = format_quota_amount(2_500_000, 500_000.0, "USD");
        assert!((usd - 5.0).abs() < 1e-6);
        assert_eq!(label, "$5.00");

        let (cny, cny_label) = format_quota_amount(1_000_000, 500_000.0, "CNY");
        assert!((cny - 2.0).abs() < 1e-6);
        assert_eq!(cny_label, "¥2.00");
    }

    #[test]
    fn parse_tokens_supports_paginated_and_array_shapes() {
        let paginated = json!({
            "items": [
                { "id": 1, "name": "Codex", "key": "abcdef1234567890abcdef", "status": 1, "unlimited_quota": true }
            ]
        });
        let list = parse_token_list(&paginated);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].key, "sk-abcdef1234567890abcdef");

        let array = json!([
            { "id": 2, "name": "Legacy", "key": "sk-1234567890abcdef1234", "status": 1, "unlimited_quota": false, "remain_quota": 500000 }
        ]);
        let list2 = parse_token_list(&array);
        assert_eq!(list2.len(), 1);
        assert_eq!(list2[0].key, "sk-1234567890abcdef1234");
    }

    #[test]
    fn extract_cookies_merges_multiple_headers() {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.append(
            SET_COOKIE,
            "session=abc123; Path=/; HttpOnly".parse().unwrap(),
        );
        headers.append(
            SET_COOKIE,
            "csrf=xyz; Path=/".parse().unwrap(),
        );
        let merged = extract_cookies(&headers).unwrap();
        assert_eq!(merged, "csrf=xyz; session=abc123");
    }

    #[test]
    fn extract_user_object_handles_flat_nested_and_2fa() {
        let flat = json!({ "id": 7, "username": "alice" });
        assert_eq!(extract_user_object(&flat).unwrap()["id"], 7);
        assert!(!is_2fa_required(&flat));

        let nested = json!({ "token": "abc", "user": { "id": 8, "username": "bob" } });
        assert_eq!(extract_user_object(&nested).unwrap()["id"], 8);
        assert!(!is_2fa_required(&nested));

        let two_fa = json!({ "require_2fa": true, "flow_token": "ft_123" });
        assert!(extract_user_object(&two_fa).is_none());
        assert!(is_2fa_required(&two_fa));
    }

    #[test]
    fn current_relay_base_url_detects_legacy_endpoint() {
        assert!(is_current_relay_base_url("https://ai.doysin.com"));
        assert!(is_current_relay_base_url("https://ai.doysin.com/"));
        assert!(!is_current_relay_base_url("https://ai.939593.xyz"));
        assert!(!is_current_relay_base_url("https://cdn-ai.939593.xyz"));
    }

    #[test]
    fn parse_tokens_normalizes_empty_group_to_default() {
        let data = json!({
            "items": [
                { "id": 10, "name": "BlankGroup", "key": "abcdef1234567890abcdef", "group": "", "status": 1, "unlimited_quota": true }
            ]
        });
        let list = parse_token_list(&data);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].group, "default");
    }
}
