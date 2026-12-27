//! Offline ASAR archive locator, `enable_i18n` chunk scanner, and JS patcher.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use anyhow::{anyhow, bail, Context, Result};
use memchr::memmem;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const SCANNER_VERSION: u32 = 1;
const MAX_ASAR_HEADER_BYTES: usize = 64 * 1024 * 1024;
const MAX_ASAR_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
const SCAN_CACHE_FILE: &str = "codex-i18n-scan-cache.json";

fn is_macos_codex_bundle(app_path: &Path) -> bool {
    if !app_path.is_dir() {
        return false;
    }
    let resources = app_path.join("Contents").join("Resources");
    if resources.join("com.openai.codex.manifest").exists()
        || resources.join("codex-cli").is_dir()
    {
        return true;
    }
    if let Ok(raw) = std::fs::read(app_path.join("Contents").join("Info.plist")) {
        return memmem::find(&raw, b"com.openai.codex").is_some();
    }
    false
}

fn first_asar_in_resources(resources_dir: &Path) -> Option<PathBuf> {
    for name in ["webview.asar", "app.asar"] {
        let candidate = resources_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn candidate_resource_dirs(desktop_path: &Path) -> Vec<PathBuf> {
    if cfg!(target_os = "macos")
        || desktop_path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("app"))
    {
        return vec![desktop_path.join("Contents").join("Resources")];
    }

    let mut dirs = Vec::new();
    if desktop_path.is_dir() {
        dirs.push(desktop_path.join("resources"));
        dirs.push(desktop_path.join("app").join("resources"));
    } else if let Some(parent) = desktop_path.parent() {
        dirs.push(parent.join("resources"));
        dirs.push(parent.join("app").join("resources"));
    }
    dirs
}

/// Locates Codex Desktop's primary frontend archive, preferring `webview.asar` over `app.asar`.
pub(crate) fn locate_codex_asar_archive(desktop_path: Option<&str>) -> Option<PathBuf> {
    if let Some(raw) = desktop_path {
        let path = Path::new(raw);
        for res_dir in candidate_resource_dirs(path) {
            if let Some(found) = first_asar_in_resources(&res_dir) {
                return Some(found);
            }
        }
    }

    if cfg!(target_os = "macos") {
        let mut bundles = Vec::new();
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            bundles.push((home.join("Applications").join("ChatGPT.app"), true));
            bundles.push((home.join("Applications").join("Codex.app"), false));
        }
        bundles.push((PathBuf::from("/Applications/ChatGPT.app"), true));
        bundles.push((PathBuf::from("/Applications/Codex.app"), false));

        for (bundle, verify_bundle_id) in bundles {
            if verify_bundle_id && !is_macos_codex_bundle(&bundle) {
                continue;
            }
            if let Some(found) = first_asar_in_resources(&bundle.join("Contents").join("Resources"))
            {
                return Some(found);
            }
        }
    }

    if cfg!(windows) {
        if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            let roots = [
                local.join("Programs").join("Codex"),
                local.join("OpenAI").join("Codex"),
                local.join("Programs").join("ChatGPT"),
                local.join("OpenAI").join("ChatGPT"),
            ];
            for root in roots {
                for res_dir in candidate_resource_dirs(&root) {
                    if let Some(found) = first_asar_in_resources(&res_dir) {
                        return Some(found);
                    }
                }
            }
        }
    }

    None
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanCache {
    scanner_version: u32,
    archive_path: String,
    file_len: u64,
    modified_ms: u128,
    candidates: Vec<String>,
}

fn scan_cache_path() -> Option<PathBuf> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)?;
    Some(home.join(".vibewbz").join(SCAN_CACHE_FILE))
}

fn archive_identity(archive: &Path) -> Result<(u64, u128)> {
    let meta = std::fs::metadata(archive)
        .with_context(|| format!("读取归档元数据失败: {}", archive.display()))?;
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Ok((meta.len(), modified_ms))
}

