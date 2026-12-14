"""Offline tests for the Codex subscription handoff."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import plan_handoff


class PlanHandoffTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.request_path = self.root / "request.json"
        self.output = self.root / "reply.json"
        self.request = {
            "schema": "distill-pets.request.v1",
            "role": "teacher",
            "model": "default",
            "prompt": "Explain café.\r\n  Keep whitespace.",
        }
        self.request_path.write_text(json.dumps(self.request), encoding="utf-8")
        self.args = [str(self.request_path), "--output", str(self.output)]
        self.addCleanup(patch.stopall)
        patch("plan_handoff.shutil.which", return_value=str(self.root / "codex.exe")).start()
        # resolve(strict=True) requires a local executable path even when subprocess is mocked.
        (self.root / "codex.exe").touch()
        patch("plan_handoff.sys.stdin.isatty", return_value=False).start()
        self.process = patch("plan_handoff.subprocess.run", side_effect=self.run_codex).start()
        self.login_text = b"Logged in using ChatGPT\n"
        self.exit_code = 0

    def run_codex(self, argv, **options):
        cwd = Path(options["cwd"])
        self.assertEqual(list(cwd.iterdir()), [])
        self.assertNotIn("OPENAI_API_KEY", options["env"])
        self.assertNotIn("CODEX_HOME", options["env"])
        if argv[-2:] == ["login", "status"]:
            return subprocess.CompletedProcess(argv, 0, b"", self.login_text)
        self.assertEqual(options["input"], self.request["prompt"].encode("utf-8"))
        self.assertEqual(argv[-1], "-")
        for flag in ("--ephemeral", "--ignore-user-config", "--ignore-rules"):
            self.assertIn(flag, argv)
        self.assertEqual(argv[argv.index("--sandbox") + 1], "read-only")
        self.assertEqual(argv[argv.index("--ask-for-approval") + 1], "never")
        if self.request["model"] == "default":
            self.assertNotIn("--model", argv)
        else:
            self.assertEqual(argv[argv.index("--model") + 1], self.request["model"])
        if not self.exit_code:
            cwd.joinpath(argv[argv.index("--output-last-message") + 1]).write_bytes(b"Exact reply.\r\n")
        return subprocess.CompletedProcess(argv, self.exit_code)

    def main(self, *extra):
        with contextlib.redirect_stdout(io.StringIO()) as stdout, contextlib.redirect_stderr(io.StringIO()) as stderr:
            result = plan_handoff.main([*self.args, *extra])
        return result, stdout.getvalue(), stderr.getvalue()

    def digest(self):
        code, preview, _ = self.main()
        self.assertEqual(code, 0)
        self.assertFalse(self.output.exists())
        self.process.assert_not_called()
        return preview.split("SHA-256 ")[1].splitlines()[0]

    def test_confirmed_reply_contains_exact_request_and_preserves_text(self):
        with patch.dict(os.environ, OPENAI_API_KEY="testing", CODEX_HOME="testing"):
            self.assertEqual(self.main("--confirm", self.digest())[0], 0)
        self.assertEqual(
            json.loads(self.output.read_bytes()),
            {"schema": "distill-pets.reply.v1", "request": self.request, "text": "Exact reply.\r\n"},
        )
        self.assertEqual(self.process.call_count, 2)

    def test_stale_digest_and_replayed_output_are_rejected(self):
        digest = self.digest()
        self.request["model"] = "model.from-codex"
        self.request_path.write_text(json.dumps(self.request), encoding="utf-8")
        self.assertEqual(self.main("--confirm", digest)[0], 1)
        digest = self.digest()
        self.assertEqual(self.main("--confirm", digest)[0], 0)
        self.assertEqual(self.main("--confirm", digest)[0], 1)
        self.assertEqual(self.process.call_count, 2)

    def test_invalid_requests_never_invoke_codex(self):
        malformed = [
            b"{", b"[]", b"\xff", b'{"prompt":"x","prompt":"y"}',
            json.dumps({**self.request, "role": ["teacher"]}).encode(),
            json.dumps({**self.request, "model": "--invalid"}).encode(),
            json.dumps({**self.request, "prompt": "\udfff"}).encode(),
        ]
        for data in malformed:
            with self.subTest(data=data):
                self.request_path.write_bytes(data)
                self.assertEqual(self.main()[0], 1)
        self.process.assert_not_called()

    def test_api_login_is_rejected_without_generating(self):
        self.login_text = b"API key configured\n"
        self.assertEqual(self.main("--confirm", self.digest())[0], 1)
        self.assertFalse(self.output.exists())
        self.assertEqual(self.process.call_count, 1)

    def test_codex_failure_releases_output_for_retry(self):
        self.exit_code = 9
        self.assertEqual(self.main("--confirm", self.digest())[0], 1)
        self.assertFalse(self.output.exists())
        self.assertEqual(self.process.call_count, 2)


@unittest.skipIf(os.name == "nt", "Executable fixture uses a POSIX shebang")
class ExecutableHandoffTests(unittest.TestCase):
    def test_fake_executable_reads_stdin_and_writes_response(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            executable = root / "codex"
            executable.write_text(
                "#!/usr/bin/env python3\n"
                "import os, pathlib, sys\n"
                "if sys.argv[-2:] == ['login', 'status']:\n"
                "    print('Logged in using ChatGPT', file=sys.stderr)\n"
                "else:\n"
                "    assert not list(pathlib.Path.cwd().iterdir())\n"
                "    assert 'OPENAI_API_KEY' not in os.environ\n"
                "    assert sys.argv[-1] == '-'\n"
                "    index = sys.argv.index('--output-last-message') + 1\n"
                "    pathlib.Path(sys.argv[index]).write_bytes(sys.stdin.buffer.read())\n",
                encoding="utf-8",
            )
            executable.chmod(0o700)
            request = {
                "schema": "distill-pets.request.v1",
                "role": "baseline",
                "model": "default",
                "prompt": "café\r\n",
            }
            request_path = root / "request.json"
            reply_path = root / "reply.json"
            request_path.write_text(json.dumps(request), encoding="utf-8")
            cli = Path(plan_handoff.__file__).resolve()
            command = [
                sys.executable, str(cli), str(request_path), "--output", str(reply_path),
                "--codex", str(executable),
            ]
            options = dict(
                stdin=subprocess.DEVNULL, capture_output=True, text=True, check=True,
                env={**os.environ, "OPENAI_API_KEY": "testing"},
            )
            preview = subprocess.run(command, **options).stdout
            self.assertFalse(reply_path.exists())
            digest = preview.split("SHA-256 ")[1].splitlines()[0]
            subprocess.run([*command, "--confirm", digest], **options)
            result = json.loads(reply_path.read_bytes())
            self.assertEqual(result["text"], request["prompt"])
            self.assertEqual(result["request"], request)


if __name__ == "__main__":
    unittest.main()
