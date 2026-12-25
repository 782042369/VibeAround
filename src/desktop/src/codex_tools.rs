//! Codex Desktop & CLI toolbox backend:
//! - Installation detection, 1-click installer download & launch, process control
//! - Relay configuration sync into `~/.codex/config.toml` (with automatic backup)
//! - Codey-style 1-click Chinese localization & restore (config + global state + safe equal-length app.asar i18n unlock)
//! - Codey-style 1-click session history recovery after switching `model_provider` (SQLite `state_5.sqlite` + JSONL rollout sync with automatic backup)
//! - Diagnostics export & config directory opening

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufRead, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use futures::StreamExt;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sysinfo::{ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter, Runtime, State};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::desktop_detection;
use crate::relay;

const CODEX_INSTALL_PROGRESS_EVENT: &str = "codex-install-progress";
const ASAR_BACKUP_SUFFIX: &str = ".vibewbz.bak";
const MIN_VALID_INSTALLER_BYTES: u64 = 5 * 1024 * 1024;
const CODEX_MIRROR_BASE_URL: &str = "https://codexapp.agentsmirror.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexReleaseInfo {
    pub mirror_base_url: String,
    pub installed: bool,
    pub installed_path: Option<String>,
    pub installed_version: Option<String>,
    pub installed_build: Option<u64>,
    pub latest_version: Option<String>,
    pub latest_build: Option<u64>,
    pub pub_date: Option<String>,
    pub download_url: Option<String>,
    pub content_length: Option<u64>,
    pub sha256: Option<String>,
    pub update_available: bool,
    pub status: String, // "not_installed" | "update_available" | "up_to_date" | "check_failed"
    pub cached_installer_path: Option<String>,
    pub cached_installer_name: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedInstallerMeta {
    url: String,
    file_path: String,
    file_name: String,
    size_bytes: u64,
    #[serde(default)]
    etag: Option<String>,
    downloaded_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexInstallStatus {
    pub downloading: bool,
    pub stage: String,
    pub percent: u8,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
    pub file_path: Option<String>,
    pub cached_installer_path: Option<String>,
    pub cached_installer_name: Option<String>,
}

#[derive(Default)]
pub struct CodexInstallState {
    downloading: Arc<AtomicBool>,
    latest_progress: Mutex<Option<InstallProgressPayload>>,
}

struct DownloadResetGuard {
    flag: Arc<AtomicBool>,
}

impl Drop for DownloadResetGuard {
    fn drop(&mut self) {
        self.flag.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexProviderGroup {
    pub provider: String,
    pub count: usize,
    pub is_active: bool,
    pub sample_titles: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSessionScanResult {
    pub active_provider: String,
    pub total_threads: usize,
    pub visible_threads: usize,
    pub hidden_threads: usize,
    pub jsonl_count: usize,
    pub db_paths: Vec<String>,
    pub providers: Vec<CodexProviderGroup>,
    pub codex_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexLocalizationStatus {
    pub enabled: bool,
    pub locale_override: Option<String>,
    pub asar_path: Option<String>,
    pub asar_patched: bool,
    pub backup_exists: bool,
    pub can_patch_asar: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexOverview {
    pub desktop_installed: bool,
    pub desktop_path: Option<String>,
    pub desktop_version: Option<String>,
    pub desktop_build: Option<u64>,
    pub desktop_running: bool,
    pub desktop_download_url: Option<String>,
    pub cached_installer_path: Option<String>,
    pub cached_installer_name: Option<String>,
    pub cli_installed: bool,
    pub cli_version: Option<String>,
    pub cli_path: Option<String>,
    pub codex_home: String,
    pub active_provider: String,
    pub active_base_url: Option<String>,
    pub active_model: Option<String>,
    pub has_api_key: bool,
    pub remote_compaction_enabled: bool,
    pub request_compression_enabled: bool,
    pub localization: CodexLocalizationStatus,
    pub sessions: CodexSessionScanResult,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgressPayload {
    stage: String,
    percent: u8,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    message: String,
    file_path: Option<String>,
}

pub const DEFAULT_RECOMMENDED_ROUTE: &str = "https://ai.doysin.com";
pub const DEFAULT_CODEX_MODEL: &str = "gpt-6.3-astra";
pub const DEFAULT_PROVIDER_NAME: &str = "WBZ";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRelayConfigRequest {
    pub token_id: Option<i64>,
    pub fallback_key: Option<String>,
    pub manual_api_key: Option<String>,
    pub route_url: String,
    pub provider_name: Option<String>,
    pub model: Option<String>,
    pub reasoning_effort: Option<String>,
    pub verbosity: Option<String>,
    pub enable_remote_compaction: Option<bool>,
    pub enable_request_compression: Option<bool>,
    pub skip_verify: Option<bool>,
    pub auto_restart_codex: Option<bool>,
    pub auto_recover_sessions: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyRelayConfigResult {
    pub provider_name: String,
    pub base_url: String,
    pub config_path: String,
    pub backup_path: Option<String>,
    pub hidden_threads: usize,
    pub recovered_threads: usize,
    pub remote_compaction_enabled: bool,
    pub request_compression_enabled: bool,
    pub cleaned_auth_conflict: bool,
    pub backed_up_auth_json: bool,
    pub configured_model: Option<String>,
    pub verified: bool,
    pub verify_warning: Option<String>,
    pub restarted_codex: bool,
    pub codex_installed: bool,
    pub codex_running: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OneClickSetupRequest {
    pub group: Option<String>,
    pub model: Option<String>,
    pub route_url: Option<String>,
    pub manual_api_key: Option<String>,
    pub skip_verify: Option<bool>,
    pub auto_restart_codex: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OneClickSetupResult {
    pub token_name: String,
    pub token_group: String,
    pub created_new_token: bool,
    pub provider_name: String,
    pub base_url: String,
    pub model: String,
    pub verified: bool,
    pub verify_warning: Option<String>,
    pub cleaned_auth_conflict: bool,
    pub backed_up_auth_json: bool,
    pub recovered_threads: usize,
    pub restarted_codex: bool,
    pub codex_installed: bool,
    pub codex_running: bool,
    pub steps: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalizationActionResult {
    pub enabled: bool,
    pub asar_patched: bool,
    pub needs_restart: bool,
    pub steps: Vec<String>,
    pub warning: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverSessionsRequest {
    pub target_provider: Option<String>,
    pub sync_jsonl: Option<bool>,
    pub close_codex_first: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverSessionsResult {
    pub target_provider: String,
    pub sqlite_files_updated: usize,
    pub sqlite_rows_updated: usize,
    pub jsonl_files_updated: usize,
    pub backup_dir: String,
    pub previous_providers: Vec<String>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickLaunchSettings {
    pub auto_launch_on_open: bool,
    pub lite_pet_mode: bool,
    pub disable_trace_disk_write: bool,
    pub clean_stale_temp_on_launch: bool,
    pub disable_gpu_rendering: bool,
    pub relaunch_if_running: bool,
}

impl Default for QuickLaunchSettings {
    fn default() -> Self {
        Self {
            auto_launch_on_open: false,
            lite_pet_mode: true,
            disable_trace_disk_write: true,
            clean_stale_temp_on_launch: true,
            disable_gpu_rendering: false,
            relaunch_if_running: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickLaunchReport {
    pub app_path: String,
    pub elapsed_ms: u64,
    pub cleaned_files: usize,
    pub cleaned_bytes: u64,
    pub steps: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsExportResult {
    pub file_path: String,
}

pub(crate) fn user_home_dir() -> Result<PathBuf> {
    #[cfg(windows)]
    {
        if let Some(profile) = std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(profile));
        }
        if let (Some(drive), Some(path)) = (
            std::env::var_os("HOMEDRIVE").filter(|v| !v.is_empty()),
            std::env::var_os("HOMEPATH").filter(|v| !v.is_empty()),
        ) {
            let mut full = PathBuf::from(drive);
            full.push(path);
            return Ok(full);
        }
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return Ok(PathBuf::from(home));
        }
        return Err(anyhow!("无法定位用户主目录"));
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("HOME")
            .filter(|v| !v.is_empty())
            .or_else(|| std::env::var_os("USERPROFILE").filter(|v| !v.is_empty()))
            .map(PathBuf::from)
            .ok_or_else(|| anyhow!("无法定位用户主目录"))
    }
}

fn home_dir() -> Result<PathBuf> {
    user_home_dir()
}

pub fn codex_home_dir() -> Result<PathBuf> {
    if let Some(custom) = std::env::var_os("CODEX_HOME").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(custom));
    }
    Ok(user_home_dir()?.join(".codex"))
}

fn codex_config_path() -> Result<PathBuf> {
    Ok(codex_home_dir()?.join("config.toml"))
}

fn codex_global_state_path() -> Result<PathBuf> {
    Ok(codex_home_dir()?.join(".codex-global-state.json"))
}

pub(crate) fn backup_file_with_timestamp(path: &Path, label: &str) -> Result<Option<PathBuf>> {
    if !path.is_file() {
        return Ok(None);
    }
    let backup_dir = codex_home_dir()?.join("backups");
    std::fs::create_dir_all(&backup_dir).context("创建备份目录失败")?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let target = backup_dir.join(format!("{file_name}.{label}.{stamp}.bak"));
    std::fs::copy(path, &target)
        .with_context(|| format!("备份文件失败: {}", path.display()))?;
    Ok(Some(target))
}

fn installer_cache_meta_path() -> Result<PathBuf> {
    Ok(home_dir()?.join(".vibewbz").join("codex-installer-cache.json"))
}

fn default_installer_filename() -> &'static str {
    if cfg!(windows) {
        "CodexAppManager_x64-setup.exe"
    } else {
        "Codex-Desktop.dmg"
    }
}

fn find_cached_installer() -> Option<CachedInstallerMeta> {
    // 1. Check saved metadata file first.
    if let Ok(meta_path) = installer_cache_meta_path() {
        if let Ok(raw) = std::fs::read_to_string(&meta_path) {
            if let Ok(meta) = serde_json::from_str::<CachedInstallerMeta>(&raw) {
                let p = PathBuf::from(&meta.file_path);
                if let Ok(md) = std::fs::metadata(&p) {
                    if md.is_file() && md.len() >= MIN_VALID_INSTALLER_BYTES {
                        return Some(meta);
                    }
                }
            }
        }
    }

    // 2. Also check standard Downloads location in case the user already downloaded it earlier.
    let download_dir = home_dir().ok()?.join("Downloads");
    let candidates = if cfg!(windows) {
        vec![
            "CodexAppManager_x64-setup.exe",
            "CodexAppManager-setup.exe",
        ]
    } else {
        vec!["Codex-Desktop.dmg", "Codex.dmg", "Codex-mac-arm64.dmg", "Codex-mac-intel.dmg"]
    };
    for name in candidates {
        let p = download_dir.join(name);
        if let Ok(md) = std::fs::metadata(&p) {
            if md.is_file() && md.len() >= MIN_VALID_INSTALLER_BYTES {
                return Some(CachedInstallerMeta {
                    url: codex_desktop_download_url().unwrap_or_default(),
                    file_path: p.to_string_lossy().to_string(),
                    file_name: name.to_string(),
                    size_bytes: md.len(),
                    etag: None,
                    downloaded_at: String::new(),
                });
            }
        }
    }
    None
}

fn save_cached_installer(meta: &CachedInstallerMeta) {
    if let Ok(path) = installer_cache_meta_path() {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(meta) {
            let _ = std::fs::write(path, json);
        }
    }
}

fn is_codex_desktop_running(desktop_path: Option<&str>) -> bool {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let normalized_desktop = desktop_path.map(|p| p.trim_end_matches('/').to_ascii_lowercase());

    sys.processes().values().any(|proc_| {
        let name = proc_.name().to_string_lossy().to_ascii_lowercase();
        let exe_str = proc_
            .exe()
            .and_then(|p| p.to_str())
            .map(|p| p.to_ascii_lowercase());

        if let (Some(desk), Some(exe)) = (&normalized_desktop, &exe_str) {
            if cfg!(target_os = "macos") {
                let prefix = format!("{desk}/contents/macos/");
                if exe.starts_with(&prefix) {
                    return true;
                }
            } else if exe == desk {
                return true;
            }
        }

        let exe_matches = exe_str
            .as_deref()
            .map(|lower| {
                lower.contains("codex.app/contents/macos")
                    || lower.ends_with("\\codex.exe")
                    || lower.ends_with("/codex.exe")
            })
            .unwrap_or(false);
        exe_matches || name == "codex" || name == "codex.exe"
    })
}

fn codex_desktop_download_url() -> Option<String> {
    if cfg!(target_os = "windows") {
        if cfg!(target_arch = "aarch64") {
            return Some(format!("{CODEX_MIRROR_BASE_URL}/latest/win-arm64"));
        }
        return Some(format!("{CODEX_MIRROR_BASE_URL}/latest/win-x64"));
    }
    if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            return Some(format!("{CODEX_MIRROR_BASE_URL}/latest/mac-arm64"));
        }
        return Some(format!("{CODEX_MIRROR_BASE_URL}/latest/mac-intel"));
    }
    None
}

async fn read_installed_desktop_version(desktop_path: Option<&str>) -> (Option<String>, Option<u64>) {
    #[cfg(target_os = "macos")]
    {
        let Some(app_path) = desktop_path else {
            return (None, None);
        };
        let plist_path = PathBuf::from(app_path).join("Contents").join("Info.plist");
        if !plist_path.is_file() {
            return (None, None);
        }
        let output = tokio::time::timeout(
            Duration::from_secs(4),
            Command::new("plutil")
                .args(["-convert", "json", "-o", "-"])
                .arg(&plist_path)
                .output(),
        )
        .await
        .ok()
        .and_then(Result::ok);
        if let Some(out) = output.filter(|o| o.status.success()) {
            if let Ok(val) = serde_json::from_slice::<Value>(&out.stdout) {
                let short_ver = val
                    .get("CFBundleShortVersionString")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                let build = val
                    .get("CFBundleVersion")
                    .and_then(|v| {
                        v.as_str()
                            .and_then(|s| s.trim().parse::<u64>().ok())
                            .or_else(|| v.as_u64())
                    });
                return (short_ver, build);
            }
        }
        (None, None)
    }

    #[cfg(windows)]
    {
        let _ = desktop_path;
        let output = tokio::time::timeout(
            Duration::from_secs(5),
            common::process::env::silent_command("powershell.exe")
                .args([
                    "-NoProfile",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "(Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1).Version",
                ])
                .output(),
        )
        .await
        .ok()
        .and_then(Result::ok);
        if let Some(out) = output.filter(|o| o.status.success()) {
            let ver = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !ver.is_empty() {
                return (Some(ver), None);
            }
        }
        (None, None)
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = desktop_path;
        (None, None)
    }
}

struct MirrorReleaseMetadata {
    latest_version: Option<String>,
    latest_build: Option<u64>,
    pub_date: Option<String>,
    download_url: Option<String>,
    content_length: Option<u64>,
    sha256: Option<String>,
}

async fn fetch_mirror_release_metadata() -> Result<MirrorReleaseMetadata> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .connect_timeout(Duration::from_secs(8))
        .user_agent(format!("VibeWbz/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .context("初始化镜像检查客户端失败")?;

    let resp = client
        .get(format!("{CODEX_MIRROR_BASE_URL}/latest/manifest"))
        .send()
        .await
        .context("无法连接 Codex App Manager 镜像源 (codexapp.agentsmirror.com)")?;
    if !resp.status().is_success() {
        return Err(anyhow!("镜像源返回 HTTP {}", resp.status().as_u16()));
    }
    let root: Value = resp.json().await.context("解析镜像源 manifest 失败")?;

    if cfg!(target_os = "macos") {
        let arch_key = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };
        let entry = root
            .pointer(&format!("/sources/macos/{arch_key}"))
            .ok_or_else(|| anyhow!("镜像源 manifest 缺少 macos.{arch_key} 信息"))?;
        let latest_version = entry
            .get("bundleShortVersion")
            .and_then(Value::as_str)
            .map(str::to_string);
        let latest_build = entry
            .get("bundleVersion")
            .and_then(|v| {
                v.as_str()
                    .and_then(|s| s.trim().parse::<u64>().ok())
                    .or_else(|| v.as_u64())
            });
        let pub_date = entry
            .pointer("/appcast/pubDate")
            .or_else(|| entry.get("lastModified"))
            .and_then(Value::as_str)
            .map(str::to_string);
        let content_length = entry.get("contentLength").and_then(Value::as_u64);
        let sha256 = entry
            .get("sha256")
            .and_then(Value::as_str)
            .map(str::to_string);

        return Ok(MirrorReleaseMetadata {
            latest_version,
            latest_build,
            pub_date,
            download_url: codex_desktop_download_url(),
            content_length,
            sha256,
        });
    }

    if cfg!(windows) {
        let arch_key = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };
        let entry = root
            .pointer(&format!("/sources/windows/architectures/{arch_key}"))
            .or_else(|| root.pointer("/sources/windows"))
            .ok_or_else(|| anyhow!("镜像源 manifest 缺少 windows 信息"))?;
        let latest_version = entry
            .get("appVersion")
            .or_else(|| entry.get("version"))
            .and_then(Value::as_str)
            .map(str::to_string);
        let pub_date = entry
            .get("lastModified")
            .and_then(Value::as_str)
            .map(str::to_string);
        let content_length = entry.get("contentLength").and_then(Value::as_u64);
        return Ok(MirrorReleaseMetadata {
            latest_version,
            latest_build: None,
            pub_date,
            download_url: codex_desktop_download_url(),
            content_length,
            sha256: None,
        });
    }

    Err(anyhow!("当前操作系统暂不支持 Codex Desktop 镜像管理"))
}

fn compute_file_sha256_hex(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

#[cfg(target_os = "macos")]
async fn install_macos_dmg_silently(dmg_path: &Path, existing_app_path: Option<&str>) -> Result<PathBuf> {
    let mount_point = std::env::temp_dir().join(format!("vibewbz-dmg-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&mount_point)?;

    let attach = Command::new("hdiutil")
        .args([
            "attach",
            "-nobrowse",
            "-readonly",
            "-mountpoint",
        ])
        .arg(&mount_point)
        .arg(dmg_path)
        .output()
        .await
        .context("执行 hdiutil 挂载镜像失败")?;

    if !attach.status.success() {
        let _ = std::fs::remove_dir_all(&mount_point);
        let stderr = String::from_utf8_lossy(&attach.stderr);
        return Err(anyhow!("挂载 DMG 失败: {}", stderr.trim()));
    }

    let install_result = async {
        let mut found_app: Option<PathBuf> = None;
        for entry in std::fs::read_dir(&mount_point)?.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("app") {
                found_app = Some(path);
                break;
            }
        }
        let source_app = found_app.ok_or_else(|| anyhow!("DMG 镜像中未找到 .app 应用包"))?;
        let app_name = source_app
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("ChatGPT.app");

        // Decide destination: replace existing installed bundle dir if writable, else /Applications, else ~/Applications.
        let preferred_dir = existing_app_path
            .and_then(|p| Path::new(p).parent().map(Path::to_path_buf))
            .filter(|dir| is_dir_writable(dir))
            .or_else(|| {
                let apps = PathBuf::from("/Applications");
                if is_dir_writable(&apps) {
                    Some(apps)
                } else {
                    None
                }
            })
            .unwrap_or_else(|| {
                let user_apps = home_dir()
                    .map(|h| h.join("Applications"))
                    .unwrap_or_else(|_| PathBuf::from("/Applications"));
                let _ = std::fs::create_dir_all(&user_apps);
                user_apps
            });

        let target_app = preferred_dir.join(app_name);
        let staged_app = preferred_dir.join(format!(".{app_name}.vibewbz-staging"));
        let backup_app = preferred_dir.join(format!(".{app_name}.vibewbz-old"));

        let _ = std::fs::remove_dir_all(&staged_app);
        let _ = std::fs::remove_dir_all(&backup_app);

        let ditto_status = Command::new("/usr/bin/ditto")
            .arg(&source_app)
            .arg(&staged_app)
            .status()
            .await
            .context("执行 ditto 复制应用失败")?;
        if !ditto_status.success() {
            let _ = std::fs::remove_dir_all(&staged_app);
            return Err(anyhow!("复制应用到 {} 失败", preferred_dir.display()));
        }

        // Atomic swap: move old app aside, move staged into place, remove old.
        let had_existing = target_app.exists();
        if had_existing {
            if let Err(err) = std::fs::rename(&target_app, &backup_app) {
                let _ = std::fs::remove_dir_all(&staged_app);
                return Err(anyhow!("替换旧版应用失败（可能权限不足）: {err}"));
            }
        }
        if let Err(err) = std::fs::rename(&staged_app, &target_app) {
            if had_existing {
                let _ = std::fs::rename(&backup_app, &target_app);
            }
            let _ = std::fs::remove_dir_all(&staged_app);
            return Err(anyhow!("写入新版应用失败: {err}"));
        }
        if had_existing {
            let _ = std::fs::remove_dir_all(&backup_app);
        }

        // Clear quarantine flag so macOS launches cleanly.
        let _ = Command::new("xattr")
            .args(["-dr", "com.apple.quarantine"])
            .arg(&target_app)
            .status()
            .await;

        Ok(target_app)
    }
    .await;

    let _ = Command::new("hdiutil")
        .args(["detach", "-force"])
        .arg(&mount_point)
        .status()
        .await;
    let _ = std::fs::remove_dir_all(&mount_point);

    install_result
}

#[cfg(target_os = "macos")]
fn is_dir_writable(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let probe = dir.join(format!(".vibewbz-probe-{}", uuid::Uuid::new_v4()));
    match std::fs::write(&probe, b"ok") {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[cfg(windows)]
async fn install_windows_msix_silently(msix_path: &Path) -> Result<()> {
    let escaped = msix_path.to_string_lossy().replace('\'', "''");
    let script = format!("Add-AppxPackage -Path '{escaped}' -ForceUpdateFromAnyVersion");
    let output = common::process::env::silent_command("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
        .output()
        .await
        .context("执行 Add-AppxPackage 失败")?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(anyhow!("安装 MSIX 失败: {}", stderr.trim()));
    }
    Ok(())
}

async fn detect_codex_cli() -> (bool, Option<String>, Option<String>) {
    let program = if cfg!(windows) { "codex.cmd" } else { "codex" };
    let path = which_program(program).await.or_else(|| {
        if cfg!(windows) {
            None
        } else {
            // Check common macOS/Homebrew/npm paths when launched from Finder/Dock.
            let candidates = [
                "/opt/homebrew/bin/codex",
                "/usr/local/bin/codex",
                "/usr/bin/codex",
            ];
            candidates
                .iter()
                .map(PathBuf::from)
                .find(|p| p.is_file())
                .map(|p| p.to_string_lossy().to_string())
        }
    });

    let Some(bin_path) = path else {
        return (false, None, None);
    };

    let version = tokio::time::timeout(
        Duration::from_secs(4),
        common::process::env::silent_command(&bin_path)
            .arg("--version")
            .output(),
    )
    .await
    .ok()
    .and_then(Result::ok)
    .filter(|out| out.status.success())
    .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
    .filter(|s| !s.is_empty());

    (true, version, Some(bin_path))
}

async fn which_program(program: &str) -> Option<String> {
    let cmd = if cfg!(windows) { "where" } else { "which" };
    let output = tokio::time::timeout(
        Duration::from_secs(3),
        common::process::env::silent_command(cmd)
            .arg(program)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(str::to_string)
}

#[derive(Debug, Default)]
struct ParsedCodexConfig {
    active_provider: String,
    active_base_url: Option<String>,
    active_model: Option<String>,
    has_api_key: bool,
    remote_compaction_enabled: bool,
    request_compression_enabled: bool,
    locale_override: Option<String>,
}

/// Returns whether a Codex provider `base_url` points to a retired legacy relay host.
fn is_legacy_relay_base_url(base_url: &str) -> bool {
    let lower = base_url.trim().to_ascii_lowercase();
    lower.contains("://ai.939593.xyz") || lower.contains("://cdn-ai.939593.xyz")
}

fn read_codex_config_summary() -> ParsedCodexConfig {
    let mut result = ParsedCodexConfig {
        active_provider: "openai".to_string(),
        ..Default::default()
    };
    let Ok(path) = codex_config_path() else {
        return result;
    };
    let Ok(content) = std::fs::read_to_string(&path) else {
        return result;
    };
    let Ok(doc) = content.parse::<toml_edit::DocumentMut>() else {
        return result;
    };

    if let Some(provider) = doc.get("model_provider").and_then(|v| v.as_str()) {
        if !provider.trim().is_empty() {
            result.active_provider = provider.trim().to_string();
        }
    } else if let Some(providers) = doc.get("model_providers").and_then(|v| v.as_table()) {
        // Fallback: if WBZ exists in model_providers and model_provider is unset, inspect WBZ for display only.
        if providers.contains_key("WBZ") {
            result.active_provider = "WBZ".to_string();
        }
    }

    if let Some(model) = doc.get("model").and_then(|v| v.as_str()) {
        result.active_model = Some(model.to_string());
    }

    if let Some(desktop) = doc.get("desktop").and_then(|v| v.as_table()) {
        if let Some(loc) = desktop
            .get("localeOverride")
            .or_else(|| desktop.get("locale_override"))
            .and_then(|v| v.as_str())
        {
            result.locale_override = Some(loc.to_string());
        }
    }

    if let Some(providers) = doc.get("model_providers").and_then(|v| v.as_table()) {
        if let Some(active_table) = providers
            .get(&result.active_provider)
            .and_then(|v| v.as_table())
        {
            if let Some(base_url) = active_table.get("base_url").and_then(|v| v.as_str()) {
                result.active_base_url = Some(base_url.to_string());
            }
            let has_bearer = active_table
                .get("experimental_bearer_token")
                .and_then(|v| v.as_str())
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
            let has_header = active_table
                .get("http_headers")
                .and_then(|v| v.as_table())
                .and_then(|h| h.get("Authorization"))
                .and_then(|v| v.as_str())
                .map(|s| s.contains("sk-"))
                .unwrap_or(false);
            result.has_api_key = has_bearer || has_header;
            result.remote_compaction_enabled = active_table
                .get("capabilities")
                .and_then(|v| v.as_table())
                .and_then(|c| c.get("remote_compaction"))
                .and_then(|v| v.as_str())
                .map(|s| s.eq_ignore_ascii_case("v2"))
                .unwrap_or(false);
        }
    }

    result.request_compression_enabled = doc
        .get("features")
        .and_then(|v| v.as_table())
        .and_then(|f| f.get("enable_request_compression"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    if result
        .active_base_url
        .as_deref()
        .map(is_legacy_relay_base_url)
        .unwrap_or(false)
    {
        result.has_api_key = false;
        result.active_model = None;
    }

    result
}

fn find_codex_app_asar(desktop_path: Option<&str>) -> Option<PathBuf> {
    if let Some(raw) = desktop_path {
        let p = PathBuf::from(raw);
        if cfg!(target_os = "macos") {
            let candidate = p.join("Contents").join("Resources").join("app.asar");
            if candidate.is_file() {
                return Some(candidate);
            }
        } else if cfg!(windows) {
            if let Some(dir) = p.parent() {
                let candidate = dir.join("resources").join("app.asar");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    if cfg!(target_os = "macos") {
        let mut candidates = vec![PathBuf::from("/Applications/Codex.app/Contents/Resources/app.asar")];
        if let Ok(home) = home_dir() {
            candidates.insert(0, home.join("Applications/Codex.app/Contents/Resources/app.asar"));
        }
        return candidates.into_iter().find(|p| p.is_file());
    }

    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            let candidates = [
                local.join("Programs").join("Codex").join("resources").join("app.asar"),
                local.join("OpenAI").join("Codex").join("resources").join("app.asar"),
            ];
            return candidates.into_iter().find(|p| p.is_file());
        }
    }

    None
}

fn read_global_state_locale() -> Option<String> {
    let path = codex_global_state_path().ok()?;
    let raw = std::fs::read_to_string(path).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    val.get("localeOverride")
        .and_then(Value::as_str)
        .or_else(|| {
            val.get("electron-persisted-atom-state")
                .and_then(|m| m.get("localeOverride"))
                .and_then(Value::as_str)
        })
        .map(str::to_string)
}

fn is_path_writable(path: &Path) -> bool {
    std::fs::OpenOptions::new().write(true).open(path).is_ok()
}

fn inspect_localization_status(desktop_path: Option<&str>, cfg: &ParsedCodexConfig) -> CodexLocalizationStatus {
    let locale_override = read_global_state_locale().or_else(|| cfg.locale_override.clone());
    let asar_path = find_codex_app_asar(desktop_path);
    let backup_exists = asar_path
        .as_ref()
        .map(|p| asar_backup_path(p).is_file())
        .unwrap_or(false);
    let can_patch_asar = asar_path.as_ref().map(|p| is_path_writable(p)).unwrap_or(false);
    let is_zh = locale_override
        .as_deref()
        .map(|s| s.to_ascii_lowercase().starts_with("zh"))
        .unwrap_or(false);

    CodexLocalizationStatus {
        enabled: is_zh || backup_exists,
        locale_override,
        asar_path: asar_path.map(|p| p.to_string_lossy().to_string()),
        asar_patched: backup_exists,
        backup_exists,
        can_patch_asar,
    }
}

fn asar_backup_path(asar_path: &Path) -> PathBuf {
    PathBuf::from(format!("{}{}", asar_path.display(), ASAR_BACKUP_SUFFIX))
}

pub(crate) fn candidate_state_db_paths() -> Vec<PathBuf> {
    let Ok(root) = codex_home_dir() else {
        return Vec::new();
    };
    let candidates = [
        root.join("state_5.sqlite"),
        root.join("sqlite").join("state_5.sqlite"),
    ];
    candidates.into_iter().filter(|p| p.is_file()).collect()
}

fn count_jsonl_files(dir: &Path) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    let mut total = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl") {
                total += 1;
            }
        }
    }
    total
}

pub fn scan_codex_sessions_sync(active_provider: &str) -> CodexSessionScanResult {
    let db_paths = candidate_state_db_paths();
    let mut counts = BTreeMap::<String, (usize, Vec<String>)>::new();

    for db_path in &db_paths {
        let Ok(conn) = Connection::open_with_flags(
            db_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) else {
            continue;
        };
        let Ok(mut stmt) = conn.prepare(
            "SELECT model_provider, COUNT(*) FROM threads GROUP BY model_provider ORDER BY COUNT(*) DESC",
        ) else {
            continue;
        };
        if let Ok(rows) = stmt.query_map([], |row| {
            let provider: String = row.get(0)?;
            let count: i64 = row.get(1)?;
            Ok((provider, count.max(0) as usize))
        }) {
            for row in rows.flatten() {
                let entry = counts.entry(row.0.clone()).or_insert_with(|| (0, Vec::new()));
                entry.0 += row.1;
            }
        }

        // Collect up to 3 recent sample titles per provider for clarity in the UI.
        for (provider, (_, titles)) in counts.iter_mut() {
            if titles.len() >= 3 {
                continue;
            }
            if let Ok(mut t_stmt) = conn.prepare(
                "SELECT title FROM threads WHERE model_provider = ?1 AND title <> '' ORDER BY updated_at DESC LIMIT 3",
            ) {
                if let Ok(rows) = t_stmt.query_map([provider], |row| row.get::<_, String>(0)) {
                    for title in rows.flatten() {
                        if titles.len() < 3 && !titles.contains(&title) {
                            titles.push(title);
                        }
                    }
                }
            }
        }
    }

    let mut total_threads = 0usize;
    let mut visible_threads = 0usize;
    let mut providers = Vec::new();

    for (provider, (count, sample_titles)) in counts {
        total_threads += count;
        let is_active = provider == active_provider;
        if is_active {
            visible_threads += count;
        }
        providers.push(CodexProviderGroup {
            provider,
            count,
            is_active,
            sample_titles,
        });
    }
    providers.sort_by(|a, b| b.count.cmp(&a.count));

    let jsonl_count = codex_home_dir()
        .map(|root| count_jsonl_files(&root.join("sessions")))
        .unwrap_or(0);

    CodexSessionScanResult {
        active_provider: active_provider.to_string(),
        total_threads,
        visible_threads,
        hidden_threads: total_threads.saturating_sub(visible_threads),
        jsonl_count,
        db_paths: db_paths
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect(),
        providers,
        codex_running: is_codex_desktop_running(None),
    }
}

#[tauri::command]
pub async fn codex_get_overview() -> Result<CodexOverview, String> {
    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let codex_desktop = desktop_scan.apps.get("codex-desktop");
    let desktop_installed = codex_desktop.map(|a| a.installed).unwrap_or(false);
    let desktop_path = codex_desktop
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone());
    let (desktop_version, desktop_build) =
        read_installed_desktop_version(desktop_path.as_deref()).await;
    let desktop_running = is_codex_desktop_running(desktop_path.as_deref());
    let (cli_installed, cli_version, cli_path) = detect_codex_cli().await;
    let cfg = read_codex_config_summary();
    let localization = inspect_localization_status(desktop_path.as_deref(), &cfg);
    let mut sessions = scan_codex_sessions_sync(&cfg.active_provider);
    sessions.codex_running = desktop_running;
    let cached = find_cached_installer();
    let codex_home = codex_home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| "~/.codex".to_string());

    Ok(CodexOverview {
        desktop_installed,
        desktop_path,
        desktop_version,
        desktop_build,
        desktop_running,
        desktop_download_url: codex_desktop_download_url(),
        cached_installer_path: cached.as_ref().map(|c| c.file_path.clone()),
        cached_installer_name: cached.as_ref().map(|c| c.file_name.clone()),
        cli_installed,
        cli_version,
        cli_path,
        codex_home,
        active_provider: cfg.active_provider,
        active_base_url: cfg.active_base_url,
        active_model: cfg.active_model,
        has_api_key: cfg.has_api_key,
        remote_compaction_enabled: cfg.remote_compaction_enabled,
        request_compression_enabled: cfg.request_compression_enabled,
        localization,
        sessions,
    })
}

#[tauri::command]
pub async fn codex_check_desktop_update() -> Result<CodexReleaseInfo, String> {
    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let codex_desktop = desktop_scan.apps.get("codex-desktop");
    let installed = codex_desktop.map(|a| a.installed).unwrap_or(false);
    let installed_path = codex_desktop
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone());
    let (installed_version, installed_build) =
        read_installed_desktop_version(installed_path.as_deref()).await;
    let cached = find_cached_installer();

    match fetch_mirror_release_metadata().await {
        Ok(meta) => {
            let update_available = if !installed {
                false
            } else if let (Some(cur_b), Some(lat_b)) = (installed_build, meta.latest_build) {
                lat_b > cur_b
            } else if let (Some(cur_v), Some(lat_v)) = (&installed_version, &meta.latest_version) {
                cur_v != lat_v
            } else {
                false
            };

            let status = if !installed {
                "not_installed"
            } else if update_available {
                "update_available"
            } else {
                "up_to_date"
            }
            .to_string();

            Ok(CodexReleaseInfo {
                mirror_base_url: CODEX_MIRROR_BASE_URL.to_string(),
                installed,
                installed_path,
                installed_version,
                installed_build,
                latest_version: meta.latest_version,
                latest_build: meta.latest_build,
                pub_date: meta.pub_date,
                download_url: meta.download_url,
                content_length: meta.content_length,
                sha256: meta.sha256,
                update_available,
                status,
                cached_installer_path: cached.as_ref().map(|c| c.file_path.clone()),
                cached_installer_name: cached.as_ref().map(|c| c.file_name.clone()),
                error: None,
            })
        }
        Err(err) => Ok(CodexReleaseInfo {
            mirror_base_url: CODEX_MIRROR_BASE_URL.to_string(),
            installed,
            installed_path,
            installed_version,
            installed_build,
            latest_version: None,
            latest_build: None,
            pub_date: None,
            download_url: codex_desktop_download_url(),
            content_length: None,
            sha256: None,
            update_available: false,
            status: if installed {
                "check_failed".to_string()
            } else {
                "not_installed".to_string()
            },
            cached_installer_path: cached.as_ref().map(|c| c.file_path.clone()),
            cached_installer_name: cached.as_ref().map(|c| c.file_name.clone()),
            error: Some(err.to_string()),
        }),
    }
}

#[tauri::command]
pub async fn codex_uninstall_desktop() -> Result<String, String> {
    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let desktop_path = desktop_scan
        .apps
        .get("codex-desktop")
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone())
        .ok_or_else(|| "未检测到已安装的 Codex Desktop".to_string())?;

    if is_codex_desktop_running(Some(&desktop_path)) {
        let _ = codex_stop_desktop().await;
    }

    #[cfg(target_os = "macos")]
    {
        let app_path = PathBuf::from(&desktop_path);
        if !app_path.is_dir() {
            return Err("应用目录不存在，可能已被卸载".to_string());
        }
        std::fs::remove_dir_all(&app_path)
            .map_err(|e| format!("卸载 {} 失败（请检查权限）: {e}", app_path.display()))?;
        return Ok(format!(
            "已干净卸载 {}（已保留 ~/.codex 配置与历史聊天记录）",
            app_path.display()
        ));
    }

    #[cfg(windows)]
    {
        let output = common::process::env::silent_command("powershell.exe")
            .args([
                "-NoProfile",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "Get-AppxPackage -Name 'OpenAI.Codex' | Remove-AppxPackage",
            ])
            .output()
            .await
            .map_err(|e| format!("卸载 Codex 失败: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("卸载失败: {}", stderr.trim()));
        }
        return Ok("已卸载 Codex Desktop（已保留 .codex 配置与历史会话）".to_string());
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    Err("当前系统暂不支持自动卸载".to_string())
}

#[tauri::command]
pub fn codex_get_install_status(state: State<'_, CodexInstallState>) -> CodexInstallStatus {
    let downloading = state.downloading.load(Ordering::SeqCst);
    let latest = state
        .latest_progress
        .lock()
        .ok()
        .and_then(|g| g.clone());
    let cached = find_cached_installer();

    if let Some(p) = latest {
        CodexInstallStatus {
            downloading,
            stage: p.stage,
            percent: p.percent,
            downloaded_bytes: p.downloaded_bytes,
            total_bytes: p.total_bytes,
            message: p.message,
            file_path: p.file_path,
            cached_installer_path: cached.as_ref().map(|c| c.file_path.clone()),
            cached_installer_name: cached.as_ref().map(|c| c.file_name.clone()),
        }
    } else {
        CodexInstallStatus {
            downloading,
            stage: "idle".to_string(),
            percent: 0,
            downloaded_bytes: 0,
            total_bytes: None,
            message: String::new(),
            file_path: None,
            cached_installer_path: cached.as_ref().map(|c| c.file_path.clone()),
            cached_installer_name: cached.as_ref().map(|c| c.file_name.clone()),
        }
    }
}

fn record_and_emit_progress<R: Runtime>(
    app: &AppHandle<R>,
    state: &CodexInstallState,
    payload: InstallProgressPayload,
) {
    if let Ok(mut guard) = state.latest_progress.lock() {
        *guard = Some(payload.clone());
    }
    let _ = app.emit(CODEX_INSTALL_PROGRESS_EVENT, payload);
}

#[tauri::command]
pub async fn codex_download_and_install_desktop<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, CodexInstallState>,
    force_redownload: Option<bool>,
) -> Result<String, String> {
    let force = force_redownload.unwrap_or(false);

    // 1. Single-flight guard: never start a duplicate download if one is already running.
    if state
        .downloading
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        if let Ok(guard) = state.latest_progress.lock() {
            if let Some(latest) = guard.clone() {
                let _ = app.emit(CODEX_INSTALL_PROGRESS_EVENT, latest);
            }
        }
        return Ok("安装包正在下载中，无需重复点击".to_string());
    }
    let _guard = DownloadResetGuard {
        flag: Arc::clone(&state.downloading),
    };

    // Fetch mirror release metadata first so we know exact version, size, and SHA-256!
    let mirror_meta = fetch_mirror_release_metadata().await.ok();
    let expected_sha256 = mirror_meta.as_ref().and_then(|m| m.sha256.clone());
    let expected_size = mirror_meta.as_ref().and_then(|m| m.content_length);
    let latest_version = mirror_meta.as_ref().and_then(|m| m.latest_version.clone());

    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let existing_app_path = desktop_scan
        .apps
        .get("codex-desktop")
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone());

    // 2. Reuse already-downloaded local installer if it exists & matches manifest size/SHA-256!
    let mut installer_path: Option<PathBuf> = None;
    if !force {
        if let Some(cached) = find_cached_installer() {
            let candidate = PathBuf::from(&cached.file_path);
            let size_ok = match expected_size {
                Some(exp) => cached.size_bytes == exp,
                None => cached.size_bytes >= MIN_VALID_INSTALLER_BYTES,
            };
            let hash_ok = match &expected_sha256 {
                Some(exp_hash) if size_ok => compute_file_sha256_hex(&candidate)
                    .map(|actual| actual.eq_ignore_ascii_case(exp_hash))
                    .unwrap_or(false),
                _ => size_ok,
            };
            if candidate.is_file() && hash_ok {
                record_and_emit_progress(
                    &app,
                    &state,
                    InstallProgressPayload {
                        stage: "installing".to_string(),
                        percent: 90,
                        downloaded_bytes: cached.size_bytes,
                        total_bytes: Some(cached.size_bytes),
                        message: format!(
                            "已校验本地缓存安装包 {}（免重复下载），正在自动安装...",
                            cached.file_name
                        ),
                        file_path: Some(cached.file_path.clone()),
                    },
                );
                installer_path = Some(candidate);
            }
        }
    }

    // 3. Download from Codex-App-Manager mirror if no valid cached installer was found.
    let target_path = if let Some(cached_path) = installer_path {
        cached_path
    } else {
        let url = mirror_meta
            .as_ref()
            .and_then(|m| m.download_url.clone())
            .or_else(codex_desktop_download_url)
            .ok_or_else(|| "当前系统暂未配置 Codex Desktop 镜像下载地址".to_string())?;

        record_and_emit_progress(
            &app,
            &state,
            InstallProgressPayload {
                stage: "connecting".to_string(),
                percent: 2,
                downloaded_bytes: 0,
                total_bytes: expected_size,
                message: format!(
                    "正在连接 Codex App Manager 国内镜像{}...",
                    latest_version
                        .as_deref()
                        .map(|v| format!(" (v{v})"))
                        .unwrap_or_default()
                ),
                file_path: None,
            },
        );

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(600))
            .connect_timeout(Duration::from_secs(15))
            .user_agent(format!("VibeWbz/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| format!("初始化下载器失败: {e}"))?;

        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("下载 Codex Desktop 失败: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("镜像服务器返回 HTTP {}", resp.status().as_u16()));
        }

        let total_bytes = resp.content_length().or(expected_size);
        let etag = resp
            .headers()
            .get(reqwest::header::ETAG)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        let file_name = if let Some(ver) = &latest_version {
            if cfg!(windows) {
                format!("Codex-{ver}-{}.msix", std::env::consts::ARCH)
            } else {
                format!("Codex-{ver}-{}.dmg", std::env::consts::ARCH)
            }
        } else {
            resp.url()
                .path_segments()
                .and_then(|s| s.last())
                .filter(|name| name.contains('.'))
                .map(str::to_string)
                .unwrap_or_else(|| default_installer_filename().to_string())
        };

        let download_dir = home_dir()
            .map(|h| h.join("Downloads"))
            .ok()
            .filter(|p| p.is_dir())
            .unwrap_or_else(std::env::temp_dir);
        let dest_path = download_dir.join(&file_name);

        let part_path = download_dir.join(format!("{file_name}.vibewbz.part"));
        let mut file = tokio::fs::File::create(&part_path)
            .await
            .map_err(|e| format!("创建临时下载文件失败: {e}"))?;

        let mut stream = resp.bytes_stream();
        let mut downloaded: u64 = 0;
        let mut last_percent: u8 = 0;

        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| format!("下载中断: {e}"))?;
            file.write_all(&bytes)
                .await
                .map_err(|e| format!("写入安装包失败: {e}"))?;
            downloaded += bytes.len() as u64;

            let percent = total_bytes
                .filter(|&t| t > 0)
                .map(|t| ((downloaded.saturating_mul(85)) / t).min(85) as u8)
                .unwrap_or(45);

            if percent != last_percent {
                last_percent = percent;
                record_and_emit_progress(
                    &app,
                    &state,
                    InstallProgressPayload {
                        stage: "downloading".to_string(),
                        percent,
                        downloaded_bytes: downloaded,
                        total_bytes,
                        message: format!("正在从镜像源下载 {file_name} ({percent}%)"),
                        file_path: None,
                    },
                );
            }
        }

        file.flush()
            .await
            .map_err(|e| format!("刷盘安装包失败: {e}"))?;
        drop(file);

        // SHA-256 verification against Codex-App-Manager manifest!
        if let Some(exp_hash) = &expected_sha256 {
            record_and_emit_progress(
                &app,
                &state,
                InstallProgressPayload {
                    stage: "verifying".to_string(),
                    percent: 88,
                    downloaded_bytes: downloaded,
                    total_bytes,
                    message: "正在校验官方安装包 SHA-256 完整性...".to_string(),
                    file_path: None,
                },
            );
            let actual_hash = compute_file_sha256_hex(&part_path)
                .map_err(|e| format!("计算 SHA-256 失败: {e}"))?;
            if !actual_hash.eq_ignore_ascii_case(exp_hash) {
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err("安装包 SHA-256 校验未通过，已自动丢弃损坏文件，请重试".to_string());
            }
        }

        tokio::fs::rename(&part_path, &dest_path)
            .await
            .map_err(|e| format!("保存安装包失败: {e}"))?;

        save_cached_installer(&CachedInstallerMeta {
            url,
            file_path: dest_path.to_string_lossy().to_string(),
            file_name,
            size_bytes: downloaded,
            etag,
            downloaded_at: chrono::Utc::now().to_rfc3339(),
        });

        dest_path
    };

    // 4. Perform automatic silent install / in-place update (just like Codex-App-Manager)!
    if is_codex_desktop_running(existing_app_path.as_deref()) {
        record_and_emit_progress(
            &app,
            &state,
            InstallProgressPayload {
                stage: "installing".to_string(),
                percent: 92,
                downloaded_bytes: 0,
                total_bytes: expected_size,
                message: "正在安全关闭旧版 Codex Desktop 以便覆盖更新...".to_string(),
                file_path: Some(target_path.to_string_lossy().to_string()),
            },
        );
        let _ = codex_stop_desktop().await;
    }

    record_and_emit_progress(
        &app,
        &state,
        InstallProgressPayload {
            stage: "installing".to_string(),
            percent: 95,
            downloaded_bytes: 0,
            total_bytes: expected_size,
            message: "正在自动安装 / 更新 Codex Desktop 到应用程序目录...".to_string(),
            file_path: Some(target_path.to_string_lossy().to_string()),
        },
    );

    #[cfg(target_os = "macos")]
    {
        match install_macos_dmg_silently(&target_path, existing_app_path.as_deref()).await {
            Ok(installed_app) => {
                record_and_emit_progress(
                    &app,
                    &state,
                    InstallProgressPayload {
                        stage: "complete".to_string(),
                        percent: 100,
                        downloaded_bytes: 0,
                        total_bytes: expected_size,
                        message: format!(
                            "Codex Desktop 已自动安装更新至 {}",
                            installed_app.display()
                        ),
                        file_path: Some(installed_app.to_string_lossy().to_string()),
                    },
                );
                return Ok(format!(
                    "已自动安装/更新至 {}（无需手动拖拽）",
                    installed_app.display()
                ));
            }
            Err(err) => {
                tracing::warn!("[codex_tools] silent macOS DMG install failed, falling back to open: {err}");
                open::that(&target_path).map_err(|e| {
                    format!("自动安装失败 ({err})，尝试打开 DMG 也失败: {e}")
                })?;
                return Ok(format!(
                    "已下载校验完成，已打开安装包（请手动拖入 Applications）：{}",
                    target_path.display()
                ));
            }
        }
    }

    #[cfg(windows)]
    {
        match install_windows_msix_silently(&target_path).await {
            Ok(()) => {
                record_and_emit_progress(
                    &app,
                    &state,
                    InstallProgressPayload {
                        stage: "complete".to_string(),
                        percent: 100,
                        downloaded_bytes: 0,
                        total_bytes: expected_size,
                        message: "Codex Desktop MSIX 已安装更新完成".to_string(),
                        file_path: Some(target_path.to_string_lossy().to_string()),
                    },
                );
                return Ok("Codex Desktop 已自动安装/更新完成".to_string());
            }
            Err(err) => {
                tracing::warn!("[codex_tools] silent Windows MSIX install failed: {err}");
                let _ = open::that(&target_path);
                return Err(format!("自动安装 MSIX 失败（已打开安装包供手动安装）: {err}"));
            }
        }
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = open::that(&target_path);
        Ok(format!("安装包已下载：{}", target_path.display()))
    }
}

#[tauri::command]
pub async fn codex_launch_desktop() -> Result<String, String> {
    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let codex_entry = desktop_scan
        .apps
        .get("codex-desktop")
        .filter(|a| a.installed);
    let cfg = read_codex_config_summary();
    let loc = inspect_localization_status(
        codex_entry.and_then(|a| a.entry.as_ref()).map(|e| e.path.as_str()),
        &cfg,
    );

    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if let Some(path) = codex_entry
            .and_then(|a| a.entry.as_ref())
            .map(|e| e.path.as_str())
        {
            cmd.arg(path);
        } else {
            cmd.arg("-a").arg("Codex");
        }
        if loc.enabled {
            cmd.env("LANG", "zh_CN.UTF-8")
                .env("LC_ALL", "zh_CN.UTF-8")
                .arg("--args")
                .arg("--lang=zh-CN");
        }
        let status = cmd
            .status()
            .await
            .map_err(|e| format!("启动 Codex Desktop 失败: {e}"))?;
        if !status.success() {
            return Err("未能启动 Codex Desktop，请确认已安装".to_string());
        }
        Ok("已启动 Codex Desktop".to_string())
    }

    #[cfg(windows)]
    {
        let target = codex_entry
            .and_then(|a| a.entry.as_ref())
            .map(|e| windows_start_process_target(&e.path))
            .ok_or_else(|| "未检测到已安装的 Codex Desktop".to_string())?;
        let mut cmd = common::process::env::silent_command("powershell.exe");
        let ps_script = if loc.enabled && !target.starts_with("shell:AppsFolder\\") {
            format!(
                "Start-Process -FilePath '{}' -ArgumentList '--lang=zh-CN'",
                target.replace('\'', "''")
            )
        } else {
            format!("Start-Process -FilePath '{}'", target.replace('\'', "''"))
        };
        let status = cmd
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_script])
            .status()
            .await
            .map_err(|e| format!("启动 Codex Desktop 失败: {e}"))?;
        if !status.success() {
            return Err("未能启动 Codex Desktop".to_string());
        }
        Ok("已启动 Codex Desktop".to_string())
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = (codex_entry, loc);
        Err("当前平台暂不支持启动 Codex Desktop".to_string())
    }
}

#[tauri::command]
pub async fn codex_stop_desktop() -> Result<String, String> {
    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let desktop_path = desktop_scan
        .apps
        .get("codex-desktop")
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone());

    if !is_codex_desktop_running(desktop_path.as_deref()) {
        return Ok("Codex Desktop 当前未运行".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let bundle_stem = desktop_path
            .as_deref()
            .and_then(|p| Path::new(p).file_stem())
            .and_then(|s| s.to_str())
            .unwrap_or("Codex");
        let _ = Command::new("osascript")
            .args([
                "-e",
                &format!("tell application \"{}\" to quit", bundle_stem.replace('"', "\\\"")),
            ])
            .status()
            .await;
        tokio::time::sleep(Duration::from_millis(900)).await;
        if is_codex_desktop_running(desktop_path.as_deref()) {
            let _ = Command::new("pkill").args(["-x", bundle_stem]).status().await;
            tokio::time::sleep(Duration::from_millis(400)).await;
        }
    }

    #[cfg(windows)]
    {
        let _ = common::process::env::silent_command("taskkill")
            .args(["/IM", "Codex.exe", "/T"])
            .status()
            .await;
        tokio::time::sleep(Duration::from_millis(900)).await;
        if is_codex_desktop_running(desktop_path.as_deref()) {
            let _ = common::process::env::silent_command("taskkill")
                .args(["/F", "/IM", "Codex.exe", "/T"])
                .status()
                .await;
        }
    }

    Ok("已请求关闭 Codex Desktop".to_string())
}

struct VerifyRelayOutcome {
    verified: bool,
    warning: Option<String>,
}

async fn verify_relay_key_and_model(
    base_url: &str,
    api_key: &str,
    target_model: &str,
) -> Result<VerifyRelayOutcome, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent(format!("ZhixingAi/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("初始化网络校验客户端失败: {e}"))?;

    let models_url = format!("{}/models", base_url.trim_end_matches('/'));
    let resp = client
        .get(&models_url)
        .header(reqwest::header::AUTHORIZATION, format!("Bearer {api_key}"))
        .send()
        .await
        .map_err(|e| format!("无法连接到中转站（{base_url}）：{e}。请检查网络或切换线路。"))?;

    let status = resp.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err(
            "令牌验证失败（401/403）：该 Key 在当前中转站无效、已停用或不属于该站点。如果是其他中转站的 Key，请在「高级选项」中修改接口地址。"
                .to_string(),
        );
    }
    if status.as_u16() == 404 {
        return Ok(VerifyRelayOutcome {
            verified: false,
            warning: Some("当前地址未提供 /models 检测接口，已直接写入配置".to_string()),
        });
    }
    if !status.is_success() {
        return Err(format!(
            "中转站响应异常（HTTP {}），请稍后重试或切换线路",
            status.as_u16()
        ));
    }

    let body: Value = resp.json().await.unwrap_or(Value::Null);
    let mut model_ids: Vec<String> = Vec::new();
    if let Some(arr) = body.get("data").and_then(Value::as_array) {
        for item in arr {
            if let Some(id) = item.get("id").and_then(Value::as_str) {
                model_ids.push(id.to_string());
            }
        }
    }

    if !model_ids.is_empty() && !model_ids.iter().any(|m| m == target_model) {
        return Ok(VerifyRelayOutcome {
            verified: true,
            warning: Some(format!(
                "Key 验证通过，但当前分组模型目录未列出 {}（可正常使用或在高级选项切换模型）",
                target_model
            )),
        });
    }

    Ok(VerifyRelayOutcome {
        verified: true,
        warning: None,
    })
}

/// Backs up and removes `<codex_dir>/auth.json` when configuring a custom relay provider so
/// stale ChatGPT OAuth tokens or old `OPENAI_API_KEY` entries never override the relay key.
pub(crate) fn backup_and_remove_conflicting_auth_json(codex_dir: &Path) -> Result<bool> {
    let auth_path = codex_dir.join("auth.json");
    if !auth_path.is_file() {
        return Ok(false);
    }
    let backup_dir = codex_dir.join("backups");
    std::fs::create_dir_all(&backup_dir).context("创建认证备份目录失败")?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let backup_target = backup_dir.join(format!("auth.json.relay-sync.{stamp}.bak"));
    std::fs::copy(&auth_path, &backup_target)
        .with_context(|| format!("备份旧认证文件 {} 失败", auth_path.display()))?;
    std::fs::remove_file(&auth_path)
        .with_context(|| format!("移除旧认证文件 {} 失败", auth_path.display()))?;
    Ok(true)
}

#[tauri::command]
pub async fn codex_apply_relay_config(
    request: ApplyRelayConfigRequest,
) -> Result<ApplyRelayConfigResult, String> {
    let api_key = if let Some(manual) = request
        .manual_api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        relay::ensure_sk_prefix(manual)
    } else if let Some(token_id) = request.token_id {
        relay::resolve_full_token_key(token_id, request.fallback_key.as_deref())
            .await
            .map_err(|e| e.to_string())?
    } else {
        return Err("请选择一个中转站令牌或手动输入 API Key".to_string());
    };

    let route_raw = request.route_url.trim().trim_end_matches('/');
    let route_base = if route_raw.is_empty() {
        DEFAULT_RECOMMENDED_ROUTE
    } else {
        route_raw
    };
    if !route_base.starts_with("http://") && !route_base.starts_with("https://") {
        return Err("无效的中转站线路地址（需以 https:// 或 http:// 开头）".to_string());
    }
    let base_url = if route_base.ends_with("/v1") {
        route_base.to_string()
    } else {
        format!("{route_base}/v1")
    };

    let provider_name = request
        .provider_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_PROVIDER_NAME)
        .to_string();

    let requested_model = request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let verify_target_model = requested_model.unwrap_or(DEFAULT_CODEX_MODEL);

    let verify_outcome = if request.skip_verify.unwrap_or(false) {
        VerifyRelayOutcome {
            verified: false,
            warning: None,
        }
    } else {
        verify_relay_key_and_model(&base_url, &api_key, verify_target_model).await?
    };

    let enable_remote_compaction = request.enable_remote_compaction.unwrap_or(true);
    let enable_request_compression = request.enable_request_compression.unwrap_or(true);

    let codex_dir = codex_home_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&codex_dir).map_err(|e| format!("创建 .codex 目录失败: {e}"))?;
    let config_path = codex_dir.join("config.toml");
    let backup_path = backup_file_with_timestamp(&config_path, "relay-sync")
        .map_err(|e| e.to_string())?;

    let existing = std::fs::read_to_string(&config_path).unwrap_or_default();
    let applied = apply_relay_toml(
        &existing,
        &provider_name,
        &base_url,
        &api_key,
        requested_model,
        request.reasoning_effort.as_deref(),
        request.verbosity.as_deref(),
        enable_remote_compaction,
        enable_request_compression,
    )
    .map_err(|e| format!("更新 config.toml 失败: {e}"))?;

    std::fs::write(&config_path, applied.content)
        .map_err(|e| format!("写入 config.toml 失败: {e}"))?;

    if let Err(err) = crate::bundled_skills::sync_bundled_skills_api_key(route_base, &api_key) {
        tracing::warn!("[skills] failed to sync API key to bundled skills: {err}");
    }

    let backed_up_auth_json = backup_and_remove_conflicting_auth_json(&codex_dir)
        .map_err(|e| e.to_string())?;

    let mut session_scan = scan_codex_sessions_sync(&provider_name);
    let mut recovered_threads = 0usize;
    if request.auto_recover_sessions.unwrap_or(true) && session_scan.hidden_threads > 0 {
        if let Ok(rec) = codex_recover_sessions(RecoverSessionsRequest {
            target_provider: Some(provider_name.clone()),
            sync_jsonl: Some(true),
            close_codex_first: Some(false),
        })
        .await
        {
            recovered_threads = rec.sqlite_rows_updated.max(rec.jsonl_files_updated);
            session_scan = scan_codex_sessions_sync(&provider_name);
        }
    }

    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let codex_entry = desktop_scan
        .apps
        .get("codex-desktop")
        .filter(|a| a.installed);
    let codex_installed = codex_entry.is_some();
    let desktop_path = codex_entry
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone());
    let was_running = codex_installed && is_codex_desktop_running(desktop_path.as_deref());

    let mut restarted_codex = false;
    if request.auto_restart_codex.unwrap_or(true) && was_running {
        if codex_quick_launch_desktop(Some(true)).await.is_ok() {
            restarted_codex = true;
        }
    }

    Ok(ApplyRelayConfigResult {
        provider_name,
        base_url,
        config_path: config_path.to_string_lossy().to_string(),
        backup_path: backup_path.map(|p| p.to_string_lossy().to_string()),
        hidden_threads: session_scan.hidden_threads,
        recovered_threads,
        remote_compaction_enabled: enable_remote_compaction,
        request_compression_enabled: enable_request_compression,
        cleaned_auth_conflict: applied.cleaned_auth_conflict || backed_up_auth_json,
        backed_up_auth_json,
        configured_model: applied.configured_model,
        verified: verify_outcome.verified,
        verify_warning: verify_outcome.warning,
        restarted_codex,
        codex_installed,
        codex_running: was_running || restarted_codex,
    })
}

