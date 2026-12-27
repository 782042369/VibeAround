//! Skill file install/uninstall.
//!
//! Claude Code and Codex CLI get only the project-local collaboration skill.
//!
//! The `include_str!` paths are relative to this source file: `src/core/
//! src/agent/skills.rs` → `../../../skills/...` reaches the top-level
//! `src/skills/` directory where the skill markdown lives.

use std::path::Path;

use anyhow::Context;

use crate::resources;

use super::mcp::home_dir;

/// Install all skill files for a given agent.
#[allow(dead_code)]
pub(super) fn install_skill(agent: &str) -> anyhow::Result<()> {
    let agent_def = match resources::agent_by_id(agent) {
        Some(def) => def,
        None => return Ok(()),
    };
    let global_config = match &agent_def.global_config {
        Some(cfg) => cfg,
        None => return Ok(()),
    };
    let skill_dir_rel = match skill_dir_for_scope(global_config, false) {
        Some(dir) => dir,
        None => return Ok(()),
    };

    let home = home_dir()?;
    install_skill_at_root(agent, global_config, &home, skill_dir_rel)
}

/// Install all skill files for a given agent into a project/workspace.
pub(super) fn install_project_skill(agent: &str, workspace: &Path) -> anyhow::Result<()> {
    let agent_def = match resources::agent_by_id(agent) {
        Some(def) => def,
        None => return Ok(()),
    };
    let global_config = match &agent_def.global_config {
        Some(cfg) => cfg,
        None => return Ok(()),
    };
    let skill_dir_rel = match skill_dir_for_scope(global_config, true) {
        Some(dir) => dir,
        None => return Ok(()),
    };

    install_skill_at_root(agent, global_config, workspace, skill_dir_rel)
}

fn install_skill_at_root(
    agent: &str,
    global_config: &resources::AgentGlobalConfig,
    root: &Path,
    skill_dir_rel: &str,
) -> anyhow::Result<()> {
    let primary_skill_dir = root.join(skill_dir_rel);

    // Derive the parent directory for skill deployment.
    // e.g. ".claude/skills/vibewbz" → ".claude/skills"
    // For agents with skill_filename (shared dirs like .cursor/rules/),
    // the skill_dir IS the parent.
    let has_skill_filename = global_config.skill_filename.is_some();
    let skill_base = if has_skill_filename {
        primary_skill_dir.clone()
    } else {
        primary_skill_dir
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or(primary_skill_dir.clone())
    };

    for (skill_name, content) in agent_skills(agent) {
        if has_skill_filename {
            // Shared directory (e.g. .cursor/rules/) — use skill-specific filename
            let ext = global_config
                .skill_filename
                .as_deref()
                .and_then(|f| f.rsplit('.').next())
                .unwrap_or("md");
            let filename = format!("{}.{}", skill_name, ext);
            let target = skill_base.join(&filename);
            write_managed_skill_file(agent, skill_name, &target, content)?;
        } else {
            // Dedicated directory per skill (e.g. .claude/skills/vibewbz/)
            let skill_dir = skill_base.join(skill_name);
            let target = skill_dir.join("SKILL.md");
            write_managed_skill_file(agent, skill_name, &target, content)?;
        }
    }
    Ok(())
}

/// Remove all skill files for a given agent.
/// If `skill_filename` is set, removes only skill-specific files (shared
/// directories like `.cursor/rules/` may contain other user files).
/// Otherwise, removes each skill's dedicated directory.
pub(super) fn uninstall_skill(agent: &str) -> anyhow::Result<()> {
    let agent_def = match resources::agent_by_id(agent) {
        Some(def) => def,
        None => return Ok(()),
    };
    let global_config = match &agent_def.global_config {
        Some(cfg) => cfg,
        None => return Ok(()),
    };
    let skill_dir_rel = match skill_dir_for_scope(global_config, false) {
        Some(dir) => dir,
        None => return Ok(()),
    };

    let home = home_dir()?;
    uninstall_skill_at_root(agent, global_config, &home, skill_dir_rel)
}

/// Remove all project/workspace skill files for a given agent.
pub(super) fn uninstall_project_skill(agent: &str, workspace: &Path) -> anyhow::Result<()> {
    let agent_def = match resources::agent_by_id(agent) {
        Some(def) => def,
        None => return Ok(()),
    };
    let global_config = match &agent_def.global_config {
        Some(cfg) => cfg,
        None => return Ok(()),
    };
    let skill_dir_rel = match skill_dir_for_scope(global_config, true) {
        Some(dir) => dir,
        None => return Ok(()),
    };

    uninstall_skill_at_root(agent, global_config, workspace, skill_dir_rel)
}

fn uninstall_skill_at_root(
    agent: &str,
    global_config: &resources::AgentGlobalConfig,
    root: &Path,
    skill_dir_rel: &str,
) -> anyhow::Result<()> {
    let primary_skill_dir = root.join(skill_dir_rel);
    let has_skill_filename = global_config.skill_filename.is_some();
    let skill_base = if has_skill_filename {
        primary_skill_dir.clone()
    } else {
        primary_skill_dir
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or(primary_skill_dir.clone())
    };

    for (skill_name, _) in agent_skills(agent) {
        if has_skill_filename {
            let ext = global_config
                .skill_filename
                .as_deref()
                .and_then(|f| f.rsplit('.').next())
                .unwrap_or("md");
            let filename = format!("{}.{}", skill_name, ext);
            let target = skill_base.join(&filename);
            if is_managed_skill_file(&target)? {
                std::fs::remove_file(&target).with_context(|| format!("Remove {:?}", target))?;
                tracing::info!(
                    "[integrations] Removed {}/{} skill at {:?}",
                    agent,
                    skill_name,
                    target
                );
            }
        } else {
            let skill_dir = skill_base.join(skill_name);
            let target = skill_dir.join("SKILL.md");
            if is_managed_skill_file(&target)? {
                std::fs::remove_dir_all(&skill_dir)
                    .with_context(|| format!("Remove {:?}", skill_dir))?;
                tracing::info!(
                    "[integrations] Removed {}/{} skill at {:?}",
                    agent,
                    skill_name,
                    skill_dir
                );
            }
        }
    }
    Ok(())
}

