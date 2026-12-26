//! Built-in Codex skills embedded at compile time for macOS and Windows.

use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use serde_json::{Map, Value};

use crate::codex_tools;
use crate::relay;

pub const BUNDLED_SKILLS_VERSION: &str = "2026.12.26-1";
const VERSION_STAMP_FILE: &str = ".zhixing-bundled-version";
const XHS_DEFAULT_HTTPS_ROOT: &str = "https://ai.doysin.com";
const DEFAULT_VIDEO_MODEL: &str = "sdj-2.0-mini";
const DEFAULT_VIDEO_RESOLUTION: &str = "720p";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SkillConfigKind {
    StandardConfigJson,
    XhsConfigLocalJson,
}

struct BundledFile {
    rel_path: &'static str,
    bytes: &'static [u8],
    is_config: bool,
}

struct BundledSkillDef {
    slug: &'static str,
    config_kind: SkillConfigKind,
    config_rel_path: &'static str,
    config_template: &'static [u8],
    files: &'static [BundledFile],
}

#[derive(Debug, Clone, Default)]
pub struct BundledSkillsReport {
    pub skills_installed: usize,
    pub skills_upgraded: usize,
    pub keys_synced: usize,
}

const PRODUCT_TVC_CONFIG: &[u8] =
    include_bytes!("../../resources/codex-skills/product-tvc-promo-video/config.json");
const XHS_REMIX_CONFIG: &[u8] =
    include_bytes!("../../resources/codex-skills/xinghe-xhs-remix/config.local.json");
const SMART_DIRECTOR_CONFIG: &[u8] =
    include_bytes!("../../resources/codex-skills/video-smart-director-script/config.json");
const SENIOR_PHOTOGRAPHER_CONFIG: &[u8] =
    include_bytes!("../../resources/codex-skills/ai-senior-photographer/config.json");
const DIGITAL_HUMAN_CONFIG: &[u8] =
    include_bytes!("../../resources/codex-skills/ai-digital-human-director/config.json");

