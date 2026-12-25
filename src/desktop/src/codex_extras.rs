//! High-value Codey-inspired Codex utilities:
//! 1. Storage scanner, safe cache/log/crash cleaner & SQLite VACUUM compaction
//! 2. Relay model list sync & Codex default model / reasoning effort / verbosity switcher
//! 3. Config Doctor (diagnose & 1-click auto-fix common Codex config / auth / compression / SQLite issues)
//! 4. MCP & Skills visual manager (read/toggle/upsert/delete `[mcp_servers.*]` and manage local Skills)

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::codex_tools;

// ---------------------------------------------------------------------------
// 1. Storage Scanner & Safe Cleaner + SQLite VACUUM
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageCategoryInfo {
    pub id: String,
    pub label: String,
    pub description: String,
    pub bytes: u64,
    pub file_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexStorageScan {
    pub total_codex_bytes: u64,
    pub cleanable_bytes: u64,
    pub sqlite_total_bytes: u64,
    pub categories: Vec<StorageCategoryInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanStorageRequest {
    pub clean_temp: bool,
    pub clean_logs: bool,
    pub clean_old_backups: bool,
    pub vacuum_sqlite: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanStorageResult {
    pub files_removed: usize,
    pub bytes_freed: u64,
    pub sqlite_saved_bytes: u64,
    pub steps: Vec<String>,
}

fn dir_size_and_count(dir: &Path) -> (u64, usize) {
    if !dir.exists() {
        return (0, 0);
    }
    if dir.is_file() {
        return (dir.metadata().map(|m| m.len()).unwrap_or(0), 1);
    }
    let mut bytes = 0u64;
    let mut count = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(cur) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&cur) else {
            continue;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                stack.push(p);
            } else if p.is_file() {
                bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                count += 1;
            }
        }
    }
    (bytes, count)
}

fn collect_temp_targets(codex_dir: &Path) -> Vec<PathBuf> {
    let mut targets = Vec::new();
    if let Ok(entries) = std::fs::read_dir(codex_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let p = entry.path();
            if p.is_file() && name.starts_with("..codex-global-state.json.tmp-") {
                targets.push(p);
            }
        }
    }
    let tmp_dir = codex_dir.join("tmp");
    if tmp_dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&tmp_dir) {
            for entry in entries.flatten() {
                targets.push(entry.path());
            }
        }
    }
    targets
}

fn collect_log_and_crash_targets(codex_dir: &Path) -> Vec<PathBuf> {
    let mut targets = Vec::new();
    let log_dir = codex_dir.join("log");
    if log_dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&log_dir) {
            for entry in entries.flatten() {
                if entry.path().is_file() {
                    targets.push(entry.path());
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        for app in ["Codex", "ChatGPT"] {
            let pending = home
                .join("Library")
                .join("Application Support")
                .join(app)
                .join("Crashpad")
                .join("pending");
            if let Ok(entries) = std::fs::read_dir(&pending) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("dmp") {
                        targets.push(p);
                    }
                }
            }
        }
    }
    targets
}

fn collect_old_backup_targets(codex_dir: &Path) -> Vec<PathBuf> {
    let backups_dir = codex_dir.join("backups");
    if !backups_dir.is_dir() {
        return Vec::new();
    }
    let mut entries_with_mtime: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&backups_dir) {
        for entry in entries.flatten() {
            let mtime = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            entries_with_mtime.push((mtime, entry.path()));
        }
    }
    // Keep the 2 newest backups as a safety net; older ones are cleanable.
    entries_with_mtime.sort_by(|a, b| b.0.cmp(&a.0));
    entries_with_mtime
        .into_iter()
        .skip(2)
        .map(|(_, p)| p)
        .collect()
}

fn sqlite_db_files(codex_dir: &Path) -> Vec<PathBuf> {
    let names = [
        "state_5.sqlite",
        "logs_2.sqlite",
        "memories_1.sqlite",
        "memories_v2_1.sqlite",
        "thread_history_1.sqlite",
    ];
    names
        .iter()
        .map(|n| codex_dir.join(n))
        .filter(|p| p.is_file())
        .collect()
}

fn sum_paths(paths: &[PathBuf]) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut count = 0usize;
    for p in paths {
        let (b, c) = dir_size_and_count(p);
        bytes += b;
        count += c;
    }
    (bytes, count)
}

#[tauri::command]
pub async fn codex_scan_storage() -> Result<CodexStorageScan, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    let (total_codex_bytes, _) = dir_size_and_count(&codex_dir);

    let temp_targets = collect_temp_targets(&codex_dir);
    let (temp_bytes, temp_count) = sum_paths(&temp_targets);

    let log_targets = collect_log_and_crash_targets(&codex_dir);
    let (log_bytes, log_count) = sum_paths(&log_targets);

    let backup_targets = collect_old_backup_targets(&codex_dir);
    let (backup_bytes, backup_count) = sum_paths(&backup_targets);

    let dbs = sqlite_db_files(&codex_dir);
    let mut sqlite_total_bytes = 0u64;
    for db in &dbs {
        sqlite_total_bytes += db.metadata().map(|m| m.len()).unwrap_or(0);
        for suffix in ["-wal", "-shm"] {
            let sidecar = PathBuf::from(format!("{}{suffix}", db.display()));
            sqlite_total_bytes += sidecar.metadata().map(|m| m.len()).unwrap_or(0);
        }
    }

    let categories = vec![
        StorageCategoryInfo {
            id: "temp".to_string(),
            label: "临时缓存与残留文件".to_string(),
            description: "清理 ~/.codex/tmp 与中断产生的全局状态临时文件".to_string(),
            bytes: temp_bytes,
            file_count: temp_count,
        },
        StorageCategoryInfo {
            id: "logs".to_string(),
            label: "运行日志与崩溃报告".to_string(),
            description: "清理过期日志与 Crashpad 崩溃转储文件".to_string(),
            bytes: log_bytes,
            file_count: log_count,
        },
        StorageCategoryInfo {
            id: "backups".to_string(),
            label: "历史旧备份（保留最新 2 份）".to_string(),
            description: "清理早期配置与会话备份，始终保留最近 2 份安全备份".to_string(),
            bytes: backup_bytes,
            file_count: backup_count,
        },
        StorageCategoryInfo {
            id: "sqlite".to_string(),
            label: "SQLite 数据库空间压缩（VACUUM）".to_string(),
            description: "回收 state / 记忆 / 历史库空闲页，无损保留全部聊天记录".to_string(),
            bytes: sqlite_total_bytes,
            file_count: dbs.len(),
        },
    ];

    Ok(CodexStorageScan {
        total_codex_bytes,
        cleanable_bytes: temp_bytes + log_bytes + backup_bytes,
        sqlite_total_bytes,
        categories,
    })
}

fn remove_path_counting(path: &Path) -> (usize, u64) {
    let (bytes, count) = dir_size_and_count(path);
    let ok = if path.is_dir() {
        std::fs::remove_dir_all(path).is_ok()
    } else {
        std::fs::remove_file(path).is_ok()
    };
    if ok {
        (count.max(1), bytes)
    } else {
        (0, 0)
    }
}