/// Zero-friction 1-click setup for beginners:
/// 1. Reuses or auto-creates an unlimited token in `default`
/// 2. Live-verifies key connectivity & model availability
/// 3. Writes `config.toml` (`gpt-6.3-astra`, relay route, remote compaction v2, request compression)
/// 4. Strips conflicting auth fields & backs up/removes stale `auth.json`
/// 5. Auto-recovers hidden sessions & cleanly restarts Codex Desktop if running
#[tauri::command]
pub async fn codex_one_click_setup(
    request: Option<OneClickSetupRequest>,
) -> Result<OneClickSetupResult, String> {
    let req = request.unwrap_or_default();
    let target_group = req
        .group
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(relay::DEFAULT_CODEX_GROUP)
        .to_string();
    let target_model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_CODEX_MODEL)
        .to_string();
    let target_route = req
        .route_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_RECOMMENDED_ROUTE)
        .to_string();

    let mut steps: Vec<String> = Vec::new();
    let (token_name, token_group, created_new_token, api_key) = if let Some(manual) = req
        .manual_api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        steps.push("使用你提供的自定义 API 令牌".to_string());
        (
            "手动令牌".to_string(),
            "自定义".to_string(),
            false,
            relay::ensure_sk_prefix(manual),
        )
    } else {
        let (tok, full_key, created) =
            relay::ensure_group_token(&target_group, relay::DEFAULT_CODEX_TOKEN_NAME)
                .await
                .map_err(|e| e.to_string())?;
        if created {
            steps.push(format!(
                "已自动创建专属令牌「{}」（分组：{}）",
                tok.name, tok.group
            ));
        } else {
            steps.push(format!(
                "已自动绑定专属令牌「{}」（分组：{}）",
                tok.name, tok.group
            ));
        }
        (tok.name, tok.group, created, full_key)
    };

    let applied = codex_apply_relay_config(ApplyRelayConfigRequest {
        token_id: None,
        fallback_key: None,
        manual_api_key: Some(api_key),
        route_url: target_route,
        provider_name: Some(DEFAULT_PROVIDER_NAME.to_string()),
        model: Some(target_model.clone()),
        reasoning_effort: Some("high".to_string()),
        verbosity: Some("low".to_string()),
        enable_remote_compaction: Some(true),
        enable_request_compression: Some(true),
        skip_verify: req.skip_verify,
        auto_restart_codex: Some(req.auto_restart_codex.unwrap_or(true)),
        auto_recover_sessions: Some(true),
    })
    .await?;

    if applied.verified {
        steps.push("实时连通性验证通过，令牌与加速线路均可正常访问".to_string());
    }
    if !crate::bundled_skills::any_bundled_skill_missing_key() {
        steps.push("已自动内置并配置 5 个常用技能包".to_string());
    }
    steps.push(format!(
        "已写入默认模型 {} 并自动开启远程压缩与防冲突优化",
        applied.configured_model.as_deref().unwrap_or(&target_model)
    ));
    if applied.backed_up_auth_json {
        steps.push("已备份并清理旧版登录认证文件（auth.json），避免覆盖新令牌".to_string());
    }
    if applied.recovered_threads > 0 {
        steps.push(format!(
            "已自动找回 {} 条历史会话记录",
            applied.recovered_threads
        ));
    }
    if applied.restarted_codex {
        steps.push("已自动重启 Codex Desktop，新配置已立即生效".to_string());
    } else if applied.codex_installed {
        steps.push("配置已就绪，点击「立即启动 Codex」即可直接使用".to_string());
    }

    Ok(OneClickSetupResult {
        token_name,
        token_group,
        created_new_token,
        provider_name: applied.provider_name,
        base_url: applied.base_url,
        model: applied.configured_model.unwrap_or(target_model),
        verified: applied.verified,
        verify_warning: applied.verify_warning,
        cleaned_auth_conflict: applied.cleaned_auth_conflict,
        backed_up_auth_json: applied.backed_up_auth_json,
        recovered_threads: applied.recovered_threads,
        restarted_codex: applied.restarted_codex,
        codex_installed: applied.codex_installed,
        codex_running: applied.codex_running,
        steps,
    })
}

