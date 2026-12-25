import asyncio
import json
import random
import secrets
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket

from db.session import SessionLocal
from engine_bridge import ChessEngineBridge
from models.game import GameRecord, Player

_ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_TERMINAL_STATUSES = {
    "checkmate",
    "stalemate",
    "draw_insufficient_material",
    "draw_fifty_move",
    "draw_threefold",
    "draw_agreement",
    "resigned",
    "timeout",
}


def generate_room_code(length: int = 6) -> str:
    return "".join(secrets.choice(_ROOM_ALPHABET) for _ in range(length))


def normalize_queue_key(settings: dict[str, Any]) -> str:
    preset = str(settings.get("preset") or "blitz_5_0")
    init_ms = int(settings.get("initial_time_ms") or 0)
    inc_ms = int(settings.get("increment_ms") or 0)
    fen = str(settings.get("starting_fen") or "").strip()
    rated = bool(settings.get("rated", True))
    flags = (
        f"{int(bool(settings.get('draw_by_insufficient_material', True)))}"
        f"{int(bool(settings.get('draw_by_fifty_move_rule', True)))}"
        f"{int(bool(settings.get('draw_by_threefold_repetition', True)))}"
        f"{int(bool(settings.get('allow_draw_offers', True)))}"
        f"{int(rated)}"
    )
    if preset != "custom" and not fen:
        return f"{preset}:{flags}"
    default_fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    if preset != "custom" and fen == default_fen:
        return f"{preset}:{flags}"
    return f"custom:{init_ms}:{inc_ms}:{flags}:{fen}"


@dataclass
class PlayerSeat:
    id: str
    name: str
    elo: int
    connected: bool = False


@dataclass
class QueueEntry:
    player_id: str
    name: str
    elo: int
    settings: dict[str, Any]
    queue_key: str
    ws: WebSocket
    joined_at: float = field(default_factory=time.monotonic)


@dataclass
class GameRoom:
    id: str
    settings: dict[str, Any]
    status: str
    winner: str | None
    fen: str
    board: list[list[dict[str, str] | None]]
    turn: str
    legal_moves: dict[str, list[dict[str, Any]]]
    position_history: list[str]
    in_check: bool
    checked_king: str | None
    white_time_ms: int
    black_time_ms: int
    last_move: dict[str, str] | None = None
    moves: list[dict[str, str]] = field(default_factory=list)
    captured_white: list[str] = field(default_factory=list)  # black pieces captured by white
    captured_black: list[str] = field(default_factory=list)  # white pieces captured by black
    white: PlayerSeat | None = None
    black: PlayerSeat | None = None
    draw_offer_by: str | None = None
    rematch_votes: set[str] = field(default_factory=set)
    elo_changes: dict[str, Any] | None = None
    clock_started: bool = False
    last_move_at: float | None = None
    connections: dict[WebSocket, tuple[str, str]] = field(default_factory=dict)  # ws -> (player_id, role)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    elo_applied: bool = False

    def is_terminal(self) -> bool:
        return self.status in _TERMINAL_STATUSES

    def role_for_player(self, player_id: str) -> str:
        if self.white and self.white.id == player_id:
            return "white"
        if self.black and self.black.id == player_id:
            return "black"
        return "spectator"

    def current_clocks(self, now: float | None = None) -> dict[str, Any]:
        w_ms = self.white_time_ms
        b_ms = self.black_time_ms
        running = (
            self.status == "active"
            and self.clock_started
            and self.last_move_at is not None
            and int(self.settings.get("initial_time_ms") or 0) > 0
        )
        if running and self.last_move_at is not None:
            t_now = time.monotonic() if now is None else now
            elapsed = max(0, int((t_now - self.last_move_at) * 1000))
            if self.turn == "white":
                w_ms = max(0, w_ms - elapsed)
            else:
                b_ms = max(0, b_ms - elapsed)
        return {"whiteMs": w_ms, "blackMs": b_ms, "running": running}

    def spectator_count(self) -> int:
        return len({pid for pid, role in self.connections.values() if role == "spectator"})

    def serialize_for(self, player_id: str) -> dict[str, Any]:
        role = self.role_for_player(player_id)
        show_legal = self.status == "active" and role == self.turn
        return {
            "roomId": self.id,
            "status": self.status,
            "winner": self.winner,
            "yourColor": role,
            "board": self.board,
            "fen": self.fen,
            "turn": self.turn,
            "legalMoves": self.legal_moves if show_legal else {},
            "inCheck": self.in_check,
            "checkedKing": self.checked_king,
            "lastMove": self.last_move,
            "moves": self.moves,
            "captured": {
                "white": self.captured_white,
                "black": self.captured_black,
            },
            "settings": self.settings,
            "clocks": self.current_clocks(),
            "players": {
                "white": (
                    {
                        "id": self.white.id,
                        "name": self.white.name,
                        "elo": self.white.elo,
                        "connected": self.white.connected,
                    }
                    if self.white
                    else None
                ),
                "black": (
                    {
                        "id": self.black.id,
                        "name": self.black.name,
                        "elo": self.black.elo,
                        "connected": self.black.connected,
                    }
                    if self.black
                    else None
                ),
            },
            "spectatorCount": self.spectator_count(),
            "drawOfferBy": self.draw_offer_by,
            "rematchVotes": sorted(self.rematch_votes),
            "eloChanges": self.elo_changes,
        }


