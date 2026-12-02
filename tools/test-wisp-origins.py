"""Check Python relay origin handling at the WebSocket handshake."""
import asyncio
import io
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "relay"))
import wisp


class Response(io.BytesIO):
    async def drain(self):
        pass


class BrowserOrigins(unittest.IsolatedAsyncioTestCase):
    async def check_upgrade(self, origin, status, origins=(), path="/"):
        request = (
            f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:6680\r\nUpgrade: websocket\r\n"
            "Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
        )
        if origin is not None:
            request += f"Origin: {origin}\r\n"
        reader = asyncio.StreamReader()
        reader.feed_data((request + "\r\n").encode())
        reader.feed_eof()
        response = Response()
        self.assertEqual(await wisp.upgrade(reader, response, origins), status == 101)
        self.assertEqual(int(response.getvalue().split()[1]), status)

    async def test_defaults(self):
        for origin in (None, "null", "file://", "https://susi.ai", "http://localhost", "http://localhost:5173",
                       "https://127.0.0.1:8443", "http://[::1]:8000"):
            with self.subTest(origin=origin):
                await self.check_upgrade(origin, 101)
        for origin in ("file://outside.example", "http://susi.ai", "https://susi.ai.example", "http://localhost.example",
                       "http://localhost@outside.example", "http://192.168.1.1", "http://localhost:65536"):
            with self.subTest(origin=origin):
                await self.check_upgrade(origin, 403)

    async def test_root_endpoint_only(self):
        await self.check_upgrade("null", 400, path="/file/previous/")

    async def test_exact_override(self):
        origins = {"http://localhost:8000", "https://builder.example"}
        for origin in origins:
            await self.check_upgrade(origin, 101, origins)
        for origin in ("http://localhost:8001", "https://susi.ai", "file://", "null"):
            await self.check_upgrade(origin, 403, origins)


if __name__ == "__main__":
    unittest.main()
