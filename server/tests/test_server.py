import asyncio
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

import websockets


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class ChessServerIntegrationTest(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.port = _free_port()
        cls.tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(cls.tmpdir.name) / "test_chess.db"
        env = os.environ.copy()
        env["DATABASE_URL"] = f"sqlite:///{db_path}"
        env["CHESS_ENGINE_PATH"] = str(
            Path(__file__).resolve().parent.parent.parent / "engine" / "build" / "chess_engine"
        )
        server_dir = Path(__file__).resolve().parent.parent
        cls.proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(cls.port),
            ],
            cwd=str(server_dir),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        cls.http_base = f"http://127.0.0.1:{cls.port}"
        cls.ws_base = f"ws://127.0.0.1:{cls.port}"

        deadline = time.time() + 10.0
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(f"{cls.http_base}/api/health", timeout=1) as resp:
                    if resp.status == 200:
                        return
            except Exception:
                time.sleep(0.1)
        cls.tearDownClass()
        raise RuntimeError("Uvicorn server failed to start in time")

    @classmethod
    def tearDownClass(cls) -> None:
        if hasattr(cls, "proc") and cls.proc.poll() is None:
            cls.proc.terminate()
            try:
                cls.proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                cls.proc.kill()
                cls.proc.wait()
        if hasattr(cls, "tmpdir"):
            cls.tmpdir.cleanup()

    def _get_json(self, path: str) -> dict:
        with urllib.request.urlopen(f"{self.http_base}{path}", timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def _post_json(self, path: str, body: dict) -> dict:
        req = urllib.request.Request(
            f"{self.http_base}{path}",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def test_health_and_presets(self) -> None:
        health = self._get_json("/api/health")
        self.assertEqual(health["status"], "ok")
        presets = self._get_json("/api/settings/presets")
        self.assertTrue(presets["ok"])
        ids = {p["id"] for p in presets["presets"]}
        self.assertIn("blitz_5_0", ids)
        self.assertIn("unlimited", ids)

    def test_player_session(self) -> None:
        p1 = self._post_json("/api/players/session", {"playerId": "sess-1", "name": "Alice"})
        self.assertEqual(p1["id"], "sess-1")
        self.assertEqual(p1["name"], "Alice")
        self.assertEqual(p1["elo"], 1200)

    async def test_matchmaking_and_scholars_mate(self) -> None:
        settings = {"preset": "blitz_3_0", "initial_time_ms": 180000, "increment_ms": 0}
        async with (
            websockets.connect(f"{self.ws_base}/ws/matchmaking") as q1,
            websockets.connect(f"{self.ws_base}/ws/matchmaking") as q2,
        ):
            await q1.send(
                json.dumps({"playerId": "p_alpha", "name": "Alpha", "settings": settings})
            )
            queued = json.loads(await asyncio.wait_for(q1.recv(), timeout=3))
            self.assertEqual(queued["type"], "queued")

            await q2.send(
                json.dumps({"playerId": "p_beta", "name": "Beta", "settings": settings})
            )
            m1 = json.loads(await asyncio.wait_for(q1.recv(), timeout=3))
            m2 = json.loads(await asyncio.wait_for(q2.recv(), timeout=3))
            self.assertEqual(m1["type"], "match_found")
            self.assertEqual(m2["type"], "match_found")
            self.assertEqual(m1["roomId"], m2["roomId"])
            self.assertNotEqual(m1["color"], m2["color"])

        room_id = m1["roomId"]
        white_id = "p_alpha" if m1["color"] == "white" else "p_beta"
        black_id = "p_beta" if m1["color"] == "white" else "p_alpha"

        async with (
            websockets.connect(f"{self.ws_base}/ws/rooms/{room_id}") as w_ws,
            websockets.connect(f"{self.ws_base}/ws/rooms/{room_id}") as b_ws,
        ):
            await w_ws.send(json.dumps({"playerId": white_id, "name": "WhitePlayer"}))
            await b_ws.send(json.dumps({"playerId": black_id, "name": "BlackPlayer"}))

            async def drain_until_active(sock):
                while True:
                    msg = json.loads(await asyncio.wait_for(sock.recv(), timeout=3))
                    if msg["type"] == "state" and msg["state"]["status"] == "active":
                        if (
                            msg["state"]["players"]["white"]["connected"]
                            and msg["state"]["players"]["black"]["connected"]
                        ):
                            return msg["state"]

            w_state, b_state = await asyncio.gather(
                drain_until_active(w_ws), drain_until_active(b_ws)
            )
            self.assertEqual(w_state["yourColor"], "white")
            self.assertEqual(b_state["yourColor"], "black")

            # Illegal move rejected
            await w_ws.send(json.dumps({"type": "move", "uci": "e2e5"}))
            err = json.loads(await asyncio.wait_for(w_ws.recv(), timeout=3))
            self.assertEqual(err["type"], "error")

            # Play Scholar's mate
            moves = [
                (w_ws, "e2e4"),
                (b_ws, "e7e5"),
                (w_ws, "d1h5"),
                (b_ws, "b8c6"),
                (w_ws, "f1c4"),
                (b_ws, "g8f6"),
                (w_ws, "h5f7"),
            ]
            last_w_state = None
            for sock, uci in moves:
                await sock.send(json.dumps({"type": "move", "uci": uci}))
                msg_w = json.loads(await asyncio.wait_for(w_ws.recv(), timeout=3))
                msg_b = json.loads(await asyncio.wait_for(b_ws.recv(), timeout=3))
                self.assertEqual(msg_w["type"], "state")
                self.assertEqual(msg_b["type"], "state")
                last_w_state = msg_w["state"]

            assert last_w_state is not None
            self.assertEqual(last_w_state["status"], "checkmate")
            self.assertEqual(last_w_state["winner"], "white")
            self.assertEqual(last_w_state["lastMove"]["san"], "Qxf7#")
            self.assertEqual(last_w_state["eloChanges"]["whiteDelta"], 16)
            self.assertEqual(last_w_state["eloChanges"]["blackDelta"], -16)

        games = self._get_json(f"/api/players/{white_id}/games")["games"]
        self.assertGreaterEqual(len(games), 1)
        self.assertEqual(games[0]["roomId"], room_id)
        self.assertEqual(games[0]["result"], "win")

    async def test_private_room_resign_and_rematch(self) -> None:
        created = self._post_json(
            "/api/rooms",
            {
                "playerId": "host_1",
                "name": "Host",
                "preferredColor": "white",
                "settings": {"preset": "unlimited"},
            },
        )
        room_id = created["roomId"]
        self.assertEqual(created["state"]["status"], "waiting")

        async with (
            websockets.connect(f"{self.ws_base}/ws/rooms/{room_id}") as h_ws,
            websockets.connect(f"{self.ws_base}/ws/rooms/{room_id}") as g_ws,
        ):
            await h_ws.send(json.dumps({"playerId": "host_1", "name": "Host"}))
            msg = json.loads(await asyncio.wait_for(h_ws.recv(), timeout=3))
            self.assertEqual(msg["state"]["status"], "waiting")

            await g_ws.send(json.dumps({"playerId": "guest_2", "name": "Guest"}))
            # Wait for active state on both
            msg_h = json.loads(await asyncio.wait_for(h_ws.recv(), timeout=3))
            msg_g = json.loads(await asyncio.wait_for(g_ws.recv(), timeout=3))
            self.assertEqual(msg_h["state"]["status"], "active")
            self.assertEqual(msg_g["state"]["yourColor"], "black")

            # Host resigns
            await h_ws.send(json.dumps({"type": "resign"}))
            res_h = json.loads(await asyncio.wait_for(h_ws.recv(), timeout=3))
            res_g = json.loads(await asyncio.wait_for(g_ws.recv(), timeout=3))
            self.assertEqual(res_h["state"]["status"], "resigned")
            self.assertEqual(res_g["state"]["winner"], "black")

            # Both vote rematch -> rematch_created with new roomId
            await h_ws.send(json.dumps({"type": "rematch"}))
            _ = json.loads(await asyncio.wait_for(h_ws.recv(), timeout=3))
            _ = json.loads(await asyncio.wait_for(g_ws.recv(), timeout=3))

            await g_ws.send(json.dumps({"type": "rematch"}))
            rm_h = json.loads(await asyncio.wait_for(h_ws.recv(), timeout=3))
            rm_g = json.loads(await asyncio.wait_for(g_ws.recv(), timeout=3))
            self.assertEqual(rm_h["type"], "rematch_created")
            self.assertEqual(rm_g["type"], "rematch_created")
            self.assertNotEqual(rm_h["roomId"], room_id)


if __name__ == "__main__":
    unittest.main()
