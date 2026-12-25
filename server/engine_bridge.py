import asyncio
import json
import os
from pathlib import Path
from typing import Any


class EngineError(RuntimeError):
    """Raised when the C++ chess engine fails or returns an invalid response."""


def resolve_engine_path() -> str:
    env_path = os.getenv("CHESS_ENGINE_PATH")
    if env_path and Path(env_path).is_file():
        return env_path

    server_dir = Path(__file__).resolve().parent
    candidates = [
        Path("/app/bin/chess_engine"),
        server_dir.parent / "engine" / "build" / "chess_engine",
        Path.cwd() / "engine" / "build" / "chess_engine",
        Path.cwd() / "bin" / "chess_engine",
    ]
    for candidate in candidates:
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)

    raise FileNotFoundError(
        "C++ chess_engine binary not found. Run `make -C engine` or set CHESS_ENGINE_PATH."
    )


class ChessEngineBridge:
    def __init__(self, binary_path: str | None = None) -> None:
        self.binary_path = binary_path or resolve_engine_path()
        self._proc: asyncio.subprocess.Process | None = None
        self._lock = asyncio.Lock()
        self._req_id = 0

    async def start(self) -> None:
        async with self._lock:
            await self._start_unlocked()

    async def _start_unlocked(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            return
        self._proc = await asyncio.create_subprocess_exec(
            self.binary_path,
            "--serve",
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=4 * 1024 * 1024,
        )

    async def stop(self) -> None:
        async with self._lock:
            proc = self._proc
            self._proc = None
            if proc is not None and proc.returncode is None:
                proc.terminate()
                try:
                    await asyncio.wait_for(proc.wait(), timeout=2.0)
                except asyncio.TimeoutError:
                    proc.kill()
                    await proc.wait()

    async def send_command(self, cmd: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        async with self._lock:
            self._req_id += 1
            request_id = self._req_id
            message: dict[str, Any] = {"cmd": cmd, "id": request_id}
            if payload:
                message.update(payload)
            encoded = (json.dumps(message, separators=(",", ":")) + "\n").encode("utf-8")

            last_err: Exception | None = None
            for attempt in range(2):
                try:
                    await self._start_unlocked()
                    assert self._proc is not None
                    assert self._proc.stdin is not None
                    assert self._proc.stdout is not None

                    self._proc.stdin.write(encoded)
                    await self._proc.stdin.drain()
                    raw_line = await asyncio.wait_for(self._proc.stdout.readline(), timeout=5.0)
                    if not raw_line:
                        raise EngineError("Engine subprocess closed stdout unexpectedly")
                    resp = json.loads(raw_line.decode("utf-8"))
                    if not isinstance(resp, dict):
                        raise EngineError("Engine returned non-object JSON")
                    return resp
                except (BrokenPipeError, ConnectionResetError, EngineError, asyncio.TimeoutError) as exc:
                    last_err = exc
                    proc = self._proc
                    self._proc = None
                    if proc is not None and proc.returncode is None:
                        proc.kill()
                        await proc.wait()
                    if attempt == 0:
                        continue
            raise EngineError(f"Engine command '{cmd}' failed: {last_err}")

    async def get_presets(self) -> dict[str, Any]:
        return await self.send_command("presets")

    async def init_game(self, settings: dict[str, Any] | None = None) -> dict[str, Any]:
        return await self.send_command("init_game", {"settings": settings or {}})

    async def apply_move(
        self,
        *,
        fen: str,
        move: str,
        settings: dict[str, Any],
        position_history: list[str],
        white_time_ms: int,
        black_time_ms: int,
        elapsed_ms: int,
    ) -> dict[str, Any]:
        return await self.send_command(
            "apply_move",
            {
                "fen": fen,
                "move": move,
                "settings": settings,
                "position_history": position_history,
                "white_time_ms": white_time_ms,
                "black_time_ms": black_time_ms,
                "elapsed_ms": elapsed_ms,
            },
        )

    async def check_clock(
        self,
        *,
        turn: str,
        settings: dict[str, Any],
        white_time_ms: int,
        black_time_ms: int,
        elapsed_ms: int,
    ) -> dict[str, Any]:
        return await self.send_command(
            "check_clock",
            {
                "turn": turn,
                "settings": settings,
                "white_time_ms": white_time_ms,
                "black_time_ms": black_time_ms,
                "elapsed_ms": elapsed_ms,
            },
        )

    async def compute_elo(
        self, *, white_elo: int, black_elo: int, winner: str
    ) -> dict[str, Any]:
        return await self.send_command(
            "compute_elo",
            {"white_elo": white_elo, "black_elo": black_elo, "winner": winner},
        )
