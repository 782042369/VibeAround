use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const DESKTOP_DETECTION_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAppDetectionFile {
    pub schema_version: u32,
    pub platform: String,
    pub scanned_at_unix_ms: u128,
    pub apps: BTreeMap<String, DesktopAppDetection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAppDetection {
    pub installed: bool,
    pub launch_command: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<DesktopAppEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAppEntry {
    pub app_name: String,
    pub path: String,
    pub source: String,
    pub source_label: String,
}

pub async fn scan_desktop_apps() -> DesktopAppDetectionFile {
    let mut apps = BTreeMap::new();
    for agent in crate::runtime::resources::AGENTS.iter() {
        if !agent.direct_only || !agent.supports_current_platform() {
            continue;
        }
        let launch_command = agent.pty_command_for_current_platform().to_string();
        let entry = match desktop_app_name(&launch_command) {
            Some(app_name) => desktop_app_entry(&agent.id, &app_name).await,
            None => None,
        };
        apps.insert(
            agent.id.clone(),
            DesktopAppDetection {
                installed: entry.is_some(),
                launch_command,
                entry,
            },
        );
    }
    DesktopAppDetectionFile {
        schema_version: DESKTOP_DETECTION_SCHEMA_VERSION,
        platform: current_platform().to_string(),
        scanned_at_unix_ms: now_unix_ms(),
        apps,
    }
}

async fn desktop_app_entry(agent_id: &str, app_name: &str) -> Option<DesktopAppEntry> {
    let (path, source, source_label) = if cfg!(target_os = "macos") {
        macos_application_entry(agent_id, app_name).await?
    } else if cfg!(windows) {
        windows_application_entry(app_name).await?
    } else {
        return None;
    };
    Some(DesktopAppEntry {
        app_name: app_name.to_string(),
        path,
        source,
        source_label,
    })
}

fn desktop_app_name(command: &str) -> Option<String> {
    let command = command.trim();
    if cfg!(target_os = "macos") {
        return command
            .strip_prefix("open -a ")
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(|name| name.trim_matches('"').to_string());
    }
    if cfg!(windows) {
        return command
            .strip_prefix("Start-Process ")
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(|name| name.trim_matches('"').to_string());
    }
    None
}

async fn macos_application_entry(
    agent_id: &str,
    app_name: &str,
) -> Option<(String, String, String)> {
    for path in macos_application_candidate_paths(app_name) {
        if path.is_dir() {
            return Some((
                normalize_app_path(&path),
                "macos_applications_dir".to_string(),
                "macOS Applications directory".to_string(),
            ));
        }
    }

    // Newer OpenAI Codex Desktop builds ship as ChatGPT.app with CFBundleIdentifier = com.openai.codex.
    if agent_id == "codex-desktop" {
        for path in macos_application_candidate_paths("ChatGPT") {
            if is_macos_codex_desktop_bundle(&path) {
                return Some((
                    normalize_app_path(&path),
                    "macos_bundle_id".to_string(),
                    "macOS Applications (com.openai.codex)".to_string(),
                ));
            }
        }
        let bundle_query =
            "kMDItemContentTypeTree == 'com.apple.application-bundle' && kMDItemCFBundleIdentifier == 'com.openai.codex'";
        if let Some(path) = command_stdout_line("mdfind", &[bundle_query])
            .await
            .filter(|path| path.ends_with(".app"))
        {
            return Some((
                path.trim_end_matches('/').to_string(),
                "macos_spotlight_bundle_id".to_string(),
                "macOS Spotlight (com.openai.codex)".to_string(),
            ));
        }
    }

    let bundle_name = macos_app_bundle_name(app_name);
    let query = format!(
        "kMDItemContentTypeTree == 'com.apple.application-bundle' && kMDItemFSName == {}",
        mdfind_string(&bundle_name)
    );
    let path = command_stdout_line("mdfind", &[&query])
        .await
        .filter(|path| path.ends_with(".app"))?;
    Some((
        path.trim_end_matches('/').to_string(),
        "macos_spotlight".to_string(),
        "macOS Spotlight".to_string(),
    ))
}

fn is_macos_codex_desktop_bundle(app_path: &Path) -> bool {
    if !app_path.is_dir() {
        return false;
    }
    let resources = app_path.join("Contents").join("Resources");
    if resources.join("com.openai.codex.manifest").exists()
        || resources.join("codex-cli").is_dir()
    {
        return true;
    }
    let info_plist = app_path.join("Contents").join("Info.plist");
    if let Ok(raw) = std::fs::read(&info_plist) {
        let needle = b"com.openai.codex";
        if raw.windows(needle.len()).any(|w| w == needle) {
            return true;
        }
    }
    false
}

async fn windows_application_entry(app_name: &str) -> Option<(String, String, String)> {
    if app_name.eq_ignore_ascii_case("Codex") {
        if let Some(path) = windows_application_candidate_paths(app_name)
            .into_iter()
            .find(|path| path.is_file())
        {
            return Some((
                path.to_string_lossy().to_string(),
                "windows_known_location".to_string(),
                "Windows known location".to_string(),
            ));
        }

        if let Some(store_exe) = windows_codex_store_executable().await {
            return Some((
                store_exe,
                "windows_store_package".to_string(),
                "Windows Store package".to_string(),
            ));
        }

        for candidate_name in ["Codex", "ChatGPT"] {
            if let Some(app_id) = windows_start_app_id(candidate_name).await {
                if candidate_name.eq_ignore_ascii_case("Codex")
                    || app_id.to_ascii_lowercase().contains("openai.codex")
                {
                    return Some((
                        app_id,
                        "windows_start_apps".to_string(),
                        "Windows Start Apps".to_string(),
                    ));
                }
            }
        }
        return None;
    }

    if let Some(app_id) = windows_start_app_id(app_name).await {
        return Some((
            app_id,
            "windows_start_apps".to_string(),
            "Windows Start Apps".to_string(),
        ));
    }

    if let Some(path) = windows_application_candidate_paths(app_name)
        .into_iter()
        .find(|path| path.is_file())
    {
        return Some((
            path.to_string_lossy().to_string(),
            "windows_known_location".to_string(),
            "Windows known location".to_string(),
        ));
    }

    None
}

async fn windows_codex_store_executable() -> Option<String> {
    let script = "$pkg = Get-AppxPackage -Name 'OpenAI.Codex*' -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1; if ($pkg -and $pkg.InstallLocation) { $pkg.InstallLocation }";
    let install_location = command_stdout_line(
        "powershell.exe",
        &["-NoProfile", "-WindowStyle", "Hidden", "-Command", script],
    )
    .await?;
    let root = PathBuf::from(install_location);
    let candidates = [
        root.join("app").join("ChatGPT.exe"),
        root.join("app").join("Codex.exe"),
        root.join("ChatGPT.exe"),
        root.join("Codex.exe"),
    ];
    candidates
        .into_iter()
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().to_string())
}

fn windows_application_candidate_paths(app_name: &str) -> Vec<PathBuf> {
    let Some(localappdata) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
        return Vec::new();
    };
    if app_name.eq_ignore_ascii_case("Claude") {
        return claude_windows_candidate_paths(&localappdata);
    }
    if app_name.eq_ignore_ascii_case("Codex") {
        return codex_windows_candidate_paths(&localappdata);
    }
    Vec::new()
}

