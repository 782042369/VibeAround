# 知行Ai (VibeAround)

Desktop launcher and companion workspace (`src/desktop/`, `src/desktop-ui/`, `src/core/`, `src/server/`).

## Development

```bash
bun install --cwd src --frozen-lockfile
./scripts/check.sh
```

- `src/desktop/`: Tauri v2 host, relay integration, Codex tools, and build-time bundled skills (`src/resources/codex-skills/`).
- `src/desktop-ui/`: React + Vite desktop UI.
- `src/core/` & `src/server/`: Shared runtime, agent collaboration protocol, and loopback API/MCP daemon.
- `src/shared/client-ts/`: Zod wire schemas enforced against `src/server/src/api_types.rs`.

## Upstream Thanks

- [jazzenchen/VibeAround](https://github.com/jazzenchen/VibeAround)
- [Codex App Agents Mirror](https://codexapp.agentsmirror.com)
