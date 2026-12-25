import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "./store/store";
import {
  createPrivateRoom,
  fetchPlayerGames,
  fetchPresets,
  fetchStats,
  initPlayerSession,
  leaveRoomState,
  setError,
  setOnlineStats,
  setQueueStatus,
  setRoomState,
  setSelectedPreset,
  setWsStatus,
  updateCustomSettings,
  type OnlineStats,
} from "./store/gameSession";
import { ChessBoardGame } from "./components/boardgame";
import { buildWsUrl, getOrCreatePlayerIdentity, savePlayerIdentity } from "./utils/ws";
import { statusLabel, type ChessSettings, type RoomState } from "./utils/chessRules";

function App() {
  const dispatch = useDispatch<AppDispatch>();
  const {
    player,
    presets,
    selectedPreset,
    customSettings,
    onlineStats,
    queueStatus,
    room,
    historyGames,
    error,
  } = useSelector((state: RootState) => state.gameSession);

  const [nameInput, setNameInput] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [showCustom, setShowCustom] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(5);
  const [customIncrement, setCustomIncrement] = useState(3);
  const [preferredColor, setPreferredColor] = useState<"random" | "white" | "black">("random");
  const [searchSeconds, setSearchSeconds] = useState(0);

  const queueWsRef = useRef<WebSocket | null>(null);
  const roomWsRef = useRef<WebSocket | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualLeaveRef = useRef(false);
  const identityRef = useRef(getOrCreatePlayerIdentity());

  const buildActiveSettings = useCallback((): Partial<ChessSettings> => {
    const base: Partial<ChessSettings> = {
      draw_by_insufficient_material: customSettings.draw_by_insufficient_material ?? true,
      draw_by_fifty_move_rule: customSettings.draw_by_fifty_move_rule ?? true,
      draw_by_threefold_repetition: customSettings.draw_by_threefold_repetition ?? true,
      allow_draw_offers: customSettings.allow_draw_offers ?? true,
      rated: customSettings.rated ?? true,
    };
    if (customSettings.starting_fen?.trim()) {
      base.starting_fen = customSettings.starting_fen.trim();
    }
    if (selectedPreset === "custom") {
      base.preset = "custom";
      base.initial_time_ms = Math.max(0, Math.round(customMinutes * 60000));
      base.increment_ms = base.initial_time_ms === 0 ? 0 : Math.max(0, Math.round(customIncrement * 1000));
    } else {
      base.preset = selectedPreset;
    }
    return base;
  }, [selectedPreset, customMinutes, customIncrement, customSettings]);

  const setUrlRoomParam = (code: string | null) => {
    const url = new URL(window.location.href);
    if (code) url.searchParams.set("join", code);
    else url.searchParams.delete("join");
    window.history.replaceState({}, "", url.toString());
  };

  const closeQueueWs = useCallback(() => {
    if (queueWsRef.current) {
      try {
        queueWsRef.current.close();
      } catch {
        // ignore
      }
      queueWsRef.current = null;
    }
    dispatch(setQueueStatus("idle"));
  }, [dispatch]);

  const closeRoomWs = useCallback(() => {
    manualLeaveRef.current = true;
    activeRoomIdRef.current = null;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (roomWsRef.current) {
      try {
        roomWsRef.current.close();
      } catch {
        // ignore
      }
      roomWsRef.current = null;
    }
  }, []);

  const connectToRoom = useCallback(
    (roomId: string) => {
      const normalized = roomId.trim().toUpperCase();
      if (!normalized) return;

      closeQueueWs();
      closeRoomWs();
      manualLeaveRef.current = false;
      activeRoomIdRef.current = normalized;
      dispatch(setWsStatus("connecting"));
      dispatch(setError(null));
      setUrlRoomParam(normalized);

      const ws = new WebSocket(buildWsUrl(`/ws/rooms/${encodeURIComponent(normalized)}`));
      roomWsRef.current = ws;

      ws.onopen = () => {
        dispatch(setWsStatus("connected"));
        const id = identityRef.current;
        ws.send(JSON.stringify({ playerId: id.playerId, name: id.name }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            state?: RoomState;
            roomId?: string;
            message?: string;
          };
          if (msg.type === "state" && msg.state) {
            dispatch(setRoomState(msg.state));
          } else if (msg.type === "rematch_created" && msg.roomId) {
            connectToRoom(msg.roomId);
          } else if (msg.type === "error" && msg.message) {
            dispatch(setError(msg.message));
            if (msg.message === "Room not found") {
              closeRoomWs();
              dispatch(leaveRoomState());
              setUrlRoomParam(null);
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        dispatch(setWsStatus("disconnected"));
        if (!manualLeaveRef.current && activeRoomIdRef.current === normalized) {
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!manualLeaveRef.current && activeRoomIdRef.current === normalized) {
              connectToRoom(normalized);
            }
          }, 1500);
        }
      };
    },
    [closeQueueWs, closeRoomWs, dispatch]
  );

  // Boot: load session, presets, stats, and check ?join=ROOMCODE
  useEffect(() => {
    const id = identityRef.current;
    setNameInput(id.name);
    dispatch(initPlayerSession({ playerId: id.playerId, name: id.name }));
    dispatch(fetchPresets());
    dispatch(fetchStats());

    const statsInterval = window.setInterval(() => dispatch(fetchStats()), 5000);

    const joinParam = new URLSearchParams(window.location.search).get("join");
    if (joinParam) {
      connectToRoom(joinParam);
    }

    return () => {
      window.clearInterval(statsInterval);
      closeQueueWs();
      closeRoomWs();
    };
  }, [dispatch, connectToRoom, closeQueueWs, closeRoomWs]);

  // Searching timer
  useEffect(() => {
    if (queueStatus !== "searching") {
      setSearchSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setSearchSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [queueStatus]);

  const handleSaveName = () => {
    const clean = nameInput.trim().slice(0, 32);
    if (!clean) return;
    identityRef.current = { ...identityRef.current, name: clean };
    savePlayerIdentity(identityRef.current);
    dispatch(initPlayerSession({ playerId: identityRef.current.playerId, name: clean }));
    setEditingName(false);
  };

  const handlePlayNow = () => {
    closeQueueWs();
    dispatch(setError(null));
    dispatch(setQueueStatus("searching"));

    const ws = new WebSocket(buildWsUrl("/ws/matchmaking"));
    queueWsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          playerId: identityRef.current.playerId,
          name: identityRef.current.name,
          settings: buildActiveSettings(),
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type: string;
          roomId?: string;
          stats?: OnlineStats;
          message?: string;
        };
        if (msg.type === "queued" && msg.stats) {
          dispatch(setOnlineStats(msg.stats));
        } else if (msg.type === "match_found" && msg.roomId) {
          connectToRoom(msg.roomId);
        } else if (msg.type === "error" && msg.message) {
          dispatch(setError(msg.message));
          closeQueueWs();
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      if (queueWsRef.current === ws) {
        queueWsRef.current = null;
        dispatch(setQueueStatus("idle"));
      }
    };
  };

  const handleCancelQueue = () => {
    if (queueWsRef.current && queueWsRef.current.readyState === WebSocket.OPEN) {
      queueWsRef.current.send(JSON.stringify({ type: "cancel" }));
    }
    closeQueueWs();
  };

  const handleCreatePrivateRoom = async () => {
    dispatch(setError(null));
    const result = await dispatch(
      createPrivateRoom({
        playerId: identityRef.current.playerId,
        name: identityRef.current.name,
        settings: buildActiveSettings(),
        preferredColor,
      })
    );
    if (createPrivateRoom.fulfilled.match(result)) {
      connectToRoom(result.payload.roomId);
    }
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    connectToRoom(joinCode.trim());
    setJoinCode("");
  };

  const sendRoomAction = (payload: Record<string, unknown>) => {
    if (roomWsRef.current && roomWsRef.current.readyState === WebSocket.OPEN) {
      roomWsRef.current.send(JSON.stringify(payload));
    }
  };

  const handleLeaveRoom = () => {
    closeRoomWs();
    dispatch(leaveRoomState());
    setUrlRoomParam(null);
    dispatch(initPlayerSession({ playerId: identityRef.current.playerId }));
    dispatch(fetchPlayerGames(identityRef.current.playerId));
  };

  const openHistory = () => {
    setShowHistory(true);
    dispatch(fetchPlayerGames(identityRef.current.playerId));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500 flex items-center justify-center text-slate-950 font-black text-xl shadow-lg shadow-emerald-500/20">
              ♞
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight tracking-tight">PulseChess</h1>
              <div className="text-[11px] text-slate-400">
                Online Multiplayer · C++20 Engine
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300 bg-slate-800/70 px-3 py-1.5 rounded-full">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>{onlineStats.onlinePlayers} online</span>
              <span className="text-slate-600">·</span>
              <span>{onlineStats.activeGames} playing</span>
            </div>

            {editingName ? (
              <div className="flex items-center gap-1.5">
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
                  className="bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1 text-sm w-32 focus:outline-none focus:border-emerald-400"
                  maxLength={32}
                  autoFocus
                />
                <button
                  onClick={handleSaveName}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            ) : (
              <button
                onClick={() => {
                  setNameInput(player?.name ?? identityRef.current.name);
                  setEditingName(true);
                }}
                className="flex items-center gap-2 bg-slate-800/80 hover:bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 text-sm cursor-pointer transition-colors"
                title="Click to edit your display name"
              >
                <span className="font-semibold">{player?.name ?? identityRef.current.name}</span>
                <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                  {player?.elo ?? 1200}
                </span>
              </button>
            )}

            <button
              onClick={openHistory}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            >
              History
            </button>
          </div>
        </div>
      </header>

      {/* Error Toast */}
      {error && (
        <div className="max-w-5xl w-full mx-auto px-4 pt-4">
          <div className="bg-rose-500/15 border border-rose-500/40 text-rose-200 rounded-xl px-4 py-2.5 text-sm flex items-center justify-between">
            <span>{error}</span>
            <button
              onClick={() => dispatch(setError(null))}
              className="text-rose-300 hover:text-white font-bold ml-4 cursor-pointer"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8">
        {room ? (
          <ChessBoardGame
            onSendMove={(uci) => sendRoomAction({ type: "move", uci })}
            onResign={() => sendRoomAction({ type: "resign" })}
            onOfferDraw={() => sendRoomAction({ type: "offer_draw" })}
            onRespondDraw={(accept) =>
              sendRoomAction({ type: accept ? "accept_draw" : "decline_draw" })
            }
            onRematch={() => sendRoomAction({ type: "rematch" })}
            onLeaveRoom={handleLeaveRoom}
          />
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="text-center space-y-2 py-2">
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
                Play Chess Instantly Online
              </h2>
              <p className="text-slate-400 text-sm sm:text-base">
                Match with an opponent right away or share a room link. Every move, clock, rule,
                and rating update is verified by our C++20 chess engine.
              </p>
            </div>

            {/* Presets Card */}
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
                  Time Control
                </h3>
                {player && (
                  <div className="text-xs text-slate-400 font-mono">
                    {player.wins}W · {player.losses}L · {player.draws}D
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {presets.map((p) => {
                  const active = selectedPreset === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => dispatch(setSelectedPreset(p.id))}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? "bg-emerald-500/20 border-emerald-400 text-white shadow-lg shadow-emerald-500/10"
                          : "bg-slate-800/60 border-slate-700/70 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      <div className="font-bold text-base">
                        {p.initial_time_ms === 0
                          ? "∞"
                          : `${Math.round(p.initial_time_ms / 60000)}+${Math.round(
                              p.increment_ms / 1000
                            )}`}
                      </div>
                      <div className="text-xs text-slate-400 capitalize mt-0.5">{p.category}</div>
                    </button>
                  );
                })}
                <button
                  onClick={() => {
                    dispatch(setSelectedPreset("custom"));
                    setShowCustom(true);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    selectedPreset === "custom"
                      ? "bg-emerald-500/20 border-emerald-400 text-white"
                      : "bg-slate-800/60 border-slate-700/70 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  <div className="font-bold text-base">Custom</div>
                  <div className="text-xs text-slate-400 mt-0.5">Configure</div>
                </button>
              </div>

              {/* Collapsible C++ Chess Settings */}
              <div className="pt-2 border-t border-slate-800">
                <button
                  onClick={() => setShowCustom((v) => !v)}
                  className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  {showCustom ? "Hide" : "Show"} Chess Settings (C++ Engine)
                </button>

                {showCustom && (
                  <div className="mt-4 space-y-4 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                    {selectedPreset === "custom" && (
                      <div className="grid grid-cols-2 gap-3">
                        <label className="text-xs text-slate-300 space-y-1">
                          <span>Minutes (0 = unlimited)</span>
                          <input
                            type="number"
                            min={0}
                            max={180}
                            value={customMinutes}
                            onChange={(e) => setCustomMinutes(Number(e.target.value))}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
                          />
                        </label>
                        <label className="text-xs text-slate-300 space-y-1">
                          <span>Increment (seconds)</span>
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={customIncrement}
                            onChange={(e) => setCustomIncrement(Number(e.target.value))}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
                          />
                        </label>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-300">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customSettings.rated ?? true}
                          onChange={(e) =>
                            dispatch(updateCustomSettings({ rated: e.target.checked }))
                          }
                          className="accent-emerald-500"
                        />
                        <span>Rated match (updates ELO)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customSettings.allow_draw_offers ?? true}
                          onChange={(e) =>
                            dispatch(updateCustomSettings({ allow_draw_offers: e.target.checked }))
                          }
                          className="accent-emerald-500"
                        />
                        <span>Allow draw offers</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customSettings.draw_by_insufficient_material ?? true}
                          onChange={(e) =>
                            dispatch(
                              updateCustomSettings({
                                draw_by_insufficient_material: e.target.checked,
                              })
                            )
                          }
                          className="accent-emerald-500"
                        />
                        <span>Insufficient material draw</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customSettings.draw_by_fifty_move_rule ?? true}
                          onChange={(e) =>
                            dispatch(
                              updateCustomSettings({ draw_by_fifty_move_rule: e.target.checked })
                            )
                          }
                          className="accent-emerald-500"
                        />
                        <span>50-move draw rule</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customSettings.draw_by_threefold_repetition ?? true}
                          onChange={(e) =>
                            dispatch(
                              updateCustomSettings({
                                draw_by_threefold_repetition: e.target.checked,
                              })
                            )
                          }
                          className="accent-emerald-500"
                        />
                        <span>Threefold repetition draw</span>
                      </label>
                      <label className="flex items-center gap-2">
                        <span>Private side:</span>
                        <select
                          value={preferredColor}
                          onChange={(e) =>
                            setPreferredColor(e.target.value as "random" | "white" | "black")
                          }
                          className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
                        >
                          <option value="random">Random</option>
                          <option value="white">White</option>
                          <option value="black">Black</option>
                        </select>
                      </label>
                    </div>

                    <label className="block text-xs text-slate-300 space-y-1">
                      <span>Custom Starting FEN (optional)</span>
                      <input
                        type="text"
                        placeholder="Leave blank for standard starting position"
                        value={customSettings.starting_fen ?? ""}
                        onChange={(e) =>
                          dispatch(updateCustomSettings({ starting_fen: e.target.value }))
                        }
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-white placeholder:text-slate-500"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Primary CTA */}
              {queueStatus === "searching" ? (
                <div className="bg-emerald-500/15 border border-emerald-400/40 rounded-xl p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-emerald-400 animate-ping" />
                    <div>
                      <div className="font-semibold text-white text-sm">
                        Searching for an opponent...
                      </div>
                      <div className="text-xs text-emerald-300 font-mono">{searchSeconds}s elapsed</div>
                    </div>
                  </div>
                  <button
                    onClick={handleCancelQueue}
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={handlePlayNow}
                  className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-base tracking-wide shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
                >
                  Play Now (Instant Match)
                </button>
              )}

              {/* Private Room / Join Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  onClick={handleCreatePrivateRoom}
                  className="py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm cursor-pointer transition-colors"
                >
                  Create Private Game
                </button>
                <form onSubmit={handleJoinByCode} className="flex gap-2">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Room code"
                    maxLength={8}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-xl px-3 text-sm font-mono uppercase text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-sm cursor-pointer transition-colors"
                  >
                    Join
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* History Modal */}
      {showHistory && (
        <div
          className="fixed inset-0 bg-slate-950/75 flex items-center justify-center p-4 z-50"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full max-h-[80vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <h3 className="font-bold text-lg">Recent Games</h3>
              <button
                onClick={() => setShowHistory(false)}
                className="text-slate-400 hover:text-white text-xl leading-none cursor-pointer"
              >
                ×
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {historyGames.length === 0 ? (
                <div className="text-center text-slate-500 text-sm py-8">
                  No games played yet.
                </div>
              ) : (
                historyGames.map((g) => (
                  <div
                    key={g.roomId}
                    className="bg-slate-800/60 border border-slate-700/60 rounded-xl px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-sm text-white">
                        vs {g.opponentName}{" "}
                        <span className="text-xs font-mono text-slate-400">({g.myColor})</span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {statusLabel(g.status)} · {g.movesCount} ply · Room {g.roomId}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold uppercase px-2.5 py-1 rounded-full ${
                        g.result === "win"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : g.result === "loss"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-slate-700 text-slate-300"
                      }`}
                    >
                      {g.result}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
