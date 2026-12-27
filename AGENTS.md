# 知行Ai (VibeAround)

Tauri v2 desktop launcher for Codex/Claude tools, relay account management, and bundled end-user Codex skills (`src/desktop/`, `src/desktop-ui/`, `src/landing/`).

## Verify

```bash
./scripts/check.sh
```

Runs `cargo test --workspace`, `bun test` (Tauri IPC & resource contract), `desktop-ui` build, `scripts/test_skill_scripts.py`, and `scripts/check_skills_contracts.py`.

## Hard Invariants

- **Tauri IPC contract**: Every `invoke(...)` command called from `src/desktop-ui/src/` must be registered in `src/desktop/src/main.rs` (`src/desktop-ui/qa/ipcContract.test.ts` enforces this).
- **Bundled skills (`src/resources/codex-skills/`)**: Never commit or leak `sk-` keys or placeholder secrets. Bump `BUNDLED_SKILLS_VERSION` in `src/desktop/src/bundled_skills.rs` when shipping updated skill content.
- **Health/diagnostics APIs**: Never return or format raw API keys in structs, JSON, or `Debug` output.
- **Suppressions & live tests**: Do not add `@ts-ignore`, `eslint-disable`, or new `#[allow(dead_code)]`; keep host-app scans marked `#[ignore]` so `./scripts/check.sh` stays deterministic.

## Discipline

- Inspect code, types, tests, and script `--help` before editing; do not duplicate CLI flags or schemas into prose.
- Keep `AGENTS.md` ≤ 50 lines; put enforceable rules in tests or `scripts/check_skills_contracts.py`.
