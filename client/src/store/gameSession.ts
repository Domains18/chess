import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type {
  ChessSettings,
  GameHistoryItem,
  PlayerProfile,
  Preset,
  RoomState,
} from "../utils/chessRules";

export interface OnlineStats {
  onlinePlayers: number;
  activeGames: number;
  queuedPlayers: number;
}

export interface PendingPromotion {
  from: string;
  to: string;
}

interface GameState {
  player: PlayerProfile | null;
  presets: Preset[];
  selectedPreset: string;
  customSettings: Partial<ChessSettings>;
  onlineStats: OnlineStats;
  queueStatus: "idle" | "searching";
  room: RoomState | null;
  wsStatus: "disconnected" | "connecting" | "connected";
  selectedSquare: string | null;
  pendingPromotion: PendingPromotion | null;
  historyGames: GameHistoryItem[];
  error: string | null;
}

const initialState: GameState = {
  player: null,
  presets: [],
  selectedPreset: "blitz_5_0",
  customSettings: {
    draw_by_insufficient_material: true,
    draw_by_fifty_move_rule: true,
    draw_by_threefold_repetition: true,
    allow_draw_offers: true,
    rated: true,
    starting_fen: "",
  },
  onlineStats: { onlinePlayers: 0, activeGames: 0, queuedPlayers: 0 },
  queueStatus: "idle",
  room: null,
  wsStatus: "disconnected",
  selectedSquare: null,
  pendingPromotion: null,
  historyGames: [],
  error: null,
};

export const initPlayerSession = createAsyncThunk<
  PlayerProfile,
  { playerId: string; name?: string },
  { rejectValue: string }
>("gameSession/initPlayerSession", async (payload, { rejectWithValue }) => {
  try {
    const res = await fetch("/api/players/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Session error (${res.status})`);
    return (await res.json()) as PlayerProfile;
  } catch (err) {
    return rejectWithValue(err instanceof Error ? err.message : "Failed to initialize session");
  }
});

export const fetchPresets = createAsyncThunk<Preset[], void, { rejectValue: string }>(
  "gameSession/fetchPresets",
  async (_, { rejectWithValue }) => {
    try {
      const res = await fetch("/api/settings/presets");
      if (!res.ok) throw new Error(`Presets error (${res.status})`);
      const data = (await res.json()) as { presets: Preset[] };
      return data.presets;
    } catch (err) {
      return rejectWithValue(err instanceof Error ? err.message : "Failed to load presets");
    }
  }
);

export const fetchStats = createAsyncThunk<OnlineStats, void>(
  "gameSession/fetchStats",
  async () => {
    const res = await fetch("/api/stats");
    if (!res.ok) return { onlinePlayers: 0, activeGames: 0, queuedPlayers: 0 };
    return (await res.json()) as OnlineStats;
  }
);

export const fetchPlayerGames = createAsyncThunk<GameHistoryItem[], string>(
  "gameSession/fetchPlayerGames",
  async (playerId) => {
    const res = await fetch(`/api/players/${encodeURIComponent(playerId)}/games`);
    if (!res.ok) return [];
    const data = (await res.json()) as { games: GameHistoryItem[] };
    return data.games;
  }
);

export const createPrivateRoom = createAsyncThunk<
  { roomId: string; state: RoomState },
  { playerId: string; name: string; settings: Partial<ChessSettings>; preferredColor: string },
  { rejectValue: string }
>("gameSession/createPrivateRoom", async (payload, { rejectWithValue }) => {
  try {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const detail = (await res.json().catch(() => ({}))) as { detail?: string };
      throw new Error(detail.detail ?? `Failed to create room (${res.status})`);
    }
    return (await res.json()) as { roomId: string; state: RoomState };
  } catch (err) {
    return rejectWithValue(err instanceof Error ? err.message : "Failed to create room");
  }
});

const gameSessionSlice = createSlice({
  name: "gameSession",
  initialState,
  reducers: {
    setSelectedPreset: (state, action: PayloadAction<string>) => {
      state.selectedPreset = action.payload;
    },
    updateCustomSettings: (state, action: PayloadAction<Partial<ChessSettings>>) => {
      state.customSettings = { ...state.customSettings, ...action.payload };
    },
    setQueueStatus: (state, action: PayloadAction<"idle" | "searching">) => {
      state.queueStatus = action.payload;
    },
    setWsStatus: (state, action: PayloadAction<"disconnected" | "connecting" | "connected">) => {
      state.wsStatus = action.payload;
    },
    setRoomState: (state, action: PayloadAction<RoomState | null>) => {
      state.room = action.payload;
      if (action.payload) {
        state.selectedSquare = null;
        state.pendingPromotion = null;
        // Keep local player rating synced with latest room data
        if (state.player) {
          const selfSlot =
            action.payload.players.white?.id === state.player.id
              ? action.payload.players.white
              : action.payload.players.black?.id === state.player.id
              ? action.payload.players.black
              : null;
          if (selfSlot) {
            state.player.elo = selfSlot.elo;
            state.player.name = selfSlot.name;
          }
        }
      }
    },
    leaveRoomState: (state) => {
      state.room = null;
      state.wsStatus = "disconnected";
      state.selectedSquare = null;
      state.pendingPromotion = null;
    },
    selectSquare: (state, action: PayloadAction<string | null>) => {
      state.selectedSquare = action.payload;
    },
    setPendingPromotion: (state, action: PayloadAction<PendingPromotion | null>) => {
      state.pendingPromotion = action.payload;
    },
    setError: (state, action: PayloadAction<string | null>) => {
      state.error = action.payload;
    },
    setOnlineStats: (state, action: PayloadAction<OnlineStats>) => {
      state.onlineStats = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(initPlayerSession.fulfilled, (state, action) => {
        state.player = action.payload;
      })
      .addCase(initPlayerSession.rejected, (state, action) => {
        state.error = action.payload ?? "Failed to start session";
      })
      .addCase(fetchPresets.fulfilled, (state, action) => {
        state.presets = action.payload;
      })
      .addCase(fetchPresets.rejected, (state, action) => {
        state.error = action.payload ?? "Failed to load presets";
      })
      .addCase(fetchStats.fulfilled, (state, action) => {
        state.onlineStats = action.payload;
      })
      .addCase(fetchPlayerGames.fulfilled, (state, action) => {
        state.historyGames = action.payload;
      })
      .addCase(createPrivateRoom.fulfilled, (state, action) => {
        state.room = action.payload.state;
        state.error = null;
      })
      .addCase(createPrivateRoom.rejected, (state, action) => {
        state.error = action.payload ?? "Failed to create room";
      });
  },
});

export const {
  setSelectedPreset,
  updateCustomSettings,
  setQueueStatus,
  setWsStatus,
  setRoomState,
  leaveRoomState,
  selectSquare,
  setPendingPromotion,
  setError,
  setOnlineStats,
} = gameSessionSlice.actions;

export default gameSessionSlice.reducer;
