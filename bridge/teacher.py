"""Preview and send one reviewed UTF-8 teacher request."""
from __future__ import annotations

import argparse
import hashlib
import hmac
import ipaddress
import json
import os
import shutil
import subprocess
import sys
import tempfile
from contextlib import nullcontext
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


PRESETS = {
    "openai": ("https://api.openai.com/v1/chat/completions", "OPENAI_API_KEY"),
    "anthropic": ("https://api.anthropic.com/v1/messages", "ANTHROPIC_API_KEY"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta", "GEMINI_API_KEY"),
    "nim": ("https://integrate.api.nvidia.com/v1/chat/completions", "NVIDIA_API_KEY"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY"),
}
EXECUTABLE_PROVIDERS = ("claude-code", "custom")
TIMEOUT = 180
MAX_RESPONSE = 16 * 1024 * 1024


class TeacherError(ValueError):
    """An error that may be shown without revealing provider diagnostics."""


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def json_text(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":"))


def validate_endpoint(endpoint):
    if not endpoint or any(ord(char) < 33 or ord(char) > 126 for char in endpoint):
        raise TeacherError("Use a full ASCII endpoint URL with URL-encoded paths.")
    if any(char in endpoint for char in "\\?#"):
        raise TeacherError("Endpoint URLs cannot contain backslashes, queries or fragments.")
    try:
        parsed = urlsplit(endpoint)
        port = parsed.port
    except ValueError:
        raise TeacherError("Invalid endpoint host or port.") from None
    if not parsed.hostname or not parsed.path or parsed.username is not None or port == 0:
        raise TeacherError("Use a full endpoint URL without embedded credentials.")
    if parsed.scheme == "https":
        return
    if parsed.scheme == "http":
        try:
            if ipaddress.ip_address(parsed.hostname).is_loopback:
                return
        except ValueError:
            if parsed.hostname == "localhost":
                return
    raise TeacherError("Use HTTPS for endpoint URLs outside loopback.")


def api_plan(args, prompt):
    endpoint, credential = PRESETS[args.provider]
    if args.provider == "gemini":
        model = args.model.removeprefix("models/")
        if not model:
            raise TeacherError("Specify a Gemini model ID after the models/ prefix.")
        model = quote(model, safe="")
        endpoint = f"{endpoint}/models/{model}:generateContent"
    if args.endpoint is not None:
        endpoint, credential = args.endpoint, "TEACHER_API_KEY"
    validate_endpoint(endpoint)
    headers = {"Content-Type": "application/json"}
    message = {"role": "user", "content": prompt}
    if args.provider == "anthropic":
        headers["anthropic-version"] = "2023-06-01"
        auth_header, prefix = "x-api-key", ""
        payload = {"model": args.model, "max_tokens": args.max_tokens, "messages": [message]}
    elif args.provider == "gemini":
        auth_header, prefix = "x-goog-api-key", ""
        payload = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"maxOutputTokens": args.max_tokens},
        }
    else:
        auth_header, prefix = "Authorization", "Bearer "
        payload = {"model": args.model, "messages": [message]}
    body = json_text(payload)
    preview_headers = {**headers, auth_header: f"{prefix}<from {credential}>"}
    plan = {
        "method": "POST", "endpoint": endpoint, "headers": preview_headers,
        "body_utf8": body, "credential_optional": args.endpoint is not None,
    }
    return plan, (headers, auth_header, prefix, credential)


def command_plan(args):
    if args.endpoint is not None:
        raise TeacherError("--endpoint applies only to HTTP providers.")
    executable = args.executable
    if executable is None:
        if args.provider == "custom":
            raise TeacherError("--executable is required for the custom provider.")
        executable = "claude"
    path = shutil.which(executable)
    if path is None:
        raise TeacherError("Teacher executable was not found or cannot run.")
    path = Path(path).resolve(strict=True)
    if os.name == "nt" and path.suffix.lower() != ".exe":
        raise TeacherError("Use a native .exe on Windows.")
    argv = [str(path), "--model", args.model]
    if args.provider == "claude-code":
        argv += [
            "--print", "--bare", "--output-format", "text", "--tools", "",
            "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
        ]
        return {
            "argv": argv, "working_directory": "empty temporary directory",
            "endpoint": "https://api.anthropic.com", "credential": "ANTHROPIC_API_KEY",
        }
    return {"argv": argv, "working_directory": str(Path.cwd()), "environment": "inherited"}


