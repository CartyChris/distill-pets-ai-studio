# Distill Pets AI Studio, single-file edition

Created and directed by [CartyChris](https://github.com/CartyChris), with Codex implementation assistance.

Download **Distill-Pets-Studio.html** and open it directly in a current browser. All application code, styles, rendering libraries, and the compiled Rust learning core are inside the file. Open **Try the playground** for prepared model examples without a network connection. You can also build and preview the sample project, render Mermaid diagrams in Forge, explore the Wilds, and check a saved teaching dataset with Rust/WebAssembly while disconnected.

Live pet requests use an internet connection and your OpenRouter key. Dataset Garden also supports direct teacher requests to OpenAI, Anthropic, Gemini and NVIDIA NIM with separate credentials. Browser or provider restrictions may require the downloadable [teacher CLI](../bridge/TEACHERS.md). The file sends explicit live model requests directly to OpenRouter over HTTPS and loads the bundled model catalog at startup. The API key stays in memory for the session. Supported browsers allow OpenRouter's cross-origin request from a local file. Use the desktop edition to connect to Ollama or Unsloth Studio and sync a workspace directory automatically.

Your browser manages local-file storage. If you move or rename the file or open it in a different browser, use **Settings → Export workspace** and **Import workspace** to move your data. Keep a separate export of important work.

## Build and verify

```sh
npm ci
node standalone/build.mjs
npx playwright install chromium
node tests/standalone-browser.mjs
```

The output is `build/Distill-Pets-Studio.html`. Pass a destination path to the build script to put the file elsewhere. The build compresses the bundled JavaScript and Rust worker into the HTML and expands them in memory when the file opens. Core analysis runs in a blob worker using the embedded Rust binary. Platform worker restrictions can trigger the existing JavaScript analysis fallback. This edition needs no service worker or locally running web server.
