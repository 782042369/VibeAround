//! Dual SQLite and legacy JSON persistence for Codex Desktop global state.

use std::collections::BTreeSet;
use std::path::Path;
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::Value;

pub(crate) const GLOBAL_STATE_SQLITE_FILE: &str = ".codex-global-state.sqlite";
pub(crate) const GLOBAL_STATE_JSON_FILE: &str = ".codex-global-state.json";
const GLOBAL_SCOPE: &str = "global";
const ATOM_SCOPE: &str = "atom";
const OWNER_ATOMS_PREFIX: &str = "electron-owner-atoms:";
const CONTENT_OWNER_KEY: &str = "electron-renderer-content-owner";
const SIGNED_OUT_OWNER: &str = "signed-out";
const LOCALE_OVERRIDE_KEY: &str = "localeOverride";
const PERSISTED_ATOM_STATE_KEY: &str = "electron-persisted-atom-state";
const TARGET_LOCALE: &str = "zh-CN";

fn has_settings_table(conn: &Connection) -> Result<bool> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'",
            [],
            |row| row.get(0),
        )
        .optional()
        .context("检查全局状态表结构失败")?;
    Ok(exists.is_some())
}

fn read_sqlite_setting(conn: &Connection, scope: &str, key: &str) -> Result<Option<String>> {
    conn.query_row(
        "SELECT value FROM settings WHERE scope = ?1 AND key = ?2",
        params![scope, key],
        |row| row.get(0),
    )
    .optional()
    .context("读取全局状态配置项失败")
}

fn decode_non_empty_json_string(raw: &str) -> Option<String> {
    serde_json::from_str::<String>(raw)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn backup_sqlite_best_effort(codex_home: &Path, sqlite_path: &Path) {
    let backup_dir = codex_home.join("backups");
    if std::fs::create_dir_all(&backup_dir).is_err() {
        return;
    }
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let target = backup_dir.join(format!("{GLOBAL_STATE_SQLITE_FILE}.i18n.{stamp}.bak"));
    let _ = std::fs::copy(sqlite_path, &target);
    let wal_path = codex_home.join(format!("{GLOBAL_STATE_SQLITE_FILE}-wal"));
    if wal_path.is_file() {
        let wal_target = backup_dir.join(format!("{GLOBAL_STATE_SQLITE_FILE}-wal.i18n.{stamp}.bak"));
        let _ = std::fs::copy(&wal_path, &wal_target);
    }
}

fn backup_json_best_effort(codex_home: &Path, json_path: &Path) {
    if !json_path.is_file() {
        return;
    }
    let backup_dir = codex_home.join("backups");
    if std::fs::create_dir_all(&backup_dir).is_err() {
        return;
    }
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let target = backup_dir.join(format!("{GLOBAL_STATE_JSON_FILE}.i18n.{stamp}.bak"));
    let _ = std::fs::copy(json_path, &target);
}

fn read_json_object(json_path: &Path) -> Result<Value> {
    if !json_path.is_file() {
        return Ok(serde_json::json!({}));
    }
    let raw = std::fs::read_to_string(json_path).unwrap_or_else(|_| "{}".to_string());
    let val: Value = serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({}));
    if !val.is_object() {
        return Err(anyhow!("桌面端全局状态文件格式异常"));
    }
    Ok(val)
}

fn write_json_object(json_path: &Path, val: &Value) -> Result<()> {
    let formatted = serde_json::to_string_pretty(val).context("序列化全局状态失败")?;
    std::fs::write(json_path, formatted).context("写入全局状态失败")?;
    Ok(())
}