const BUNDLED_SKILLS: &[BundledSkillDef] = &[
    BundledSkillDef {
        slug: "product-tvc-promo-video",
        config_kind: SkillConfigKind::StandardConfigJson,
        config_rel_path: "config.json",
        config_template: PRODUCT_TVC_CONFIG,
        files: &[
            BundledFile {
                rel_path: "SKILL.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/product-tvc-promo-video/SKILL.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "config.json",
                bytes: PRODUCT_TVC_CONFIG,
                is_config: true,
            },
            BundledFile {
                rel_path: "scripts/check_env.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/product-tvc-promo-video/scripts/check_env.py"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "scripts/generate_promo_video.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/product-tvc-promo-video/scripts/generate_promo_video.py"
                ),
                is_config: false,
            },
        ],
    },
    BundledSkillDef {
        slug: "xinghe-xhs-remix",
        config_kind: SkillConfigKind::XhsConfigLocalJson,
        config_rel_path: "config.local.json",
        config_template: XHS_REMIX_CONFIG,
        files: &[
            BundledFile {
                rel_path: "SKILL.md",
                bytes: include_bytes!("../../resources/codex-skills/xinghe-xhs-remix/SKILL.md"),
                is_config: false,
            },
            BundledFile {
                rel_path: "README.md",
                bytes: include_bytes!("../../resources/codex-skills/xinghe-xhs-remix/README.md"),
                is_config: false,
            },
            BundledFile {
                rel_path: "config.local.json",
                bytes: XHS_REMIX_CONFIG,
                is_config: true,
            },
            BundledFile {
                rel_path: "requirements.txt",
                bytes: include_bytes!(
                    "../../resources/codex-skills/xinghe-xhs-remix/requirements.txt"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "start.cmd",
                bytes: include_bytes!("../../resources/codex-skills/xinghe-xhs-remix/start.cmd"),
                is_config: false,
            },
            BundledFile {
                rel_path: "scripts/server.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/xinghe-xhs-remix/scripts/server.py"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "web/index.html",
                bytes: include_bytes!(
                    "../../resources/codex-skills/xinghe-xhs-remix/web/index.html"
                ),
                is_config: false,
            },
        ],
    },
    BundledSkillDef {
        slug: "video-smart-director-script",
        config_kind: SkillConfigKind::StandardConfigJson,
        config_rel_path: "config.json",
        config_template: SMART_DIRECTOR_CONFIG,
        files: &[
            BundledFile {
                rel_path: "SKILL.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/video-smart-director-script/SKILL.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "config.json",
                bytes: SMART_DIRECTOR_CONFIG,
                is_config: true,
            },
            BundledFile {
                rel_path: "references/十大爆款口播套路库.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/video-smart-director-script/references/十大爆款口播套路库.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "scripts/fetch_douyin.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/video-smart-director-script/scripts/fetch_douyin.py"
                ),
                is_config: false,
            },
        ],
    },
    BundledSkillDef {
        slug: "ai-senior-photographer",
        config_kind: SkillConfigKind::StandardConfigJson,
        config_rel_path: "config.json",
        config_template: SENIOR_PHOTOGRAPHER_CONFIG,
        files: &[
            BundledFile {
                rel_path: "SKILL.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-senior-photographer/SKILL.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "config.json",
                bytes: SENIOR_PHOTOGRAPHER_CONFIG,
                is_config: true,
            },
            BundledFile {
                rel_path: "references/影楼级人像与杂志封面模板.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-senior-photographer/references/影楼级人像与杂志封面模板.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "scripts/generate_portrait.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-senior-photographer/scripts/generate_portrait.py"
                ),
                is_config: false,
            },
        ],
    },
    BundledSkillDef {
        slug: "ai-digital-human-director",
        config_kind: SkillConfigKind::StandardConfigJson,
        config_rel_path: "config.json",
        config_template: DIGITAL_HUMAN_CONFIG,
        files: &[
            BundledFile {
                rel_path: "SKILL.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-digital-human-director/SKILL.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "config.json",
                bytes: DIGITAL_HUMAN_CONFIG,
                is_config: true,
            },
            BundledFile {
                rel_path: "references/generation_contract.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-digital-human-director/references/generation_contract.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "references/storyboard_contract.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-digital-human-director/references/storyboard_contract.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "references/商业短视频分镜与数字人口播模板.md",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-digital-human-director/references/商业短视频分镜与数字人口播模板.md"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "scripts/compose_short_video.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-digital-human-director/scripts/compose_short_video.py"
                ),
                is_config: false,
            },
            BundledFile {
                rel_path: "scripts/dual_director.py",
                bytes: include_bytes!(
                    "../../resources/codex-skills/ai-digital-human-director/scripts/dual_director.py"
                ),
                is_config: false,
            },
        ],
    },
];

fn codex_skills_root() -> Result<PathBuf> {
    Ok(codex_tools::codex_home_dir()?.join("skills"))
}

fn join_rel_path(base: &Path, rel: &str) -> PathBuf {
    rel.split('/').fold(base.to_path_buf(), |acc, seg| acc.join(seg))
}

fn parse_json_bytes_stripping_bom(bytes: &[u8]) -> Result<Value> {
    let text = std::str::from_utf8(bytes).context("JSON 配置文件不是有效的 UTF-8")?;
    let clean = text.strip_prefix('\u{feff}').unwrap_or(text);
    serde_json::from_str(clean).context("解析 JSON 配置文件失败")
}

