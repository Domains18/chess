import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { RootState } from "../store/store";
import { selectSquare, setPendingPromotion } from "../store/gameSession";
import { ChessPiece } from "./ChessPiece";
import {
  TERMINAL_STATUSES,
  coordsToSquare,
  formatClockMs,
  materialDiff,
  statusLabel,
  type Color,
  type PieceType,
  type PlayerSlot,
} from "../utils/chessRules";

interface ChessBoardGameProps {
  onSendMove: (uci: string) => void;
  onResign: () => void;
  onOfferDraw: () => void;
  onRespondDraw: (accept: boolean) => void;
  onRematch: () => void;
  onLeaveRoom: () => void;
}

const PROMO_OPTIONS: PieceType[] = ["q", "r", "b", "n"];

export function ChessBoardGame({
  onSendMove,
  onResign,
  onOfferDraw,
  onRespondDraw,
  onRematch,
  onLeaveRoom,
}: ChessBoardGameProps) {
  const dispatch = useDispatch();
  const { room, selectedSquare, pendingPromotion, wsStatus } = useSelector(
    (state: RootState) => state.gameSession
  );

  const [flipped, setFlipped] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [displayClocks, setDisplayClocks] = useState<{ whiteMs: number; blackMs: number }>({
    whiteMs: 0,
    blackMs: 0,
  });

  // Reset manual flip when switching rooms or color assignment
  useEffect(() => {
    setFlipped(room?.yourColor === "black");
  }, [room?.roomId, room?.yourColor]);

  // Smooth client-side clock interpolation synced to authoritative server timestamps
  useEffect(() => {
    if (!room) return;
    const syncedAt = performance.now();
    const baseWhite = room.clocks.whiteMs;
    const baseBlack = room.clocks.blackMs;
    setDisplayClocks({ whiteMs: baseWhite, blackMs: baseBlack });

    if (!room.clocks.running || room.status !== "active") {
      return;
    }

    const timer = window.setInterval(() => {
      const elapsed = performance.now() - syncedAt;
      setDisplayClocks({
        whiteMs: room.turn === "white" ? Math.max(0, baseWhite - elapsed) : baseWhite,
        blackMs: room.turn === "black" ? Math.max(0, baseBlack - elapsed) : baseBlack,
      });
    }, 100);

    return () => window.clearInterval(timer);
  }, [room?.clocks.whiteMs, room?.clocks.blackMs, room?.clocks.running, room?.turn, room?.status]);

  const legalTargetsMap = useMemo(() => {
    const map = new Map<string, { uci: string; promotion: boolean }>();
    if (!room || !selectedSquare) return map;
    const list = room.legalMoves[selectedSquare] ?? [];
    for (const target of list) {
      map.set(target.to, { uci: target.uci, promotion: target.promotion });
    }
    return map;
  }, [room, selectedSquare]);

  if (!room) return null;

  const isUnlimited = room.settings.initial_time_ms === 0;
  const isTerminal = TERMINAL_STATUSES.has(room.status);
  const isPlayer = room.yourColor === "white" || room.yourColor === "black";
  const isMyTurn = room.status === "active" && isPlayer && room.turn === room.yourColor;
  const opponentColor: Color | null = isPlayer
    ? room.yourColor === "white"
      ? "black"
      : "white"
    : null;

  const topColor: Color = flipped ? "white" : "black";
  const bottomColor: Color = flipped ? "black" : "white";

  const rows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const matDiff = materialDiff(room.captured.white, room.captured.black);

  const handleSquareClick = (row: number, col: number) => {
    if (!isMyTurn || pendingPromotion) return;
    const sq = coordsToSquare(row, col);
    const piece = room.board[row][col];

    if (selectedSquare === sq) {
      dispatch(selectSquare(null));
      return;
    }

    if (selectedSquare) {
      const target = legalTargetsMap.get(sq);
      if (target) {
        if (target.promotion) {
          dispatch(setPendingPromotion({ from: selectedSquare, to: sq }));
        } else {
          onSendMove(target.uci);
          dispatch(selectSquare(null));
        }
        return;
      }
    }

    if (piece && piece.color === room.yourColor && (room.legalMoves[sq]?.length ?? 0) > 0) {
      dispatch(selectSquare(sq));
    } else {
      dispatch(selectSquare(null));
    }
  };

  const handlePromotionChoice = (promo: PieceType) => {
    if (!pendingPromotion) return;
    onSendMove(`${pendingPromotion.from}${pendingPromotion.to}${promo}`);
    dispatch(setPendingPromotion(null));
    dispatch(selectSquare(null));
  };

  const copyInviteLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?join=${room.roomId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this invite link:", url);
    }
  };

  const renderPlayerBar = (color: Color) => {
    const slot: PlayerSlot | null = room.players[color];
    const clockMs = color === "white" ? displayClocks.whiteMs : displayClocks.blackMs;
    const isActiveTurn = room.status === "active" && room.turn === color;
    const isLow = !isUnlimited && isActiveTurn && clockMs < 20000;
    const captured = color === "white" ? room.captured.white : room.captured.black;
    const advantage = color === "white" ? (matDiff > 0 ? matDiff : 0) : matDiff < 0 ? -matDiff : 0;
    const delta =
      room.eloChanges && (color === "white" ? room.eloChanges.whiteDelta : room.eloChanges.blackDelta);

    return (
      <div className="flex items-center justify-between gap-3 bg-slate-900/80 border border-slate-700/70 rounded-xl px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-3 h-3 rounded-full shrink-0 ${
              slot?.connected ? "bg-emerald-400" : "bg-slate-600"
            }`}
            title={slot?.connected ? "Online" : slot ? "Disconnected" : "Waiting"}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-100 truncate">
                {slot ? slot.name : "Waiting for opponent..."}
              </span>
              {slot && (
                <span className="text-xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                  {slot.elo}
                </span>
              )}
              {typeof delta === "number" && (
                <span
                  className={`text-xs font-mono font-semibold ${
                    delta >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {delta >= 0 ? `+${delta}` : delta}
                </span>
              )}
            </div>
            <div className="flex items-center gap-0.5 h-5 mt-0.5">
              {captured.map((pt, idx) => (
                <div key={`${pt}-${idx}`} className="w-4 h-4">
                  <ChessPiece
                    type={pt}
                    color={color === "white" ? "black" : "white"}
                    className="w-full h-full"
                  />
                </div>
              ))}
              {advantage > 0 && (
                <span className="text-xs text-slate-400 ml-1 font-mono">+{advantage}</span>
              )}
            </div>
          </div>
        </div>

        <div
          className={`px-3.5 py-1.5 rounded-lg font-mono text-xl font-bold tracking-tight transition-colors ${
            isLow
              ? "bg-rose-600 text-white animate-pulse"
              : isActiveTurn
              ? "bg-emerald-500 text-slate-950"
              : "bg-slate-800 text-slate-300"
          }`}
        >
          {formatClockMs(clockMs, isUnlimited)}
        </div>
      </div>
    );
  };

  // Pair moves for classic 1. e4 e5 notation
  const movePairs: { num: number; white?: string; black?: string }[] = [];
  for (let i = 0; i < room.moves.length; i += 2) {
    movePairs.push({
      num: Math.floor(i / 2) + 1,
      white: room.moves[i]?.san,
      black: room.moves[i + 1]?.san,
    });
  }

  const incomingDrawOffer =
    room.status === "active" && isPlayer && room.drawOfferBy !== null && room.drawOfferBy !== room.yourColor;
  const iVotedRematch = isPlayer && room.rematchVotes.includes(room.yourColor as Color);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,620px)_320px] gap-6 items-start justify-center">
      {/* Left column: Players + Board */}
      <div className="flex flex-col gap-3 w-full max-w-[620px] mx-auto">
        {renderPlayerBar(topColor)}

        {/* Waiting banner */}
        {room.status === "waiting" && (
          <div className="bg-amber-500/15 border border-amber-400/40 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-amber-300 font-semibold text-sm">Waiting for an opponent to join</div>
              <div className="text-slate-300 text-xs mt-0.5">
                Room Code:{" "}
                <span className="font-mono font-bold text-white tracking-wider text-sm">
                  {room.roomId}
                </span>
              </div>
            </div>
            <button
              onClick={copyInviteLink}
              className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
            >
              {copied ? "Copied Link!" : "Copy Invite Link"}
            </button>
          </div>
        )}

        {/* Incoming draw offer */}
        {incomingDrawOffer && (
          <div className="bg-sky-500/15 border border-sky-400/40 rounded-xl p-3 flex items-center justify-between gap-3">
            <span className="text-sky-200 text-sm font-medium">Opponent offers a draw</span>
            <div className="flex gap-2">
              <button
                onClick={() => onRespondDraw(true)}
                className="px-3 py-1 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Accept
              </button>
              <button
                onClick={() => onRespondDraw(false)}
                className="px-3 py-1 rounded-md bg-slate-700 hover:bg-slate-600 text-slate-100 font-semibold text-xs cursor-pointer"
              >
                Decline
              </button>
            </div>
          </div>
        )}

        {/* Game over banner */}
        {isTerminal && (
          <div className="bg-slate-900 border border-emerald-500/40 rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-lg">
            <div>
              <div className="text-lg font-bold text-white">
                {room.winner === null
                  ? "Game Drawn"
                  : room.winner === room.yourColor
                  ? "You Won!"
                  : isPlayer
                  ? "You Lost"
                  : `${room.winner === "white" ? "White" : "Black"} Won`}
              </div>
              <div className="text-sm text-slate-300">{statusLabel(room.status)}</div>
            </div>
            <div className="flex gap-2">
              {isPlayer && room.players.white && room.players.black && (
                <button
                  onClick={onRematch}
                  disabled={iVotedRematch}
                  className={`px-4 py-2 rounded-lg font-semibold text-sm transition-colors cursor-pointer ${
                    iVotedRematch
                      ? "bg-slate-700 text-slate-300 cursor-default"
                      : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                  }`}
                >
                  {iVotedRematch
                    ? "Rematch Requested..."
                    : opponentColor && room.rematchVotes.includes(opponentColor)
                    ? "Accept Rematch"
                    : "Rematch"}
                </button>
              )}
              <button
                onClick={onLeaveRoom}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm cursor-pointer"
              >
                Lobby
              </button>
            </div>
          </div>
        )}

        {/* Chessboard */}
        <div className="relative w-full aspect-square rounded-xl overflow-hidden border-2 border-slate-700 shadow-2xl">
          <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
            {rows.map((r, rIdx) =>
              cols.map((c, cIdx) => {
                const sq = coordsToSquare(r, c);
                const piece = room.board[r][c];
                const isLight = (r + c) % 2 === 0;
                const isSelected = selectedSquare === sq;
                const isLastMove =
                  room.lastMove?.from === sq || room.lastMove?.to === sq;
                const isCheckedKing = room.inCheck && room.checkedKing === sq;
                const targetInfo = legalTargetsMap.get(sq);

                let bgClass = isLight ? "bg-[#e8edf1]" : "bg-[#5b7760]";
                if (isLastMove) {
                  bgClass = isLight ? "bg-[#d7e89b]" : "bg-[#8eb052]";
                }
                if (isSelected) {
                  bgClass = "bg-[#f6d96a]";
                }
                if (isCheckedKing) {
                  bgClass = "bg-rose-500";
                }

                const showRank = cIdx === 0;
                const showFile = rIdx === 7;
                const labelColor = isLight ? "text-[#5b7760]" : "text-[#e8edf1]";

                return (
                  <button
                    type="button"
                    key={sq}
                    onClick={() => handleSquareClick(r, c)}
                    className={`relative flex items-center justify-center w-full h-full ${bgClass} ${
                      isMyTurn ? "cursor-pointer" : "cursor-default"
                    } focus:outline-none`}
                  >
                    {showRank && (
                      <span
                        className={`absolute top-0.5 left-1 text-[10px] font-bold leading-none ${labelColor}`}
                      >
                        {8 - r}
                      </span>
                    )}
                    {showFile && (
                      <span
                        className={`absolute bottom-0.5 right-1 text-[10px] font-bold leading-none ${labelColor}`}
                      >
                        {String.fromCharCode(97 + c)}
                      </span>
                    )}

                    {piece && <ChessPiece type={piece.type} color={piece.color} />}

                    {targetInfo && !piece && (
                      <span className="absolute w-3.5 h-3.5 rounded-full bg-slate-900/30 pointer-events-none" />
                    )}
                    {targetInfo && piece && (
                      <span className="absolute inset-1 rounded-full border-[5px] border-slate-900/35 pointer-events-none" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Promotion Modal */}
          {pendingPromotion && isPlayer && (
            <div className="absolute inset-0 bg-slate-950/65 flex items-center justify-center z-20">
              <div className="bg-slate-900 border border-slate-600 rounded-2xl p-4 shadow-2xl">
                <div className="text-center text-sm font-semibold text-slate-200 mb-3">
                  Promote pawn to
                </div>
                <div className="flex gap-2">
                  {PROMO_OPTIONS.map((pt) => (
                    <button
                      key={pt}
                      onClick={() => handlePromotionChoice(pt)}
                      className="w-16 h-16 rounded-xl bg-slate-800 hover:bg-emerald-500/30 border border-slate-600 hover:border-emerald-400 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <ChessPiece type={pt} color={room.yourColor as Color} className="w-12 h-12" />
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => dispatch(setPendingPromotion(null))}
                  className="mt-3 w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {renderPlayerBar(bottomColor)}
      </div>

      {/* Right column: Controls, Info & Move History */}
      <div className="flex flex-col gap-3 w-full bg-slate-900/80 border border-slate-700/70 rounded-2xl p-4 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <div className="text-xs uppercase tracking-wider text-slate-400">Room</div>
            <div className="font-mono font-bold text-white tracking-widest text-lg">
              {room.roomId}
            </div>
          </div>
          <div className="text-right">
            <span
              className={`inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded-full ${
                wsStatus === "connected"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-amber-500/15 text-amber-300"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsStatus === "connected" ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
                }`}
              />
              {wsStatus === "connected" ? "Live" : "Reconnecting"}
            </span>
            <div className="text-xs text-slate-400 mt-1">
              {room.settings.rated ? "Rated" : "Casual"} ·{" "}
              {room.settings.initial_time_ms === 0
                ? "Unlimited"
                : `${Math.round(room.settings.initial_time_ms / 60000)}+${Math.round(
                    room.settings.increment_ms / 1000
                  )}`}
            </div>
          </div>
        </div>

        {/* Turn / Status pill */}
        <div className="flex items-center justify-between text-sm bg-slate-800/70 rounded-lg px-3 py-2">
          <span className="text-slate-300 font-medium">
            {room.status === "active"
              ? isMyTurn
                ? "Your turn"
                : `${room.turn === "white" ? "White" : "Black"}'s turn`
              : statusLabel(room.status)}
          </span>
          <span className="text-xs text-slate-400">
            {room.yourColor === "spectator"
              ? "Spectating"
              : `You: ${room.yourColor === "white" ? "White" : "Black"}`}
          </span>
        </div>

        {/* Move History */}
        <div className="h-72 overflow-y-auto bg-slate-950/60 border border-slate-800 rounded-xl p-2 font-mono text-sm">
          {movePairs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500 text-xs">
              No moves yet
            </div>
          ) : (
            <table className="w-full border-collapse">
              <tbody>
                {movePairs.map((pair) => (
                  <tr key={pair.num} className="hover:bg-slate-800/50">
                    <td className="w-9 text-slate-500 px-2 py-1">{pair.num}.</td>
                    <td className="px-2 py-1 text-slate-100">{pair.white ?? ""}</td>
                    <td className="px-2 py-1 text-slate-300">{pair.black ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Controls */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => setFlipped((f) => !f)}
            className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
          >
            Flip Board
          </button>
          <button
            onClick={copyInviteLink}
            className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
          >
            {copied ? "Copied!" : "Copy Link"}
          </button>
        </div>

        {room.status === "active" && isPlayer && (
          <div className="grid grid-cols-2 gap-2">
            {room.settings.allow_draw_offers && (
              <button
                onClick={onOfferDraw}
                disabled={room.drawOfferBy === room.yourColor}
                className="py-2 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {room.drawOfferBy === room.yourColor ? "Draw Sent" : "Offer Draw"}
              </button>
            )}
            <button
              onClick={() => {
                if (confirmResign) {
                  setConfirmResign(false);
                  onResign();
                } else {
                  setConfirmResign(true);
                  window.setTimeout(() => setConfirmResign(false), 3000);
                }
              }}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                confirmResign
                  ? "bg-rose-600 border-rose-400 text-white"
                  : "bg-rose-600/20 hover:bg-rose-600/35 border-rose-500/40 text-rose-200"
              }`}
            >
              {confirmResign ? "Confirm Resign" : "Resign"}
            </button>
          </div>
        )}

        <button
          onClick={onLeaveRoom}
          className="py-2 rounded-lg bg-slate-800/70 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer transition-colors"
        >
          Back to Lobby
        </button>

        {room.spectatorCount > 0 && (
          <div className="text-center text-xs text-slate-500">
            {room.spectatorCount} spectator{room.spectatorCount === 1 ? "" : "s"} watching
          </div>
        )}
      </div>
    </div>
  );
}