fn read_scan_cache(
    cache_path: &Path,
    archive: &Path,
    file_len: u64,
    modified_ms: u128,
) -> Option<Vec<String>> {
    let raw = std::fs::read_to_string(cache_path).ok()?;
    let cached: ScanCache = serde_json::from_str(&raw).ok()?;
    (cached.scanner_version == SCANNER_VERSION
        && cached.archive_path == archive.to_string_lossy()
        && cached.file_len == file_len
        && cached.modified_ms == modified_ms)
        .then_some(cached.candidates)
}

fn write_scan_cache(
    cache_path: &Path,
    archive: &Path,
    file_len: u64,
    modified_ms: u128,
    candidates: &[String],
) {
    let Some(parent) = cache_path.parent() else {
        return;
    };
    if std::fs::create_dir_all(parent).is_err() {
        return;
    }
    let payload = ScanCache {
        scanner_version: SCANNER_VERSION,
        archive_path: archive.to_string_lossy().to_string(),
        file_len,
        modified_ms,
        candidates: candidates.to_vec(),
    };
    let Ok(bytes) = serde_json::to_vec(&payload) else {
        return;
    };
    let tmp = cache_path.with_extension(format!("tmp-{}", uuid::Uuid::new_v4()));
    if std::fs::write(&tmp, bytes).is_ok() {
        let _ = std::fs::rename(&tmp, cache_path);
    } else {
        let _ = std::fs::remove_file(&tmp);
    }
}

struct AsarJsEntry {
    asset_rel: String,
    unpacked_rel: String,
    size: u64,
    offset: Option<u64>,
}

fn collect_asar_js_entries(
    node: &Value,
    asset_prefix: &str,
    unpacked_prefix: &str,
    skip_node_modules: bool,
    out: &mut Vec<AsarJsEntry>,
) {
    let Some(files) = node.get("files").and_then(Value::as_object) else {
        return;
    };
    for (name, child) in files {
        if skip_node_modules && name == "node_modules" {
            continue;
        }
        let asset_rel = if asset_prefix.is_empty() {
            name.clone()
        } else {
            format!("{asset_prefix}/{name}")
        };
        let unpacked_rel = if unpacked_prefix.is_empty() {
            name.clone()
        } else {
            format!("{unpacked_prefix}/{name}")
        };
        if child.get("files").is_some() {
            collect_asar_js_entries(child, &asset_rel, &unpacked_rel, skip_node_modules, out);
            continue;
        }
        if !name.ends_with(".js") || name.ends_with(".codex-gzip") {
            continue;
        }
        let Some(size) = child.get("size").and_then(Value::as_u64) else {
            continue;
        };
        if size == 0 || size > MAX_ASAR_ENTRY_BYTES {
            continue;
        }
        let unpacked = child.get("unpacked").and_then(Value::as_bool).unwrap_or(false);
        let offset = if unpacked {
            None
        } else {
            match child.get("offset") {
                Some(Value::String(s)) => s.parse::<u64>().ok(),
                Some(Value::Number(n)) => n.as_u64(),
                _ => None,
            }
        };
        if !unpacked && offset.is_none() {
            continue;
        }
        out.push(AsarJsEntry {
            asset_rel,
            unpacked_rel,
            size,
            offset,
        });
    }
}

