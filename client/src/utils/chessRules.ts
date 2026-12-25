export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
export type Color = "white" | "black";
export type PlayerRole = Color | "spectator";

export interface Piece {
  type: PieceType;
  color: Color;
}

export type Board = (Piece | null)[][];

export interface LegalMoveTarget {
  to: string;
  uci: string;
  promotion: boolean;
}

export interface ChessSettings {
  preset: string;
  initial_time_ms: number;
  increment_ms: number;
  starting_fen: string;
  draw_by_insufficient_material: boolean;
  draw_by_fifty_move_rule: boolean;
  draw_by_threefold_repetition: boolean;
  allow_draw_offers: boolean;
  rated: boolean;
}

export interface Preset {
  id: string;
  label: string;
  category: string;
  initial_time_ms: number;
  increment_ms: number;
}

export interface MoveEntry {
  uci: string;
  san: string;
  by: Color;
}

export interface LastMove {
  from: string;
  to: string;
  uci: string;
  san: string;
}

export interface PlayerSlot {
  id: string;
  name: string;
  elo: number;
  connected: boolean;
}

export interface EloChanges {
  whiteDelta: number;
  blackDelta: number;
  whiteElo: number;
  blackElo: number;
}

export interface RoomState {
  roomId: string;
  status: string;
  winner: Color | null;
  yourColor: PlayerRole;
  board: Board;
  fen: string;
  turn: Color;
  legalMoves: Record<string, LegalMoveTarget[]>;
  inCheck: boolean;
  checkedKing: string | null;
  lastMove: LastMove | null;
  moves: MoveEntry[];
  captured: {
    white: PieceType[];
    black: PieceType[];
  };
  settings: ChessSettings;
  clocks: {
    whiteMs: number;
    blackMs: number;
    running: boolean;
  };
  players: {
    white: PlayerSlot | null;
    black: PlayerSlot | null;
  };
  spectatorCount: number;
  drawOfferBy: Color | null;
  rematchVotes: Color[];
  eloChanges: EloChanges | null;
}

export interface PlayerProfile {
  id: string;
  name: string;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface GameHistoryItem {
  roomId: string;
  preset: string;
  myColor: Color;
  opponentName: string;
  status: string;
  winner: Color | null;
  result: string;
  movesCount: number;
  updatedAt: string | null;
}

export const TERMINAL_STATUSES = new Set([
  "checkmate",
  "stalemate",
  "draw_insufficient_material",
  "draw_fifty_move",
  "draw_threefold",
  "draw_agreement",
  "resigned",
  "timeout",
]);

export function coordsToSquare(row: number, col: number): string {
  return `${String.fromCharCode(97 + col)}${8 - row}`;
}

export function squareToCoords(sq: string): [number, number] | null {
  if (sq.length !== 2) return null;
  const col = sq.charCodeAt(0) - 97;
  const row = 8 - Number(sq[1]);
  if (row < 0 || row > 7 || col < 0 || col > 7 || Number.isNaN(row)) return null;
  return [row, col];
}

export function formatClockMs(ms: number, unlimited: boolean): string {
  if (unlimited) return "∞";
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (clamped < 20000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export function materialScore(pieces: PieceType[]): number {
  return pieces.reduce((sum, p) => sum + PIECE_VALUES[p], 0);
}

export function materialDiff(whiteCaptured: PieceType[], blackCaptured: PieceType[]): number {
  return materialScore(whiteCaptured) - materialScore(blackCaptured);
}

export function statusLabel(status: string): string {
  switch (status) {
    case "checkmate":
      return "Checkmate";
    case "stalemate":
      return "Stalemate";
    case "draw_insufficient_material":
      return "Draw — Insufficient Material";
    case "draw_fifty_move":
      return "Draw — 50-Move Rule";
    case "draw_threefold":
      return "Draw — Threefold Repetition";
    case "draw_agreement":
      return "Draw by Agreement";
    case "resigned":
      return "Resignation";
    case "timeout":
      return "Time Out";
    case "waiting":
      return "Waiting for opponent";
    case "active":
      return "In progress";
    default:
      return status;
  }
}