struct AppliedRelayToml {
    content: String,
    cleaned_auth_conflict: bool,
    configured_model: Option<String>,
}

fn apply_relay_toml(
    existing: &str,
    provider_name: &str,
    base_url: &str,
    api_key: &str,
    model: Option<&str>,
    reasoning_effort: Option<&str>,
    verbosity: Option<&str>,
    enable_remote_compaction: bool,
    enable_request_compression: bool,
) -> Result<AppliedRelayToml> {
    let mut doc = if existing.trim().is_empty() {
        toml_edit::DocumentMut::new()
    } else {
        existing
            .parse::<toml_edit::DocumentMut>()
            .context("现有 config.toml 语法无法解析")?
    };

    let mut cleaned_auth_conflict = false;
    if let Some((removed_key, _)) = doc.as_table_mut().remove_entry("preferred_auth_method") {
        cleaned_auth_conflict = true;
        if let Some(prefix) = removed_key.leaf_decor().prefix().and_then(|s| s.as_str()) {
            if prefix.contains('#') {
                let existing_prefix = doc
                    .as_table()
                    .decor()
                    .prefix()
                    .and_then(|s| s.as_str())
                    .unwrap_or_default()
                    .to_string();
                doc.as_table_mut()
                    .decor_mut()
                    .set_prefix(format!("{existing_prefix}{prefix}"));
            }
        }
    }

    doc["model_provider"] = toml_edit::value(provider_name);
    if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty()) {
        doc["model"] = toml_edit::value(m);
    } else {
        let existing_model = doc
            .get("model")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if existing_model.is_none() || existing_model == Some("gpt-6.1-sol") {
            doc["model"] = toml_edit::value(DEFAULT_CODEX_MODEL);
        }
    }

    if let Some(effort) = reasoning_effort.map(str::trim).filter(|s| !s.is_empty()) {
        doc["model_reasoning_effort"] = toml_edit::value(effort);
    } else if doc.get("model_reasoning_effort").is_none() {
        doc["model_reasoning_effort"] = toml_edit::value("high");
    }

    if let Some(verb) = verbosity.map(str::trim).filter(|s| !s.is_empty()) {
        doc["model_verbosity"] = toml_edit::value(verb);
    } else if doc.get("model_verbosity").is_none() {
        doc["model_verbosity"] = toml_edit::value("low");
    }

    let configured_model = doc
        .get("model")
        .and_then(|v| v.as_str())
        .map(str::to_string);

    if !doc.contains_key("model_providers") {
        let mut providers = toml_edit::Table::new();
        providers.set_implicit(true);
        doc["model_providers"] = toml_edit::Item::Table(providers);
    }

    let providers_table = doc["model_providers"]
        .as_table_mut()
        .ok_or_else(|| anyhow!("model_providers 不是有效的 TOML 表"))?;

    if !providers_table.contains_key(provider_name) {
        providers_table[provider_name] = toml_edit::Item::Table(toml_edit::Table::new());
    }

    let provider_table = providers_table[provider_name]
        .as_table_mut()
        .ok_or_else(|| anyhow!("model_providers.{provider_name} 不是有效的 TOML 表"))?;
    provider_table["name"] = toml_edit::value("OpenAI");
    provider_table["base_url"] = toml_edit::value(base_url);
    provider_table["wire_api"] = toml_edit::value("responses");

    // Remove all auth fields that can override or clash with custom Authorization Bearer headers.
    for key in [
        "requires_openai_auth",
        "env_key",
        "experimental_bearer_token",
        "bearer_token_env_var",
    ] {
        if provider_table.remove(key).is_some() {
            cleaned_auth_conflict = true;
        }
    }

    if !provider_table.contains_key("http_headers") {
        provider_table["http_headers"] = toml_edit::Item::Table(toml_edit::Table::new());
    }
    if let Some(headers) = provider_table["http_headers"].as_table_mut() {
        headers["Authorization"] = toml_edit::value(format!("Bearer {api_key}"));
    }

    if !provider_table.contains_key("capabilities") {
        provider_table["capabilities"] = toml_edit::Item::Table(toml_edit::Table::new());
    }
    if let Some(capabilities) = provider_table["capabilities"].as_table_mut() {
        capabilities["remote_compaction"] = toml_edit::value(if enable_remote_compaction {
            "v2"
        } else {
            "unsupported"
        });
    }

    if !doc.contains_key("features") {
        doc["features"] = toml_edit::Item::Table(toml_edit::Table::new());
    }
    if let Some(features) = doc["features"].as_table_mut() {
        features["enable_request_compression"] = toml_edit::value(enable_request_compression);
    }

    Ok(AppliedRelayToml {
        content: doc.to_string(),
        cleaned_auth_conflict,
        configured_model,
    })
}

