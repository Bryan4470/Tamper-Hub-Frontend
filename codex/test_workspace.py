import json
import os
from pathlib import Path
import tempfile
import unittest

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


class WorkspaceTests(unittest.IsolatedAsyncioTestCase):
    async def test_skill_counts_fixture_and_restricts_file_access(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp, "data")
            data.mkdir()
            (data / "rows.csv").write_text(
                "card_type,score\nmykadfront,0.9\nmykadback,0.1\nmykadfront,0.7\n"
            )
            (data / "escape").symlink_to("/etc/passwd")
            params = StdioServerParameters(
                command="python",
                args=["/app/workspace.py", "summarize-predictions", tmp],
                env={**os.environ, "HUB_DATA": str(data)},
            )
            async with stdio_client(params) as (reader, writer), ClientSession(
                reader, writer
            ) as client:
                await client.initialize()
                result = await client.call_tool(
                    "run_skill_script",
                    {"script": "summarize.py", "arguments": [str(data / "rows.csv")]},
                )
                self.assertFalse(result.isError)
                payload = json.loads(result.content[0].text)
                self.assertEqual(payload["exit_code"], 0, payload["output"])
                self.assertEqual(
                    json.loads(payload["output"])["card_types"],
                    {"mykadfront": 2, "mykadback": 1},
                )
                for tool, args in [
                    ("read_text", {"path": str(data / "escape")}),
                    (
                        "run_skill_script",
                        {"script": "../../gateway.py", "arguments": []},
                    ),
                ]:
                    self.assertTrue((await client.call_tool(tool, args)).isError)


if __name__ == "__main__":
    unittest.main()