fn claude_windows_candidate_paths(localappdata: &Path) -> Vec<PathBuf> {
    let mut paths = vec![
        localappdata
            .join("Programs")
            .join("Claude")
            .join("Claude.exe"),
        localappdata
            .join("Anthropic")
            .join("Claude")
            .join("Claude.exe"),
        localappdata.join("Claude").join("Claude.exe"),
    ];
    paths.extend(versioned_child_exe_paths(
        &localappdata.join("AnthropicClaude"),
        "Claude.exe",
    ));
    paths
}

fn codex_windows_candidate_paths(localappdata: &Path) -> Vec<PathBuf> {
    vec![
        localappdata
            .join("Programs")
            .join("Codex")
            .join("ChatGPT.exe"),
        localappdata
            .join("Programs")
            .join("Codex")
            .join("Codex.exe"),
        localappdata
            .join("OpenAI")
            .join("Codex")
            .join("ChatGPT.exe"),
        localappdata
            .join("OpenAI")
            .join("Codex")
            .join("Codex.exe"),
        localappdata
            .join("Programs")
            .join("ChatGPT")
            .join("ChatGPT.exe"),
        localappdata
            .join("OpenAI")
            .join("ChatGPT")
            .join("ChatGPT.exe"),
    ]
}

fn versioned_child_exe_paths(parent: &Path, exe_name: &str) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(parent) else {
        return Vec::new();
    };
    let mut paths = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .map(|path| path.join(exe_name))
        .collect::<Vec<_>>();
    paths.sort();
    paths.reverse();
    paths
}