/// Safe equal-length in-place patch for Codex Desktop's `app.asar` i18n feature-flag fallback.
/// Because every replacement preserves exact byte length, ASAR header offsets remain 100% valid.
fn patch_asar_i18n_bytes(bytes: &mut [u8]) -> usize {
    const PATTERNS: &[(&[u8], &[u8])] = &[
        (b"\"enable_i18n\",!1", b"\"enable_i18n\",!0"),
        (b"'enable_i18n',!1", b"'enable_i18n',!0"),
        (b"\"enable_i18n\":!1", b"\"enable_i18n\":!0"),
        (b"enable_i18n:!1", b"enable_i18n:!0"),
        (b"\"enable_i18n\",false", b"\"enable_i18n\",true "),
        (b"'enable_i18n',false", b"'enable_i18n',true "),
        (b"\"enable_i18n\":false", b"\"enable_i18n\":true "),
        (b"enable_i18n:false", b"enable_i18n:true "),
        (b"\"codex_i18n\",!1", b"\"codex_i18n\",!0"),
        (b"'codex_i18n',!1", b"'codex_i18n',!0"),
        (b"\"codex_i18n\":!1", b"\"codex_i18n\":!0"),
        (b"\"codex_i18n\",false", b"\"codex_i18n\",true "),
        (b"\"codex_i18n\":false", b"\"codex_i18n\":true "),
        (b"\"desktop_i18n\",!1", b"\"desktop_i18n\",!0"),
        (b"\"desktop_i18n\",false", b"\"desktop_i18n\",true "),
    ];

    let mut total_replaced = 0usize;
    for (needle, replacement) in PATTERNS {
        debug_assert_eq!(needle.len(), replacement.len());
        if bytes.len() < needle.len() {
            continue;
        }
        let mut idx = 0usize;
        while idx + needle.len() <= bytes.len() {
            if &bytes[idx..idx + needle.len()] == *needle {
                bytes[idx..idx + needle.len()].copy_from_slice(replacement);
                total_replaced += 1;
                idx += needle.len();
            } else {
                idx += 1;
            }
        }
    }
    total_replaced
}