/// Reads `localeOverride` from Codex's SQLite global state when present.
/// Does not fall back to legacy JSON once SQLite contains `settings`, because
/// Codex 26.12+ ignores `.codex-global-state.json` after migration.
pub(crate) fn read_locale_override(codex_home: &Path) -> Option<String> {
    let sqlite_path = codex_home.join(GLOBAL_STATE_SQLITE_FILE);
    if sqlite_path.is_file() {
        if let Ok(conn) = Connection::open_with_flags(
            &sqlite_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) {
            let _ = conn.busy_timeout(Duration::from_secs(3));
            if matches!(has_settings_table(&conn), Ok(true)) {
                return read_locale_from_sqlite(&conn);
            }
        }
    }

    read_locale_from_json(&codex_home.join(GLOBAL_STATE_JSON_FILE))
}

fn read_locale_from_sqlite(conn: &Connection) -> Option<String> {
    let current_owner = read_sqlite_setting(conn, GLOBAL_SCOPE, CONTENT_OWNER_KEY)
        .ok()
        .flatten()
        .and_then(|raw| decode_non_empty_json_string(&raw));

    let mut scopes = Vec::with_capacity(3);
    if let Some(owner) = current_owner {
        scopes.push(format!("{OWNER_ATOMS_PREFIX}{owner}"));
    }
    let signed_out_scope = format!("{OWNER_ATOMS_PREFIX}{SIGNED_OUT_OWNER}");
    if !scopes.contains(&signed_out_scope) {
        scopes.push(signed_out_scope);
    }
    scopes.push(ATOM_SCOPE.to_string());

    for scope in scopes {
        if let Some(val) = read_sqlite_setting(conn, &scope, LOCALE_OVERRIDE_KEY)
            .ok()
            .flatten()
            .and_then(|raw| decode_non_empty_json_string(&raw))
        {
            return Some(val);
        }
    }

    if let Ok(Some(raw)) = conn
        .query_row(
            "SELECT value FROM settings WHERE scope LIKE 'electron-owner-atoms:%' AND key = ?1 ORDER BY scope LIMIT 1",
            params![LOCALE_OVERRIDE_KEY],
            |row| row.get::<_, String>(0),
        )
        .optional()
    {
        if let Some(val) = decode_non_empty_json_string(&raw) {
            return Some(val);
        }
    }

    read_sqlite_setting(conn, GLOBAL_SCOPE, LOCALE_OVERRIDE_KEY)
        .ok()
        .flatten()
        .and_then(|raw| decode_non_empty_json_string(&raw))
}

fn read_locale_from_json(json_path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(json_path).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let current_owner = val
        .get(CONTENT_OWNER_KEY)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let extract = |obj: Option<&Value>| {
        obj.and_then(|v| v.get(LOCALE_OVERRIDE_KEY))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };

    if let Some(owner) = current_owner {
        if let Some(found) = extract(val.get(format!("{OWNER_ATOMS_PREFIX}{owner}"))) {
            return Some(found);
        }
    }

    extract(val.get(format!("{OWNER_ATOMS_PREFIX}{SIGNED_OUT_OWNER}")))
        .or_else(|| extract(val.get(PERSISTED_ATOM_STATE_KEY)))
        .or_else(|| extract(Some(&val)))
}