fn macos_application_candidate_paths(app_name: &str) -> Vec<PathBuf> {
    let bundle_name = macos_app_bundle_name(app_name);
    let mut roots = vec![
        PathBuf::from("/Applications"),
        PathBuf::from("/Applications/Utilities"),
        PathBuf::from("/System/Applications"),
        PathBuf::from("/System/Applications/Utilities"),
    ];
    if let Some(home) = std::env::var_os("HOME") {
        roots.insert(1, PathBuf::from(home).join("Applications"));
    }
    roots
        .into_iter()
        .map(|root| root.join(&bundle_name))
        .collect()
}

fn macos_app_bundle_name(app_name: &str) -> String {
    let app_name = app_name.trim().trim_matches('"').trim_end_matches('/');
    if app_name.ends_with(".app") {
        app_name.to_string()
    } else {
        format!("{app_name}.app")
    }
}

fn normalize_app_path(path: &Path) -> String {
    path.to_string_lossy().trim_end_matches('/').to_string()
}

async fn windows_start_app_id(app_name: &str) -> Option<String> {
    let script = format!(
        "$app = Get-StartApps -Name {} | Select-Object -First 1; if ($app) {{ $app.AppID }}",
        powershell_string(app_name)
    );
    command_stdout_line(
        "powershell.exe",
        &["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script],
    )
    .await
}

async fn command_stdout_line(command: &str, args: &[&str]) -> Option<String> {
    let output = tokio::time::timeout(
        Duration::from_secs(6),
        crate::runtime::env::silent_command(command)
            .args(args)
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

fn powershell_string(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

fn mdfind_string(value: &str) -> String {
    format!("'{}'", value.replace('\'', "\\'"))
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

fn now_unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "macos")]
    fn macos_desktop_app_name_parses_open_command() {
        assert_eq!(
            desktop_app_name("open -a Claude").as_deref(),
            Some("Claude")
        );
        assert_eq!(
            desktop_app_name("open -a \"Codex\"").as_deref(),
            Some("Codex")
        );
    }

    #[test]
    fn macos_app_bundle_name_adds_app_suffix_once() {
        assert_eq!(macos_app_bundle_name("Claude"), "Claude.app");
        assert_eq!(macos_app_bundle_name("Codex.app"), "Codex.app");
    }

    #[test]
    fn mdfind_string_quotes_single_quotes() {
        assert_eq!(mdfind_string("Dev's App.app"), "'Dev\\'s App.app'");
    }

    #[test]
    fn windows_codex_candidates_include_chatgpt_and_exclude_cli_bin() {
        let root = PathBuf::from(r"C:\Users\tester\AppData\Local");
        let candidates = codex_windows_candidate_paths(&root);
        assert!(!candidates
            .iter()
            .any(|path| windows_path_string(path).contains(r"OpenAI\Codex\bin")));
        assert!(candidates.iter().any(|path| {
            windows_path_string(path) == r"C:\Users\tester\AppData\Local\Programs\Codex\ChatGPT.exe"
        }));
        assert!(candidates.iter().any(|path| {
            windows_path_string(path) == r"C:\Users\tester\AppData\Local\Programs\Codex\Codex.exe"
        }));
        assert!(candidates.iter().any(|path| {
            windows_path_string(path) == r"C:\Users\tester\AppData\Local\OpenAI\ChatGPT\ChatGPT.exe"
        }));
    }

    #[test]
    fn windows_claude_candidates_include_squirrel_root() {
        let root = PathBuf::from(r"C:\Users\tester\AppData\Local");
        assert!(claude_windows_candidate_paths(&root).iter().any(|path| {
            windows_path_string(path) == r"C:\Users\tester\AppData\Local\Programs\Claude\Claude.exe"
        }));
    }

    fn windows_path_string(path: &Path) -> String {
        path.to_string_lossy().replace('/', r"\")
    }
}