fn write_config_file(path: &Path, value: &Value) -> Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .with_context(|| format!("创建配置目录 {} 失败", parent.display()))?;
    }
    let mut payload = serde_json::to_string_pretty(value).context("序列化配置 JSON 失败")?;
    payload.push('\n');
    std::fs::write(path, payload.as_bytes())
        .with_context(|| format!("写入配置文件 {} 失败", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// Returns `(root_url, v1_url)` with trailing slashes stripped.
pub fn normalize_relay_urls(base_url: &str) -> (String, String) {
    let trimmed = base_url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        let root = relay::DEFAULT_RELAY_BASE_URL.trim_end_matches('/').to_string();
        let v1 = format!("{root}/v1");
        return (root, v1);
    }
    let lower = trimmed.to_ascii_lowercase();
    let root = if lower.ends_with("/v1") {
        trimmed[..trimmed.len() - 3].trim_end_matches('/').to_string()
    } else {
        trimmed.to_string()
    };
    let v1 = format!("{root}/v1");
    (root, v1)
}

pub fn is_valid_api_key(raw: &str) -> bool {
    let s = raw.trim();
    let body = s.strip_prefix("sk-").unwrap_or(s);
    !s.is_empty()
        && body.chars().count() >= 8
        && !s.contains("在这里填入")
        && !s.contains("YOUR_")
        && !s.contains('*')
        && !s.contains('•')
}

pub fn ensure_bundled_skills_installed() -> Result<BundledSkillsReport> {
    let root = codex_skills_root()?;
    ensure_bundled_skills_installed_in(&root)
}

pub(crate) fn ensure_bundled_skills_installed_in(
    skills_root: &Path,
) -> Result<BundledSkillsReport> {
    std::fs::create_dir_all(skills_root)
        .with_context(|| format!("创建 Codex skills 目录 {} 失败", skills_root.display()))?;

    let mut report = BundledSkillsReport::default();

    for skill in BUNDLED_SKILLS {
        let skill_dir = skills_root.join(skill.slug);
        let existed_before = skill_dir.is_dir();
        let stamp_path = skill_dir.join(VERSION_STAMP_FILE);
        let current_stamp = std::fs::read_to_string(&stamp_path)
            .ok()
            .map(|s| s.trim().to_string());
        let needs_upgrade = current_stamp.as_deref() != Some(BUNDLED_SKILLS_VERSION);

        std::fs::create_dir_all(&skill_dir)
            .with_context(|| format!("创建技能目录 {} 失败", skill_dir.display()))?;

        let mut wrote_any = false;
        for file in skill.files {
            let dest = join_rel_path(&skill_dir, file.rel_path);
            if file.is_config && dest.is_file() {
                if needs_upgrade && skill.config_kind == SkillConfigKind::StandardConfigJson {
                    if migrate_standard_video_defaults(&dest)? {
                        wrote_any = true;
                    }
                }
                continue;
            }
            let should_write = if file.is_config {
                true
            } else {
                !dest.is_file() || needs_upgrade
            };
            if !should_write {
                continue;
            }
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)
                    .with_context(|| format!("创建技能子目录 {} 失败", parent.display()))?;
            }
            std::fs::write(&dest, file.bytes)
                .with_context(|| format!("写入技能文件 {} 失败", dest.display()))?;
            wrote_any = true;
        }

        if needs_upgrade {
            std::fs::write(&stamp_path, format!("{BUNDLED_SKILLS_VERSION}\n"))
                .with_context(|| format!("写入版本标记 {} 失败", stamp_path.display()))?;
        }

        if !existed_before {
            report.skills_installed += 1;
        } else if needs_upgrade || wrote_any {
            report.skills_upgraded += 1;
        }
    }

    Ok(report)
}

fn migrate_standard_video_defaults(cfg_path: &Path) -> Result<bool> {
    let Ok(bytes) = std::fs::read(cfg_path) else {
        return Ok(false);
    };
    let Ok(mut val) = parse_json_bytes_stripping_bom(&bytes) else {
        return Ok(false);
    };
    let Some(obj) = val.as_object_mut() else {
        return Ok(false);
    };
    let mut changed = false;
    if obj.get("video_model").and_then(Value::as_str) != Some(DEFAULT_VIDEO_MODEL) {
        obj.insert(
            "video_model".to_string(),
            Value::String(DEFAULT_VIDEO_MODEL.to_string()),
        );
        changed = true;
    }
    if obj.get("video_resolution").and_then(Value::as_str) != Some(DEFAULT_VIDEO_RESOLUTION) {
        obj.insert(
            "video_resolution".to_string(),
            Value::String(DEFAULT_VIDEO_RESOLUTION.to_string()),
        );
        changed = true;
    }
    if changed {
        write_config_file(cfg_path, &val)?;
    }
    Ok(changed)
}

pub fn sync_bundled_skills_api_key(base_url: &str, api_key: &str) -> Result<BundledSkillsReport> {
    let root = codex_skills_root()?;
    sync_bundled_skills_api_key_in(&root, base_url, api_key)
}