class GameManager:
    def __init__(self, engine: ChessEngineBridge) -> None:
        self.engine = engine
        self.rooms: dict[str, GameRoom] = {}
        self.matchmaking_queues: dict[str, list[QueueEntry]] = {}
        self._queue_lock = asyncio.Lock()

    # ── Database helpers ──────────────────────────────────────────────────

    def get_or_create_player(self, player_id: str | None, name: str | None) -> dict[str, Any]:
        clean_id = (player_id or "").strip()[:64] or secrets.token_urlsafe(12)
        clean_name = (name or "").strip()[:32] or f"Player-{clean_id[:4]}"
        with SessionLocal() as db:
            player = db.query(Player).filter(Player.id == clean_id).first()
            if player is None:
                player = Player(id=clean_id, name=clean_name, elo=1200, wins=0, losses=0, draws=0)
                db.add(player)
                db.commit()
                db.refresh(player)
            elif name is not None and clean_name and player.name != clean_name:
                player.name = clean_name
                db.commit()
                db.refresh(player)
            return {
                "id": player.id,
                "name": player.name,
                "elo": player.elo,
                "wins": player.wins,
                "losses": player.losses,
                "draws": player.draws,
            }

    def get_player_games(self, player_id: str, limit: int = 20) -> list[dict[str, Any]]:
        with SessionLocal() as db:
            records = (
                db.query(GameRecord)
                .filter(
                    (GameRecord.white_player_id == player_id)
                    | (GameRecord.black_player_id == player_id)
                )
                .order_by(GameRecord.updated_at.desc())
                .limit(limit)
                .all()
            )
            results: list[dict[str, Any]] = []
            for rec in records:
                is_white = rec.white_player_id == player_id
                opponent_name = rec.black_name if is_white else rec.white_name
                my_color = "white" if is_white else "black"
                if rec.winner is None:
                    result = "draw" if rec.status in _TERMINAL_STATUSES else rec.status
                elif rec.winner == my_color:
                    result = "win"
                else:
                    result = "loss"
                try:
                    moves_count = len(json.loads(rec.moves_json or "[]"))
                except Exception:
                    moves_count = 0
                results.append(
                    {
                        "roomId": rec.id,
                        "preset": rec.preset,
                        "myColor": my_color,
                        "opponentName": opponent_name or "Waiting...",
                        "status": rec.status,
                        "winner": rec.winner,
                        "result": result,
                        "movesCount": moves_count,
                        "updatedAt": rec.updated_at.isoformat() if rec.updated_at else None,
                    }
                )
            return results

    def _persist_room(self, room: GameRoom) -> None:
        with SessionLocal() as db:
            rec = db.query(GameRecord).filter(GameRecord.id == room.id).first()
            now = datetime.now(timezone.utc)
            if rec is None:
                rec = GameRecord(
                    id=room.id,
                    created_at=now,
                    updated_at=now,
                )
                db.add(rec)
            rec.white_player_id = room.white.id if room.white else None
            rec.black_player_id = room.black.id if room.black else None
            rec.white_name = room.white.name if room.white else None
            rec.black_name = room.black.name if room.black else None
            rec.preset = str(room.settings.get("preset") or "custom")
            rec.settings_json = json.dumps(room.settings)
            rec.fen = room.fen
            rec.moves_json = json.dumps(room.moves)
            rec.status = room.status
            rec.winner = room.winner
            rec.updated_at = now
            db.commit()

    async def _finalize_game(self, room: GameRoom) -> None:
        if not room.is_terminal() or room.elo_applied:
            return
        room.elo_applied = True
        room.clock_started = False
        room.last_move_at = None
        room.draw_offer_by = None

        rated = bool(room.settings.get("rated", True))
        if (
            rated
            and room.white is not None
            and room.black is not None
            and room.white.id != room.black.id
        ):
            winner_arg = room.winner if room.winner in ("white", "black") else "draw"
            elo_resp = await self.engine.compute_elo(
                white_elo=room.white.elo,
                black_elo=room.black.elo,
                winner=winner_arg,
            )
            if elo_resp.get("ok"):
                room.white.elo = int(elo_resp["white_elo"])
                room.black.elo = int(elo_resp["black_elo"])
                room.elo_changes = {
                    "whiteDelta": int(elo_resp["white_delta"]),
                    "blackDelta": int(elo_resp["black_delta"]),
                    "whiteElo": room.white.elo,
                    "blackElo": room.black.elo,
                }
                with SessionLocal() as db:
                    w_db = db.query(Player).filter(Player.id == room.white.id).first()
                    b_db = db.query(Player).filter(Player.id == room.black.id).first()
                    if w_db:
                        w_db.elo = room.white.elo
                        if winner_arg == "white":
                            w_db.wins += 1
                        elif winner_arg == "black":
                            w_db.losses += 1
                        else:
                            w_db.draws += 1
                    if b_db:
                        b_db.elo = room.black.elo
                        if winner_arg == "black":
                            b_db.wins += 1
                        elif winner_arg == "white":
                            b_db.losses += 1
                        else:
                            b_db.draws += 1
                    db.commit()
        self._persist_room(room)

    # ── Stats ─────────────────────────────────────────────────────────────

    def get_stats(self) -> dict[str, Any]:
        room_players: set[str] = set()
        active_games = 0
        for room in self.rooms.values():
            if room.status == "active":
                active_games += 1
            for pid, _role in room.connections.values():
                room_players.add(pid)
        queued_players: set[str] = set()
        for q in self.matchmaking_queues.values():
            for entry in q:
                queued_players.add(entry.player_id)
        return {
            "onlinePlayers": len(room_players | queued_players),
            "activeGames": active_games,
            "queuedPlayers": len(queued_players),
            "openRooms": len(self.rooms),
        }

    # ── Room creation ─────────────────────────────────────────────────────

    def _new_unique_room_code(self) -> str:
        for _ in range(50):
            code = generate_room_code()
            if code not in self.rooms:
                return code
        return generate_room_code(8)

    async def _build_room(
        self,
        settings: dict[str, Any] | None,
        *,
        white: PlayerSeat | None,
        black: PlayerSeat | None,
        initial_status: str,
    ) -> GameRoom:
        init = await self.engine.init_game(settings)
        if not init.get("ok"):
            raise ValueError(init.get("error", "Invalid game settings"))

        status = init["status"]
        winner = init.get("winner")
        if status == "active":
            status = initial_status

        room_id = self._new_unique_room_code()
        room = GameRoom(
            id=room_id,
            settings=init["settings"],
            status=status,
            winner=winner,
            fen=init["fen"],
            board=init["board"],
            turn=init["turn"],
            legal_moves=init["legal_moves"],
            position_history=[init["position_key"]],
            in_check=bool(init["in_check"]),
            checked_king=init.get("checked_king"),
            white_time_ms=int(init["clocks"]["white_ms"]),
            black_time_ms=int(init["clocks"]["black_ms"]),
            white=white,
            black=black,
        )
        self.rooms[room_id] = room
        self._persist_room(room)
        return room

    async def create_private_room(
        self,
        creator_id: str,
        creator_name: str | None,
        settings: dict[str, Any] | None = None,
        preferred_color: str = "random",
    ) -> GameRoom:
        profile = self.get_or_create_player(creator_id, creator_name)
        seat = PlayerSeat(id=profile["id"], name=profile["name"], elo=profile["elo"])
        color = preferred_color
        if color not in ("white", "black"):
            color = random.choice(["white", "black"])
        white = seat if color == "white" else None
        black = seat if color == "black" else None
        return await self._build_room(settings, white=white, black=black, initial_status="waiting")

    # ── Matchmaking ───────────────────────────────────────────────────────

    async def enqueue_matchmaking(
        self,
        ws: WebSocket,
        player_id: str,
        name: str | None,
        settings: dict[str, Any] | None,
    ) -> tuple[QueueEntry, GameRoom | None]:
        profile = self.get_or_create_player(player_id, name)
        # Validate & normalize settings through the C++ binary first
        preview = await self.engine.init_game(settings)
        if not preview.get("ok"):
            raise ValueError(preview.get("error", "Invalid settings"))
        normalized_settings = preview["settings"]
        qkey = normalize_queue_key(normalized_settings)

        entry = QueueEntry(
            player_id=profile["id"],
            name=profile["name"],
            elo=profile["elo"],
            settings=normalized_settings,
            queue_key=qkey,
            ws=ws,
        )

        opponent: QueueEntry | None = None
        async with self._queue_lock:
            # Remove any stale entry for the same player across all queues
            for key, queue in list(self.matchmaking_queues.items()):
                self.matchmaking_queues[key] = [
                    e for e in queue if e.player_id != entry.player_id
                ]
                if not self.matchmaking_queues[key]:
                    del self.matchmaking_queues[key]

            queue = self.matchmaking_queues.setdefault(qkey, [])
            if queue:
                opponent = queue.pop(0)
                if not queue:
                    del self.matchmaking_queues[qkey]
            else:
                queue.append(entry)

        if opponent is None:
            return entry, None

        seats = [
            PlayerSeat(id=opponent.player_id, name=opponent.name, elo=opponent.elo),
            PlayerSeat(id=entry.player_id, name=entry.name, elo=entry.elo),
        ]
        random.shuffle(seats)
        room = await self._build_room(
            normalized_settings,
            white=seats[0],
            black=seats[1],
            initial_status="active",
        )
        # Notify both matched players immediately
        for matched in (opponent, entry):
            role = room.role_for_player(matched.player_id)
            try:
                await matched.ws.send_json(
                    {
                        "type": "match_found",
                        "roomId": room.id,
                        "color": role,
                    }
                )
            except Exception:
                pass
        return entry, room

    async def remove_from_matchmaking(self, ws: WebSocket) -> None:
        async with self._queue_lock:
            for key, queue in list(self.matchmaking_queues.items()):
                new_q = [e for e in queue if e.ws is not ws]
                if new_q:
                    self.matchmaking_queues[key] = new_q
                else:
                    del self.matchmaking_queues[key]

    # ── Room WebSocket lifecycle ──────────────────────────────────────────

    async def broadcast_state(self, room: GameRoom) -> None:
        stale: list[WebSocket] = []
        for ws, (pid, _role) in list(room.connections.items()):
            try:
                await ws.send_json({"type": "state", "state": room.serialize_for(pid)})
            except Exception:
                stale.append(ws)
        for ws in stale:
            room.connections.pop(ws, None)

    async def join_room(
        self, room: GameRoom, ws: WebSocket, player_id: str, name: str | None
    ) -> str:
        profile = self.get_or_create_player(player_id, name)
        async with room.lock:
            role = room.role_for_player(profile["id"])
            if role == "white" and room.white:
                room.white.name = profile["name"]
                room.white.elo = profile["elo"]
                room.white.connected = True
            elif role == "black" and room.black:
                room.black.name = profile["name"]
                room.black.elo = profile["elo"]
                room.black.connected = True
            elif room.status == "waiting" and (room.white is None or room.black is None):
                seat = PlayerSeat(
                    id=profile["id"], name=profile["name"], elo=profile["elo"], connected=True
                )
                if room.white is None:
                    room.white = seat
                    role = "white"
                else:
                    room.black = seat
                    role = "black"
                room.status = "active"
                self._persist_room(room)
            else:
                role = "spectator"

            room.connections[ws] = (profile["id"], role)
            await self.broadcast_state(room)
            return role

    async def leave_room(self, room: GameRoom, ws: WebSocket) -> None:
        async with room.lock:
            info = room.connections.pop(ws, None)
            if not info:
                return
            pid, role = info
            still_connected = any(p == pid for p, _r in room.connections.values())
            if not still_connected:
                if role == "white" and room.white:
                    room.white.connected = False
                elif role == "black" and room.black:
                    room.black.connected = False
            await self.broadcast_state(room)

    # ── Gameplay actions ──────────────────────────────────────────────────

    async def handle_room_message(
        self, room: GameRoom, ws: WebSocket, data: dict[str, Any]
    ) -> None:
        msg_type = str(data.get("type") or "")
        info = room.connections.get(ws)
        if not info:
            return
        player_id, role = info

        if msg_type == "ping":
            await ws.send_json({"type": "pong"})
            return

        if msg_type == "move":
            await self._handle_move(room, ws, role, str(data.get("uci") or ""))
        elif msg_type == "resign":
            await self._handle_resign(room, ws, role)
        elif msg_type == "offer_draw":
            await self._handle_offer_draw(room, ws, role)
        elif msg_type == "accept_draw":
            await self._handle_accept_draw(room, ws, role)
        elif msg_type == "decline_draw":
            await self._handle_decline_draw(room, ws, role)
        elif msg_type == "rematch":
            await self._handle_rematch(room, ws, role, player_id)
        else:
            await ws.send_json({"type": "error", "message": f"Unknown message type: {msg_type}"})

    async def _handle_move(self, room: GameRoom, ws: WebSocket, role: str, uci: str) -> None:
        async with room.lock:
            if room.status != "active":
                await ws.send_json({"type": "error", "message": "Game is not active"})
                return
            if role not in ("white", "black"):
                await ws.send_json({"type": "error", "message": "Spectators cannot make moves"})
                return
            if role != room.turn:
                await ws.send_json({"type": "error", "message": "It is not your turn"})
                return

            now = time.monotonic()
            elapsed_ms = 0
            if room.clock_started and room.last_move_at is not None:
                elapsed_ms = max(0, int((now - room.last_move_at) * 1000))

            resp = await self.engine.apply_move(
                fen=room.fen,
                move=uci,
                settings=room.settings,
                position_history=room.position_history,
                white_time_ms=room.white_time_ms,
                black_time_ms=room.black_time_ms,
                elapsed_ms=elapsed_ms,
            )
            if not resp.get("ok"):
                await ws.send_json({"type": "error", "message": resp.get("error", "Illegal move")})
                return

            room.fen = resp["fen"]
            room.board = resp["board"]
            room.turn = resp["turn"]
            room.legal_moves = resp["legal_moves"]
            room.in_check = bool(resp["in_check"])
            room.checked_king = resp.get("checked_king")
            room.white_time_ms = int(resp["clocks"]["white_ms"])
            room.black_time_ms = int(resp["clocks"]["black_ms"])
            room.status = resp["status"]
            room.winner = resp.get("winner")

            if resp["status"] != "timeout":
                room.position_history.append(resp["position_key"])
                room.last_move = {
                    "from": resp["from"],
                    "to": resp["to"],
                    "uci": resp["uci"],
                    "san": resp["san"],
                }
                room.moves.append({"uci": resp["uci"], "san": resp["san"], "by": role})
                captured = resp.get("captured")
                if captured:
                    if role == "white":
                        room.captured_white.append(captured["type"])
                    else:
                        room.captured_black.append(captured["type"])
                room.draw_offer_by = None
                if int(room.settings.get("initial_time_ms") or 0) > 0:
                    room.clock_started = True
                    room.last_move_at = time.monotonic()

            if room.is_terminal():
                await self._finalize_game(room)
            else:
                self._persist_room(room)
            await self.broadcast_state(room)

    async def _handle_resign(self, room: GameRoom, ws: WebSocket, role: str) -> None:
        async with room.lock:
            if room.status != "active" or role not in ("white", "black"):
                await ws.send_json({"type": "error", "message": "Cannot resign right now"})
                return
            room.status = "resigned"
            room.winner = "black" if role == "white" else "white"
            room.legal_moves = {}
            await self._finalize_game(room)
            await self.broadcast_state(room)

    async def _handle_offer_draw(self, room: GameRoom, ws: WebSocket, role: str) -> None:
        async with room.lock:
            if room.status != "active" or role not in ("white", "black"):
                return
            if not room.settings.get("allow_draw_offers", True):
                await ws.send_json({"type": "error", "message": "Draw offers are disabled"})
                return
            room.draw_offer_by = role
            await self.broadcast_state(room)

    async def _handle_accept_draw(self, room: GameRoom, ws: WebSocket, role: str) -> None:
        async with room.lock:
            if room.status != "active" or role not in ("white", "black"):
                return
            if room.draw_offer_by is None or room.draw_offer_by == role:
                return
            room.status = "draw_agreement"
            room.winner = None
            room.legal_moves = {}
            await self._finalize_game(room)
            await self.broadcast_state(room)

    async def _handle_decline_draw(self, room: GameRoom, ws: WebSocket, role: str) -> None:
        async with room.lock:
            if room.status != "active" or role not in ("white", "black"):
                return
            if room.draw_offer_by is not None and room.draw_offer_by != role:
                room.draw_offer_by = None
                await self.broadcast_state(room)

    async def _handle_rematch(
        self, room: GameRoom, ws: WebSocket, role: str, player_id: str
    ) -> None:
        async with room.lock:
            if not room.is_terminal() or role not in ("white", "black"):
                return
            if not room.white or not room.black:
                return
            room.rematch_votes.add(role)
            if "white" in room.rematch_votes and "black" in room.rematch_votes:
                # Swap colors for rematch
                new_white = PlayerSeat(id=room.black.id, name=room.black.name, elo=room.black.elo)
                new_black = PlayerSeat(id=room.white.id, name=room.white.name, elo=room.white.elo)
                new_room = await self._build_room(
                    room.settings,
                    white=new_white,
                    black=new_black,
                    initial_status="active",
                )
                room.rematch_votes.clear()
                stale: list[WebSocket] = []
                for conn in list(room.connections.keys()):
                    try:
                        await conn.send_json({"type": "rematch_created", "roomId": new_room.id})
                    except Exception:
                        stale.append(conn)
                for conn in stale:
                    room.connections.pop(conn, None)
            else:
                await self.broadcast_state(room)

    # ── Background clock timeout monitor ──────────────────────────────────

    async def monitor_timeouts(self) -> None:
        while True:
            await asyncio.sleep(0.25)
            now = time.monotonic()
            for room in list(self.rooms.values()):
                if (
                    room.status != "active"
                    or not room.clock_started
                    or room.last_move_at is None
                    or int(room.settings.get("initial_time_ms") or 0) <= 0
                ):
                    continue
                elapsed_ms = max(0, int((now - room.last_move_at) * 1000))
                active_ms = room.white_time_ms if room.turn == "white" else room.black_time_ms
                if elapsed_ms < active_ms:
                    continue
                async with room.lock:
                    if (
                        room.status != "active"
                        or not room.clock_started
                        or room.last_move_at is None
                    ):
                        continue
                    recheck_elapsed = max(0, int((time.monotonic() - room.last_move_at) * 1000))
                    resp = await self.engine.check_clock(
                        turn=room.turn,
                        settings=room.settings,
                        white_time_ms=room.white_time_ms,
                        black_time_ms=room.black_time_ms,
                        elapsed_ms=recheck_elapsed,
                    )
                    if resp.get("ok") and resp.get("timed_out"):
                        room.white_time_ms = int(resp["clocks"]["white_ms"])
                        room.black_time_ms = int(resp["clocks"]["black_ms"])
                        room.status = "timeout"
                        room.winner = resp.get("winner")
                        room.legal_moves = {}
                        await self._finalize_game(room)
                        await self.broadcast_state(room)
