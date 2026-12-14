"""Serve a fresh MCP stdio process per connection on a private Unix socket."""

import gzip
import json
import os
from pathlib import Path
import resource
import signal
import socketserver
import subprocess
import sys
import tempfile
from itertools import islice

from catalog import ROOTS, skills

SOCKET = "/link/workspace.sock"


def data_path(raw, scratch):
    path = Path(raw).resolve(strict=True)
    if not any(path.is_relative_to(root) for root in [*ROOTS, scratch]):
        raise ValueError("Choose a path within a mounted data folder.")
    return path


def serve_tools(skill, scratch):
    from mcp.server.fastmcp import FastMCP

    mcp = FastMCP("Tamper Hub data")

    @mcp.tool()
    def list_directory(path: str, offset: int = 0) -> dict:
        """List up to 100 directory entries. Use next_offset for another page."""
        folder = data_path(path, scratch)
        if offset < 0:
            raise ValueError("Offset must be nonnegative.")
        with os.scandir(folder) as entries:
            page = list(islice(entries, offset, offset + 101))
        return {
            "entries": [
                {"name": item.name, "directory": item.is_dir(follow_symlinks=False)}
                for item in page[:100]
            ],
            "next_offset": offset + 100 if len(page) > 100 else None,
        }

    @mcp.tool()
    def read_text(path: str, offset: int = 0) -> dict:
        """Read a 16 KiB text excerpt, including gzip CSVs. Offset is in uncompressed bytes."""
        file = data_path(path, scratch)
        if not file.is_file() or not 0 <= offset <= 16 * 1024 * 1024:
            raise ValueError("Choose a regular text file and an offset up to 16 MiB.")
        opener = gzip.open if file.suffix == ".gz" else open
        with opener(file, "rb") as stream:
            stream.seek(offset)
            data = stream.read(16385)
        if b"\x00" in data:
            raise ValueError("Choose a text artifact.")
        return {
            "text": data[:16384].decode("utf-8", errors="replace"),
            "next_offset": offset + 16384 if len(data) > 16384 else None,
        }

    if skill:
        scripts = skills()[skill] / "scripts"

        @mcp.tool()
        def run_skill_script(script: str, arguments: list[str]) -> dict:
            """Run one Python helper bundled with the selected skill. Use /tmp session cwd for outputs."""
            if Path(script).name != script or not script.endswith(".py"):
                raise ValueError(
                    "Choose a Python filename from this skill's scripts directory."
                )
            helper = (scripts / script).resolve(strict=True)
            if not helper.is_relative_to(scripts.resolve()) or len(arguments) > 40:
                raise ValueError("Invalid skill invocation.")
            with tempfile.TemporaryFile() as out:
                proc = subprocess.Popen(
                    [sys.executable, str(helper), *arguments],
                    cwd=scratch,
                    stdout=out,
                    stderr=subprocess.STDOUT,
                    stdin=subprocess.DEVNULL,
                    start_new_session=True,
                )
                try:
                    proc.wait(timeout=90)
                finally:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                out.seek(0)
                return {
                    "exit_code": proc.returncode,
                    "output": out.read(16384).decode(errors="replace"),
                    "scratch": str(scratch),
                }

    mcp.run(transport="stdio")


class Session(socketserver.BaseRequestHandler):
    def handle(self):
        with self.request.makefile("rb", buffering=0) as incoming:
            first = incoming.readline(128)
            if not first.endswith(b"\n"):
                return
            skill = json.loads(first)
            if skill and skill not in skills():
                return
            with tempfile.TemporaryDirectory() as scratch:
                subprocess.run(
                    [sys.executable, __file__, skill, scratch],
                    stdin=self.request,
                    stdout=self.request,
                    check=False,
                    timeout=320,
                )


if __name__ == "__main__":
    if len(sys.argv) == 3:
        resource.setrlimit(resource.RLIMIT_FSIZE, (16 << 20, 16 << 20))
        serve_tools(sys.argv[1], Path(sys.argv[2]))
    else:
        Path(SOCKET).unlink(missing_ok=True)
        with socketserver.ForkingUnixStreamServer(SOCKET, Session) as server:
            os.chmod(SOCKET, 0o600)
            server.serve_forever()