#[tauri::command]
pub async fn codex_clean_storage(
    request: CleanStorageRequest,
) -> Result<CleanStorageResult, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    let mut files_removed = 0usize;
    let mut bytes_freed = 0u64;
    let mut sqlite_saved_bytes = 0u64;
    let mut steps = Vec::new();

    if request.clean_temp {
        let mut f = 0usize;
        let mut b = 0u64;
        for p in collect_temp_targets(&codex_dir) {
            let (rf, rb) = remove_path_counting(&p);
            f += rf;
            b += rb;
        }
        files_removed += f;
        bytes_freed += b;
        steps.push(format!("已清理临时缓存：{f} 个文件"));
    }

    if request.clean_logs {
        let mut f = 0usize;
        let mut b = 0u64;
        for p in collect_log_and_crash_targets(&codex_dir) {
            let (rf, rb) = remove_path_counting(&p);
            f += rf;
            b += rb;
        }
        files_removed += f;
        bytes_freed += b;
        steps.push(format!("已清理日志与崩溃报告：{f} 个文件"));
    }

    if request.clean_old_backups {
        let mut f = 0usize;
        let mut b = 0u64;
        for p in collect_old_backup_targets(&codex_dir) {
            let (rf, rb) = remove_path_counting(&p);
            f += rf;
            b += rb;
        }
        files_removed += f;
        bytes_freed += b;
        steps.push(format!("已清理旧备份（已保留最近 2 份）：{f} 个文件"));
    }

    if request.vacuum_sqlite {
        let _ = codex_tools::codex_stop_desktop().await;
        let mut compacted = 0usize;
        for db in sqlite_db_files(&codex_dir) {
            let before = db_with_wal_size(&db);
            if let Ok(conn) = Connection::open(&db) {
                let _ = conn.busy_timeout(Duration::from_secs(5));
                if conn
                    .execute_batch("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;")
                    .is_ok()
                {
                    compacted += 1;
                    let after = db_with_wal_size(&db);
                    sqlite_saved_bytes += before.saturating_sub(after);
                }
            }
        }
        bytes_freed += sqlite_saved_bytes;
        steps.push(format!("已完成 {compacted} 个 SQLite 数据库空闲页压缩"));
    }

    Ok(CleanStorageResult {
        files_removed,
        bytes_freed,
        sqlite_saved_bytes,
        steps,
    })
}

fn db_with_wal_size(db: &Path) -> u64 {
    let mut total = db.metadata().map(|m| m.len()).unwrap_or(0);
    for suffix in ["-wal", "-shm"] {
        let sidecar = PathBuf::from(format!("{}{suffix}", db.display()));
        total += sidecar.metadata().map(|m| m.len()).unwrap_or(0);
    }
    total
}

// ---------------------------------------------------------------------------
// 2. Relay Model Sync & Default Model / Reasoning Effort Switcher
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayModelItem {
    pub id: String,
    pub owned_by: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModelPreferences {
    pub active_provider: String,
    pub active_base_url: Option<String>,
    pub current_model: Option<String>,
    pub current_reasoning_effort: Option<String>,
    pub current_verbosity: Option<String>,
    pub models: Vec<RelayModelItem>,
    pub fetch_error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveModelPreferencesRequest {
    pub model: String,
    pub reasoning_effort: Option<String>,
    pub verbosity: Option<String>,
}

pub(crate) fn extract_active_provider_credentials() -> Result<(
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
)> {
    let config_path = codex_tools::codex_home_dir()?.join("config.toml");
    let raw = std::fs::read_to_string(&config_path).unwrap_or_default();
    if raw.trim().is_empty() {
        return Ok(("WBZ".to_string(), None, None, None, None, None));
    }
    let doc = raw
        .parse::<toml_edit::DocumentMut>()
        .context("解析 ~/.codex/config.toml 失败")?;

    let active_provider = doc
        .get("model_provider")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .or_else(|| {
            doc.get("model_providers")
                .and_then(|v| v.as_table())
                .and_then(|t| {
                    if t.contains_key("WBZ") {
                        Some("WBZ".to_string())
                    } else {
                        t.iter().next().map(|(k, _)| k.to_string())
                    }
                })
        })
        .unwrap_or_else(|| "openai".to_string());

    let current_model = doc
        .get("model")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let current_reasoning = doc
        .get("model_reasoning_effort")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let current_verbosity = doc
        .get("model_verbosity")
        .and_then(|v| v.as_str())
        .map(str::to_string);

    let mut base_url = None;
    let mut api_key = None;

    if let Some(table) = doc
        .get("model_providers")
        .and_then(|v| v.as_table())
        .and_then(|p| p.get(&active_provider))
        .and_then(|v| v.as_table())
    {
        base_url = table
            .get("base_url")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        api_key = table
            .get("http_headers")
            .and_then(|v| v.as_table())
            .and_then(|h| h.get("Authorization"))
            .and_then(|v| v.as_str())
            .map(|s| s.trim().trim_start_matches("Bearer ").trim().to_string())
            .or_else(|| {
                table
                    .get("experimental_bearer_token")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
            })
            .filter(|s| !s.is_empty());
    }

    Ok((
        active_provider,
        base_url,
        api_key,
        current_model,
        current_reasoning,
        current_verbosity,
    ))
}

#[tauri::command]
pub async fn codex_fetch_relay_models() -> Result<CodexModelPreferences, String> {
    let (
        active_provider,
        active_base_url,
        api_key,
        current_model,
        current_reasoning_effort,
        current_verbosity,
    ) = extract_active_provider_credentials().map_err(|e| e.to_string())?;

    let mut models = Vec::new();
    let mut fetch_error = None;

    if let (Some(base), Some(key)) = (&active_base_url, &api_key) {
        let models_url = format!("{}/models", base.trim_end_matches('/'));
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .connect_timeout(Duration::from_secs(8))
            .build()
            .map_err(|e| e.to_string())?;
        match client.get(&models_url).bearer_auth(key).send().await {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(body) = resp.json::<Value>().await {
                    if let Some(arr) = body.get("data").and_then(Value::as_array) {
                        for item in arr {
                            if let Some(id) = item.get("id").and_then(Value::as_str) {
                                models.push(RelayModelItem {
                                    id: id.to_string(),
                                    owned_by: item
                                        .get("owned_by")
                                        .and_then(Value::as_str)
                                        .unwrap_or("")
                                        .to_string(),
                                });
                            }
                        }
                        models.sort_by(|a, b| a.id.cmp(&b.id));
                    }
                }
            }
            Ok(resp) => {
                fetch_error = Some(format!(
                    "拉取模型列表返回 HTTP {}（可先检查令牌是否有效）",
                    resp.status().as_u16()
                ));
            }
            Err(err) => {
                fetch_error = Some(format!("拉取模型列表失败: {err}"));
            }
        }
    } else {
        fetch_error = Some("当前端点尚未配置 API Key，请先在「同步中转配置」中写入令牌".to_string());
    }

    Ok(CodexModelPreferences {
        active_provider,
        active_base_url,
        current_model,
        current_reasoning_effort,
        current_verbosity,
        models,
        fetch_error,
    })
}

#[tauri::command]
pub async fn codex_save_model_preferences(
    request: SaveModelPreferencesRequest,
) -> Result<String, String> {
    let model = request.model.trim();
    if model.is_empty() {
        return Err("请选择或输入有效的默认模型名称".to_string());
    }
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&codex_dir).map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");

    // Timestamped backup before writing
    if config_path.is_file() {
        let backup_dir = codex_dir.join("backups");
        let _ = std::fs::create_dir_all(&backup_dir);
        let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
        let _ = std::fs::copy(
            &config_path,
            backup_dir.join(format!("config.toml.model.{stamp}.bak")),
        );
    }

    let existing = std::fs::read_to_string(&config_path).unwrap_or_default();
    let mut doc = if existing.trim().is_empty() {
        toml_edit::DocumentMut::new()
    } else {
        existing
            .parse::<toml_edit::DocumentMut>()
            .map_err(|e| format!("解析 config.toml 失败: {e}"))?
    };

    doc["model"] = toml_edit::value(model);
    if let Some(effort) = request
        .reasoning_effort
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        doc["model_reasoning_effort"] = toml_edit::value(effort);
    }
    if let Some(verb) = request
        .verbosity
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        doc["model_verbosity"] = toml_edit::value(verb);
    }

    std::fs::write(&config_path, doc.to_string()).map_err(|e| format!("保存 config.toml 失败: {e}"))?;
    Ok(format!("已切换 Codex 默认模型为 {model}"))
}

