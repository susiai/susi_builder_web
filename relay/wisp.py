#!/usr/bin/env python3
"""Local TCP-only Wisp v1 relay for Unkernel (Python 3.12, standard library).

Run from a regular user account: python3.12 relay/wisp.py
Client endpoint: ws://127.0.0.1:6680/
The relay runs in the foreground. It prints each requested TCP destination
to the terminal. Press Ctrl+C to stop it.
From the guest, use host.unkernel to reach services on the host's loopback.
The default accepts https://susi.ai, file://, null and HTTP(S) loopback sites on any port.
Use --origin repeatedly to supply a replacement list of exact origins.
An allowed page can reach TCP services accessible from this machine.
"""

import argparse
import asyncio
import base64
from contextlib import suppress
import hashlib
import re
import socket
import ssl
import struct
import sys

CONNECT, DATA, CONTINUE, CLOSE = 1, 2, 3, 4
HEADER = struct.Struct("<BI")
WINDOW = 8  # DATA packets per TCP stream, replenished after a full window drains
CREDIT = struct.pack("<I", WINDOW)
MAX_MESSAGE = 65536 + HEADER.size  # Unkernel coalesces up to 64 KiB per packet.
MAX_STREAMS = 64
GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


DEFAULT_ORIGINS = "https://susi.ai, file://, null and HTTP(S) on localhost, 127.0.0.1 or [::1] (any port)"
LOCAL_ORIGIN = re.compile(r"https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?")


def allows_origin(origin, origins):
    if origins:
        return origin in origins
    if origin in ("https://susi.ai", "file://", "null"):
        return True
    local = LOCAL_ORIGIN.fullmatch(origin)
    return local is not None and (local[1] is None or int(local[1]) <= 65535)


async def upgrade(reader, writer, origins):
    status = "400 Bad Request"
    try:
        async with asyncio.timeout(10):
            request = await reader.readuntil(b"\r\n\r\n")
        first, *lines = request[:-4].decode("latin-1").split("\r\n")
        headers = {}
        for line in lines:
            name, value = line.split(":", 1)
            name = name.lower()
            if name in headers:
                raise ValueError
            headers[name] = value.strip()
        key = headers.get("sec-websocket-key", "")
        tokens = headers.get("connection", "").lower().split(",")
        if (first != "GET / HTTP/1.1" or not headers.get("host")
                or headers.get("upgrade", "").lower() != "websocket"
                or "upgrade" not in (token.strip() for token in tokens)
                or headers.get("sec-websocket-version") != "13"
                or len(base64.b64decode(key, validate=True)) != 16):
            raise ValueError
        # Browsers supply Origin. A missing Origin is allowed for native clients.
        origin = headers.get("origin")
        if origin is not None and not allows_origin(origin, origins):
            status = "403 Forbidden"
            raise ValueError
    except (ValueError, asyncio.LimitOverrunError, TimeoutError):
        writer.write(f"HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".encode())
        await writer.drain()
        return False

    accept = base64.b64encode(hashlib.sha1(key.encode() + GUID).digest())
    writer.write(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n"
                 b"Connection: Upgrade\r\nSec-WebSocket-Accept: " + accept + b"\r\n\r\n")
    await writer.drain()
    return True


class WebSocketError(Exception):
    """A WebSocket close status to send before disconnecting."""


async def send_frame(writer, opcode, payload):
    size = len(payload)
    if size < 126:
        length = bytes([size])
    elif size <= 65535:
        length = b"\x7e" + struct.pack("!H", size)
    else:
        length = b"\x7f" + struct.pack("!Q", size)
    # One write per frame keeps concurrent TCP streams from interleaving bytes.
    writer.write(bytes([0x80 | opcode]) + length + payload)
    await writer.drain()


async def messages(reader, writer):
    partial = None
    while True:
        flags, length = await reader.readexactly(2)
        final, opcode = bool(flags & 0x80), flags & 0x0f
        if flags & 0x70 or not length & 0x80:
            raise WebSocketError(1002)
        size = length & 0x7f
        if opcode >= 8 and (not final or size > 125):
            raise WebSocketError(1002)
        if size == 126:
            size, = struct.unpack("!H", await reader.readexactly(2))
            if size < 126:
                raise WebSocketError(1002)
        elif size == 127:
            size, = struct.unpack("!Q", await reader.readexactly(8))
            if size < 65536 or size >= 1 << 63:
                raise WebSocketError(1002)
        if size > MAX_MESSAGE:
            raise WebSocketError(1009)
        mask = await reader.readexactly(4)
        masked = await reader.readexactly(size)
        payload = bytes(b ^ mask[i % 4] for i, b in enumerate(masked))
        if opcode == 8:
            if size == 1:
                raise WebSocketError(1002)
            if size >= 2:
                code, = struct.unpack("!H", payload[:2])
                if code not in (1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010,
                                1011, 1012, 1013, 1014) and not 3000 <= code <= 4999:
                    raise WebSocketError(1002)
                try:
                    payload[2:].decode()
                except UnicodeDecodeError:
                    raise WebSocketError(1007) from None
            await send_frame(writer, 8, payload)
            return
        if opcode == 9:
            await send_frame(writer, 10, payload)
            continue
        if opcode == 10:
            continue
        if opcode == 1:
            raise WebSocketError(1003)  # Wisp uses binary messages.
        if opcode == 2 and partial is None:
            partial = bytearray()
        elif opcode != 0 or partial is None:
            raise WebSocketError(1002)
        if len(partial) + size > MAX_MESSAGE:
            raise WebSocketError(1009)
        partial.extend(payload)
        if final:
            yield bytes(partial)
            partial = None