fn scan_asar_archive(archive: &Path) -> Result<Vec<String>> {
    let mut file = File::open(archive)
        .with_context(|| format!("打开归档失败: {}", archive.display()))?;
    let archive_len = file.metadata()?.len();
    let mut pre = [0u8; 16];
    file.read_exact(&mut pre).context("读取 ASAR 文件头失败")?;

    let pickle_size = u32::from_le_bytes(pre[4..8].try_into().unwrap()) as u64;
    let header_len = u32::from_le_bytes(pre[12..16].try_into().unwrap()) as usize;
    let data_offset = 8u64
        .checked_add(pickle_size)
        .ok_or_else(|| anyhow!("ASAR 数据偏移溢出"))?;
    if header_len == 0 || header_len > MAX_ASAR_HEADER_BYTES || data_offset > archive_len {
        bail!("ASAR 索引长度无效");
    }

    let mut header_bytes = vec![0u8; header_len];
    file.read_exact(&mut header_bytes).context("读取 ASAR 索引失败")?;
    let header: Value = serde_json::from_slice(&header_bytes).context("解析 ASAR 索引失败")?;

    let mut entries = Vec::new();
    if let Some(assets_node) = header
        .get("files")
        .and_then(|f| f.get("webview"))
        .and_then(|w| w.get("files"))
        .and_then(|wf| wf.get("assets"))
    {
        collect_asar_js_entries(assets_node, "", "webview/assets", false, &mut entries);
    } else {
        collect_asar_js_entries(&header, "", "", true, &mut entries);
    }

    let unpacked_root = PathBuf::from(format!("{}.unpacked", archive.display()));
    let finder = memmem::Finder::new(b"enable_i18n");
    let mut buf = Vec::new();
    let mut matches = Vec::new();

    for entry in entries {
        let slice = match entry.offset {
            Some(rel_offset) => {
                let Some(abs_offset) = data_offset.checked_add(rel_offset) else {
                    continue;
                };
                if abs_offset.saturating_add(entry.size) > archive_len {
                    continue;
                }
                buf.resize(entry.size as usize, 0);
                if file.seek(SeekFrom::Start(abs_offset)).is_err() {
                    continue;
                }
                if file.read_exact(&mut buf).is_err() {
                    continue;
                }
                &buf[..]
            }
            None => {
                let unpacked_path = entry
                    .unpacked_rel
                    .split('/')
                    .fold(unpacked_root.clone(), |acc, seg| acc.join(seg));
                let Ok(mut uf) = File::open(&unpacked_path) else {
                    continue;
                };
                buf.clear();
                if uf.read_to_end(&mut buf).is_err() {
                    continue;
                }
                &buf[..]
            }
        };
        if finder.find(slice).is_some() {
            matches.push(entry.asset_rel);
        }
    }

    matches.sort();
    matches.dedup();
    Ok(matches)
}

fn scan_archive_cached(archive: &Path, cache_path: Option<&Path>) -> Result<Vec<String>> {
    let (file_len, modified_ms) = archive_identity(archive)?;
    if let Some(cp) = cache_path {
        if let Some(cached) = read_scan_cache(cp, archive, file_len, modified_ms) {
            return Ok(cached);
        }
    }
    let found = scan_asar_archive(archive)?;
    if let Some(cp) = cache_path {
        write_scan_cache(cp, archive, file_len, modified_ms, &found);
    }
    Ok(found)
}

/// Scans Codex Desktop's frontend archive for JS chunks referencing `enable_i18n`.
pub(crate) fn scan_i18n_chunk_paths(desktop_path: &Path) -> Result<Vec<String>> {
    let archive = locate_codex_asar_archive(desktop_path.to_str())
        .ok_or_else(|| anyhow!("未找到 Codex 前端资源归档"))?;
    let cache = scan_cache_path();
    scan_archive_cached(&archive, cache.as_deref())
}

fn is_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'$'
}

fn replace_ident_gate_calls(source: &str) -> (String, usize) {
    const SUFFIXES: &[&str] = &[
        "?.get(\"enable_i18n\",!1)",
        ".get(\"enable_i18n\",!1)",
        "?.get('enable_i18n',!1)",
        ".get('enable_i18n',!1)",
        "?.get(\"enable_i18n\",false)",
        ".get(\"enable_i18n\",false)",
        "?.get('enable_i18n',false)",
        ".get('enable_i18n',false)",
    ];

    let bytes = source.as_bytes();
    let mut out = String::with_capacity(source.len());
    let mut cursor = 0usize;
    let mut replaced = 0usize;

    let mut pos = 0usize;
    while pos < bytes.len() {
        let matched = SUFFIXES
            .iter()
            .find(|sfx| bytes[pos..].starts_with(sfx.as_bytes()));
        let Some(sfx) = matched else {
            pos += 1;
            continue;
        };

        let mut start = pos;
        while start > cursor && is_ident_byte(bytes[start - 1]) {
            start -= 1;
        }
        let valid_ident = start < pos && !bytes[start].is_ascii_digit();
        let preceded_by_chain = start > 0 && matches!(bytes[start - 1], b'.' | b']' | b')');

        if valid_ident && !preceded_by_chain {
            out.push_str(&source[cursor..start]);
            out.push_str("!0");
            cursor = pos + sfx.len();
            pos = cursor;
            replaced += 1;
        } else {
            pos += 1;
        }
    }

    if replaced == 0 {
        return (source.to_string(), 0);
    }
    out.push_str(&source[cursor..]);
    (out, replaced)
}