def extract_text(provider, data):
    try:
        if provider == "anthropic":
            if data.get("stop_reason") not in (None, "end_turn", "stop_sequence"):
                raise TeacherError("Anthropic did not complete the text response.")
            content = "".join(block["text"] for block in data["content"] if block["type"] == "text")
        elif provider == "gemini":
            candidate = data["candidates"][0]
            if candidate.get("finishReason") not in (None, "STOP"):
                raise TeacherError("Gemini did not complete the text response.")
            content = "".join(
                part["text"] for part in candidate["content"]["parts"]
                if "text" in part and not part.get("thought", False)
            )
        else:
            choice = data["choices"][0]
            if choice.get("finish_reason") not in (None, "stop"):
                raise TeacherError("Provider did not complete the text response.")
            content = choice["message"]["content"]
    except (AttributeError, KeyError, IndexError, TypeError):
        raise TeacherError("Provider returned an unsupported response shape.") from None
    if not isinstance(content, str) or not content.strip():
        raise TeacherError("Provider returned no generated text.")
    return content.encode("utf-8")


def send_request(args, plan, auth):
    headers, auth_header, prefix, credential = auth
    key = os.environ.get(credential)
    if key:
        headers[auth_header] = prefix + key
    elif not plan["credential_optional"]:
        raise TeacherError(f"Set {credential} in the environment before sending.")
    try:
        request = Request(
            plan["endpoint"], data=plan["body_utf8"].encode("utf-8"),
            headers=headers, method=plan["method"],
        )
        opener = build_opener(ProxyHandler({}), NoRedirects())
        with opener.open(request, timeout=TIMEOUT) as response:
            raw = response.read(MAX_RESPONSE + 1)
    except HTTPError as exc:
        exc.close()
        raise TeacherError(f"Provider returned HTTP {exc.code}.") from None
    except (HTTPException, URLError, OSError, ValueError):
        raise TeacherError("Provider request failed.") from None
    if len(raw) > MAX_RESPONSE:
        raise TeacherError("Provider response exceeded 16 MiB.")
    try:
        data = json.loads(raw)
    except (UnicodeError, ValueError, RecursionError):
        raise TeacherError("Provider response was not valid JSON.") from None
    return extract_text(args.provider, data)


