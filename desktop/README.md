# Distill Pets AI Studio on macOS

Created and directed by [CartyChris](https://github.com/CartyChris), with Codex implementation assistance.

On macOS 13 or later, download the Apple Silicon (`arm64`) or Intel (`x64`) ZIP for your Mac. Extract it, move **Distill Pets AI Studio.app** to Applications, and open it. The app bundles Electron, the Distill Pets backend, the renderer, and the Rust/WASM learning core. Node, Python, and a separate Distill Pets server are unnecessary for daily use.

The release is ad hoc signed. macOS may block it on first open because it lacks Apple notarization. After confirming the release and its checksum, use **System Settings → Privacy & Security → Open Anyway** if macOS offers that option for this app.

## Local models

1. Start Ollama or Unsloth Studio separately and install or load a text model in it.
2. In Distill Pets, open **Settings → Local models**. Add an Unsloth Studio API key if your server requires it. Select **Refresh local models**.
3. Under **Pick your brains**, assign an engine to each companion. Choosing a local model enters live mode. The teacher and student can use different engines, including a mix of local models and OpenRouter.

Distill Pets discovers models and sends text chat to the servers’ OpenAI-compatible `/v1/models` and `/v1/chat/completions` paths on IPv4 loopback. It uses ports `11434` for Ollama and `8888` for Unsloth Studio. For a custom installation, launch the executable with `DISTILL_PETS_OLLAMA_PORT` or `DISTILL_PETS_UNSLOTH_PORT` in its environment. Running the desktop app doesn't install model weights or start another application. Built-in live web research uses OpenRouter. Local text models can still chat, write and revise code, teach, and run chip comparisons.

See the [Ollama compatibility reference](https://docs.ollama.com/api/openai-compatibility) and [Unsloth Studio source and setup](https://github.com/unslothai/unsloth).

## Sync your workspace

The workspace is saved in the app’s macOS Application Support folder. Use **Settings → Workspace sync → Choose sync folder** on each Mac. Choose the same private folder in iCloud Drive or another existing file sync service. Each Mac follows shared changes automatically while the app is running. If two Macs edit independently before either one receives the other's work, both versions remain available and the app asks which one to continue. Previous versions are backed up on the Mac that resolves the conflict.

The app syncs the workspace, including conversations, chips, preferences, and selected model IDs. API keys and model weights stay on their respective devices. Re-enter each API key after reopening the app, and install the corresponding weights on each Mac that needs local inference. A browser workspace can move to the desktop app using **Settings → Export workspace** and **Import workspace**.

## Build and test

```sh
npm ci
npm run build
npm run build:macos
npm run test:desktop
npm run test:browser:desktop
```

Packaging verifies the pinned Electron archives. Use `--arch arm64` or `--arch x64` after `npm run build:macos --` to package a single architecture. macOS builds use `codesign`; Linux cross-builds require `rcodesign`. `DISTILL_ELECTRON=/path/to/electron npm run test:desktop:electron` runs the Electron smoke test against a real local desktop process and fixture inference server.