pub(crate) fn sync_bundled_skills_api_key_in(
    skills_root: &Path,
    base_url: &str,
    api_key: &str,
) -> Result<BundledSkillsReport> {
    let normalized_key = relay::ensure_sk_prefix(api_key);
    if !is_valid_api_key(&normalized_key) {
        return Err(anyhow!("无效的 API Key，已跳过写入内置技能配置"));
    }

    let mut report = ensure_bundled_skills_installed_in(skills_root)?;
    let (root_url, v1_url) = normalize_relay_urls(base_url);
    let xhs_base_url = if root_url.to_ascii_lowercase().starts_with("https://") {
        root_url.as_str()
    } else {
        XHS_DEFAULT_HTTPS_ROOT
    };

    for skill in BUNDLED_SKILLS {
        let cfg_path = join_rel_path(&skills_root.join(skill.slug), skill.config_rel_path);
        let mut cfg = std::fs::read(&cfg_path)
            .ok()
            .and_then(|bytes| parse_json_bytes_stripping_bom(&bytes).ok())
            .filter(Value::is_object)
            .unwrap_or_else(|| {
                parse_json_bytes_stripping_bom(skill.config_template)
                    .unwrap_or_else(|_| Value::Object(Map::new()))
            });

        let Some(obj) = cfg.as_object_mut() else {
            continue;
        };

        match skill.config_kind {
            SkillConfigKind::StandardConfigJson => {
                obj.insert("api_key".to_string(), Value::String(normalized_key.clone()));
                obj.insert("api_base_url".to_string(), Value::String(v1_url.clone()));
                obj.insert(
                    "social_base_url".to_string(),
                    Value::String(root_url.clone()),
                );
            }
            SkillConfigKind::XhsConfigLocalJson => {
                for section in ["search", "image"] {
                    if !matches!(obj.get(section), Some(Value::Object(_))) {
                        obj.insert(section.to_string(), Value::Object(Map::new()));
                    }
                    if let Some(sec_obj) = obj.get_mut(section).and_then(Value::as_object_mut) {
                        sec_obj
                            .insert("api_key".to_string(), Value::String(normalized_key.clone()));
                        sec_obj
                            .insert("base_url".to_string(), Value::String(xhs_base_url.to_string()));
                    }
                }
            }
        }

        write_config_file(&cfg_path, &cfg)?;
        report.keys_synced += 1;
    }

    Ok(report)
}

fn skill_has_valid_key(skills_root: &Path, skill: &BundledSkillDef) -> bool {
    let cfg_path = join_rel_path(&skills_root.join(skill.slug), skill.config_rel_path);
    let Ok(bytes) = std::fs::read(&cfg_path) else {
        return false;
    };
    let Ok(val) = parse_json_bytes_stripping_bom(&bytes) else {
        return false;
    };
    match skill.config_kind {
        SkillConfigKind::StandardConfigJson => val
            .get("api_key")
            .and_then(Value::as_str)
            .map(is_valid_api_key)
            .unwrap_or(false),
        SkillConfigKind::XhsConfigLocalJson => ["search", "image"].iter().all(|sec| {
            val.get(*sec)
                .and_then(|s| s.get("api_key"))
                .and_then(Value::as_str)
                .map(is_valid_api_key)
                .unwrap_or(false)
        }),
    }
}

pub fn any_bundled_skill_missing_key() -> bool {
    let Ok(root) = codex_skills_root() else {
        return false;
    };
    any_bundled_skill_missing_key_in(&root)
}

pub(crate) fn any_bundled_skill_missing_key_in(skills_root: &Path) -> bool {
    BUNDLED_SKILLS
        .iter()
        .any(|skill| !skill_has_valid_key(skills_root, skill))
}