/// Computes Electron's ASAR header SHA-256 hex digest (header JSON bytes after the 16-byte pickle header).
fn compute_asar_header_sha256(asar_bytes: &[u8]) -> Option<String> {
    if asar_bytes.len() < 16 {
        return None;
    }
    let header_json_len = u32::from_le_bytes(asar_bytes[12..16].try_into().ok()?) as usize;
    let end = 16usize.checked_add(header_json_len)?;
    if end > asar_bytes.len() {
        return None;
    }
    let digest = Sha256::digest(&asar_bytes[16..end]);
    Some(
        digest
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>(),
    )
}

#[cfg(target_os = "macos")]
async fn refresh_macos_asar_integrity_and_sign(asar_path: &Path, asar_bytes: &[u8]) -> Result<Vec<String>> {
    let mut notes = Vec::new();
    let Some(app_bundle) = asar_path
        .parent()
        .and_then(Path::parent)
        .and_then(Path::parent)
    else {
        return Ok(notes);
    };

    let info_plist = app_bundle.join("Contents").join("Info.plist");
    if info_plist.is_file() {
        let plist_bak = asar_backup_path(&info_plist);
        if !plist_bak.is_file() {
            let _ = std::fs::copy(&info_plist, &plist_bak);
        }
        if let Some(hash) = compute_asar_header_sha256(asar_bytes) {
            let _ = Command::new("/usr/libexec/PlistBuddy")
                .args([
                    "-c",
                    &format!("Set :ElectronAsarIntegrity:Resources/app.asar:hash {hash}"),
                    info_plist.to_string_lossy().as_ref(),
                ])
                .status()
                .await;
            notes.push("已同步更新 Info.plist ASAR 完整性校验哈希".to_string());
        }
    }

    let sign_status = Command::new("codesign")
        .args([
            "--force",
            "--deep",
            "--sign",
            "-",
            app_bundle.to_string_lossy().as_ref(),
        ])
        .status()
        .await;
    if sign_status.map(|s| s.success()).unwrap_or(false) {
        notes.push("已完成本地 ad-hoc 重签名".to_string());
    }

    Ok(notes)
}

