# Dust3D Web Forge

A customized, AI-refined edition of **Dust3D Web** — the browser-based 3D modelling tool built on
[Dust3D](https://github.com/huxingyi/dust3d) — with a reworked interface and extra workflow features.

## Credits and lineage

Dust3D Web Forge is **not** an official Dust3D project. It is a community custom version that stands
on two open-source projects, both released under the MIT licence:

- **[Dust3D](https://github.com/huxingyi/dust3d)** — the C++ modelling, texturing, rigging and
  animation core (plus the agent modelling toolkit). Copyright (c) the Dust3D Project, MIT.
  Its source is vendored in [`vendor/dust3d`](https://github.com/huxingyi/dust3d) as a git submodule and compiled to
  WebAssembly; it keeps its own [MIT licence](https://github.com/huxingyi/dust3d/blob/master/LICENSE).
- **[Dust3D Web](https://github.com/tarwin/dust3d-web)** — the browser port and its Vue 3 /
  TypeScript / Three.js editor, by Tarwin Stroh-Spijer, MIT. **This project is a modified version
  of that codebase**; its original copyright notice is kept in [LICENSE](LICENSE).

The upstream repositories are left untouched. Everything new, changed or fixed here lives only in
this repository, and the original projects are not responsible for it in any way.

## What is different from Dust3D Web

The web UI and some features were modified with **AI assistance** (AI-assisted coding) to
customise the editor and smooth out everyday workflows:

- **File name and saving** — click the file name in the top bar (left of *Agent*) to rename it;
  *Save* and *Export .glb* append a readable local timestamp, e.g.
  `my model_2026-12-31_15-23-56-053.ds3` / `.glb`, so downloads never overwrite each other.
- **Copy, paste, duplicate parts** — `Ctrl+C` / `Ctrl+V` / `Ctrl+D` (`⌘` on macOS). `Ctrl+V`
  offsets the pasted copy a little, `Ctrl+D` duplicates in place; copied parts work across tabs
  and documents, keep groups, and reference images / models are carried along.
- **Small hints** — pressing a part shortcut (H, L, M, B, U, C, J, `Ctrl+C`, `Ctrl+D`) with nothing
  selected now shows a small toast at the top centre instead of doing nothing silently.
- **Undo / redo with labels** — the Undo and Redo tooltips name the action they will undo/redo
  (e.g. *Undo: Duplicate parts (⌘Z)*).
- **Parts filter** — a search box under the Parts toolbar; `Ctrl+F` focuses it, `Esc` clears it.
  Works in list and grid views; drag-and-drop is disabled while filtering.
- **One editor per browser** — opening a second tab shows a holding page instead of starting a
  second engine, so two tabs can't fight over autosave. From there you can jump to the existing
  tab or take over in the current one (the old tab flushes its autosave first).
- **Double-click a node** in the 2D view to select its whole part.
- **Autosave / reload** — the open document (including assets) is kept in IndexedDB and restored
  after a refresh, with no "discard changes?" prompt.
- **Interface polish** — brighter theme, larger base font, finer scroll zoom, default colour and
  hex colour paste in a small Settings dialog, "Combine" as a radio group, collapsed property
  sections by default, parts list show/hide-all, and some shortcut fixes.
- **New part defaults** — Round ends and Extra rings on; Texture off by default.
- **Performance** — sliders coalesce input per animation frame; incremental regeneration no longer
  clones the snapshot; the 3D overlay reuses its buffers and node handles.
- **Windows fixes in `tools/`** — path handling now uses `fileURLToPath`, so `pnpm fetch:models`
  and the test scripts work on Windows (no more `C:\C:\...` paths).

The modelling core, WASM engine, texturing, rigging, animations, MCP server and example models
are from upstream Dust3D / Dust3D Web.

## Requirements

- [Node.js](https://nodejs.org) 22 LTS or newer and [pnpm](https://pnpm.io) 11
  (`corepack enable` picks up the version pinned in `package.json`)
- A browser with WebAssembly threads (any current Chrome, Edge, Firefox or Safari) and
  cross-origin isolation — `pnpm dev` / `pnpm preview` already send the required headers
- Only for **rebuilding the WASM engine**: Emscripten SDK, CMake, Ninja (and `bash` on Windows —
  see [Rebuilding the engine on Windows](#rebuilding-the-engine-on-windows))

A prebuilt engine is committed under `public/engine/`, so you can run and develop the web UI
without installing Emscripten (the `vendor/dust3d` submodule is still needed for its resources,
see [Quick start](#quick-start)).

## Quick start

```sh
git clone --recurse-submodules https://github.com/ZyuanC/Dust3D-Web-Forge.git
cd Dust3D-Web-Forge
pnpm install
pnpm dev            # http://localhost:5173
```

The `vendor/dust3d` submodule is required even for the web UI: the app imports its
`application/resources/` files (`human_head.glb`, `rig_*.xml`). If you cloned without
`--recurse-submodules`, run `git submodule update --init --depth 1` before `pnpm dev` (a full
`git submodule update --init` is only needed to rebuild the engine or run the Node tests).
Press <kbd>?</kbd> in the app for the mouse and keyboard controls.

### Build and preview

```sh
pnpm build          # type check + production bundle in dist/
pnpm preview        # serve dist/ at http://localhost:4173 with COOP/COEP headers
pnpm typecheck      # TypeScript and Vue components
```

Any static host works for `dist/`, as long as it sends
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`
(`public/_headers` does this on Netlify; GitHub Pages cannot set headers, so it won't run there).

### Test models (optional)

```sh
pnpm fetch:models   # downloads the upstream Dust3D test models into public/models (git-ignored)
pnpm test           # snapshot round trips, model generation, incremental cache, textures, rigs, agent
```

Browser smoke tests for the customised features live in [`evidence/`](evidence/); they need a running
`pnpm preview` and a Chromium instance with remote debugging (see each script's header).

### Rebuilding the engine

```sh
git submodule update --init
pnpm build:engine   # public/engine (browser) + build/engine/node (tests)
```

The engine is the upstream Dust3D C++ core compiled to multithreaded WebAssembly with Emscripten.

### Rebuilding the engine on Windows

`pnpm build:engine` is the only step that needs a Unix-like environment. On a clean Windows
machine these are the problems people hit, in order, and how to solve them:

1. **`'bash' is not recognized as an internal or external command`** — the script is a bash script.
   Install [Git for Windows](https://git-scm.com/download/win) and run the commands inside **Git
   Bash** (or add `C:\Program Files\Git\bin` to `PATH` and reopen the terminal).
2. **`emcc not found: install/activate emsdk first`** — install the Emscripten SDK:
   ```sh
   git clone https://github.com/emscripten-core/emsdk.git
   cd emsdk
   ./emsdk install latest
   ./emsdk activate latest
   source ./emsdk_env.sh        # run in every new Git Bash window before building
   ```
   `emcc --version` should print a version. (In CMD/PowerShell use `emsdk_env.bat` instead.)
3. **`emcmake: cmake executable not found on PATH`** — install CMake, e.g.
   `winget install Kitware.CMake`, then reopen the terminal.
4. **`emcmake: no compatible cmake generator found`** — install Ninja, e.g.
   `winget install Ninja-build.Ninja`, then reopen the terminal.
5. **`pnpm fetch:models` fails with `ENOENT ... mkdir 'C:\C:\Users\...'`** — caused by building
   paths from `new URL(...).pathname` on Windows. Fixed in this repository (`fileURLToPath` in
   `tools/`); when merging upstream code, keep that fix.

## Optional: Agent (MCP) link

The upstream MCP server is kept in [`mcp/`](mcp/): an AI agent can build, check, tune and export
models in an open editor tab. It is optional and off unless you turn on **Agent** in the app. See
[`mcp/README.md`](mcp/README.md) for setup.

## Licence

MIT — the same licence as both upstream projects. See [LICENSE](LICENSE): the original Dust3D Web
copyright notice (Tarwin Stroh-Spijer) is retained, and the modifications in this repository are
released under the same MIT terms. The vendored Dust3D core keeps its own
[MIT licence](https://github.com/huxingyi/dust3d/blob/master/LICENSE), as does [`mcp/LICENSE`](mcp/LICENSE). All copyright notices must be
kept when this project is copied, modified or redistributed.