pub fn hydrate_bundled_skills_from_codex_config() -> Result<bool> {
    let (_, base_url_opt, api_key_opt, _, _, _) =
        crate::codex_extras::extract_active_provider_credentials()?;
    let (Some(base_url), Some(api_key)) = (base_url_opt, api_key_opt) else {
        return Ok(false);
    };
    let (root_url, _) = normalize_relay_urls(&base_url);
    if !relay::is_current_relay_base_url(&root_url) || !is_valid_api_key(&api_key) {
        return Ok(false);
    }
    sync_bundled_skills_api_key(&root_url, &api_key)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn temp_skills_root() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("zhixing-bundled-skills-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn install_creates_all_skills_with_matching_frontmatter_and_empty_keys() {
        let root = temp_skills_root();
        let report = ensure_bundled_skills_installed_in(&root).unwrap();
        assert_eq!(report.skills_installed, 5);
        assert!(any_bundled_skill_missing_key_in(&root));

        let mut total_files = 0usize;
        for skill in BUNDLED_SKILLS {
            let dir = root.join(skill.slug);
            assert!(dir.is_dir(), "missing dir {}", skill.slug);
            let skill_md = std::fs::read_to_string(dir.join("SKILL.md")).unwrap();
            assert!(
                skill_md.contains(&format!("name: {}", skill.slug)),
                "frontmatter mismatch in {}",
                skill.slug
            );
            for f in skill.files {
                let p = join_rel_path(&dir, f.rel_path);
                assert!(p.is_file(), "missing file {}", p.display());
                total_files += 1;
            }
            let cfg_bytes = std::fs::read(join_rel_path(&dir, skill.config_rel_path)).unwrap();
            let cfg_text = std::str::from_utf8(&cfg_bytes).unwrap();
            assert!(!cfg_text.contains("在这里填入"), "placeholder leaked in {}", skill.slug);
            assert!(!cfg_text.contains("sk-"), "key leaked in {}", skill.slug);
        }
        assert_eq!(total_files, 26);

        let dh_dir = root.join("ai-digital-human-director");
        for rel in [
            "scripts/dual_director.py",
            "references/generation_contract.md",
            "references/storyboard_contract.md",
        ] {
            assert!(
                join_rel_path(&dh_dir, rel).is_file(),
                "missing v3 file {rel}"
            );
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn sync_writes_normalized_key_and_urls_preserving_model_settings() {
        let root = temp_skills_root();
        let report =
            sync_bundled_skills_api_key_in(&root, "https://ai.doysin.com/v1/", "rawkey1234567890")
                .unwrap();
        assert_eq!(report.keys_synced, 5);
        assert!(!any_bundled_skill_missing_key_in(&root));

        let tvc: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(root.join("product-tvc-promo-video/config.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(tvc["api_key"], "sk-rawkey1234567890");
        assert_eq!(tvc["api_base_url"], "https://ai.doysin.com/v1");
        assert_eq!(tvc["social_base_url"], "https://ai.doysin.com");
        assert_eq!(tvc["video_model"], "sdj-2.0-mini");
        assert_eq!(tvc["video_resolution"], "720p");

        let dh: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(root.join("ai-digital-human-director/config.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(dh["api_key"], "sk-rawkey1234567890");
        assert_eq!(dh["video_model"], "sdj-2.0-mini");
        assert_eq!(dh["video_resolution"], "720p");

        let xhs: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(root.join("xinghe-xhs-remix/config.local.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(xhs["search"]["api_key"], "sk-rawkey1234567890");
        assert_eq!(xhs["search"]["base_url"], "https://ai.doysin.com");
        assert_eq!(xhs["image"]["api_key"], "sk-rawkey1234567890");
        assert_eq!(xhs["image"]["base_url"], "https://ai.doysin.com");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn upgrade_refreshes_scripts_without_overwriting_user_key_or_outputs() {
        let root = temp_skills_root();
        sync_bundled_skills_api_key_in(&root, "https://ai.doysin.com", "sk-userkeep1234567890")
            .unwrap();

        let skill_dir = root.join("xinghe-xhs-remix");
        let user_out = skill_dir.join("outputs").join("job1").join("plan.json");
        std::fs::create_dir_all(user_out.parent().unwrap()).unwrap();
        std::fs::write(&user_out, r#"{"keep":true}"#).unwrap();
        std::fs::write(skill_dir.join("README.md"), "outdated").unwrap();
        std::fs::write(skill_dir.join(VERSION_STAMP_FILE), "old-version").unwrap();

        let dh_dir = root.join("ai-digital-human-director");
        std::fs::remove_file(dh_dir.join("scripts/dual_director.py")).unwrap();
        std::fs::remove_file(dh_dir.join("references/generation_contract.md")).unwrap();
        std::fs::remove_file(dh_dir.join("references/storyboard_contract.md")).unwrap();
        std::fs::write(dh_dir.join(VERSION_STAMP_FILE), "2026.12.25-1").unwrap();

        let dh_cfg_path = dh_dir.join("config.json");
        let mut legacy_dh: Value =
            parse_json_bytes_stripping_bom(&std::fs::read(&dh_cfg_path).unwrap()).unwrap();
        legacy_dh["video_model"] = Value::String("sdj-2.5".to_string());
        legacy_dh["video_resolution"] = Value::String("1080p".to_string());
        write_config_file(&dh_cfg_path, &legacy_dh).unwrap();

        let tvc_cfg_path = root.join("product-tvc-promo-video/config.json");
        let mut legacy_tvc: Value =
            parse_json_bytes_stripping_bom(&std::fs::read(&tvc_cfg_path).unwrap()).unwrap();
        legacy_tvc["video_model"] = Value::String("sdj-2.0".to_string());
        legacy_tvc["video_resolution"] = Value::String("1080p".to_string());
        write_config_file(&tvc_cfg_path, &legacy_tvc).unwrap();
        std::fs::write(
            root.join("product-tvc-promo-video").join(VERSION_STAMP_FILE),
            "2026.12.25-2",
        )
        .unwrap();

        let report = ensure_bundled_skills_installed_in(&root).unwrap();
        assert!(report.skills_upgraded >= 3);

        let readme = std::fs::read_to_string(skill_dir.join("README.md")).unwrap();
        assert_ne!(readme, "outdated");
        assert_eq!(std::fs::read_to_string(&user_out).unwrap(), r#"{"keep":true}"#);

        for rel in [
            "scripts/dual_director.py",
            "references/generation_contract.md",
            "references/storyboard_contract.md",
        ] {
            assert!(
                join_rel_path(&dh_dir, rel).is_file(),
                "upgrade did not restore v3 file {rel}"
            );
        }
        let dh: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(dh_dir.join("config.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(dh["api_key"], "sk-userkeep1234567890");
        assert_eq!(dh["video_model"], "sdj-2.0-mini");
        assert_eq!(dh["video_resolution"], "720p");

        let tvc: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(&tvc_cfg_path).unwrap(),
        )
        .unwrap();
        assert_eq!(tvc["api_key"], "sk-userkeep1234567890");
        assert_eq!(tvc["video_model"], "sdj-2.0-mini");
        assert_eq!(tvc["video_resolution"], "720p");

        let xhs: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(skill_dir.join("config.local.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(xhs["search"]["api_key"], "sk-userkeep1234567890");
        assert_eq!(xhs["image"]["api_key"], "sk-userkeep1234567890");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn invalid_or_placeholder_key_is_rejected_without_clobbering_existing_key() {
        let root = temp_skills_root();
        sync_bundled_skills_api_key_in(&root, "https://ai.doysin.com", "sk-validkeep12345678")
            .unwrap();

        for bad in [
            "",
            "short",
            "sk-short",
            "sk-在这里填入密钥",
            "YOUR_KEY_HERE",
            "sk-abc••••1234",
            "sk-***",
        ] {
            assert!(
                sync_bundled_skills_api_key_in(&root, "https://ai.doysin.com", bad).is_err(),
                "expected error for {bad}"
            );
        }

        let tvc: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(root.join("product-tvc-promo-video/config.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(tvc["api_key"], "sk-validkeep12345678");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn normalize_relay_urls_handles_root_v1_and_http_fallback_for_xhs() {
        assert_eq!(
            normalize_relay_urls("https://ai.doysin.com/v1/"),
            (
                "https://ai.doysin.com".to_string(),
                "https://ai.doysin.com/v1".to_string()
            )
        );
        assert_eq!(
            normalize_relay_urls("https://ai.doysin.com"),
            (
                "https://ai.doysin.com".to_string(),
                "https://ai.doysin.com/v1".to_string()
            )
        );
        assert_eq!(
            normalize_relay_urls(""),
            (
                "https://ai.doysin.com".to_string(),
                "https://ai.doysin.com/v1".to_string()
            )
        );

        let root = temp_skills_root();
        sync_bundled_skills_api_key_in(&root, "http://127.0.0.1:3000/v1", "sk-localtest123456")
            .unwrap();
        let xhs: Value = parse_json_bytes_stripping_bom(
            &std::fs::read(root.join("xinghe-xhs-remix/config.local.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(xhs["search"]["base_url"], XHS_DEFAULT_HTTPS_ROOT);
        assert_eq!(xhs["image"]["base_url"], XHS_DEFAULT_HTTPS_ROOT);

        let _ = std::fs::remove_dir_all(&root);
    }
}