/// Writes or removes `localeOverride` across SQLite (if initialized) and legacy JSON.
/// Returns `Ok(true)` when SQLite was updated.
pub(crate) fn write_locale_override(codex_home: &Path, enable: bool) -> Result<bool> {
    std::fs::create_dir_all(codex_home).context("创建桌面端配置目录失败")?;
    let sqlite_path = codex_home.join(GLOBAL_STATE_SQLITE_FILE);
    let json_path = codex_home.join(GLOBAL_STATE_JSON_FILE);

    let mut updated_sqlite = false;
    if sqlite_path.is_file() {
        let mut conn = Connection::open(&sqlite_path).context("打开桌面端状态库失败")?;
        let _ = conn.busy_timeout(Duration::from_secs(5));
        if has_settings_table(&conn)? {
            backup_sqlite_best_effort(codex_home, &sqlite_path);
            let encoded_locale = serde_json::to_string(TARGET_LOCALE)?;
            let tx = conn.transaction().context("开启桌面端状态事务失败")?;

            if enable {
                let mut target_scopes = BTreeSet::new();
                target_scopes.insert(format!("{OWNER_ATOMS_PREFIX}{SIGNED_OUT_OWNER}"));
                target_scopes.insert(ATOM_SCOPE.to_string());

                if let Some(owner) = read_sqlite_setting(&tx, GLOBAL_SCOPE, CONTENT_OWNER_KEY)?
                    .and_then(|raw| decode_non_empty_json_string(&raw))
                {
                    target_scopes.insert(format!("{OWNER_ATOMS_PREFIX}{owner}"));
                }

                if let Ok(mut stmt) = tx.prepare(
                    "SELECT DISTINCT scope FROM settings WHERE scope LIKE 'electron-owner-atoms:%'",
                ) {
                    if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(0)) {
                        for scope in rows.flatten() {
                            if !scope.is_empty() {
                                target_scopes.insert(scope);
                            }
                        }
                    }
                }

                for scope in &target_scopes {
                    tx.execute(
                        "INSERT INTO settings (scope, key, value) VALUES (?1, ?2, ?3)
                         ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value
                         WHERE settings.value IS NOT excluded.value",
                        params![scope, LOCALE_OVERRIDE_KEY, encoded_locale],
                    )
                    .context("写入桌面端中文语言偏好失败")?;

                    // Codex's sqlite-writer keeps a `{}` placeholder row in `global` for every owner scope.
                    if scope.starts_with(OWNER_ATOMS_PREFIX) {
                        tx.execute(
                            "INSERT OR IGNORE INTO settings (scope, key, value) VALUES (?1, ?2, '{}')",
                            params![GLOBAL_SCOPE, scope],
                        )
                        .context("初始化桌面端账号语言作用域失败")?;
                    }
                }
            } else {
                tx.execute(
                    "DELETE FROM settings
                     WHERE key = ?1
                       AND (scope = 'global' OR scope = 'atom' OR scope LIKE 'electron-owner-atoms:%')",
                    params![LOCALE_OVERRIDE_KEY],
                )
                .context("清除桌面端中文语言偏好失败")?;
            }

            tx.commit().context("提交桌面端状态事务失败")?;
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            updated_sqlite = true;
        }
    }

    if json_path.is_file() || !updated_sqlite {
        backup_json_best_effort(codex_home, &json_path);
        let mut root = read_json_object(&json_path)?;
        let obj = root
            .as_object_mut()
            .ok_or_else(|| anyhow!("桌面端全局状态文件格式异常"))?;

        if enable {
            let owner = obj
                .get(CONTENT_OWNER_KEY)
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(SIGNED_OUT_OWNER)
                .to_string();

            obj.insert(
                LOCALE_OVERRIDE_KEY.to_string(),
                Value::String(TARGET_LOCALE.to_string()),
            );

            let mut map_keys = vec![
                PERSISTED_ATOM_STATE_KEY.to_string(),
                format!("{OWNER_ATOMS_PREFIX}{SIGNED_OUT_OWNER}"),
                format!("{OWNER_ATOMS_PREFIX}{owner}"),
            ];
            map_keys.sort();
            map_keys.dedup();

            for map_key in map_keys {
                let entry = obj
                    .entry(map_key)
                    .or_insert_with(|| serde_json::json!({}));
                if let Some(map) = entry.as_object_mut() {
                    map.insert(
                        LOCALE_OVERRIDE_KEY.to_string(),
                        Value::String(TARGET_LOCALE.to_string()),
                    );
                }
            }
        } else {
            obj.remove(LOCALE_OVERRIDE_KEY);
            if let Some(map) = obj
                .get_mut(PERSISTED_ATOM_STATE_KEY)
                .and_then(Value::as_object_mut)
            {
                map.remove(LOCALE_OVERRIDE_KEY);
            }
            let owner_keys: Vec<String> = obj
                .keys()
                .filter(|k| k.starts_with(OWNER_ATOMS_PREFIX))
                .cloned()
                .collect();
            for key in owner_keys {
                if let Some(map) = obj.get_mut(&key).and_then(Value::as_object_mut) {
                    map.remove(LOCALE_OVERRIDE_KEY);
                }
            }
        }

        write_json_object(&json_path, &root)?;
    }

    Ok(updated_sqlite)
}

