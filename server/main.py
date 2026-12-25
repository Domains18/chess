import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from db.session import init_db
from engine_bridge import ChessEngineBridge
from game_manager import GameManager

engine_bridge = ChessEngineBridge()
game_manager = GameManager(engine_bridge)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    await engine_bridge.start()
    monitor_task = asyncio.create_task(game_manager.monitor_timeouts())
    try:
        yield
    finally:
        monitor_task.cancel()
        try:
            await monitor_task
        except asyncio.CancelledError:
            pass
        await engine_bridge.stop()


app = FastAPI(title="Online Multiplayer Chess API", lifespan=lifespan)

allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "*").strip()
allowed_origins = (
    ["*"]
    if allowed_origins_env == "*"
    else [o.strip() for o in allowed_origins_env.split(",") if o.strip()]
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PlayerSessionRequest(BaseModel):
    playerId: str | None = None
    name: str | None = None


class CreateRoomRequest(BaseModel):
    playerId: str
    name: str | None = None
    settings: dict[str, Any] | None = None
    preferredColor: str = "random"


@app.get("/api/health")
async def health():
    return {"status": "ok", "engine": engine_bridge.binary_path}


@app.get("/api/settings/presets")
async def get_presets():
    resp = await engine_bridge.get_presets()
    if not resp.get("ok"):
        raise HTTPException(status_code=500, detail=resp.get("error", "Engine error"))
    return resp


@app.get("/api/stats")
async def get_stats():
    return game_manager.get_stats()


@app.post("/api/players/session")
async def create_player_session(req: PlayerSessionRequest):
    return game_manager.get_or_create_player(req.playerId, req.name)


@app.get("/api/players/{player_id}/games")
async def get_player_games(player_id: str):
    return {"games": game_manager.get_player_games(player_id)}


@app.post("/api/rooms")
async def create_room(req: CreateRoomRequest):
    try:
        room = await game_manager.create_private_room(
            creator_id=req.playerId,
            creator_name=req.name,
            settings=req.settings,
            preferred_color=req.preferredColor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "roomId": room.id,
        "state": room.serialize_for(req.playerId),
    }


@app.get("/api/rooms/{room_id}")
async def get_room(room_id: str, playerId: str = ""):
    room = game_manager.rooms.get(room_id.upper())
    if room is None:
        raise HTTPException(status_code=404, detail="Room not found")
    return room.serialize_for(playerId)


@app.websocket("/ws/matchmaking")
async def ws_matchmaking(ws: WebSocket):
    await ws.accept()
    try:
        raw = await ws.receive_text()
        payload = json.loads(raw)
        player_id = str(payload.get("playerId") or "").strip()
        if not player_id:
            await ws.send_json({"type": "error", "message": "playerId is required"})
            await ws.close(code=1008)
            return
        name = payload.get("name")
        settings = payload.get("settings") or {}

        try:
            _entry, matched_room = await game_manager.enqueue_matchmaking(
                ws, player_id, name, settings
            )
        except ValueError as exc:
            await ws.send_json({"type": "error", "message": str(exc)})
            await ws.close(code=1008)
            return

        if matched_room is None:
            await ws.send_json({"type": "queued", "stats": game_manager.get_stats()})

        while True:
            msg = await ws.receive_text()
            try:
                data = json.loads(msg)
            except json.JSONDecodeError:
                continue
            if data.get("type") == "cancel":
                await game_manager.remove_from_matchmaking(ws)
                await ws.send_json({"type": "cancelled"})
                break
            elif data.get("type") == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        pass
    finally:
        await game_manager.remove_from_matchmaking(ws)


@app.websocket("/ws/rooms/{room_id}")
async def ws_room(ws: WebSocket, room_id: str):
    room = game_manager.rooms.get(room_id.upper())
    if room is None:
        await ws.accept()
        await ws.send_json({"type": "error", "message": "Room not found"})
        await ws.close(code=1008)
        return

    await ws.accept()
    joined = False
    try:
        first_msg = json.loads(await ws.receive_text())
        player_id = str(first_msg.get("playerId") or "").strip()
        if not player_id:
            await ws.send_json({"type": "error", "message": "playerId is required"})
            await ws.close(code=1008)
            return
        name = first_msg.get("name")
        await game_manager.join_room(room, ws, player_id, name)
        joined = True

        while True:
            raw = await ws.receive_text()
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                await ws.send_json({"type": "error", "message": "Invalid JSON"})
                continue
            await game_manager.handle_room_message(room, ws, data)
    except WebSocketDisconnect:
        pass
    finally:
        if joined:
            await game_manager.leave_room(room, ws)