fn update_global_state_locale(enable: bool) -> Result<String> {
    let codex_dir = codex_home_dir()?;
    std::fs::create_dir_all(&codex_dir).context("创建 .codex 目录失败")?;
    let state_path = codex_global_state_path()?;
    let _ = backup_file_with_timestamp(&state_path, "i18n");

    let mut root: Value = if state_path.is_file() {
        let raw = std::fs::read_to_string(&state_path).unwrap_or_else(|_| "{}".to_string());
        serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({}))
    } else {
        serde_json::json!({})
    };

    let obj = root
        .as_object_mut()
        .ok_or_else(|| anyhow!(".codex-global-state.json 根对象格式异常"))?;

    if enable {
        obj.insert(
            "localeOverride".to_string(),
            Value::String("zh-CN".to_string()),
        );
        let persisted = obj
            .entry("electron-persisted-atom-state".to_string())
            .or_insert_with(|| serde_json::json!({}));
        if let Some(map) = persisted.as_object_mut() {
            map.insert(
                "localeOverride".to_string(),
                Value::String("zh-CN".to_string()),
            );
        }
    } else {
        obj.remove("localeOverride");
        if let Some(map) = obj
            .get_mut("electron-persisted-atom-state")
            .and_then(Value::as_object_mut)
        {
            map.remove("localeOverride");
        }
    }

    let formatted = serde_json::to_string_pretty(&root)?;
    std::fs::write(&state_path, formatted).context("写入 .codex-global-state.json 失败")?;
    Ok(if enable {
        "已写入 .codex-global-state.json 语言偏好 (localeOverride = zh-CN)".to_string()
    } else {
        "已清除 .codex-global-state.json 中的中文语言覆盖".to_string()
    })
}

fn update_config_toml_locale(enable: bool) -> Result<String> {
    let config_path = codex_config_path()?;
    if !config_path.is_file() && !enable {
        return Ok("未发现 config.toml 中的语言配置，无需清理".to_string());
    }
    let _ = backup_file_with_timestamp(&config_path, "i18n");
    let existing = std::fs::read_to_string(&config_path).unwrap_or_default();
    let mut doc = if existing.trim().is_empty() {
        toml_edit::DocumentMut::new()
    } else {
        existing
            .parse::<toml_edit::DocumentMut>()
            .context("解析 config.toml 失败")?
    };

    if enable {
        if !doc.contains_key("desktop") {
            doc["desktop"] = toml_edit::Item::Table(toml_edit::Table::new());
        }
        if let Some(desktop) = doc["desktop"].as_table_mut() {
            desktop["localeOverride"] = toml_edit::value("zh-CN");
        }
    } else if let Some(desktop) = doc.get_mut("desktop").and_then(|v| v.as_table_mut()) {
        desktop.remove("localeOverride");
        desktop.remove("locale_override");
    }

    std::fs::write(&config_path, doc.to_string()).context("写入 config.toml 失败")?;
    Ok(if enable {
        "已在 config.toml 中开启 [desktop] localeOverride = \"zh-CN\"".to_string()
    } else {
        "已从 config.toml 移除语言覆盖配置".to_string()
    })
}

