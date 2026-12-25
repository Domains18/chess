export interface PlayerIdentity {
  playerId: string;
  name: string;
}

const STORAGE_KEY = "chess_player_identity";
const PIECE_NAMES = ["Pawn", "Knight", "Bishop", "Rook", "Queen", "King"];

function randomSuffix(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreatePlayerIdentity(): PlayerIdentity {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerIdentity>;
      if (parsed.playerId && parsed.name) {
        return { playerId: parsed.playerId, name: parsed.name };
      }
    }
  } catch {
    // Ignore storage read errors and generate a fresh identity
  }

  const piece = PIECE_NAMES[Math.floor(Math.random() * PIECE_NAMES.length)];
  const identity: PlayerIdentity = {
    playerId: generateId(),
    name: `${piece}${randomSuffix()}`,
  };
  savePlayerIdentity(identity);
  return identity;
}

export function savePlayerIdentity(identity: PlayerIdentity): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // Ignore storage write errors
  }
}

export function buildWsUrl(path: string): string {
  const customBase = (import.meta.env.VITE_WS_BASE as string | undefined)?.trim();
  if (customBase) {
    return `${customBase.replace(/\/$/, "")}${path}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${path}`;
}
