"""Run with pytest or python3 -m unittest scripts.test_pair_code."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from threading import Thread

SCRIPT = Path(__file__).with_name("pair-code.py").resolve()
USER = {"name": "Анна", "id": "12783f00-3c5a-48a5-98be-e2fdc19068cc"}
CODE = "ABCDEFGH"
EXPIRES = 1893456000000  # 01.01.2030 00:00 UTC

# Run the HTTP server over two pipes so this also works without network access.
CLIENT = """
import http.client, os, runpy, sys
class Transport:
    writer = os.fdopen(int(sys.argv.pop(1)), "wb", buffering=0)
    reader = os.fdopen(int(sys.argv.pop(1)), "rb")
    def sendall(self, data): self.writer.write(data)
    def makefile(self, mode): return self.reader
    def close(self): self.writer.close()

http.client.HTTPConnection.connect = lambda conn: setattr(conn, "sock", Transport())
sys.argv.pop(0)
runpy.run_path(sys.argv[0], run_name="__main__")
"""

VAULT = """
import json, os, stat, sys
from pathlib import Path

put, secret, flag, filename, note_flag, note, session_flag, session = sys.argv[1:]
assert (put, secret, flag, note_flag, session_flag, session) == (
    "put", "test-secret", "--from-file", "--note", "--session", "dialog"
)
path = Path(filename)
code = path.read_text()
assert code not in str(sys.argv)
assert code == "ABCDEFGH"
assert stat.S_IMODE(path.stat().st_mode) == 0o600
Path("receipt").write_text(json.dumps([filename, note]))
# Even a noisy vault tool must not be able to echo the code to the agent.
print(code)
print(code, file=sys.stderr)
sys.exit(int(os.environ.get("VAULT_STATUS", 0)))
"""


class Collector(BaseHTTPRequestHandler):
    def setup(self):
        self.rfile, self.wfile = self.request

    def log_message(self, *args):
        pass

    def reply(self, status, **body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.server.requests.append((self.path, self.headers, None))
        user = dict(USER, active=True, browsers=2, codeLive=True, codeExpires=EXPIRES)
        self.reply(200, ok=True, users=[user])

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append((self.path, self.headers, body))
        if body.get("name") == "Дубль":
            self.reply(409, ok=False, error="ambiguous_name", message=CODE)
        else:
            self.reply(200, ok=True, code=CODE, expires=EXPIRES, user=USER)


class TestPairCode(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=SCRIPT.parent)
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.requests = []
        self.vault = self.home / "vault.py"
        self.vault.write_text(VAULT, encoding="utf-8")
        self.local = {
            "TH_AGENT": "tester",
            "TH_INGEST_KEY": "test-write",
            "TH_COLLECTOR": "http://collector.test/",
        }
        self.shared = {}

    def run_cli(self, *args, fail_vault=False):
        def scope(env):
            return {"mcpServers": {"tester-huester": {"env": env}}}

        config = scope(self.shared)
        config["projects"] = {str(self.home): scope(self.local)}
        (self.home / ".claude.json").write_text(json.dumps(config), encoding="utf-8")
        reader, send = os.pipe()
        receive, writer = os.pipe()
        with os.fdopen(send, "wb") as client, os.fdopen(receive, "rb"):
            streams = os.fdopen(reader, "rb"), os.fdopen(writer, "wb")
            thread = Thread(target=Collector, args=(streams, ("localhost", 0), self))
            thread.start()
            result = subprocess.run(
                [
                    sys.executable,
                    "-c",
                    CLIENT,
                    str(send),
                    str(receive),
                    str(SCRIPT),
                    "--project-dir",
                    str(self.home),
                    *args,
                ],
                pass_fds=(send, receive),
                cwd=self.home,
                env={
                    "PATH": os.defpath,
                    "HOME": str(self.home),
                    "TMPDIR": str(self.home),
                    "PAIR_CODE_SECRETS_CMD": str(self.vault),
                    "VAULT_STATUS": "1" if fail_vault else "0",
                },
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            client.close()
            thread.join(timeout=2)
        if (
            # --print-json exists to hand the code to the hub's cabinet button; stderr must stay clean even there.
            CODE in ("" if "--print-json" in args else result.stdout) + result.stderr
            or "test-write" in result.stdout + result.stderr
        ):
            self.fail("Secret leaked to stdout or stderr")
        for path, headers, _ in self.requests:
            self.assertEqual(path, "/api/browser/code")
            self.assertEqual(headers["x-ingest-key"], "test-write")
            self.assertTrue(headers["User-Agent"])
            self.assertNotIn("Python-urllib", headers["User-Agent"])
        return result

    def issue(self, user, **options):
        return self.run_cli(
            "--user", user, "--secret", "test-secret", "--session", "dialog", **options
        )

    def check_receipt(self):
        filename, note = json.loads((self.home / "receipt").read_text())
        self.assertFalse(Path(filename).exists())
        self.assertRegex(
            note,
            r"^Код подключения расширения tester-huester для Анна, выпущен \d{2}\.\d{2}\.\d{4}, одноразовый, 24 ч$",
        )

    def test_issue_by_name(self):
        result = self.issue("анна")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.requests[0][2], {"name": "анна"})
        self.assertEqual(result.stderr, "")
        self.assertEqual(
            result.stdout.strip(),
            "Анна, код в хранилище test-secret, действует до 01.01 01:00 (Будапешт)",
        )
        self.check_receipt()

    def test_vault_failure_removes_file(self):
        result = self.issue(USER["id"], fail_vault=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.requests[0][2], {"userId": USER["id"]})
        self.assertEqual(result.stdout, "")
        self.assertIn("хранилище", result.stderr)
        self.check_receipt()

    def test_ambiguous_request_skips_vault(self):
        result = self.issue("Дубль")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("409", result.stderr)
        self.assertFalse((self.home / "receipt").exists())

    def test_list_fallback_for_same_agent(self):
        self.shared = self.local
        self.local = {"TH_AGENT": "tester"}
        result = self.run_cli("--list")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIsNone(self.requests[0][2])
        self.assertIn("Анна\tда\t2\t01:00", result.stdout)
        self.assertFalse((self.home / "receipt").exists())

    def test_no_fallback_for_wrong_or_missing_agent(self):
        self.shared = self.local
        for local in ({"TH_AGENT": "someone-else"}, {}):
            self.local = local
            result = self.run_cli("--list")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("TH_AGENT", result.stderr)
        self.assertFalse(self.requests)

    def test_no_forwarding_shared_key_to_other_collector(self):
        self.shared = self.local
        self.local = {"TH_AGENT": "tester", "TH_COLLECTOR": "http://other.test"}
        result = self.run_cli("--list")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("TH_COLLECTOR", result.stderr)
        self.assertFalse(self.requests)

    def test_print_json_skips_vault(self):
        result = self.run_cli("--user", USER["id"], "--print-json")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {"code": CODE, "expires": EXPIRES})
        self.assertFalse((self.home / "receipt").exists())