fn skill_dir_for_scope(
    global_config: &resources::AgentGlobalConfig,
    project_scoped: bool,
) -> Option<&str> {
    if project_scoped {
        global_config
            .project_skill_dir
            .as_deref()
            .or(global_config.skill_dir.as_deref())
    } else {
        global_config.skill_dir.as_deref()
    }
}

fn write_managed_skill_file(
    agent: &str,
    skill_name: &str,
    target: &Path,
    content: &str,
) -> anyhow::Result<()> {
    if target.exists() {
        if !target.is_file() || !is_managed_skill_file(target)? {
            tracing::warn!(
                "[integrations] Skipped {}/{} skill at {:?}: existing file is not VibeWbz-managed",
                agent,
                skill_name,
                target
            );
            return Ok(());
        }
    }

    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).with_context(|| format!("Create {:?}", parent))?;
    }
    std::fs::write(target, content).with_context(|| format!("Write {:?}", target))?;
    tracing::info!(
        "[integrations] Installed {}/{} skill at {:?}",
        agent,
        skill_name,
        target
    );
    Ok(())
}

fn is_managed_skill_file(path: &Path) -> anyhow::Result<bool> {
    if !path.exists() {
        return Ok(false);
    }
    if !path.is_file() {
        return Ok(false);
    }
    let content = std::fs::read_to_string(path).with_context(|| format!("Read {:?}", path))?;
    Ok(content.contains("VibeWbz")
        || content.contains("vibewbz")
        || content.contains("_vibewbz:")
        || content.contains("metadata: vibewbz"))
}

// All skills to deploy, per agent. Generated by `src/core/build.rs`.
include!(concat!(env!("OUT_DIR"), "/agent_skills_manifest.rs"));

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;

    fn unique_test_dir(name: &str) -> PathBuf {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!(
            "vibewbz-skills-{name}-{}-{nonce}",
            std::process::id()
        ))
    }

    fn frontmatter_field<'a>(content: &'a str, field: &str) -> Option<&'a str> {
        let mut lines = content.lines();
        if lines.next()? != "---" {
            return None;
        }
        let prefix = format!("{field}:");
        for line in lines {
            if line == "---" {
                return None;
            }
            if let Some(value) = line.strip_prefix(&prefix) {
                return Some(value.trim());
            }
        }
        None
    }

    #[test]
    fn skill_frontmatter_descriptions_quote_mapping_colons() {
        for agent in ["claude", "codex"] {
            for (skill_name, content) in agent_skills(agent) {
                let Some(description) = frontmatter_field(content, "description") else {
                    continue;
                };
                if description.contains(": ") {
                    assert!(
                        description.starts_with('"') || description.starts_with('\''),
                        "{agent}/{skill_name} description contains an unquoted YAML mapping colon"
                    );
                }
            }
        }
    }

    #[test]
    fn skill_protocol_tags_match_runtime_constants() {
        for agent in ["claude", "codex"] {
            for (skill_name, content) in agent_skills(agent) {
                for required in [
                    crate::channels::agent_protocol::PROTOCOL_OPEN,
                    crate::channels::agent_protocol::PROTOCOL_CLOSE,
                    "initialize_subagents",
                    "wait_for_subagents",
                ] {
                    assert!(
                        content.contains(required),
                        "{agent}/{skill_name} missing required protocol token `{required}`"
                    );
                }
            }
        }
    }

    #[test]
    fn project_skill_install_uses_agent_specific_locations() {
        let dir = unique_test_dir("matrix");
        fs::create_dir_all(&dir).unwrap();

        for (agent, expected) in [
            ("claude", ".claude/skills/agent-collaboration/SKILL.md"),
            ("codex", ".agents/skills/agent-collaboration/SKILL.md"),
        ] {
            install_project_skill(agent, &dir).unwrap();
            if agent_skills(agent).is_empty() {
                assert!(
                    !dir.join(expected).exists(),
                    "{agent} has no embedded skills and should not write {expected}"
                );
            } else {
                assert!(
                    dir.join(expected).exists(),
                    "{agent} should install {expected}"
                );
                let content = fs::read_to_string(dir.join(expected)).unwrap();
                assert!(content.contains("VibeWbz"));
            }
        }
        assert!(!dir
            .join(".codex/skills/agent-collaboration/SKILL.md")
            .exists());
        assert!(!dir.join(".codex/config.toml").exists());

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn project_skill_install_does_not_overwrite_unmanaged_skill() {
        let dir = unique_test_dir("no-overwrite");
        let target = dir.join(".agents/skills/agent-collaboration/SKILL.md");
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(&target, "user-owned skill").unwrap();

        install_project_skill("codex", &dir).unwrap();

        assert_eq!(fs::read_to_string(&target).unwrap(), "user-owned skill");

        fs::remove_dir_all(&dir).unwrap();
    }
}