// ---------------------------------------------------------------------------
// 3. Config Doctor (Diagnose & 1-Click Auto-Fix)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DoctorCheckItem {
    pub id: String,
    pub title: String,
    pub status: String, // "ok" | "warning" | "error"
    pub summary: String,
    pub detail: String,
    pub fixable: bool,
    pub fix_label: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigDoctorReport {
    pub active_provider: String,
    pub config_path: String,
    pub ok_count: usize,
    pub warning_count: usize,
    pub error_count: usize,
    pub fixable_count: usize,
    pub checks: Vec<DoctorCheckItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixConfigIssuesRequest {
    pub issue_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFixResult {
    pub fixed_ids: Vec<String>,
    pub steps: Vec<String>,
    pub backup_path: Option<String>,
    pub report: ConfigDoctorReport,
}

fn resolve_active_provider_from_doc(doc: &toml_edit::DocumentMut) -> String {
    doc.get("model_provider")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            doc.get("model_providers")
                .and_then(|v| v.as_table())
                .and_then(|t| {
                    if t.contains_key("WBZ") {
                        Some("WBZ".to_string())
                    } else {
                        t.iter().next().map(|(k, _)| k.to_string())
                    }
                })
        })
        .unwrap_or_else(|| "WBZ".to_string())
}

