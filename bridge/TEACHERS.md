# Teacher CLI

The teacher CLI runs on Python 3.10+ with the standard library. Put the
Studio export `teacher-input.txt` and, if exported, `teacher-settings.json`
next to `teacher.py`. Open a terminal in that directory and run

```sh
python teacher.py --config teacher-settings.json --input teacher-input.txt --output teacher-output.json --garden
```

Use `python3` or `py -3` if that is how you start Python. The settings file
accepts the string fields `provider`, `model`, and optional `endpoint` and
`executable`. Omit unused fields. Set API keys in the terminal environment
before you run the command. You can also supply provider options directly.

```sh
python teacher.py --provider openai --model YOUR_MODEL --input teacher-input.txt --output teacher-output.json
```

Review the printed prompt, destination, and HTTP body or executable arguments
before entering the full SHA-256 digest. The preview uses JSON string escaping
so it also represents exact line breaks and control characters. When stdin is
redirected, the CLI prints the preview and exits. To run noninteractively,
repeat the same invocation with `--confirm SHA256_FROM_PREVIEW`.

The CLI writes generated text as UTF-8 to a new file. Add `--garden` for
Studio import. That JSON file includes the input prompt, the non-secret
configuration and the generated text. Studio checks for an exact match with
the preview to catch accidental mix-ups. Treat the output as private and
review the contents yourself. This check does not authenticate the file. Choose a fresh
filename if a previous output exists. Import the downloaded or generated JSON
into Studio after reviewing it. Whether the content conforms to the requested
JSON format depends on the teacher.

## HTTP providers

| `--provider` | Default destination | Environment variable |
| --- | --- | --- |
| `openai` | `https://api.openai.com/v1/chat/completions` | `OPENAI_API_KEY` |
| `anthropic` | `https://api.anthropic.com/v1/messages` | `ANTHROPIC_API_KEY` |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | `GEMINI_API_KEY` |
| `nim` | `https://integrate.api.nvidia.com/v1/chat/completions` | `NVIDIA_API_KEY` |
| `openrouter` | `https://openrouter.ai/api/v1/chat/completions` | `OPENROUTER_API_KEY` |

Set `--endpoint` to the full URL for a compatible server. When overriding the
URL, set `TEACHER_API_KEY` if that server requires authentication. The selected
provider determines the request format and authentication header. A Gemini
endpoint override must include the intended model in the URL. URLs use HTTPS,
or HTTP for loopback, and exclude user information, queries, and fragments.
The CLI connects directly to the reviewed URL and rejects redirects.

The CLI sends the entire prompt in one user message and expects a nonstreaming
text response. Anthropic and Gemini default to a 4,096 output token limit.
Use `--max-tokens` to change those limits. The OpenAI-compatible providers use
the selected server's default.

[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)
· [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create)
· [Gemini generateContent](https://ai.google.dev/api/generate-content)
· [NVIDIA API Catalog](https://build.nvidia.com/llms.txt)
· [OpenRouter Chat Completions](https://openrouter.ai/docs/api/api-reference/chat/send-chat-completion-request)

## Claude Code and custom executables

With `--provider claude-code`, the CLI looks for `claude` on your PATH.
You can supply its path with `--executable`. Use a Claude Code version
that supports `--bare`, and set `ANTHROPIC_API_KEY` for the Anthropic API.
The invocation uses print mode, disables tools and slash commands, and
runs in an empty temporary directory with session persistence disabled.
[Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference)
· [Running Claude Code programmatically](https://code.claude.com/docs/en/headless)

With `--provider custom`, provide a trusted executable with `--executable`.
It receives `--model MODEL` as separate arguments and the exact UTF-8
prompt on stdin. Write only the generated text to stdout and return a
nonzero exit status on failure. The executable inherits your current
directory and environment, and controls any network destinations it uses.
On Windows supply a native `.exe`. Both executable providers start directly
without a shell.

## Verification

Run `python test_teacher.py` alongside the source to exercise loopback HTTP
fixtures, approval, response extraction, and executable invocation.