fn replace_all_counted(mut text: String, patterns: &[(&str, &str)]) -> (String, usize) {
    let mut count = 0usize;
    for (needle, replacement) in patterns {
        let hits = text.matches(needle).count();
        if hits > 0 {
            text = text.replace(needle, replacement);
            count += hits;
        }
    }
    (text, count)
}

/// Patches `enable_i18n` feature gates in memory so zh-CN resources load without Statsig.
pub(crate) fn patch_i18n_js_source(source: &str) -> Option<String> {
    if memmem::find(source.as_bytes(), b"enable_i18n").is_none() {
        return None;
    }

    let (step1, c1) = replace_ident_gate_calls(source);
    let (step2, c2) = replace_all_counted(
        step1,
        &[
            (".get(\"enable_i18n\",!0)===!1", ".get(\"enable_i18n\",!0)===null&&!1"),
            (".get('enable_i18n',!0)===!1", ".get('enable_i18n',!0)===null&&!1"),
            (".get(\"enable_i18n\",true)===false", ".get(\"enable_i18n\",true)===null&&!1"),
            (".get('enable_i18n',true)===false", ".get('enable_i18n',true)===null&&!1"),
            (".get(\"enable_i18n\",!0)===false", ".get(\"enable_i18n\",!0)===null&&!1"),
            (".get('enable_i18n',!0)===false", ".get('enable_i18n',!0)===null&&!1"),
        ],
    );
    let (step3, c3) = replace_all_counted(
        step2,
        &[
            ("\"enable_i18n\",!1", "\"enable_i18n\",!0"),
            ("'enable_i18n',!1", "'enable_i18n',!0"),
            ("\"enable_i18n\",false", "\"enable_i18n\",true"),
            ("'enable_i18n',false", "'enable_i18n',true"),
            ("\"enable_i18n\":!1", "\"enable_i18n\":!0"),
            ("enable_i18n:!1", "enable_i18n:!0"),
            ("\"enable_i18n\":false", "\"enable_i18n\":true"),
            ("enable_i18n:false", "enable_i18n:true"),
        ],
    );

    if c1 + c2 + c3 > 0 && step3 != source {
        Some(step3)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Write;
    use std::time::Duration;

    fn build_asar_archive(path: &Path, files: &[(&str, &[u8])]) {
        let mut root_files = serde_json::Map::new();
        let mut payload = Vec::new();

        for (rel_path, content) in files {
            let parts: Vec<&str> = rel_path.split('/').collect();
            let mut cursor = &mut root_files;
            for dir in &parts[..parts.len() - 1] {
                let entry = cursor
                    .entry((*dir).to_string())
                    .or_insert_with(|| json!({ "files": {} }));
                cursor = entry
                    .get_mut("files")
                    .and_then(Value::as_object_mut)
                    .unwrap();
            }
            let file_name = parts.last().unwrap();
            let offset = payload.len();
            payload.extend_from_slice(content);
            cursor.insert(
                (*file_name).to_string(),
                json!({
                    "size": content.len(),
                    "offset": offset.to_string(),
                }),
            );
        }

        let header_json = serde_json::to_vec(&json!({ "files": root_files })).unwrap();
        let header_len = header_json.len();
        let pad = (4 - (header_len % 4)) % 4;
        let payload_padded = header_len + pad;
        let header_size = 4 + payload_padded;

        let mut out = File::create(path).unwrap();
        out.write_all(&4u32.to_le_bytes()).unwrap();
        out.write_all(&((header_size + 4) as u32).to_le_bytes())
            .unwrap();
        out.write_all(&(header_size as u32).to_le_bytes()).unwrap();
        out.write_all(&(header_len as u32).to_le_bytes()).unwrap();
        out.write_all(&header_json).unwrap();
        if pad > 0 {
            out.write_all(&vec![0u8; pad]).unwrap();
        }
        out.write_all(&payload).unwrap();
    }

    #[test]
    fn patch_i18n_js_source_handles_codex_261218_and_legacy_gates() {
        let provider = r#"x[0]!==D?(t=D?.get("enable_i18n",!1),x[0]=D,x[1]=t):t=x[1];let L=t;"#;
        let patched_provider = patch_i18n_js_source(provider).unwrap();
        assert_eq!(
            patched_provider,
            r#"x[0]!==D?(t=!0,x[0]=D,x[1]=t):t=x[1];let L=t;"#
        );
        assert_eq!(patch_i18n_js_source(&patched_provider), None);

        let picker = r#"if(e(M.$,"72216192")?.get("enable_i18n",!0)===!1)return null;"#;
        let patched_picker = patch_i18n_js_source(picker).unwrap();
        assert_eq!(
            patched_picker,
            r#"if(e(M.$,"72216192")?.get("enable_i18n",!0)===null&&!1)return null;"#
        );
        assert_eq!(patch_i18n_js_source(&patched_picker), None);

        let legacy = r#"const a = gate("enable_i18n",!1); const b = {enable_i18n:false}; const c = x.get('enable_i18n',false);"#;
        let patched_legacy = patch_i18n_js_source(legacy).unwrap();
        assert_eq!(
            patched_legacy,
            r#"const a = gate("enable_i18n",!0); const b = {enable_i18n:true}; const c = !0;"#
        );
        assert_eq!(patch_i18n_js_source(&patched_legacy), None);

        assert_eq!(patch_i18n_js_source("console.log('unrelated');"), None);
    }

    #[test]
    fn asar_scanner_finds_i18n_chunks_and_caches_result() {
        let dir = std::env::temp_dir().join(format!("vibewbz-asar-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let archive = dir.join("webview.asar");
        let cache_file = dir.join("cache.json");

        build_asar_archive(
            &archive,
            &[
                ("webview/assets/async/111111.aaaa1111.js", b"const x = 1;"),
                (
                    "webview/assets/async/509236.abc12345.js",
                    br#"D?.get("enable_i18n",!1)"#,
                ),
                (
                    "webview/assets/async/700306.def67890.js",
                    br#"get("enable_i18n",!0)===!1"#,
                ),
            ],
        );

        let first = scan_archive_cached(&archive, Some(&cache_file)).unwrap();
        assert_eq!(
            first,
            vec![
                "async/509236.abc12345.js".to_string(),
                "async/700306.def67890.js".to_string()
            ]
        );
        assert!(cache_file.is_file());

        let second = scan_archive_cached(&archive, Some(&cache_file)).unwrap();
        assert_eq!(second, first);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    #[ignore = "scans live local /Applications/ChatGPT.app; run with --ignored"]
    fn live_codex_webview_asar_scan_if_installed() {
        let app = Path::new("/Applications/ChatGPT.app");
        let archive = app.join("Contents/Resources/webview.asar");
        if !archive.is_file() {
            return;
        }
        let started = std::time::Instant::now();
        let matches = scan_archive_cached(&archive, None).unwrap();
        let elapsed = started.elapsed();
        assert!(
            matches.iter().any(|p| p.contains("509236")),
            "expected 509236 in {matches:?}"
        );
        assert!(
            elapsed < Duration::from_secs(10),
            "scan took too long: {elapsed:?}"
        );
    }
}