fn inspect_config_toml_checks(raw: Option<&str>) -> (String, Vec<DoctorCheckItem>) {
    let mut checks = Vec::new();
    let Some(content) = raw else {
        checks.push(DoctorCheckItem {
            id: "config_syntax".to_string(),
            title: "配置文件完整性 (config.toml)".to_string(),
            status: "warning".to_string(),
            summary: "尚未检测到 ~/.codex/config.toml".to_string(),
            detail: "可通过「配置 Codex 中转端点」自动生成，或点击一键修复创建标准骨架。".to_string(),
            fixable: true,
            fix_label: Some("初始化配置".to_string()),
        });
        return ("WBZ".to_string(), checks);
    };

    let doc = match content.parse::<toml_edit::DocumentMut>() {
        Ok(d) => {
            checks.push(DoctorCheckItem {
                id: "config_syntax".to_string(),
                title: "配置文件语法 (config.toml)".to_string(),
                status: "ok".to_string(),
                summary: "TOML 语法解析正常".to_string(),
                detail: "所有配置段均可被 Codex 正常读取。".to_string(),
                fixable: false,
                fix_label: None,
            });
            d
        }
        Err(err) => {
            checks.push(DoctorCheckItem {
                id: "config_syntax".to_string(),
                title: "配置文件语法 (config.toml)".to_string(),
                status: "error".to_string(),
                summary: "config.toml 存在语法错误，Codex 可能无法启动".to_string(),
                detail: format!("解析报错：{err}。修复前会自动完整备份原文件。"),
                fixable: true,
                fix_label: Some("备份并重建".to_string()),
            });
            return ("WBZ".to_string(), checks);
        }
    };

    let active_provider = resolve_active_provider_from_doc(&doc);
    let provider_table = doc
        .get("model_providers")
        .and_then(|v| v.as_table())
        .and_then(|p| p.get(&active_provider))
        .and_then(|v| v.as_table());

    // Check 2: Endpoint completeness
    if let Some(table) = provider_table {
        let base_url = table.get("base_url").and_then(|v| v.as_str()).unwrap_or("");
        let wire_api = table.get("wire_api").and_then(|v| v.as_str()).unwrap_or("");
        let has_key = table
            .get("http_headers")
            .and_then(|v| v.as_table())
            .and_then(|h| h.get("Authorization"))
            .and_then(|v| v.as_str())
            .map(|s| s.contains("sk-"))
            .unwrap_or(false)
            || table
                .get("experimental_bearer_token")
                .and_then(|v| v.as_str())
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);

        let mut problems = Vec::new();
        let mut auto_fixable = false;
        if base_url.is_empty() {
            problems.push("缺少 base_url");
        } else if !base_url.trim_end_matches('/').ends_with("/v1") {
            problems.push("base_url 未以 /v1 结尾");
            auto_fixable = true;
        }
        if wire_api != "responses" {
            problems.push("wire_api 未设为 \"responses\"");
            auto_fixable = true;
        }
        if !has_key {
            problems.push("未检测到有效 API Key");
        }

        if problems.is_empty() {
            checks.push(DoctorCheckItem {
                id: "provider_endpoint".to_string(),
                title: format!("中转端点与协议 ({active_provider})"),
                status: "ok".to_string(),
                summary: format!("端点配置完整：{base_url}"),
                detail: "wire_api = \"responses\" 与授权密钥均已就绪。".to_string(),
                fixable: false,
                fix_label: None,
            });
        } else {
            checks.push(DoctorCheckItem {
                id: "provider_endpoint".to_string(),
                title: format!("中转端点与协议 ({active_provider})"),
                status: if !has_key || base_url.is_empty() {
                    "error".to_string()
                } else {
                    "warning".to_string()
                },
                summary: problems.join("；"),
                detail: if auto_fixable {
                    "可一键补全 wire_api = \"responses\" 与 /v1 路径后缀。".to_string()
                } else {
                    "请点击工具箱「同步中转配置」一键写入令牌与加速线路。".to_string()
                },
                fixable: auto_fixable,
                fix_label: if auto_fixable {
                    Some("修正端点协议".to_string())
                } else {
                    None
                },
            });
        }

        // Check 3: requires_openai_auth + custom Authorization 401 conflict
        let requires_openai_auth = table
            .get("requires_openai_auth")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let has_custom_header = table
            .get("http_headers")
            .and_then(|v| v.as_table())
            .and_then(|h| h.get("Authorization"))
            .is_some();

        if requires_openai_auth && has_custom_header {
            checks.push(DoctorCheckItem {
                id: "auth_conflict".to_string(),
                title: "认证头 401 冲突检测".to_string(),
                status: "error".to_string(),
                summary: "requires_openai_auth = true 与自定义 Authorization 头冲突".to_string(),
                detail: "同时开启会导致 Codex 用 ChatGPT 登录态覆盖中转 Key，引发 401 Unauthorized 报错。".to_string(),
                fixable: true,
                fix_label: Some("消除 401 冲突".to_string()),
            });
        } else {
            checks.push(DoctorCheckItem {
                id: "auth_conflict".to_string(),
                title: "认证头 401 冲突检测".to_string(),
                status: "ok".to_string(),
                summary: "未发现鉴权冲突".to_string(),
                detail: "中转站自定义 Authorization 鉴权头不会被登录态覆盖。".to_string(),
                fixable: false,
                fix_label: None,
            });
        }

        // Check 4: Remote compaction & request compression
        let remote_compaction_on = table
            .get("capabilities")
            .and_then(|v| v.as_table())
            .and_then(|c| c.get("remote_compaction"))
            .and_then(|v| v.as_str())
            .map(|s| s.eq_ignore_ascii_case("v2"))
            .unwrap_or(false);
        let request_compression_on = doc
            .get("features")
            .and_then(|v| v.as_table())
            .and_then(|f| f.get("enable_request_compression"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        if remote_compaction_on && request_compression_on {
            checks.push(DoctorCheckItem {
                id: "remote_compaction".to_string(),
                title: "远程压缩与流压缩优化".to_string(),
                status: "ok".to_string(),
                summary: "远程压缩 (v2) 与请求流压缩均已开启".to_string(),
                detail: "长对话将优先使用远端 Compact 压缩上下文，显著降低 Token 消耗与传输延迟。".to_string(),
                fixable: false,
                fix_label: None,
            });
        } else {
            let mut missing = Vec::new();
            if !remote_compaction_on {
                missing.push("远程上下文压缩 (remote_compaction = \"v2\") 未开启");
            }
            if !request_compression_on {
                missing.push("请求体流压缩 (enable_request_compression) 未开启");
            }
            checks.push(DoctorCheckItem {
                id: "remote_compaction".to_string(),
                title: "远程压缩与流压缩优化".to_string(),
                status: "warning".to_string(),
                summary: missing.join("；"),
                detail: "建议开启以节省长对话上下文费用，并避免大请求超时断联。".to_string(),
                fixable: true,
                fix_label: Some("一键开启远程压缩".to_string()),
            });
        }
    } else {
        checks.push(DoctorCheckItem {
            id: "provider_endpoint".to_string(),
            title: format!("中转端点与协议 ({active_provider})"),
            status: "warning".to_string(),
            summary: format!("未找到 [model_providers.{active_provider}] 配置段"),
            detail: "请前往工具箱「同步中转配置」一键写入中转站线路与密钥。".to_string(),
            fixable: false,
            fix_label: None,
        });
    }

    (active_provider, checks)
}

fn check_sqlite_health() -> DoctorCheckItem {
    let db_paths = codex_tools::candidate_state_db_paths();
    if db_paths.is_empty() {
        return DoctorCheckItem {
            id: "sqlite_health".to_string(),
            title: "本地会话数据库 (state_5.sqlite)".to_string(),
            status: "ok".to_string(),
            summary: "尚未生成会话索引库（首次运行 Codex 后自动创建）".to_string(),
            detail: "无需额外维护。".to_string(),
            fixable: false,
            fix_label: None,
        };
    }

    let mut bad_dbs = Vec::new();
    for db in &db_paths {
        let check_res = Connection::open_with_flags(
            db,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .and_then(|conn| {
            let _ = conn.busy_timeout(Duration::from_millis(1200));
            conn.query_row("PRAGMA quick_check(1)", [], |r| r.get::<_, String>(0))
        });

        match check_res {
            Ok(val) if val.eq_ignore_ascii_case("ok") => {}
            Ok(other) => bad_dbs.push(format!("{} ({other})", db.display())),
            Err(err) => bad_dbs.push(format!("{} ({err})", db.display())),
        }
    }

    if bad_dbs.is_empty() {
        DoctorCheckItem {
            id: "sqlite_health".to_string(),
            title: "本地会话数据库 (state_5.sqlite)".to_string(),
            status: "ok".to_string(),
            summary: format!("已校验 {} 个数据库文件，结构健康", db_paths.len()),
            detail: "PRAGMA quick_check 通过，无损坏页或锁死问题。".to_string(),
            fixable: false,
            fix_label: None,
        }
    } else {
        DoctorCheckItem {
            id: "sqlite_health".to_string(),
            title: "本地会话数据库 (state_5.sqlite)".to_string(),
            status: "error".to_string(),
            summary: format!("检测到 {} 个数据库索引异常", bad_dbs.len()),
            detail: format!("异常项：{}。一键修复会先备份后重置索引，Codex 重启后会自动从 JSONL 无损重建。", bad_dbs.join("; ")),
            fixable: true,
            fix_label: Some("备份并重置索引".to_string()),
        }
    }
}

fn build_doctor_report() -> Result<ConfigDoctorReport> {
    let codex_dir = codex_tools::codex_home_dir()?;
    let config_path = codex_dir.join("config.toml");
    let raw = if config_path.is_file() {
        Some(std::fs::read_to_string(&config_path).unwrap_or_default())
    } else {
        None
    };

    let (active_provider, mut checks) = inspect_config_toml_checks(raw.as_deref());
    checks.push(check_sqlite_health());

    let session_scan = codex_tools::scan_codex_sessions_sync(&active_provider);
    if session_scan.hidden_threads > 0 {
        checks.push(DoctorCheckItem {
            id: "hidden_sessions".to_string(),
            title: "跨端点隐藏历史会话".to_string(),
            status: "warning".to_string(),
            summary: format!(
                "发现 {} 条其他端点的历史会话未在当前端点 ({}) 显示",
                session_scan.hidden_threads, active_provider
            ),
            detail: "可一键将历史会话统一迁移到当前端点，无损找回全部聊天记录。".to_string(),
            fixable: true,
            fix_label: Some("一键统一找回".to_string()),
        });
    } else {
        checks.push(DoctorCheckItem {
            id: "hidden_sessions".to_string(),
            title: "跨端点隐藏历史会话".to_string(),
            status: "ok".to_string(),
            summary: format!("全部 {} 条历史会话均已对齐当前端点", session_scan.total_threads),
            detail: "未检测到被隐藏的旧端点对话记录。".to_string(),
            fixable: false,
            fix_label: None,
        });
    }

    let ok_count = checks.iter().filter(|c| c.status == "ok").count();
    let warning_count = checks.iter().filter(|c| c.status == "warning").count();
    let error_count = checks.iter().filter(|c| c.status == "error").count();
    let fixable_count = checks.iter().filter(|c| c.fixable).count();

    Ok(ConfigDoctorReport {
        active_provider,
        config_path: config_path.to_string_lossy().to_string(),
        ok_count,
        warning_count,
        error_count,
        fixable_count,
        checks,
    })
}

fn apply_toml_doctor_fixes(existing: &str, issue_ids: &[String]) -> Result<(String, Vec<String>, Vec<String>)> {
    let want = |id: &str| issue_ids.is_empty() || issue_ids.iter().any(|x| x == id);
    let mut fixed_ids = Vec::new();
    let mut steps = Vec::new();

    let mut doc = match existing.parse::<toml_edit::DocumentMut>() {
        Ok(d) => d,
        Err(_) if want("config_syntax") => {
            fixed_ids.push("config_syntax".to_string());
            steps.push("原 config.toml 存在语法错误，已备份并重建干净配置骨架".to_string());
            toml_edit::DocumentMut::new()
        }
        Err(err) => return Err(anyhow!("config.toml 语法无法解析: {err}")),
    };

    if existing.trim().is_empty() && want("config_syntax") {
        doc["model_provider"] = toml_edit::value("WBZ");
        fixed_ids.push("config_syntax".to_string());
        steps.push("已初始化 ~/.codex/config.toml 基础配置".to_string());
    }

    let active_provider = resolve_active_provider_from_doc(&doc);

    if want("provider_endpoint") {
        if let Some(table) = doc
            .get_mut("model_providers")
            .and_then(|v| v.as_table_mut())
            .and_then(|p| p.get_mut(&active_provider))
            .and_then(|v| v.as_table_mut())
        {
            let mut changed = false;
            if let Some(url) = table.get("base_url").and_then(|v| v.as_str()).map(str::to_string) {
                let trimmed = url.trim().trim_end_matches('/');
                if !trimmed.is_empty() && !trimmed.ends_with("/v1") {
                    table["base_url"] = toml_edit::value(format!("{trimmed}/v1"));
                    changed = true;
                }
            }
            if table.get("wire_api").and_then(|v| v.as_str()) != Some("responses") {
                table["wire_api"] = toml_edit::value("responses");
                changed = true;
            }
            if changed {
                fixed_ids.push("provider_endpoint".to_string());
                steps.push(format!("已修正端点 {active_provider} 的 wire_api 与 /v1 路径"));
            }
        }
    }

    if want("auth_conflict") {
        if let Some(table) = doc
            .get_mut("model_providers")
            .and_then(|v| v.as_table_mut())
            .and_then(|p| p.get_mut(&active_provider))
            .and_then(|v| v.as_table_mut())
        {
            if table.remove("requires_openai_auth").is_some() {
                fixed_ids.push("auth_conflict".to_string());
                steps.push(format!("已移除端点 {active_provider} 的 requires_openai_auth 冲突项"));
            }
        }
    }

    if want("remote_compaction") {
        let mut changed = false;
        if let Some(table) = doc
            .get_mut("model_providers")
            .and_then(|v| v.as_table_mut())
            .and_then(|p| p.get_mut(&active_provider))
            .and_then(|v| v.as_table_mut())
        {
            if !table.contains_key("capabilities") {
                table["capabilities"] = toml_edit::Item::Table(toml_edit::Table::new());
            }
            if let Some(cap) = table["capabilities"].as_table_mut() {
                if cap.get("remote_compaction").and_then(|v| v.as_str()) != Some("v2") {
                    cap["remote_compaction"] = toml_edit::value("v2");
                    changed = true;
                }
            }
        }
        if !doc.contains_key("features") {
            doc["features"] = toml_edit::Item::Table(toml_edit::Table::new());
        }
        if let Some(features) = doc["features"].as_table_mut() {
            if features.get("enable_request_compression").and_then(|v| v.as_bool()) != Some(true) {
                features["enable_request_compression"] = toml_edit::value(true);
                changed = true;
            }
        }
        if changed {
            fixed_ids.push("remote_compaction".to_string());
            steps.push("已开启远程上下文压缩 (remote_compaction = \"v2\") 与请求流压缩".to_string());
        }
    }

    Ok((doc.to_string(), fixed_ids, steps))
}

#[tauri::command]
pub async fn codex_run_config_doctor() -> Result<ConfigDoctorReport, String> {
    build_doctor_report().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn codex_fix_config_issues(
    request: FixConfigIssuesRequest,
) -> Result<ConfigFixResult, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&codex_dir).map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");

    let want = |id: &str| {
        request.issue_ids.is_empty() || request.issue_ids.iter().any(|x| x == id)
    };

    let mut fixed_ids = Vec::new();
    let mut steps = Vec::new();
    let mut backup_path = None;

    // 1. Apply TOML-level fixes with automatic backup
    let existing = std::fs::read_to_string(&config_path).unwrap_or_default();
    let toml_ids: Vec<String> = request
        .issue_ids
        .iter()
        .filter(|id| {
            matches!(
                id.as_str(),
                "config_syntax" | "provider_endpoint" | "auth_conflict" | "remote_compaction"
            )
        })
        .cloned()
        .collect();
    let should_run_toml = request.issue_ids.is_empty() || !toml_ids.is_empty();

    if should_run_toml {
        let (updated, ids, toml_steps) =
            apply_toml_doctor_fixes(&existing, &toml_ids).map_err(|e| e.to_string())?;
        if !ids.is_empty() {
            backup_path = codex_tools::backup_file_with_timestamp(&config_path, "doctor-fix")
                .map_err(|e| e.to_string())?
                .map(|p| p.to_string_lossy().to_string());
            std::fs::write(&config_path, updated)
                .map_err(|e| format!("写入修复后的 config.toml 失败: {e}"))?;
            fixed_ids.extend(ids);
            steps.extend(toml_steps);
        }
    }

    // 2. SQLite corruption reset (backup first, only when actually unhealthy)
    if want("sqlite_health") {
        let health = check_sqlite_health();
        if health.fixable {
            let _ = codex_tools::codex_stop_desktop().await;
            let mut reset_count = 0usize;
            for db in codex_tools::candidate_state_db_paths() {
                let _ = codex_tools::backup_file_with_timestamp(&db, "sqlite-corrupt");
                if std::fs::remove_file(&db).is_ok() {
                    reset_count += 1;
                }
                for suffix in ["-wal", "-shm"] {
                    let sidecar = PathBuf::from(format!("{}{suffix}", db.display()));
                    if sidecar.is_file() {
                        let _ = codex_tools::backup_file_with_timestamp(&sidecar, "sqlite-corrupt");
                        let _ = std::fs::remove_file(&sidecar);
                    }
                }
            }
            if reset_count > 0 {
                fixed_ids.push("sqlite_health".to_string());
                steps.push(format!(
                    "已备份并重置 {reset_count} 个损坏的 SQLite 索引库（重启 Codex 后自动重建）"
                ));
            }
        }
    }

    // 3. Hidden sessions recovery
    if want("hidden_sessions") {
        let pre = build_doctor_report().map_err(|e| e.to_string())?;
        let has_hidden = pre
            .checks
            .iter()
            .any(|c| c.id == "hidden_sessions" && c.fixable);
        if has_hidden {
            let rec = codex_tools::codex_recover_sessions(codex_tools::RecoverSessionsRequest {
                target_provider: Some(pre.active_provider.clone()),
                sync_jsonl: Some(true),
                close_codex_first: Some(true),
            })
            .await?;
            fixed_ids.push("hidden_sessions".to_string());
            steps.push(format!(
                "已统一 {} 条隐藏会话至端点 {}（同步 {} 个 JSONL 文件）",
                rec.sqlite_rows_updated, rec.target_provider, rec.jsonl_files_updated
            ));
        }
    }

    let report = build_doctor_report().map_err(|e| e.to_string())?;
    Ok(ConfigFixResult {
        fixed_ids,
        steps,
        backup_path,
        report,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OneClickOptimizeResult {
    pub fixed_issues_count: usize,
    pub files_removed: usize,
    pub bytes_freed: u64,
    pub sqlite_saved_bytes: u64,
    pub backed_up_auth_json: bool,
    pub launch_optimized: bool,
    pub steps: Vec<String>,
}

/// All-in-one maintenance & optimization for regular users:
/// 1. Config doctor auto-fix (syntax, 401 conflict, remote compression, SQLite repair, hidden sessions)
/// 2. Back up & clean stale `auth.json` if custom relay provider is active
/// 3. Apply recommended quick-launch acceleration settings
/// 4. Clean stale temp/log/crash/backup files and VACUUM SQLite databases
#[tauri::command]
pub async fn codex_one_click_optimize() -> Result<OneClickOptimizeResult, String> {
    let mut steps: Vec<String> = Vec::new();

    // 1. Run config doctor auto-fix (includes hidden sessions & SQLite repair)
    let fix_res = codex_fix_config_issues(FixConfigIssuesRequest {
        issue_ids: Vec::new(),
    })
    .await?;
    let fixed_issues_count = fix_res.fixed_ids.len();
    if fix_res.steps.is_empty() {
        steps.push("配置与会话索引检查正常，无异常冲突".to_string());
    } else {
        steps.extend(fix_res.steps);
    }

    // 2. Clean conflicting auth.json if active provider is a custom relay with Bearer auth
    let mut backed_up_auth_json = false;
    if let Ok(codex_dir) = codex_tools::codex_home_dir() {
        let cfg_text = std::fs::read_to_string(codex_dir.join("config.toml")).unwrap_or_default();
        if cfg_text.contains("Authorization = \"Bearer ") {
            if let Ok(true) = codex_tools::backup_and_remove_conflicting_auth_json(&codex_dir) {
                backed_up_auth_json = true;
                steps.push("已备份并清理旧版登录认证文件（auth.json），避免鉴权冲突".to_string());
            }
        }
    }

    // 3. Apply recommended quick-launch optimization settings (preserving user's auto-launch & GPU choices)
    let mut ql = codex_tools::codex_get_quick_launch_settings();
    ql.lite_pet_mode = true;
    ql.disable_trace_disk_write = true;
    ql.clean_stale_temp_on_launch = true;
    ql.relaunch_if_running = true;
    let launch_optimized = codex_tools::codex_save_quick_launch_settings(ql).is_ok();
    if launch_optimized {
        steps.push("已开启启动提速策略（精简预加载、屏蔽冗余日志写盘、防旧锁冲突）".to_string());
    }

    // 4. Safe storage cleanup + SQLite VACUUM
    let clean_res = codex_clean_storage(CleanStorageRequest {
        clean_temp: true,
        clean_logs: true,
        clean_old_backups: true,
        vacuum_sqlite: true,
    })
    .await?;
    if clean_res.files_removed > 0 || clean_res.sqlite_saved_bytes > 0 {
        steps.extend(clean_res.steps);
    } else {
        steps.push("缓存与本地数据库已处于整洁状态，无需额外清理".to_string());
    }

    Ok(OneClickOptimizeResult {
        fixed_issues_count,
        files_removed: clean_res.files_removed,
        bytes_freed: clean_res.bytes_freed,
        sqlite_saved_bytes: clean_res.sqlite_saved_bytes,
        backed_up_auth_json,
        launch_optimized,
        steps,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartLaunchReport {
    pub elapsed_ms: u128,
    pub auto_configured: bool,
    pub auto_localized: bool,
    pub fixed_issues_count: usize,
    pub bytes_freed: u64,
    pub sqlite_saved_bytes: u64,
    pub steps: Vec<String>,
}

/// Ultimate 1-click "Launch Codex":
/// Automatically runs every missing setup/localization/optimization before launching Codex Desktop:
/// 1. Safely stops running instance first (prevents SQLite/asar/config lock conflicts)
/// 2. If no API key configured yet & user is logged in, runs 1-click setup (`default` + `gpt-6.3-astra`)
/// 3. If Chinese localization is not enabled yet, enables it automatically
/// 4. Runs full `codex_one_click_optimize` (config doctor auto-fix, auth.json cleanup, hidden sessions recovery, quick-launch acceleration, storage cleanup + SQLite VACUUM)
/// 5. Cleanly launches Codex Desktop with acceleration flags
#[tauri::command]
pub async fn codex_smart_launch_desktop() -> Result<SmartLaunchReport, String> {
    let started = std::time::Instant::now();
    if let Err(err) = crate::bundled_skills::ensure_bundled_skills_installed() {
        tracing::warn!("[skills] failed to ensure bundled skills on smart launch: {err}");
    }
    let overview = codex_tools::codex_get_overview().await?;
    if !overview.desktop_installed {
        return Err("未检测到本机 Codex Desktop，请先点击「一键安装 Codex」完成安装".to_string());
    }

    let mut steps: Vec<String> = Vec::new();
    let mut auto_configured = false;
    let mut auto_localized = false;

    // 1. Stop running instance first so config/auth/asar/SQLite optimizations apply cleanly
    if overview.desktop_running {
        let _ = codex_tools::codex_stop_desktop().await;
        steps.push("已安全关闭旧实例以便应用全部优化".to_string());
    }

    // 2. Always sync relay endpoint + default-group token/key + default model (`gpt-6.3-astra`) when logged in.
    // Reuses an existing active token in `default` or creates one automatically, overwriting stale/broken keys.
    match codex_tools::codex_one_click_setup(Some(codex_tools::OneClickSetupRequest {
        auto_restart_codex: Some(false),
        ..Default::default()
    }))
    .await
    {
        Ok(setup_res) => {
            auto_configured = true;
            steps.push(format!(
                "已同步中转站、令牌与默认模型（{} · {}）",
                setup_res.token_group, setup_res.model
            ));
        }
        Err(err) => {
            if let Err(hydrate_err) = crate::bundled_skills::hydrate_bundled_skills_from_codex_config()
            {
                tracing::warn!(
                    "[skills] fallback hydrate from config.toml failed: {hydrate_err}"
                );
            }
            steps.push(format!("跳过自动同步中转站令牌：{err}"));
        }
    }

    // 3. Auto-enable Chinese localization if not yet enabled
    if !overview.localization.enabled {
        match codex_tools::codex_set_localization(true).await {
            Ok(loc) if loc.enabled => {
                auto_localized = true;
                steps.push("已自动开启简体中文界面".to_string());
            }
            Ok(_) | Err(_) => {}
        }
    }

    // 4. Run all-in-one optimization (doctor fix + auth.json cleanup + hidden sessions + launch accel + storage/VACUUM)
    let opt = codex_one_click_optimize().await?;
    steps.extend(opt.steps);

    // 5. Launch Codex Desktop cleanly with optimized flags
    let launch_rep = codex_tools::codex_quick_launch_desktop(Some(false)).await?;
    steps.extend(launch_rep.steps);

    Ok(SmartLaunchReport {
        elapsed_ms: started.elapsed().as_millis(),
        auto_configured,
        auto_localized,
        fixed_issues_count: opt.fixed_issues_count + usize::from(opt.backed_up_auth_json),
        bytes_freed: opt.bytes_freed + launch_rep.cleaned_bytes,
        sqlite_saved_bytes: opt.sqlite_saved_bytes,
        steps,
    })
}

// ---------------------------------------------------------------------------
// 4. MCP & Skills Visual Manager
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerItem {
    pub name: String,
    pub transport: String, // "stdio" | "http"
    pub enabled: bool,
    pub command: Option<String>,
    pub args: Vec<String>,
    pub url: Option<String>,
    pub cwd: Option<String>,
    pub env_keys: Vec<String>,
    pub startup_timeout_sec: Option<i64>,
    pub tool_timeout_sec: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSkillItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source: String, // "codex" | "agents"
    pub dir_path: String,
    pub skill_md_path: String,
    pub enabled: bool,
    pub is_system: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpAndSkillsSnapshot {
    pub mcp_servers: Vec<McpServerItem>,
    pub skills: Vec<LocalSkillItem>,
    pub config_path: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertMcpServerRequest {
    pub name: String,
    pub transport: String, // "stdio" | "http"
    pub enabled: Option<bool>,
    pub command: Option<String>,
    pub args: Option<Vec<String>>,
    pub url: Option<String>,
    pub cwd: Option<String>,
    pub env: Option<HashMap<String, String>>,
    pub startup_timeout_sec: Option<i64>,
    pub tool_timeout_sec: Option<i64>,
}

fn parse_mcp_servers_from_doc(doc: &toml_edit::DocumentMut) -> Vec<McpServerItem> {
    let Some(table) = doc.get("mcp_servers").and_then(|v| v.as_table()) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for (name, item) in table.iter() {
        let Some(t) = item.as_table() else {
            continue;
        };
        let url = t
            .get("url")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let command = t
            .get("command")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let transport = if url.is_some() && command.is_none() {
            "http".to_string()
        } else {
            "stdio".to_string()
        };
        let enabled = t
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        let args = t
            .get("args")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let cwd = t.get("cwd").and_then(|v| v.as_str()).map(str::to_string);
        let mut env_keys: Vec<String> = t
            .get("env")
            .and_then(|v| v.as_table())
            .map(|env_t| env_t.iter().map(|(k, _)| k.to_string()).collect())
            .unwrap_or_default();
        env_keys.sort();
        let startup_timeout_sec = t.get("startup_timeout_sec").and_then(|v| v.as_integer());
        let tool_timeout_sec = t.get("tool_timeout_sec").and_then(|v| v.as_integer());

        items.push(McpServerItem {
            name: name.to_string(),
            transport,
            enabled,
            command,
            args,
            url,
            cwd,
            env_keys,
            startup_timeout_sec,
            tool_timeout_sec,
        });
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
    items
}

fn parse_disabled_skill_paths(doc: &toml_edit::DocumentMut) -> HashMap<String, bool> {
    let mut map = HashMap::new();
    let Some(arr) = doc
        .get("skills")
        .and_then(|v| v.as_table())
        .and_then(|t| t.get("config"))
        .and_then(|v| v.as_array_of_tables())
    else {
        return map;
    };
    for entry in arr.iter() {
        let enabled = entry
            .get("enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        if let Some(p) = entry.get("path").and_then(|v| v.as_str()) {
            map.insert(p.to_string(), enabled);
        }
        if let Some(n) = entry.get("name").and_then(|v| v.as_str()) {
            map.insert(format!("name:{n}"), enabled);
        }
    }
    map
}

fn parse_skill_frontmatter(raw: &str, fallback_name: &str) -> (String, String) {
    let mut name = fallback_name.to_string();
    let mut description = String::new();
    let trimmed = raw.trim_start();
    if let Some(rest) = trimmed.strip_prefix("---") {
        if let Some(end_idx) = rest.find("\n---") {
            let block = &rest[..end_idx];
            for line in block.lines() {
                let l = line.trim();
                if let Some(v) = l.strip_prefix("name:") {
                    let clean = v.trim().trim_matches('"').trim_matches('\'');
                    if !clean.is_empty() {
                        name = clean.to_string();
                    }
                } else if let Some(v) = l.strip_prefix("description:") {
                    let clean = v.trim().trim_matches('"').trim_matches('\'');
                    if !clean.is_empty() {
                        description = clean.to_string();
                    }
                }
            }
        }
    }
    if description.is_empty() {
        description = "本地自定义 Codex 技能包".to_string();
    }
    (name, description)
}

fn skill_root_dirs() -> Vec<(String, PathBuf)> {
    let mut roots = Vec::new();
    if let Ok(codex_dir) = codex_tools::codex_home_dir() {
        roots.push(("codex".to_string(), codex_dir.join("skills")));
    }
    if let Ok(home) = codex_tools::user_home_dir() {
        roots.push(("agents".to_string(), home.join(".agents").join("skills")));
    }
    roots
}

fn scan_local_skills(disabled_map: &HashMap<String, bool>) -> Vec<LocalSkillItem> {
    let mut skills = Vec::new();
    for (source, root) in skill_root_dirs() {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let dir_name = entry.file_name().to_string_lossy().to_string();
            let is_system = dir_name.starts_with('.');
            let skill_md = dir.join("SKILL.md");
            if !skill_md.is_file() {
                // Skip hidden container folders like .system unless they have SKILL.md directly
                continue;
            }
            let raw = std::fs::read_to_string(&skill_md).unwrap_or_default();
            let (name, description) = parse_skill_frontmatter(&raw, &dir_name);
            let skill_md_str = skill_md.to_string_lossy().to_string();
            let enabled = disabled_map
                .get(&skill_md_str)
                .copied()
                .or_else(|| disabled_map.get(&format!("name:{name}")).copied())
                .unwrap_or(true);

            skills.push(LocalSkillItem {
                id: format!("{source}:{dir_name}"),
                name,
                description,
                source: source.clone(),
                dir_path: dir.to_string_lossy().to_string(),
                skill_md_path: skill_md_str,
                enabled,
                is_system,
            });
        }
    }
    skills.sort_by(|a, b| {
        b.enabled
            .cmp(&a.enabled)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    skills
}

fn validate_skill_path_within_roots(target: &Path) -> Result<PathBuf> {
    let canonical = target
        .canonicalize()
        .with_context(|| format!("技能目录不存在: {}", target.display()))?;
    for (_, root) in skill_root_dirs() {
        if let Ok(canon_root) = root.canonicalize() {
            if canonical.starts_with(&canon_root) && canonical != canon_root {
                return Ok(canonical);
            }
        }
    }
    Err(anyhow!("安全拦截：目标路径不在允许的 Skills 目录内"))
}

fn upsert_mcp_server_in_toml(existing: &str, req: &UpsertMcpServerRequest) -> Result<String> {
    let name = req.name.trim();
    if name.is_empty()
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err(anyhow!(
            "MCP 服务名称仅支持英文字母、数字、连字符(-)、下划线(_)或点(.)"
        ));
    }

    let mut doc = if existing.trim().is_empty() {
        toml_edit::DocumentMut::new()
    } else {
        existing
            .parse::<toml_edit::DocumentMut>()
            .context("解析 ~/.codex/config.toml 失败")?
    };

    if !doc.contains_key("mcp_servers") {
        let mut tbl = toml_edit::Table::new();
        tbl.set_implicit(true);
        doc["mcp_servers"] = toml_edit::Item::Table(tbl);
    }

    let servers = doc["mcp_servers"]
        .as_table_mut()
        .ok_or_else(|| anyhow!("mcp_servers 不是有效的 TOML 表"))?;

    let mut entry = toml_edit::Table::new();
    let is_http = req.transport.eq_ignore_ascii_case("http");
    if is_http {
        let url = req
            .url
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
            .ok_or_else(|| anyhow!("HTTP MCP 服务必须填写有效的 http(s):// 地址"))?;
        entry["url"] = toml_edit::value(url);
    } else {
        let cmd = req
            .command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| anyhow!("Stdio MCP 服务必须填写启动命令 (command)"))?;
        entry["command"] = toml_edit::value(cmd);
        if let Some(args) = &req.args {
            if !args.is_empty() {
                let mut arr = toml_edit::Array::new();
                for arg in args {
                    arr.push(arg.as_str());
                }
                entry["args"] = toml_edit::value(arr);
            }
        }
        if let Some(cwd) = req.cwd.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            entry["cwd"] = toml_edit::value(cwd);
        }
    }

    if let Some(timeout) = req.startup_timeout_sec.filter(|&v| v > 0) {
        entry["startup_timeout_sec"] = toml_edit::value(timeout);
    }
    if let Some(timeout) = req.tool_timeout_sec.filter(|&v| v > 0) {
        entry["tool_timeout_sec"] = toml_edit::value(timeout);
    }
    if req.enabled == Some(false) {
        entry["enabled"] = toml_edit::value(false);
    }

    if let Some(env_map) = &req.env {
        let non_empty: Vec<(&String, &String)> = env_map
            .iter()
            .filter(|(k, _)| !k.trim().is_empty())
            .collect();
        if !non_empty.is_empty() {
            let mut env_tbl = toml_edit::Table::new();
            let mut sorted = non_empty;
            sorted.sort_by(|a, b| a.0.cmp(b.0));
            for (k, v) in sorted {
                env_tbl[k.trim()] = toml_edit::value(v.as_str());
            }
            entry["env"] = toml_edit::Item::Table(env_tbl);
        }
    }

    servers[name] = toml_edit::Item::Table(entry);
    Ok(doc.to_string())
}

fn toggle_skill_in_toml(existing: &str, skill_md_path: &str, enabled: bool) -> Result<String> {
    let mut doc = if existing.trim().is_empty() {
        toml_edit::DocumentMut::new()
    } else {
        existing
            .parse::<toml_edit::DocumentMut>()
            .context("解析 ~/.codex/config.toml 失败")?
    };

    if !doc.contains_key("skills") {
        let mut tbl = toml_edit::Table::new();
        tbl.set_implicit(true);
        doc["skills"] = toml_edit::Item::Table(tbl);
    }
    let skills_tbl = doc["skills"]
        .as_table_mut()
        .ok_or_else(|| anyhow!("skills 不是有效的 TOML 表"))?;
    if !skills_tbl.contains_key("config") {
        skills_tbl["config"] = toml_edit::Item::ArrayOfTables(toml_edit::ArrayOfTables::new());
    }
    let arr = skills_tbl["config"]
        .as_array_of_tables_mut()
        .ok_or_else(|| anyhow!("skills.config 不是有效的 TOML 数组表"))?;

    let mut existing_idx = None;
    for (idx, tbl) in arr.iter().enumerate() {
        if tbl.get("path").and_then(|v| v.as_str()) == Some(skill_md_path) {
            existing_idx = Some(idx);
            break;
        }
    }

    if enabled {
        // Removing disabled entry restores default enabled state cleanly.
        if let Some(idx) = existing_idx {
            arr.remove(idx);
        }
    } else if let Some(idx) = existing_idx {
        if let Some(tbl) = arr.get_mut(idx) {
            tbl["enabled"] = toml_edit::value(false);
        }
    } else {
        let mut entry = toml_edit::Table::new();
        entry["path"] = toml_edit::value(skill_md_path);
        entry["enabled"] = toml_edit::value(false);
        arr.push(entry);
    }

    Ok(doc.to_string())
}

#[tauri::command]
pub async fn codex_list_mcp_and_skills() -> Result<McpAndSkillsSnapshot, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");
    let raw = std::fs::read_to_string(&config_path).unwrap_or_default();
    let doc = raw
        .parse::<toml_edit::DocumentMut>()
        .unwrap_or_else(|_| toml_edit::DocumentMut::new());

    let mcp_servers = parse_mcp_servers_from_doc(&doc);
    let disabled_map = parse_disabled_skill_paths(&doc);
    let skills = scan_local_skills(&disabled_map);

    Ok(McpAndSkillsSnapshot {
        mcp_servers,
        skills,
        config_path: config_path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn codex_toggle_mcp_server(name: String, enabled: bool) -> Result<String, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");
    let raw = std::fs::read_to_string(&config_path)
        .map_err(|e| format!("读取 config.toml 失败: {e}"))?;
    let mut doc = raw
        .parse::<toml_edit::DocumentMut>()
        .map_err(|e| format!("解析 config.toml 失败: {e}"))?;

    let table = doc
        .get_mut("mcp_servers")
        .and_then(|v| v.as_table_mut())
        .and_then(|t| t.get_mut(&name))
        .and_then(|v| v.as_table_mut())
        .ok_or_else(|| format!("未找到 MCP 服务: {name}"))?;

    if enabled {
        table.remove("enabled");
    } else {
        table["enabled"] = toml_edit::value(false);
    }

    let _ = codex_tools::backup_file_with_timestamp(&config_path, "mcp-toggle");
    std::fs::write(&config_path, doc.to_string())
        .map_err(|e| format!("保存 config.toml 失败: {e}"))?;

    Ok(format!(
        "已{} MCP 服务 {name}（重启或新开会话后生效）",
        if enabled { "启用" } else { "停用" }
    ))
}

#[tauri::command]
pub async fn codex_upsert_mcp_server(request: UpsertMcpServerRequest) -> Result<String, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&codex_dir).map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");
    let raw = std::fs::read_to_string(&config_path).unwrap_or_default();
    let updated = upsert_mcp_server_in_toml(&raw, &request).map_err(|e| e.to_string())?;
    let _ = codex_tools::backup_file_with_timestamp(&config_path, "mcp-upsert");
    std::fs::write(&config_path, updated)
        .map_err(|e| format!("写入 config.toml 失败: {e}"))?;
    Ok(format!("已保存 MCP 服务 {}", request.name.trim()))
}

#[tauri::command]
pub async fn codex_delete_mcp_server(name: String) -> Result<String, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");
    let raw = std::fs::read_to_string(&config_path)
        .map_err(|e| format!("读取 config.toml 失败: {e}"))?;
    let mut doc = raw
        .parse::<toml_edit::DocumentMut>()
        .map_err(|e| format!("解析 config.toml 失败: {e}"))?;

    let removed = doc
        .get_mut("mcp_servers")
        .and_then(|v| v.as_table_mut())
        .and_then(|t| t.remove(&name))
        .is_some();
    if !removed {
        return Err(format!("未找到 MCP 服务: {name}"));
    }

    let _ = codex_tools::backup_file_with_timestamp(&config_path, "mcp-delete");
    std::fs::write(&config_path, doc.to_string())
        .map_err(|e| format!("保存 config.toml 失败: {e}"))?;
    Ok(format!("已删除 MCP 服务 {name}"))
}

#[tauri::command]
pub async fn codex_toggle_skill(skill_md_path: String, enabled: bool) -> Result<String, String> {
    let codex_dir = codex_tools::codex_home_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&codex_dir).map_err(|e| e.to_string())?;
    let config_path = codex_dir.join("config.toml");
    let raw = std::fs::read_to_string(&config_path).unwrap_or_default();
    let updated = toggle_skill_in_toml(&raw, &skill_md_path, enabled).map_err(|e| e.to_string())?;
    let _ = codex_tools::backup_file_with_timestamp(&config_path, "skill-toggle");
    std::fs::write(&config_path, updated)
        .map_err(|e| format!("保存 config.toml 失败: {e}"))?;
    Ok(if enabled {
        "已启用该技能包".to_string()
    } else {
        "已停用该技能包".to_string()
    })
}

#[tauri::command]
pub async fn codex_open_skill_dir(dir_path: String) -> Result<String, String> {
    let target = validate_skill_path_within_roots(Path::new(&dir_path)).map_err(|e| e.to_string())?;
    open::that(&target).map_err(|e| format!("打开技能目录失败: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn codex_delete_skill(dir_path: String) -> Result<String, String> {
    let target = validate_skill_path_within_roots(Path::new(&dir_path)).map_err(|e| e.to_string())?;
    if target
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.starts_with('.'))
        .unwrap_or(false)
    {
        return Err("不允许删除系统内置技能目录".to_string());
    }
    std::fs::remove_dir_all(&target).map_err(|e| format!("删除技能目录失败: {e}"))?;
    Ok(format!("已删除技能包：{}", target.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_doctor_detects_and_fixes_auth_conflict_and_remote_compaction() {
        let sample = r#"
model_provider = "WBZ"

[model_providers.WBZ]
name = "OpenAI"
base_url = "https://ai.doysin.com"
wire_api = "chat"
requires_openai_auth = true

[model_providers.WBZ.http_headers]
Authorization = "Bearer sk-test-123456"
"#;
        let (provider, checks) = inspect_config_toml_checks(Some(sample));
        assert_eq!(provider, "WBZ");
        assert!(checks.iter().any(|c| c.id == "auth_conflict" && c.status == "error" && c.fixable));
        assert!(checks.iter().any(|c| c.id == "remote_compaction" && c.status == "warning" && c.fixable));
        assert!(checks.iter().any(|c| c.id == "provider_endpoint" && c.fixable));

        let (fixed, fixed_ids, _) = apply_toml_doctor_fixes(sample, &[]).unwrap();
        assert!(fixed_ids.contains(&"auth_conflict".to_string()));
        assert!(fixed_ids.contains(&"remote_compaction".to_string()));
        assert!(fixed_ids.contains(&"provider_endpoint".to_string()));
        assert!(!fixed.contains("requires_openai_auth"));
        assert!(fixed.contains("base_url = \"https://ai.doysin.com/v1\""));
        assert!(fixed.contains("wire_api = \"responses\""));
        assert!(fixed.contains("remote_compaction = \"v2\""));
        assert!(fixed.contains("enable_request_compression = true"));

        let (_, after) = inspect_config_toml_checks(Some(&fixed));
        assert!(after.iter().all(|c| c.status == "ok"));
    }

    #[test]
    fn mcp_upsert_and_skill_toggle_preserve_toml() {
        let base = "# keep comment\nmodel = \"gpt-5.6-terra\"\n";
        let with_mcp = upsert_mcp_server_in_toml(
            base,
            &UpsertMcpServerRequest {
                name: "context7".to_string(),
                transport: "http".to_string(),
                enabled: Some(true),
                command: None,
                args: None,
                url: Some("https://mcp.context7.com/mcp".to_string()),
                cwd: None,
                env: None,
                startup_timeout_sec: None,
                tool_timeout_sec: Some(60),
            },
        )
        .unwrap();
        assert!(with_mcp.contains("# keep comment"));
        assert!(with_mcp.contains("[mcp_servers.context7]"));
        assert!(with_mcp.contains("url = \"https://mcp.context7.com/mcp\""));

        let disabled_skill = toggle_skill_in_toml(&with_mcp, "/tmp/demo/SKILL.md", false).unwrap();
        assert!(disabled_skill.contains("[[skills.config]]"));
        assert!(disabled_skill.contains("enabled = false"));

        let reenabled = toggle_skill_in_toml(&disabled_skill, "/tmp/demo/SKILL.md", true).unwrap();
        assert!(!reenabled.contains("/tmp/demo/SKILL.md"));
    }
}
