# Contributing to Accion Agent Manager

Accion Agent Manager is the desk in this repository: a Nuxt app over `~/.claude`, and a Rust window for the desktop build.

Repository: https://github.com/pushkar-shetye-accion/accion-agent-centre

## Development setup

```bash
git clone https://github.com/pushkar-shetye-accion/accion-agent-centre.git
cd accion-agent-centre
bun install
bun run dev
```

Open http://localhost:3030.

The desktop window needs Rust as well as Bun:

```bash
bun run desktop
```

That command reuses a server already listening on port 3030. Stop other dev servers first so you are not running two copies.

Production and installers:

```bash
bun run build
bun run start
bun run desktop:build
```

`desktop:build` makes the installer for the OS you are on. Build Windows and Linux installers on those systems. The terminal module ships a native binary for the host only.

## Making a change

1. Branch from `master`.
2. Make the change.
3. Run `bun run dev` and check the page you touched.
4. Run `bun run typecheck`.
5. Open a pull request against `master` with a short description of why the change is there.

UI changes should be checked in the browser: use the feature, then check any other page that shares the same state.

## Where code goes

- Pages live in `app/pages/`.
- Shared UI lives in `app/components/`. `chat/`, `studio/`, and `cli/` are auto-imported without a prefix.
- Data loading lives in `app/composables/`. CRUD goes through `useCrud.ts`.
- Product name, navigation, and icons live in `app/utils/brand.ts`.
- Model ids, labels, and colors live in `app/utils/models.ts` and `server/utils/models.ts`. Do not hardcode `sonnet`, `opus`, or `haiku` anywhere else.
- The API lives in `server/api/`. Files under `~/.claude` are read and written from `server/utils/`.
- The desktop window lives in `src-tauri/`. It opens the system webview and, in a packaged build, starts the Node server. Do not rewrite the Nuxt server in Rust.

## Issues

https://github.com/pushkar-shetye-accion/accion-agent-centre/issues

Open an issue before a large change so the approach can be agreed first.
