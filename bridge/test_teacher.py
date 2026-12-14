"""Local transport and approval tests for teacher.py."""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import teacher


CLI = Path(__file__).with_name("teacher.py").resolve()
PROMPT = "One café 🐱\r\nnext line\n"
ANSWER = ' { "examples": [] }\n'
FAKE_KEY = "local-fixture-key"
CHAT_REPLY = {"choices": [{"finish_reason": "stop", "message": {"content": ANSWER}}]}


class Fixture(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        self.server.requests.append((self.path, dict(self.headers), json.loads(body)))
        self.send_response(self.server.status)
        if 300 <= self.server.status < 400:
            self.send_header("Location", "/redirected")
        self.end_headers()
        self.wfile.write(self.server.body)

    def log_message(self, *args):
        pass


class TeacherTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.input = self.directory / "teacher-input.txt"
        self.output = self.directory / "teacher-output.json"
        self.config = self.directory / "teacher-settings.json"
        self.input.write_bytes(PROMPT.encode("utf-8"))
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
        self.server.requests = []
        self.server.status = 200
        self.server.body = json.dumps(CHAT_REPLY).encode()
        thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01})
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(thread.join, 5)
        self.addCleanup(self.server.shutdown)
        self.endpoint = f"http://127.0.0.1:{self.server.server_port}/fixture"
        preset_keys = {key for _, key in teacher.PRESETS.values()}
        self.env = {key: value for key, value in os.environ.items() if key not in preset_keys}
        self.env.update(TEACHER_API_KEY=FAKE_KEY, OPENAI_API_KEY="never-use-preset-key")

    def invoke(self, *options):
        if not options:
            options = ("--provider", "openai", "--model", "fixture", "--endpoint", self.endpoint)
        return subprocess.run(
            [
                sys.executable, str(CLI), "--input", str(self.input), "--output", str(self.output),
                *options,
            ],
            env=self.env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10,
        )

    def preview(self, *options):
        result = self.invoke(*options)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn(FAKE_KEY, result.stdout)
        self.assertNotIn("never-use-preset-key", result.stdout)
        self.assertEqual(self.server.requests, [])
        self.assertFalse(self.output.exists())
        manifest, footer = result.stdout.split("\nSHA-256 ", 1)
        self.assertEqual(json.loads(manifest)["prompt_utf8"], PROMPT)
        digest = re.match(r"[a-f0-9]{64}", footer)
        self.assertIsNotNone(digest)
        return digest.group(), json.loads(manifest)["request"]

    def http_options(self, provider="openai"):
        return "--provider", provider, "--model", "fixture", "--endpoint", self.endpoint

    def test_http_providers_and_exact_output(self):
        responses = {
            "openai": CHAT_REPLY,
            "nim": CHAT_REPLY,
            "openrouter": CHAT_REPLY,
            "anthropic": {"content": [
                {"type": "thinking", "thinking": "omit"},
                {"type": "text", "text": ANSWER[:4]}, {"type": "text", "text": ANSWER[4:]},
            ], "stop_reason": "end_turn"},
            "gemini": {"candidates": [{"finishReason": "STOP", "content": {"parts": [
                {"thought": True, "text": "omit"}, {"text": ANSWER},
            ]}}]},
        }
        for provider, response in responses.items():
            with self.subTest(provider=provider):
                self.server.requests.clear()
                self.output.unlink(missing_ok=True)
                self.server.body = json.dumps(response).encode()
                options = self.http_options(provider)
                digest, inspected = self.preview(*options)
                sent = self.invoke(*options, "--confirm", digest)
                self.assertEqual(sent.returncode, 0, sent.stderr)
                self.assertEqual(self.output.read_bytes(), ANSWER.encode())
                (path, headers, body), = self.server.requests
                self.assertEqual(path, "/fixture")
                self.assertEqual(body, json.loads(inspected["body_utf8"]))
                if provider == "gemini":
                    self.assertEqual(body["contents"][0], {"role": "user", "parts": [{"text": PROMPT}]})
                    self.assertEqual(headers["X-Goog-Api-Key"], FAKE_KEY)
                else:
                    self.assertEqual(body["model"], "fixture")
                    self.assertEqual(body["messages"], [{"role": "user", "content": PROMPT}])
                    if provider == "anthropic":
                        self.assertEqual(headers["X-Api-Key"], FAKE_KEY)
                        self.assertEqual(headers["Anthropic-Version"], "2023-06-01")
                        self.assertEqual(body["max_tokens"], 4096)
                    else:
                        self.assertEqual(headers["Authorization"], f"Bearer {FAKE_KEY}")

    def test_wrong_digest_changed_destination_changed_input_and_existing_output(self):
        options = self.http_options()
        digest, _ = self.preview(*options)
        wrong = self.invoke(*options, "--confirm", "ready")
        self.assertEqual(wrong.returncode, 1)
        self.assertIn("did not match", wrong.stderr)
        stale = self.invoke(
            "--provider", "openai", "--model", "fixture",
            "--endpoint", self.endpoint + "-changed", "--confirm", digest,
        )
        self.assertEqual(stale.returncode, 1)
        self.assertIn("did not match", stale.stderr)
        self.input.write_text("changed", encoding="utf-8")
        stale = self.invoke(*options, "--confirm", digest)
        self.assertEqual(stale.returncode, 1)
        self.output.write_bytes(b"previous")
        existing = self.invoke(*options, "--confirm", digest)
        self.assertIn("already exists", existing.stderr)
        self.assertEqual(self.output.read_bytes(), b"previous")
        self.assertEqual(self.server.requests, [])

    def test_unauthenticated_compatible_server(self):
        del self.env["TEACHER_API_KEY"]
        options = self.http_options()
        digest, _ = self.preview(*options)
        sent = self.invoke(*options, "--confirm", digest)
        self.assertEqual(sent.returncode, 0, sent.stderr)
        (_, headers, _), = self.server.requests
        self.assertNotIn("Authorization", headers)
        self.assertEqual(self.output.read_bytes(), ANSWER.encode())

    def test_bad_endpoint_never_sends(self):
        for url in ("http://example.com/fixture", self.endpoint + "?key=hidden", "https://a:b@example.com/path"):
            with self.subTest(url=url):
                result = self.invoke("--provider", "openai", "--model", "fixture", "--endpoint", url)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(self.server.requests, [])
                self.assertNotIn("key=hidden", result.stderr)

    def test_redirect_invalid_envelope_and_http_error(self):
        for status, body, err in (
            (307, b"", "HTTP 307"),
            (200, b"invalid envelope", "not valid JSON"),
            (200, b'{"choices":[]}', "unsupported response shape"),
            (200, b'{"choices":[{"finish_reason":"length","message":{"content":"partial"}}]}', "did not complete"),
            (401, FAKE_KEY.encode(), "HTTP 401"),
        ):
            with self.subTest(status=status, body=body):
                self.server.requests.clear()
                self.server.status, self.server.body = status, body
                options = self.http_options()
                digest, _ = self.preview(*options)
                sent = self.invoke(*options, "--confirm", digest)
                self.assertEqual(sent.returncode, 1)
                self.assertIn(err, sent.stderr)
                self.assertNotIn(FAKE_KEY, sent.stderr)
                self.assertEqual(len(self.server.requests), 1)
                self.assertFalse(self.output.exists())

    def test_config_matches_flags_and_rejects_extra_fields(self):
        config = {"provider": "openai", "model": "fixture", "endpoint": self.endpoint}
        self.config.write_text(json.dumps(config), encoding="utf-8")
        cli_digest, _ = self.preview(*self.http_options())
        config_flags = ("--config", str(self.config))
        config_digest, _ = self.preview(*config_flags)
        self.assertEqual(config_digest, cli_digest)
        mixed = self.invoke(*config_flags, "--model", "other")
        self.assertEqual(mixed.returncode, 1)
        self.config.write_text(json.dumps(dict(config, api_key=FAKE_KEY)), encoding="utf-8")
        bad = self.invoke(*config_flags, "--confirm", config_digest)
        self.assertEqual(bad.returncode, 1)
        self.assertIn("may contain only", bad.stderr)
        self.assertNotIn(FAKE_KEY, bad.stderr)
        self.assertEqual(self.server.requests, [])
        self.config.write_text(json.dumps(config), encoding="utf-8")
        sent = self.invoke(*config_flags, "--confirm", config_digest)
        self.assertEqual(sent.returncode, 0, sent.stderr)
        self.assertEqual(self.output.read_bytes(), ANSWER.encode())

    def test_garden_return_is_bound_to_input_and_settings(self):
        options = (*self.http_options(), "--garden")
        digest, _ = self.preview(*options)
        sent = self.invoke(*options, "--confirm", digest)
        self.assertEqual(sent.returncode, 0, sent.stderr)
        reply = json.loads(self.output.read_bytes())
        self.assertEqual(reply, {"settings": {"provider": "openai", "model": "fixture", "endpoint": self.endpoint},
                                 "prompt": PROMPT, "text": ANSWER})
        self.assertNotIn(FAKE_KEY, self.output.read_text(encoding="utf-8"))

    def test_default_endpoints_preview_only(self):
        endpoints = {
            "openai": ("https://api.openai.com/v1/chat/completions", "OPENAI_API_KEY"),
            "anthropic": ("https://api.anthropic.com/v1/messages", "ANTHROPIC_API_KEY"),
            "gemini": ("https://generativelanguage.googleapis.com/v1beta/models/fixture:generateContent", "GEMINI_API_KEY"),
            "nim": ("https://integrate.api.nvidia.com/v1/chat/completions", "NVIDIA_API_KEY"),
            "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY"),
        }
        for provider, (endpoint, env_var) in endpoints.items():
            with self.subTest(provider=provider):
                _, plan = self.preview("--provider", provider, "--model", "fixture")
                self.assertEqual(plan["endpoint"], endpoint)
                self.assertIn(f"<from {env_var}>", str(plan["headers"]))
                self.assertFalse(plan["credential_optional"])

    @unittest.skipIf(os.name == "nt", "Standalone executable fixture uses a POSIX shebang.")
    def test_custom_subprocess(self):
        executable = self.directory / "fixture executable"
        executable.write_text(
            f"#!{sys.executable}\nimport sys\n"
            "assert sys.argv[1:] == ['--model', 'fixture']\n"
            "sys.stdout.buffer.write(sys.stdin.buffer.read())\n",
            encoding="utf-8",
        )
        executable.chmod(0o700)
        options = ("--provider", "custom", "--model", "fixture", "--executable", str(executable))
        digest, plan = self.preview(*options)
        self.assertEqual(plan["argv"], [str(executable.resolve()), "--model", "fixture"])
        sent = self.invoke(*options, "--confirm", digest)
        self.assertEqual(sent.returncode, 0, sent.stderr)
        self.assertEqual(self.output.read_bytes(), PROMPT.encode())

    def test_claude_code_command_and_isolation(self):
        options = ("--provider", "claude-code", "--model", "fixture", "--executable", sys.executable)
        _, plan = self.preview(*options)
        self.assertIn("--bare", plan["argv"])
        self.assertIn("--strict-mcp-config", plan["argv"])
        self.assertIn("--no-session-persistence", plan["argv"])
        self.assertEqual(plan["argv"][plan["argv"].index("--tools") + 1], "")
        with (
            patch.dict(os.environ, {"ANTHROPIC_API_KEY": FAKE_KEY, "ANTHROPIC_BASE_URL": "avoid-me"}),
            patch("teacher.subprocess.run", return_value=subprocess.CompletedProcess([], 0, ANSWER.encode())) as run,
        ):
            args = type("Args", (), {"provider": "claude-code"})
            self.assertEqual(teacher.run_command(args, plan, PROMPT.encode()), ANSWER.encode())
            call = run.call_args
            self.assertEqual(call.args, (plan["argv"],))
            self.assertFalse(call.kwargs.get("shell", False))
            self.assertEqual(call.kwargs["input"], PROMPT.encode())
            self.assertEqual(call.kwargs["env"]["ANTHROPIC_BASE_URL"], "https://api.anthropic.com")
            self.assertEqual(call.kwargs["env"]["ANTHROPIC_API_KEY"], FAKE_KEY)
            self.assertNotEqual(call.kwargs["cwd"], str(Path.cwd()))

    def test_exclusive_output(self):
        self.output.write_bytes(b"created during teacher request")
        with self.assertRaises(FileExistsError):
            teacher.write_output(self.output, ANSWER.encode())
        self.assertEqual(self.output.read_bytes(), b"created during teacher request")


if __name__ == "__main__":
    unittest.main()
