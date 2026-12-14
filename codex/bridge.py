"""Bridge the CLI's MCP stdin/stdout to a network-isolated data worker."""

import json
import os
import selectors
import socket
import sys

with socket.socket(socket.AF_UNIX) as sock, selectors.DefaultSelector() as events:
    sock.connect("/link/workspace.sock")
    sock.sendall(json.dumps(sys.argv[1]).encode() + b"\n")
    events.register(sock, selectors.EVENT_READ)
    events.register(sys.stdin, selectors.EVENT_READ)
    while True:
        for key, _ in events.select():
            data = os.read(key.fd, 65536)
            if not data:
                sys.exit(0)
            if key.fileobj is sock:
                sys.stdout.buffer.write(data)
                sys.stdout.buffer.flush()
            else:
                sock.sendall(data)