/// Applies quick-launch global flags to SQLite (when initialized) and legacy JSON.
pub(crate) fn write_quick_launch_flags(
    codex_home: &Path,
    lite_pet_mode: bool,
    disable_trace_disk_write: bool,
) -> Result<Vec<String>> {
    if !lite_pet_mode && !disable_trace_disk_write {
        return Ok(Vec::new());
    }

    let mut pairs: Vec<(&'static str, &'static str)> = Vec::new();
    let mut applied = Vec::new();

    if lite_pet_mode {
        pairs.push(("electron-avatar-overlay-open", "false"));
        applied.push("已开启精简宠物模式（跳过桌面宠物浮窗预加载）".to_string());
    }
    if disable_trace_disk_write {
        pairs.push(("electron-desktop-otraces-sample-rate", "0"));
        pairs.push(("electron-internal-update-cdn-enabled", "false"));
        applied.push("已关闭启动期采样写盘与阻塞式更新检测".to_string());
    }

    std::fs::create_dir_all(codex_home).context("创建桌面端配置目录失败")?;
    let sqlite_path = codex_home.join(GLOBAL_STATE_SQLITE_FILE);
    let json_path = codex_home.join(GLOBAL_STATE_JSON_FILE);

    let mut updated_sqlite = false;
    if sqlite_path.is_file() {
        let mut conn = Connection::open(&sqlite_path).context("打开桌面端状态库失败")?;
        let _ = conn.busy_timeout(Duration::from_secs(5));
        if has_settings_table(&conn)? {
            let tx = conn.transaction().context("开启桌面端状态事务失败")?;
            for (key, encoded) in &pairs {
                tx.execute(
                    "INSERT INTO settings (scope, key, value) VALUES (?1, ?2, ?3)
                     ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value
                     WHERE settings.value IS NOT excluded.value",
                    params![GLOBAL_SCOPE, key, encoded],
                )
                .context("更新桌面端启动优化项失败")?;
            }
            tx.commit().context("提交桌面端启动优化项失败")?;
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            updated_sqlite = true;
        }
    }

    if json_path.is_file() || !updated_sqlite {
        let mut root = read_json_object(&json_path)?;
        if let Some(obj) = root.as_object_mut() {
            let mut dirty = false;
            for (key, encoded) in &pairs {
                let target_val: Value = serde_json::from_str(encoded)?;
                if obj.get(*key) != Some(&target_val) {
                    obj.insert((*key).to_string(), target_val);
                    dirty = true;
                }
            }
            if dirty {
                write_json_object(&json_path, &root)?;
            }
        }
    }

    Ok(applied)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use uuid::Uuid;

    fn temp_codex_home() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vibewbz-state-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn init_sqlite(home: &Path, owner: &str) -> Connection {
        let db_path = home.join(GLOBAL_STATE_SQLITE_FILE);
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE settings (
                scope TEXT NOT NULL,
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                PRIMARY KEY (scope, key)
            ) WITHOUT ROWID;
            PRAGMA user_version = 1;",
        )
        .unwrap();
        conn.execute(
            "INSERT INTO settings (scope, key, value) VALUES ('global', ?1, ?2)",
            params![CONTENT_OWNER_KEY, serde_json::to_string(owner).unwrap()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO settings (scope, key, value) VALUES ('global', ?1, '{}')",
            params![format!("{OWNER_ATOMS_PREFIX}{owner}")],
        )
        .unwrap();
        conn
    }

    #[test]
    fn sqlite_dual_owner_enable_read_and_disable() {
        let home = temp_codex_home();
        let _conn = init_sqlite(&home, "acct-123");
        drop(_conn);

        assert_eq!(read_locale_override(&home), None);

        let used_sqlite = write_locale_override(&home, true).unwrap();
        assert!(used_sqlite);
        assert_eq!(read_locale_override(&home).as_deref(), Some("zh-CN"));

        let conn = Connection::open(home.join(GLOBAL_STATE_SQLITE_FILE)).unwrap();
        let signed_out = read_sqlite_setting(
            &conn,
            "electron-owner-atoms:signed-out",
            LOCALE_OVERRIDE_KEY,
        )
        .unwrap();
        let acct =
            read_sqlite_setting(&conn, "electron-owner-atoms:acct-123", LOCALE_OVERRIDE_KEY)
                .unwrap();
        let atom = read_sqlite_setting(&conn, ATOM_SCOPE, LOCALE_OVERRIDE_KEY).unwrap();
        let global_marker =
            read_sqlite_setting(&conn, GLOBAL_SCOPE, "electron-owner-atoms:signed-out").unwrap();
        assert_eq!(signed_out.as_deref(), Some("\"zh-CN\""));
        assert_eq!(acct.as_deref(), Some("\"zh-CN\""));
        assert_eq!(atom.as_deref(), Some("\"zh-CN\""));
        assert_eq!(global_marker.as_deref(), Some("{}"));
        drop(conn);

        let used_sqlite_off = write_locale_override(&home, false).unwrap();
        assert!(used_sqlite_off);
        assert_eq!(read_locale_override(&home), None);

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn sqlite_presence_prevents_stale_json_false_positive() {
        let home = temp_codex_home();
        let _conn = init_sqlite(&home, "signed-out");
        drop(_conn);

        let stale_json = serde_json::json!({
            "localeOverride": "zh-CN",
            "electron-persisted-atom-state": { "localeOverride": "zh-CN" }
        });
        std::fs::write(
            home.join(GLOBAL_STATE_JSON_FILE),
            serde_json::to_string_pretty(&stale_json).unwrap(),
        )
        .unwrap();

        assert_eq!(read_locale_override(&home), None);

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn legacy_json_only_enable_read_and_disable() {
        let home = temp_codex_home();
        assert_eq!(read_locale_override(&home), None);

        let used_sqlite = write_locale_override(&home, true).unwrap();
        assert!(!used_sqlite);
        assert_eq!(read_locale_override(&home).as_deref(), Some("zh-CN"));

        let used_sqlite_off = write_locale_override(&home, false).unwrap();
        assert!(!used_sqlite_off);
        assert_eq!(read_locale_override(&home), None);

        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn quick_launch_flags_update_sqlite_global_scope() {
        let home = temp_codex_home();
        let _conn = init_sqlite(&home, "signed-out");
        drop(_conn);

        let steps = write_quick_launch_flags(&home, true, true).unwrap();
        assert_eq!(steps.len(), 2);

        let conn = Connection::open(home.join(GLOBAL_STATE_SQLITE_FILE)).unwrap();
        assert_eq!(
            read_sqlite_setting(&conn, GLOBAL_SCOPE, "electron-avatar-overlay-open")
                .unwrap()
                .as_deref(),
            Some("false")
        );
        assert_eq!(
            read_sqlite_setting(&conn, GLOBAL_SCOPE, "electron-desktop-otraces-sample-rate")
                .unwrap()
                .as_deref(),
            Some("0")
        );
        assert_eq!(
            read_sqlite_setting(&conn, GLOBAL_SCOPE, "electron-internal-update-cdn-enabled")
                .unwrap()
                .as_deref(),
            Some("false")
        );

        let _ = std::fs::remove_dir_all(&home);
    }
}
