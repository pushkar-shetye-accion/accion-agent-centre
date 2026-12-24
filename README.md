# Accion Agent Manager

A desk for agents, commands, skills, and workflows. It reads and writes the Claude Code files in `~/.claude`, and it can run in a browser or in a native window.

Repository: [pushkar-shetye-accion/accion-agent-centre](https://github.com/pushkar-shetye-accion/accion-agent-centre)

## What it does

Accion Agent Manager is a local desk on top of an existing Claude Code setup. Agents, commands, skills, workflows, plugins, and MCP servers stay in `~/.claude`. The app edits those files directly. There is no separate database and no account.

The browser app is a Nuxt server on port 3030. The desktop app is a Rust window (Tauri 2) that uses the system webview. A packaged build starts one Node server beside that window, because the API, websockets, and terminal need Node. The window listens on `127.0.0.1` only.

## The desk

The home page is a ledger titled Today: counts, items that need a look, the agent roster, and slash commands. Navigation is a text row under a dark top bar, grouped as Library, Connect, and Workspace. There is no left sidebar.

The top bar holds project-folder selection, search, the assistant, appearance, and shortcut help. Search opens the command palette. From an empty palette you can create an agent, command, skill, or workflow, or jump to any section.

Appearance is light, dark, or system, comfortable or compact density, and one of three accents: Accion, Signal, or Iris.

| Section | What you do there |
| --- | --- |
| Agents | Create and edit agents, including model, color, memory, and instructions. Open an agent to test it in the studio. |
| Commands | Slash commands with a description, argument hint, allowed tools, and an optional agent link. |
| Skills | Skill folders under `~/.claude/skills`. Import skills from a GitHub repository. |
| Workflows | Ordered steps that point at agents. |
| Plugins | Browse and install marketplace plugins. |
| MCP Servers | Manage MCP server configuration. |
| Output Styles | Edit output styles. |
| Artifacts | Project artifacts produced from CLI sessions. |
| CLI | Terminal tab with a real shell, token and cost metrics, file changes, and tool timeline. Chat tab talks to the Claude Code SDK. |
| Explore | Templates and marketplace browsing. |
| Graph | Relationship map built from frontmatter and references in the files. |
| Settings | Claude directory, appearance, and app options. |

Keyboard shortcuts:

| Shortcut | Action |
| --- | --- |
| ⌘K / Ctrl+K | Command palette |
| ⌘J / Ctrl+J | Assistant |
| ⌘B / Ctrl+B | Show or hide the link row |
| ⌘/ / Ctrl+/ | Shortcut help |

## Requirements

- [Bun](https://bun.sh), or Node.js 22
- A Claude Code setup under `~/.claude` (override the directory with `CLAUDE_DIR`)
- For the desktop app: a Rust toolchain (`rustc` and `cargo`)

## Run it in the browser

```bash
git clone https://github.com/pushkar-shetye-accion/accion-agent-centre.git
cd accion-agent-centre
bun install
bun run dev
```

Open http://localhost:3030.

Production:

```bash
bun run build
bun run start
```

`bun run start` serves the built server on port 3030. If `.output/server` is missing, the start script builds it first.

## Desktop app

```bash
bun run desktop         # Rust window against the dev server on port 3030
bun run desktop:build   # Installer for this operating system
```

`bun run desktop` reuses a dev server that is already listening on port 3030. Quit any extra dev server before starting it, so only one Nuxt process is running.

`bun run desktop:build` produces the installer for the machine you build on. On macOS that is an `.app` and a `.dmg` under `src-tauri/target/release/bundle/`. Tagged releases also publish the macOS `.dmg` and `.app.tar.gz`. Windows and Linux installers are built on those systems, because the terminal native module is platform-specific.

The installed app is the release window plus one Node server. The dev compiler, live reload, and DevTools are not in the installer. Closing the window stops the server.

## Where files live

| Kind | Path |
| --- | --- |
| Agents | `~/.claude/agents/*.md` |
| Commands | `~/.claude/commands/**/*.md` |
| Skills | `~/.claude/skills/<name>/SKILL.md` |
| Workflows | `~/.claude/workflows/*.json` |
| CLI session history | `~/.claude/cli-history/` |
| Chat sessions | `~/.claude/chat-sessions/` |

The relationship graph is derived from those files: an `agent:` field, `subagent_type` references, `/command` mentions, and agent names in the body text.

## Scripts

```bash
bun run dev            # Dev server at http://localhost:3030
bun run build          # Production server in .output/
bun run start          # Run the production server
bun run preview        # Preview the production build
bun run typecheck      # TypeScript check
bun run desktop        # Dev desktop window
bun run desktop:build  # OS installer
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues: https://github.com/pushkar-shetye-accion/accion-agent-centre/issues

## License

MIT. See [LICENSE](LICENSE).
