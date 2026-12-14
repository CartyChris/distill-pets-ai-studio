"""Preview one Distill Pets request and run it through your ChatGPT Codex login."""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile


REQUEST_SCHEMA = "distill-pets.request.v1"
REPLY_SCHEMA = "distill-pets.reply.v1"
ROLES = {"teacher", "student", "coach", "target", "baseline"}
MAX_BYTES = 16 * 1024 * 1024
TIMEOUT = 300
AUTH_CONFIG = 'cli_auth_credentials_store="file"'
SYSTEM_ENV = (
    "PATH", "HOME", "USERPROFILE", "TMPDIR", "TEMP", "TMP", "SYSTEMROOT",
    "WINDIR", "COMSPEC", "PATHEXT", "APPDATA", "LOCALAPPDATA",
)


class HandoffError(ValueError):
    """An error safe to print without provider diagnostics."""


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise HandoffError("Request contains duplicate JSON keys.")
    return result


def read_limited(path):
    with path.open("rb") as file:
        data = file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HandoffError("Request or reply exceeds 16 MiB.")
    return data.decode("utf-8")


def read_request(path):
    try:
        request = json.loads(read_limited(path), object_pairs_hook=unique_object)
    except (json.JSONDecodeError, UnicodeError, RecursionError):
        raise HandoffError("Request must contain valid UTF-8 JSON.") from None
    if (
        not isinstance(request, dict)
        or request.keys() != {"schema", "role", "model", "prompt"}
        or not all(isinstance(value, str) for value in request.values())
        or request["schema"] != REQUEST_SCHEMA
        or request["role"] not in ROLES
    ):
        raise HandoffError("Request must match the Distill Pets v1 request format.")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]*", request["model"]):
        raise HandoffError("Use default or a model ID shown by your Codex CLI.")
    if not request["prompt"].strip() or "\x00" in request["prompt"]:
        raise HandoffError("Request prompt must be nonempty text without NUL characters.")
    request["prompt"].encode("utf-8")
    return request


def commands(executable, model):
    path = shutil.which(executable)
    if path is None:
        raise HandoffError("Install the official Codex CLI or specify its path with --codex.")
    path = Path(path).resolve(strict=True)
    if os.name == "nt" and path.suffix.lower() != ".exe":
        raise HandoffError("On Windows, specify the native codex.exe with --codex.")
    base = [str(path), "-c", AUTH_CONFIG]
    status = [*base, "login", "status"]
    run = [
        *base, "--ask-for-approval", "never", "exec", "--ephemeral",
        "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
        "--sandbox", "read-only", "--disable", "shell_tool", "--disable", "apps",
        "--disable", "plugins", "--disable", "memories", "-c", 'web_search="disabled"',
    ]
    if model != "default":
        run.extend(["--model", model])
    run.extend(["--output-last-message", "response.txt", "-"])
    return status, run


def generate(status, run, prompt):
    env = {name: os.environ[name] for name in SYSTEM_ENV if name in os.environ}
    with tempfile.TemporaryDirectory(prefix="distill-pets-plan-") as directory:
        options = dict(cwd=directory, env=env, timeout=TIMEOUT)
        login = subprocess.run(status, stdin=subprocess.DEVNULL, capture_output=True, **options)
        lines = login.stdout.splitlines() + login.stderr.splitlines()
        if login.returncode or b"Logged in using ChatGPT" not in lines:
            raise HandoffError(
                'Sign in with ChatGPT using codex -c cli_auth_credentials_store=file login.'
            )
        result = subprocess.run(
            run, input=prompt.encode("utf-8"),
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **options,
        )
        if result.returncode:
            raise HandoffError(
                f"Codex exited with status {result.returncode}. Check your CLI version, "
                "ChatGPT access, usage limits, and the model shown by /model in Codex."
            )
        response = Path(directory) / "response.txt"
        if not response.is_file():
            raise HandoffError("Codex did not write a final response.")
        reply = read_limited(response)
        if not reply.strip():
            raise HandoffError("Codex returned an empty final response.")
        return reply


def execute(args):
    request = read_request(args.request)
    output = args.output.parent.resolve(strict=True) / args.output.name
    if os.path.lexists(output):
        raise FileExistsError
    status, run = commands(args.codex, request["model"])
    preview = {
        "request": request, "auth_check_argv": status, "codex_argv": run,
        "working_directory": "empty temporary directory", "reply_output": str(output),
    }
    canonical = json.dumps(preview, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(canonical.encode("ascii")).hexdigest()
    print(json.dumps(preview, ensure_ascii=True, indent=2))
    print(f"SHA-256 {digest}", flush=True)
    confirmation = args.confirm
    if confirmation is None and sys.stdin.isatty():
        try:
            confirmation = input("Enter the exact SHA-256 digest to send this request: ")
        except EOFError:
            pass
    if confirmation is None:
        print("Preview only. Supply --confirm with the reviewed digest to send.")
        return
    if not confirmation.isascii() or not hmac.compare_digest(confirmation, digest):
        raise HandoffError("Confirmation digest did not match. Request was not sent.")

    # Reserve the path before generating so concurrent runs cannot send twice to it.
    flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_BINARY", 0)
    descriptor = os.open(output, flags, 0o600)
    try:
        with os.fdopen(descriptor, "wb") as file:
            reply = generate(status, run, request["prompt"])
            result = {"schema": REPLY_SCHEMA, "request": request, "text": reply}
            file.write(json.dumps(result, ensure_ascii=True).encode("ascii") + b"\n")
    except BaseException:
        output.unlink(missing_ok=True)
        raise
    print(f"Wrote {json.dumps(str(output), ensure_ascii=True)}.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("request", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--codex", default="codex", help="Path to your official native Codex CLI")
    parser.add_argument("--confirm", metavar="SHA256", help="Exact digest from a reviewed preview")
    args = parser.parse_args(argv)
    try:
        execute(args)
    except FileExistsError:
        print("Error: output already exists. Choose a new output file.", file=sys.stderr)
        return 1
    except HandoffError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except subprocess.TimeoutExpired:
        print(f"Error: Codex timed out after {TIMEOUT} seconds.", file=sys.stderr)
        return 1
    except UnicodeError:
        print("Error: request and response text must be valid UTF-8.", file=sys.stderr)
        return 1
    except OSError as exc:
        print(f"Error: local file or CLI operation failed (errno {exc.errno}).", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Cancelled.", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