def run_command(args, plan, prompt):
    claude = args.provider == "claude-code"
    directory = (
        tempfile.TemporaryDirectory(prefix="distill-teacher-")
        if claude else nullcontext(plan["working_directory"])
    )
    try:
        with directory as cwd:
            environment = None
            if claude:
                key = os.environ.get("ANTHROPIC_API_KEY")
                if not key:
                    raise TeacherError("Set ANTHROPIC_API_KEY in the environment for Claude Code.")
                # Keep system paths for process startup, but exclude configuration overrides.
                windows = ("SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "APPDATA", "LOCALAPPDATA")
                system = ("PATH", "HOME", "USERPROFILE", "TMPDIR", "TMP", "TEMP") + windows
                environment = {name: os.environ[name] for name in system if name in os.environ}
                environment.update(ANTHROPIC_API_KEY=key, ANTHROPIC_BASE_URL=plan["endpoint"])
            result = subprocess.run(
                plan["argv"], input=prompt, capture_output=True, timeout=TIMEOUT,
                cwd=cwd, env=environment,
            )
    except (OSError, subprocess.TimeoutExpired):
        raise TeacherError("Teacher executable failed to start, run or finish within 180 seconds.") from None
    if result.returncode:
        raise TeacherError(f"Teacher executable exited with status {result.returncode}.")
    if len(result.stdout) > MAX_RESPONSE:
        raise TeacherError("Teacher executable response exceeded 16 MiB.")
    if not result.stdout.decode("utf-8").strip():
        raise TeacherError("Teacher executable returned no generated text.")
    return result.stdout


def require_unused(path):
    if os.path.lexists(path):
        raise TeacherError("Output already exists. Choose a new output file.")


def write_output(path, result):
    # Reserve the name exclusively to protect files created after preview.
    descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_BINARY", 0), 0o600)
    with os.fdopen(descriptor, "wb") as output:
        output.write(result)


def execute(args):
    if not args.model.strip() or args.model.startswith("-") or any(ord(c) < 32 for c in args.model):
        raise TeacherError("Specify a nonempty model ID without control characters or a leading dash.")
    if args.max_tokens < 1:
        raise TeacherError("--max-tokens must be positive.")
    prompt_bytes = args.input.read_bytes()
    prompt = prompt_bytes.decode("utf-8")
    if not prompt.strip():
        raise TeacherError("The teacher input file is empty.")
    output_directory = args.output.parent.resolve(strict=True)
    if not output_directory.is_dir():
        raise TeacherError("The output parent must be an existing directory.")
    output = output_directory / args.output.name
    require_unused(output)
    is_command = args.provider in EXECUTABLE_PROVIDERS
    if is_command:
        plan = command_plan(args)
    else:
        if args.executable is not None:
            raise TeacherError("--executable applies only to Claude Code and custom providers.")
        plan, auth = api_plan(args, prompt)
    manifest = {
        "provider": args.provider, "model": args.model, "request": plan,
        "output": str(output), "prompt_utf8": prompt,
    }
    if args.garden:
        manifest["return_format"] = "garden"
    canonical = json_text(manifest)
    digest = hashlib.sha256(canonical.encode("ascii")).hexdigest()
    print(json.dumps(manifest, ensure_ascii=True, indent=2))
    print(f"SHA-256 {digest}", flush=True)
    confirmation = args.confirm
    if confirmation is None and sys.stdin.isatty():
        try:
            confirmation = input("Enter the exact SHA-256 digest to send this request: ")
        except EOFError:
            confirmation = None
    if confirmation is None:
        print("Preview only. Supply --confirm with the reviewed digest to send.")
        return
    if not confirmation.isascii() or not hmac.compare_digest(confirmation, digest):
        raise TeacherError("Confirmation digest did not match. Request was not sent.")
    require_unused(output)
    if is_command:
        result = run_command(args, plan, prompt_bytes)
    else:
        result = send_request(args, plan, auth)
    if args.garden:
        settings = {field: getattr(args, field) for field in ("provider", "model", "endpoint", "executable")
                    if getattr(args, field) is not None}
        result = json_text({"settings": settings, "prompt": prompt, "text": result.decode("utf-8")}).encode("ascii")
    write_output(output, result)
    print(f"Wrote {json_text(str(output))}.")


def read_config(args):
    fields = ("provider", "model", "endpoint", "executable")
    if args.config is not None:
        if any(getattr(args, field) is not None for field in fields):
            raise TeacherError("Use --config or the provider, model, endpoint and executable flags.")
        try:
            config = json.loads(args.config.read_text(encoding="utf-8"))
        except (ValueError, RecursionError):
            raise TeacherError("Teacher settings must contain a valid UTF-8 JSON object.") from None
        if not isinstance(config, dict) or any(
            field not in fields or not isinstance(value, str)
            for field, value in config.items()
        ):
            raise TeacherError("Teacher settings may contain only provider, model, endpoint and executable strings.")
        for field, value in config.items():
            setattr(args, field, value)
    if args.provider not in (*PRESETS, *EXECUTABLE_PROVIDERS) or args.model is None:
        raise TeacherError("Specify a supported provider and a model ID.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--provider", choices=(*PRESETS, *EXECUTABLE_PROVIDERS))
    parser.add_argument("--garden", action="store_true", help="Include request settings and prompt for Studio import.")
    parser.add_argument("--model")
    parser.add_argument("--config", type=Path, help="JSON file containing provider, model, endpoint and executable.")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--endpoint", help="Full compatible HTTP API URL. Uses TEACHER_API_KEY if set.")
    parser.add_argument("--executable", help="Trusted executable for Claude Code or custom provider.")
    parser.add_argument("--max-tokens", type=int, default=4096, help="Output token cap for Anthropic and Gemini.")
    parser.add_argument("--confirm", metavar="SHA256", help="Exact digest from a reviewed preview.")
    args = parser.parse_args(argv)
    try:
        read_config(args)
        execute(args)
    except FileExistsError:
        print("Error: output already exists. Choose a new output file.", file=sys.stderr)
        return 1
    except TeacherError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except UnicodeError:
        print("Error: teacher input or output must be valid UTF-8.", file=sys.stderr)
        return 1
    except OSError as exc:
        print(f"Error: local file operation failed (errno {exc.errno}).", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Cancelled.", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
