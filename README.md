# 知行Ai (VibeAround)

Desktop launcher and download site (`src/desktop/`, `src/desktop-ui/`, `src/landing/`).

## Development

```bash
bun install --cwd src --frozen-lockfile
./scripts/check.sh
```

- `src/desktop/`: Tauri v2 host, relay integration, Codex tools, and build-time bundled skills (`src/resources/codex-skills/`).
- `src/desktop-ui/`: React + Vite desktop UI.
- `src/landing/`: Official download landing page.

## Upstream Thanks

- [jazzenchen/VibeAround](https://github.com/jazzenchen/VibeAround)
- [Codex App Agents Mirror](https://codexapp.agentsmirror.com)