#[tauri::command]
pub async fn codex_set_localization(enable: bool) -> Result<LocalizationActionResult, String> {
    let mut steps = Vec::new();
    let mut warning = None;
    let mut asar_patched = false;

    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let desktop_path = desktop_scan
        .apps
        .get("codex-desktop")
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.as_str());

    let was_running = is_codex_desktop_running(desktop_path);
    if was_running {
        let _ = codex_stop_desktop().await;
        steps.push("已先退出运行中的 Codex Desktop 进程".to_string());
    }

    steps.push(update_global_state_locale(enable).map_err(|e| e.to_string())?);
    steps.push(update_config_toml_locale(enable).map_err(|e| e.to_string())?);

    if let Some(asar_path) = find_codex_app_asar(desktop_path) {
        let backup_path = asar_backup_path(&asar_path);
        if enable {
            if !is_path_writable(&asar_path) {
                warning = Some(format!(
                    "已写入中文语言配置，但 {} 无写入权限（如在 /Applications 下请先复制到 ~/Applications 或使用管理员权限），启动时将自动携带 --lang=zh-CN。",
                    asar_path.display()
                ));
            } else {
                let mut bytes = std::fs::read(&asar_path)
                    .map_err(|e| format!("读取 app.asar 失败: {e}"))?;
                let replaced = patch_asar_i18n_bytes(&mut bytes);
                if replaced > 0 {
                    if !backup_path.is_file() {
                        std::fs::copy(&asar_path, &backup_path)
                            .map_err(|e| format!("备份原版 app.asar 失败: {e}"))?;
                        steps.push(format!("已备份原版 app.asar 至 {}", backup_path.display()));
                    }
                    std::fs::write(&asar_path, &bytes)
                        .map_err(|e| format!("写入汉化补丁失败: {e}"))?;
                    asar_patched = true;
                    steps.push(format!(
                        "已对 app.asar 执行无损等长补丁（解锁 {replaced} 处内置中文门控开关）"
                    ));
                    #[cfg(target_os = "macos")]
                    {
                        if let Ok(mac_notes) =
                            refresh_macos_asar_integrity_and_sign(&asar_path, &bytes).await
                        {
                            steps.extend(mac_notes);
                        }
                    }
                } else {
                    steps.push(
                        "当前版本 app.asar 未命中旧版英文锁定开关，已通过官方 localeOverride + --lang=zh-CN 启用中文"
                            .to_string(),
                    );
                }
            }
        } else if backup_path.is_file() {
            if is_path_writable(&asar_path) {
                std::fs::copy(&backup_path, &asar_path)
                    .map_err(|e| format!("还原原版 app.asar 失败: {e}"))?;
                let _ = std::fs::remove_file(&backup_path);
                steps.push("已从备份还原原版 app.asar".to_string());

                #[cfg(target_os = "macos")]
                if let Some(app_bundle) = asar_path
                    .parent()
                    .and_then(Path::parent)
                    .and_then(Path::parent)
                {
                    let info_plist = app_bundle.join("Contents").join("Info.plist");
                    let plist_bak = asar_backup_path(&info_plist);
                    if plist_bak.is_file() {
                        let _ = std::fs::copy(&plist_bak, &info_plist);
                        let _ = std::fs::remove_file(&plist_bak);
                        steps.push("已还原原版 Info.plist".to_string());
                    }
                }
            } else {
                warning = Some("原版 app.asar 备份存在，但当前没有写回权限".to_string());
            }
        }
    } else {
        steps.push("未检测到本机已安装的 Codex Desktop，仅更新了 ~/.codex 语言偏好（安装后即可生效）".to_string());
    }

    Ok(LocalizationActionResult {
        enabled: enable,
        asar_patched,
        needs_restart: was_running || desktop_path.is_some(),
        steps,
        warning,
    })
}

#[tauri::command]
pub async fn codex_scan_sessions() -> Result<CodexSessionScanResult, String> {
    let cfg = read_codex_config_summary();
    Ok(scan_codex_sessions_sync(&cfg.active_provider))
}

fn rewrite_jsonl_provider(path: &Path, target_provider: &str) -> Result<bool> {
    let file = File::open(path)?;
    let mut reader = BufReader::new(file);
    let mut first_line = String::new();
    let bytes_read = reader.read_line(&mut first_line)?;
    if bytes_read == 0 {
        return Ok(false);
    }

    let trimmed = first_line.trim_end_matches(['\r', '\n']);
    let Ok(mut val) = serde_json::from_str::<Value>(trimmed) else {
        return Ok(false);
    };

    if val.get("type").and_then(Value::as_str) != Some("session_meta") {
        return Ok(false);
    }

    let Some(payload) = val.get_mut("payload").and_then(Value::as_object_mut) else {
        return Ok(false);
    };

    let current = payload
        .get("model_provider")
        .and_then(Value::as_str)
        .unwrap_or("");
    if current == target_provider {
        return Ok(false);
    }

    payload.insert(
        "model_provider".to_string(),
        Value::String(target_provider.to_string()),
    );
    let updated_first_line = serde_json::to_string(&val)?;

    let tmp_path = path.with_extension("jsonl.vibewbz.tmp");
    {
        let out_file = File::create(&tmp_path)?;
        let mut writer = BufWriter::new(out_file);
        writer.write_all(updated_first_line.as_bytes())?;
        writer.write_all(b"\n")?;
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            writer.write_all(&buf[..n])?;
        }
        writer.flush()?;
    }

    std::fs::rename(&tmp_path, path)?;
    Ok(true)
}

fn sync_jsonl_directory(dir: &Path, target_provider: &str) -> usize {
    if !dir.is_dir() {
        return 0;
    }
    let mut updated = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl") {
                if let Ok(true) = rewrite_jsonl_provider(&path, target_provider) {
                    updated += 1;
                }
            }
        }
    }
    updated
}

#[tauri::command]
pub async fn codex_recover_sessions(
    request: RecoverSessionsRequest,
) -> Result<RecoverSessionsResult, String> {
    let cfg = read_codex_config_summary();
    let target_provider = request
        .target_provider
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&cfg.active_provider)
        .to_string();
    let sync_jsonl = request.sync_jsonl.unwrap_or(true);
    let close_first = request.close_codex_first.unwrap_or(true);

    if close_first {
        let desktop_scan = desktop_detection::scan_desktop_apps().await;
        let desktop_path = desktop_scan
            .apps
            .get("codex-desktop")
            .and_then(|a| a.entry.as_ref())
            .map(|e| e.path.as_str());
        if is_codex_desktop_running(desktop_path) {
            let _ = codex_stop_desktop().await;
        }
    }

    let codex_dir = codex_home_dir().map_err(|e| e.to_string())?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let backup_dir = codex_dir
        .join("backups")
        .join(format!("sessions-{stamp}"));
    std::fs::create_dir_all(&backup_dir).map_err(|e| format!("创建会话备份目录失败: {e}"))?;

    let db_paths = candidate_state_db_paths();
    let mut sqlite_files_updated = 0usize;
    let mut sqlite_rows_updated = 0usize;
    let mut previous_providers = Vec::new();
    let mut warning = None;

    for db_path in &db_paths {
        // Backup sqlite + wal + shm before any write.
        let file_name = db_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("state_5.sqlite");
        let _ = std::fs::copy(db_path, backup_dir.join(file_name));
        for suffix in ["-wal", "-shm"] {
            let sidecar = PathBuf::from(format!("{}{suffix}", db_path.display()));
            if sidecar.is_file() {
                let _ = std::fs::copy(&sidecar, backup_dir.join(format!("{file_name}{suffix}")));
            }
        }

        let mut conn = Connection::open(db_path)
            .map_err(|e| format!("打开数据库 {} 失败: {e}", db_path.display()))?;
        let _ = conn.busy_timeout(Duration::from_secs(5));

        // Verify integrity before mutating.
        let integrity: String = conn
            .query_row("PRAGMA integrity_check;", [], |row| row.get(0))
            .unwrap_or_else(|_| "error".to_string());
        if integrity != "ok" {
            warning = Some(format!(
                "检测到 {} 完整性异常 ({integrity})，已完整备份至 {}",
                db_path.display(),
                backup_dir.display()
            ));
            continue;
        }

        if let Ok(mut stmt) = conn.prepare(
            "SELECT DISTINCT model_provider FROM threads WHERE model_provider != ?1",
        ) {
            if let Ok(rows) = stmt.query_map([&target_provider], |row| row.get::<_, String>(0)) {
                for p in rows.flatten() {
                    if !previous_providers.contains(&p) {
                        previous_providers.push(p);
                    }
                }
            }
        }

        let tx = conn
            .transaction()
            .map_err(|e| format!("开启数据库事务失败: {e}"))?;
        let changed = tx
            .execute(
                "UPDATE threads SET model_provider = ?1 WHERE model_provider != ?1",
                [&target_provider],
            )
            .map_err(|e| format!("更新历史会话端点失败: {e}"))?;
        tx.commit().map_err(|e| format!("提交数据库事务失败: {e}"))?;
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

        sqlite_rows_updated += changed;
        if changed > 0 {
            sqlite_files_updated += 1;
        }
    }

    let mut jsonl_files_updated = 0usize;
    if sync_jsonl {
        jsonl_files_updated += sync_jsonl_directory(&codex_dir.join("sessions"), &target_provider);
        jsonl_files_updated +=
            sync_jsonl_directory(&codex_dir.join("archived_sessions"), &target_provider);
    }

    Ok(RecoverSessionsResult {
        target_provider,
        sqlite_files_updated,
        sqlite_rows_updated,
        jsonl_files_updated,
        backup_dir: backup_dir.to_string_lossy().to_string(),
        previous_providers,
        warning,
    })
}

fn quick_launch_settings_path() -> Result<PathBuf> {
    Ok(home_dir()?.join(".vibewbz").join("quick-launch.json"))
}

fn load_quick_launch_settings() -> QuickLaunchSettings {
    let Ok(path) = quick_launch_settings_path() else {
        return QuickLaunchSettings::default();
    };
    let Ok(raw) = std::fs::read_to_string(path) else {
        return QuickLaunchSettings::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn persist_quick_launch_settings(settings: &QuickLaunchSettings) -> Result<()> {
    let path = quick_launch_settings_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let payload = serde_json::to_string_pretty(settings)?;
    std::fs::write(path, payload)?;
    Ok(())
}

fn apply_quick_launch_global_state(settings: &QuickLaunchSettings) -> Result<Vec<String>> {
    if !settings.lite_pet_mode && !settings.disable_trace_disk_write {
        return Ok(Vec::new());
    }
    let codex_dir = codex_home_dir()?;
    std::fs::create_dir_all(&codex_dir)?;
    let state_path = codex_global_state_path()?;
    let mut root: Value = if state_path.is_file() {
        let raw = std::fs::read_to_string(&state_path).unwrap_or_else(|_| "{}".to_string());
        serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({}))
    } else {
        serde_json::json!({})
    };

    let Some(obj) = root.as_object_mut() else {
        return Ok(Vec::new());
    };

    let mut applied = Vec::new();
    let mut dirty = false;

    if settings.lite_pet_mode {
        if obj.get("electron-avatar-overlay-open").and_then(Value::as_bool) != Some(false) {
            obj.insert("electron-avatar-overlay-open".to_string(), Value::Bool(false));
            dirty = true;
        }
        applied.push("已开启精简宠物模式（跳过桌面宠物浮窗预加载）".to_string());
    }

    if settings.disable_trace_disk_write {
        if obj.get("electron-desktop-otraces-sample-rate").and_then(Value::as_i64) != Some(0) {
            obj.insert(
                "electron-desktop-otraces-sample-rate".to_string(),
                serde_json::json!(0),
            );
            dirty = true;
        }
        if obj.get("electron-internal-update-cdn-enabled").and_then(Value::as_bool) != Some(false) {
            obj.insert(
                "electron-internal-update-cdn-enabled".to_string(),
                Value::Bool(false),
            );
            dirty = true;
        }
        applied.push("已关闭启动期 Trace 采样写盘与阻塞式更新 CDN 检测".to_string());
    }

    if dirty {
        let formatted = serde_json::to_string_pretty(&root)?;
        std::fs::write(&state_path, formatted)?;
    }

    Ok(applied)
}

fn clean_stale_codex_temp_files() -> (usize, u64) {
    let Ok(codex_dir) = codex_home_dir() else {
        return (0, 0);
    };
    let mut files_removed = 0usize;
    let mut bytes_freed = 0u64;

    // 1. Remove leftover atomic tmp files (`..codex-global-state.json.tmp-*`) in ~/.codex
    if let Ok(entries) = std::fs::read_dir(&codex_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if path.is_file() && name.starts_with("..codex-global-state.json.tmp-") {
                let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
                if std::fs::remove_file(&path).is_ok() {
                    files_removed += 1;
                    bytes_freed += sz;
                }
            }
        }
    }

    // 2. Remove stale files (> 12h old) inside ~/.codex/tmp and ~/.codex/log
    let cutoff = std::time::SystemTime::now()
        .checked_sub(Duration::from_secs(12 * 3600))
        .unwrap_or(std::time::UNIX_EPOCH);

    for sub in ["tmp", "log"] {
        let dir = codex_dir.join(sub);
        if !dir.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let Ok(md) = entry.metadata() else { continue };
                let modified = md.modified().unwrap_or(std::time::UNIX_EPOCH);
                if modified < cutoff {
                    let sz = md.len();
                    if std::fs::remove_file(&path).is_ok() {
                        files_removed += 1;
                        bytes_freed += sz;
                    }
                }
            }
        }
    }

    // 3. Remove pending Crashpad .dmp reports on macOS if present
    #[cfg(target_os = "macos")]
    if let Ok(home) = home_dir() {
        for app_dir in ["Codex", "ChatGPT"] {
            let crashpad_pending = home
                .join("Library")
                .join("Application Support")
                .join(app_dir)
                .join("Crashpad")
                .join("pending");
            if let Ok(entries) = std::fs::read_dir(&crashpad_pending) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("dmp") {
                        let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
                        if std::fs::remove_file(&path).is_ok() {
                            files_removed += 1;
                            bytes_freed += sz;
                        }
                    }
                }
            }
        }
    }

    (files_removed, bytes_freed)
}