async def send_packet(writer, kind, stream_id, payload):
    await send_frame(writer, 2, HEADER.pack(kind, stream_id) + payload)


async def download(upstream, client, stream_id):
    while data := await upstream.read(65536):
        await send_packet(client, DATA, stream_id, data)


async def upload(queue, upstream, client, stream_id):
    while True:
        for _ in range(WINDOW):
            upstream.write(await queue.get())
            await upstream.drain()
        await send_packet(client, CONTINUE, stream_id, CREDIT)


async def relay_stream(client, stream_id, host, port, queue):
    print(f"Connecting to TCP host {host!a} on port {port}", file=sys.stderr, flush=True)
    reason = 0x02
    try:
        async with asyncio.timeout(15):
            reader, writer = await asyncio.open_connection(host, port)
        tasks = [asyncio.create_task(download(reader, client, stream_id)),
                 asyncio.create_task(upload(queue, writer, client, stream_id))]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in tasks:
                task.cancel()
            writer.close()
            await asyncio.gather(*tasks, return_exceptions=True)
            with suppress(OSError):
                await writer.wait_closed()
    except TimeoutError:
        reason = 0x43
    except ConnectionRefusedError:
        reason = 0x44
    except socket.gaierror:
        reason = 0x42
    except (OSError, UnicodeError):
        reason = 0x03
    await send_packet(client, CLOSE, stream_id, bytes([reason]))


def tcp_destination(payload):
    if len(payload) < 4 or payload[0] != 1:
        return None
    port, = struct.unpack_from("<H", payload, 1)
    try:
        host = payload[3:].decode()
    except UnicodeDecodeError:
        return None
    if not port or len(host) > 253 or "\0" in host:
        return None
    if host.lower() == "host.unkernel":
        host = "127.0.0.1"
    return host, port


async def session(reader, writer, origins):
    streams = {}
    tasks = set()

    def finished(stream_id, task):
        tasks.discard(task)
        if stream_id in streams and streams[stream_id][1] is task:
            del streams[stream_id]
        if not task.cancelled() and task.exception() is not None:
            writer.close()  # A failed WebSocket write affects the entire session.

    try:
        if not await upgrade(reader, writer, origins):
            return
        await send_packet(writer, CONTINUE, 0, CREDIT)
        async for packet in messages(reader, writer):
            if len(packet) < HEADER.size:
                raise WebSocketError(1002)
            kind, stream_id = HEADER.unpack_from(packet)
            payload = packet[HEADER.size:]
            if not stream_id:
                raise WebSocketError(1002)
            if kind == CONNECT:
                if stream_id in streams:
                    raise WebSocketError(1002)
                destination = tcp_destination(payload)
                if destination is None:
                    await send_packet(writer, CLOSE, stream_id, b"\x41")
                elif len(streams) >= MAX_STREAMS:
                    await send_packet(writer, CLOSE, stream_id, b"\x49")
                else:
                    queue = asyncio.Queue(WINDOW)
                    task = asyncio.create_task(relay_stream(writer, stream_id, *destination, queue))
                    streams[stream_id] = queue, task
                    tasks.add(task)
                    task.add_done_callback(lambda t, sid=stream_id: finished(sid, t))
            elif kind == CLOSE and len(payload) == 1:
                if stream := streams.pop(stream_id, None):
                    stream[1].cancel()
            elif kind == DATA:
                if stream := streams.get(stream_id):
                    try:
                        stream[0].put_nowait(payload)
                    except asyncio.QueueFull:
                        raise WebSocketError(1008) from None
            else:
                raise WebSocketError(1002)
    except WebSocketError as error:
        with suppress(OSError):
            await send_frame(writer, 8, struct.pack("!H", error.args[0]))
    except (asyncio.IncompleteReadError, OSError):
        pass
    finally:
        for task in tasks:
            task.cancel()
        writer.close()
        await asyncio.gather(*tasks, return_exceptions=True)
        with suppress(OSError):
            await writer.wait_closed()


async def serve(port, origins, tls):
    endpoint = f"{'wss' if tls else 'ws'}://127.0.0.1:{port}"
    server = await asyncio.start_server(
        lambda r, w: session(r, w, origins), "127.0.0.1", port, ssl=tls, limit=16384)
    async with server:
        print(f"Unkernel Wisp relay listening on {endpoint}/")
        allowed = ", ".join(sorted(origins)) or DEFAULT_ORIGINS
        print("Allowed browser origins:", allowed)
        print("Press Ctrl+C to stop.", flush=True)
        await server.serve_forever()


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=6680)
    parser.add_argument("--origin", action="append",
                        help=f"replace the default origins (repeatable; default: {DEFAULT_ORIGINS})")
    parser.add_argument("--cert", help="PEM certificate chain for wss://")
    parser.add_argument("--key", help="PEM private key for --cert")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    if bool(args.cert) != bool(args.key):
        parser.error("use --cert and --key together")
    tls = None
    try:
        if args.cert:
            tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            tls.load_cert_chain(args.cert, args.key)
        asyncio.run(serve(args.port, set(args.origin or []), tls))
    except OSError as error:
        parser.exit(1, f"{parser.prog}: {error}\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
