# Use your ChatGPT plan through Codex

The local handoff sends one reviewed Distill Pets request through the official Codex CLI using your own ChatGPT sign-in and writes a reply file for import. It works with Python 3.10+ on macOS, Linux and Windows. On Windows, install the native CLI or pass the full path to `codex.exe` with `--codex`.

1. Install or update the official [Codex CLI](https://developers.openai.com/codex/cli/). On the same machine, run `codex -c cli_auth_credentials_store=file login` and choose ChatGPT sign-in. This selects Codex’s documented file credential store. Codex manages its own credentials. Use `codex -c cli_auth_credentials_store=file login status` to check the active sign-in.
2. Check your [plan’s Codex availability and usage limits](https://developers.openai.com/codex/pricing/). Access may depend on your plan, workspace settings, and available usage. If you want a specific model, open Codex and use `/model` to find the model ID available to your account. Choose `default` in Distill Pets to use the CLI’s built-in default.
3. Extract the request ZIP from Transfer Lab and open a terminal in the folder containing `request.json`. If you use the separate text kit, its script sits at the top level, so use `plan_handoff.py` in place of `bridge/plan_handoff.py`. Run this command for a request ZIP.

   ```sh
   python bridge/plan_handoff.py request.json --output reply.json
   ```

4. Inspect the preview. Its JSON shows the exact text sent on standard input, the selected model, and the destination file. Enter the displayed SHA-256 digest to submit. For a noninteractive run, first run the command to obtain the preview, then repeat it with `--confirm` followed by that digest. A changed request or destination requires a fresh review.
5. Import `reply.json` into Distill Pets. It carries the original request object and the final Codex message. An existing destination is protected. To request another completion, choose a fresh output path and confirm its digest.

The CLI runs from an empty temporary directory in ephemeral, read-only mode. The handoff disables shell actions, apps, plugins, memories and web search, and skips user configuration and execution rules. Managed Codex requirements still apply. The prompt is sent to OpenAI and uses your ChatGPT plan’s Codex allowance. Review your [ChatGPT data controls](https://help.openai.com/en/articles/7730893-data-controls-faq) for how your request and response may be handled. The preview also displays the prompt in your terminal.

Use only content you own or have permission to send and use for this purpose. Follow the [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/) or the applicable terms for your workspace. OpenAI’s consumer terms prohibit using output to develop models that compete with OpenAI. Confirm your intended training or distillation use is permitted under the terms that apply to you.

The handoff expects the CLI’s ChatGPT sign-in status. API-key sign-in and alternate Codex home overrides are excluded. If Codex exits unsuccessfully, check your CLI version, login, plan usage and model availability before trying again. If you use a managed workspace, check with your administrator about Codex access.
