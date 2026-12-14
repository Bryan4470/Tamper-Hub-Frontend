"""Exercise the installed CLI and its MCP bridge with a local model fixture."""

import asyncio
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import tempfile
import threading
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
import gateway


class FixtureProvider(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.server.turns == 0:
            item = {
                "type": "function_call",
                "id": "fc1",
                "call_id": "call1",
                "namespace": "mcp__hub_data",
                "name": "list_directory",
                "arguments": json.dumps({"path": str(gateway.ROOTS[0])}),
            }
        else:
            self.server.received_listing = "next_offset" in json.dumps(body["input"])
            item = {
                "type": "message",
                "id": "msg1",
                "role": "assistant",
                "content": [{"type": "output_text", "text": "Fixture complete."}],
            }
        self.server.turns += 1
        response = {
            "id": "resp1",
            "object": "response",
            "status": "completed",
            "output": [item],
        }
        events = [
            {
                "type": "response.created",
                "response": {**response, "status": "in_progress", "output": []},
            },
            {"type": "response.output_item.done", "item": item, "output_index": 0},
            {"type": "response.completed", "response": response},
        ]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for event in events:
            self.wfile.write(("data: " + json.dumps(event) + "\n\n").encode())


class GatewayTest(unittest.TestCase):
    def test_authenticated_ask_can_call_the_data_tool(self):
        spawn = asyncio.create_subprocess_exec
        with ThreadingHTTPServer(("127.0.0.1", 0), FixtureProvider) as provider:
            provider.turns = 0
            provider.received_listing = False
            threading.Thread(target=provider.serve_forever, daemon=True).start()

            async def use_fixture(*args, **kwargs):
                self.assertEqual(args[:2], ("codex", "exec"))
                override = [
                    "-m",
                    "fixture",
                    "-c",
                    'model_provider="fixture"',
                    "-c",
                    'model_providers.fixture.name="Fixture"',
                    "-c",
                    f'model_providers.fixture.base_url="http://127.0.0.1:{provider.server_port}/v1"',
                    "-c",
                    'model_providers.fixture.wire_api="responses"',
                ]
                return await spawn(*args[:-1], *override, args[-1], **kwargs)

            with tempfile.TemporaryDirectory() as config, patch.dict(
                os.environ, {"CODEX_HOME": config}
            ), patch.object(
                gateway, "signed_in", AsyncMock(return_value=True)
            ), patch.object(
                asyncio, "create_subprocess_exec", use_fixture
            ), TestClient(
                gateway.app
            ) as client:
                url = "/studio-api/v1/codex/ask"
                body = {"question": "List the workspace.", "skill": ""}
                self.assertEqual(client.post(url, json=body).status_code, 401)
                response = client.post(
                    url, json=body, headers={"X-Tamper-Codex-Token": gateway.token}
                )
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["answer"], "Fixture complete.")
                self.assertTrue(provider.received_listing)
            provider.shutdown()


if __name__ == "__main__":
    unittest.main()