#[tauri::command]
pub fn codex_get_quick_launch_settings() -> QuickLaunchSettings {
    load_quick_launch_settings()
}

#[tauri::command]
pub fn codex_save_quick_launch_settings(
    settings: QuickLaunchSettings,
) -> Result<QuickLaunchSettings, String> {
    persist_quick_launch_settings(&settings).map_err(|e| format!("保存快速启动配置失败: {e}"))?;
    let _ = apply_quick_launch_global_state(&settings);
    Ok(settings)
}

#[tauri::command]
pub async fn codex_quick_launch_desktop(
    override_relaunch: Option<bool>,
) -> Result<QuickLaunchReport, String> {
    let started = std::time::Instant::now();
    let settings = load_quick_launch_settings();
    let mut steps = Vec::new();

    let desktop_scan = desktop_detection::scan_desktop_apps().await;
    let codex_entry = desktop_scan
        .apps
        .get("codex-desktop")
        .filter(|a| a.installed);
    let desktop_path = codex_entry
        .and_then(|a| a.entry.as_ref())
        .map(|e| e.path.clone())
        .ok_or_else(|| "未检测到本机 Codex Desktop，请先点击「安装与更新」完成安装".to_string())?;

    let should_relaunch = override_relaunch.unwrap_or(settings.relaunch_if_running);
    if should_relaunch && is_codex_desktop_running(Some(&desktop_path)) {
        let _ = codex_stop_desktop().await;
        steps.push("已安全关闭旧的 Codex 实例以避免启动锁冲突".to_string());
    }

    if let Ok(state_steps) = apply_quick_launch_global_state(&settings) {
        steps.extend(state_steps);
    }

    let (cleaned_files, cleaned_bytes) = if settings.clean_stale_temp_on_launch {
        let (f, b) = clean_stale_codex_temp_files();
        if f > 0 {
            let kb = (b as f64) / 1024.0;
            let size_label = if kb >= 1024.0 {
                format!("{:.1} MB", kb / 1024.0)
            } else {
                format!("{:.0} KB", kb.max(1.0))
            };
            steps.push(format!("已清理 {f} 个冗余临时文件 / 崩溃日志（释放 {size_label}）"));
        } else {
            steps.push("启动前缓存体检通过（无冗余临时文件）".to_string());
        }
        (f, b)
    } else {
        (0, 0)
    };

    let cfg = read_codex_config_summary();
    let loc = inspect_localization_status(Some(&desktop_path), &cfg);
    let mut extra_args: Vec<&str> = vec!["--disable-background-timer-throttling"];
    if loc.enabled {
        extra_args.push("--lang=zh-CN");
    }
    if settings.disable_gpu_rendering {
        extra_args.push("--disable-gpu");
        steps.push("已启用兼容渲染模式（--disable-gpu）".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        cmd.arg(&desktop_path);
        if loc.enabled {
            cmd.env("LANG", "zh_CN.UTF-8")
                .env("LC_ALL", "zh_CN.UTF-8");
        }
        if !extra_args.is_empty() {
            cmd.arg("--args");
            for arg in &extra_args {
                cmd.arg(arg);
            }
        }
        let status = cmd
            .status()
            .await
            .map_err(|e| format!("快速启动 Codex Desktop 失败: {e}"))?;
        if !status.success() {
            return Err("拉起 Codex Desktop 失败，请确认应用完整可用".to_string());
        }
    }

    #[cfg(windows)]
    {
        let launch_target = windows_start_process_target(&desktop_path);
        let ps_script = if launch_target.starts_with("shell:AppsFolder\\") {
            format!(
                "Start-Process -FilePath '{}'",
                launch_target.replace('\'', "''")
            )
        } else {
            let arg_list = extra_args
                .iter()
                .map(|a| format!("'{}'", a.replace('\'', "''")))
                .collect::<Vec<_>>()
                .join(", ");
            format!(
                "Start-Process -FilePath '{}' -ArgumentList @({})",
                launch_target.replace('\'', "''"),
                arg_list
            )
        };
        let status = common::process::env::silent_command("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_script])
            .status()
            .await
            .map_err(|e| format!("快速启动 Codex Desktop 失败: {e}"))?;
        if !status.success() {
            return Err("拉起 Codex Desktop 失败".to_string());
        }
    }

    steps.push(format!("已快速拉起 Codex Desktop ({desktop_path})"));

    Ok(QuickLaunchReport {
        app_path: desktop_path,
        elapsed_ms: started.elapsed().as_millis() as u64,
        cleaned_files,
        cleaned_bytes,
        steps,
    })
}

#[tauri::command]
pub async fn codex_open_config_dir() -> Result<String, String> {
    let dir = codex_home_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建 .codex 目录失败: {e}"))?;
    open::that(&dir).map_err(|e| format!("打开目录失败: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn codex_export_diagnostics() -> Result<DiagnosticsExportResult, String> {
    let overview = codex_get_overview().await?;
    let routes = relay::relay_check_routes(None).await.unwrap_or_default();

    let report = serde_json::json!({
        "exportedAt": chrono::Utc::now().to_rfc3339(),
        "appVersion": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "codexOverview": overview,
        "relayRoutes": routes,
    });

    let out_dir = home_dir()
        .map(|h| h.join("Desktop"))
        .ok()
        .filter(|p| p.is_dir())
        .or_else(|| home_dir().ok().map(|h| h.join("Downloads")).filter(|p| p.is_dir()))
        .unwrap_or_else(std::env::temp_dir);

    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let out_file = out_dir.join(format!("vibewbz-diagnostics-{stamp}.json"));
    let content = serde_json::to_string_pretty(&report)
        .map_err(|e| format!("生成诊断报告失败: {e}"))?;
    std::fs::write(&out_file, content).map_err(|e| format!("保存诊断报告失败: {e}"))?;
    let _ = open::that(&out_dir);

    Ok(DiagnosticsExportResult {
        file_path: out_file.to_string_lossy().to_string(),
    })
}

/// Normalizes a Windows desktop app target for `Start-Process`:
/// MSIX/Store AppIDs (containing `!` without path separators) are prefixed with `shell:AppsFolder\`.
#[cfg_attr(not(windows), allow(dead_code))]
fn windows_start_process_target(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.contains('!')
        && !trimmed.contains('\\')
        && !trimmed.contains('/')
        && !trimmed.to_ascii_lowercase().starts_with("shell:")
    {
        format!("shell:AppsFolder\\{trimmed}")
    } else {
        trimmed.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_length_asar_patch_preserves_length_and_unlocks_gate() {
        let mut sample = br#"const a = gate("enable_i18n",!1); const b = {enable_i18n:false};"#.to_vec();
        let original_len = sample.len();
        let count = patch_asar_i18n_bytes(&mut sample);
        assert_eq!(count, 2);
        assert_eq!(sample.len(), original_len);
        assert_eq!(
            std::str::from_utf8(&sample).unwrap(),
            r#"const a = gate("enable_i18n",!0); const b = {enable_i18n:true };"#
        );
    }

    #[test]
    fn apply_relay_toml_preserves_comments_and_writes_provider_with_remote_compaction() {
        let initial = "# user comment\npreferred_auth_method = \"chatgpt\"\n\n[model_providers.WBZ]\nrequires_openai_auth = true\nenv_key = \"OPENAI_API_KEY\"\n";
        let applied = apply_relay_toml(
            initial,
            "WBZ",
            "https://ai.doysin.com/v1",
            "sk-test1234567890",
            None,
            None,
            None,
            true,
            true,
        )
        .unwrap();
        assert!(applied.cleaned_auth_conflict);
        assert_eq!(applied.configured_model.as_deref(), Some("gpt-6.3-astra"));
        assert!(applied.content.contains("# user comment"));
        assert!(applied.content.contains("model_provider = \"WBZ\""));
        assert!(applied.content.contains("model = \"gpt-6.3-astra\""));
        assert!(applied.content.contains("model_reasoning_effort = \"high\""));
        assert!(applied.content.contains("model_verbosity = \"low\""));
        assert!(applied.content.contains("base_url = \"https://ai.doysin.com/v1\""));
        assert!(applied.content.contains("Authorization = \"Bearer sk-test1234567890\""));
        assert!(!applied.content.contains("requires_openai_auth"));
        assert!(!applied.content.contains("env_key"));
        assert!(!applied.content.contains("preferred_auth_method"));
        assert!(applied.content.contains("remote_compaction = \"v2\""));
        assert!(applied.content.contains("enable_request_compression = true"));
    }

    #[test]
    fn legacy_relay_detection_and_model_upgrade_work() {
        assert!(is_legacy_relay_base_url("https://cdn-ai.939593.xyz/v1"));
        assert!(is_legacy_relay_base_url("https://ai.939593.xyz/v1"));
        assert!(!is_legacy_relay_base_url("https://ai.doysin.com/v1"));

        let legacy = "model = \"gpt-6.1-sol\"\n";
        let applied = apply_relay_toml(
            legacy,
            "WBZ",
            "https://ai.doysin.com/v1",
            "sk-test1234567890",
            None,
            None,
            None,
            true,
            true,
        )
        .unwrap();
        assert_eq!(applied.configured_model.as_deref(), Some("gpt-6.3-astra"));
        assert!(applied.content.contains("model = \"gpt-6.3-astra\""));
    }

    #[test]
    fn windows_start_process_target_prefixes_msix_app_id_only() {
        assert_eq!(
            windows_start_process_target("OpenAI.Codex_2p2nqsd0c76g0!App"),
            "shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App"
        );
        assert_eq!(
            windows_start_process_target(r"C:\Users\Alice\AppData\Local\Programs\Codex\Codex.exe"),
            r"C:\Users\Alice\AppData\Local\Programs\Codex\Codex.exe"
        );
    }

    #[test]
    fn backup_and_remove_conflicting_auth_json_moves_file_to_backups() {
        let dir = std::env::temp_dir().join(format!("vibewbz-auth-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let auth_path = dir.join("auth.json");
        std::fs::write(&auth_path, "{\"auth_mode\":\"chatgpt\"}").unwrap();

        let removed = backup_and_remove_conflicting_auth_json(&dir).unwrap();
        assert!(removed);
        assert!(!auth_path.exists());
        assert!(dir.join("backups").is_dir());

        let removed_again = backup_and_remove_conflicting_auth_json(&dir).unwrap();
        assert!(!removed_again);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rewrite_jsonl_provider_updates_first_line_and_preserves_rest() {
        let dir = std::env::temp_dir().join(format!("vibewbz-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("rollout-test.jsonl");
        let content = "{\"type\":\"session_meta\",\"payload\":{\"id\":\"1\",\"model_provider\":\"openai\"}}\n{\"type\":\"message\",\"text\":\"hello\"}\n";
        std::fs::write(&path, content).unwrap();

        let changed = rewrite_jsonl_provider(&path, "WBZ").unwrap();
        assert!(changed);
        let updated = std::fs::read_to_string(&path).unwrap();
        let lines: Vec<&str> = updated.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].contains("\"model_provider\":\"WBZ\""));
        assert_eq!(lines[1], "{\"type\":\"message\",\"text\":\"hello\"}");

        let changed_again = rewrite_jsonl_provider(&path, "WBZ").unwrap();
        assert!(!changed_again);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
