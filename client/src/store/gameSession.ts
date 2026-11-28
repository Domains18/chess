import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";

interface Game {
    gameSessionId: string | null;
    userName: string | null;
    score: number;
}

// 1. PascalCase + removed `{}`
interface GameState {
    currentGame: Game | null;
    status: "idle" | "loading" | "succeeded" | "failed";
    error: string | null;
}

export const getCurrentGame = createAsyncThunk<Game, string, { rejectValue: string }>(
    "awesomeChessGame/getCurrentGame", 
    async (userName, { rejectWithValue }) => {
        try {
            const res = await fetch(`/api/games/${encodeURIComponent}`)
            if (!res.ok) {
                throw new Error(`failed to fetch game (${res.status})`)
            }
            return (await res.json()) as Game
        } catch (error) {
            return rejectWithValue(error instanceof Error ? error.message : "unknown error when fetching game")
        }
    }
)


const initialState: GameState = {
    currentGame: null,
    status: 'idle',
    error: null
}

const gameSessionSlice = createSlice({
    name: "awesomeChessGame",
    initialState,
    reducers: {
        clearGameState: (state) => {
            state.currentGame = null;
            state.status = "idle";
            state.error = null;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(getCurrentGame.pending, (state) => {
                state.status = "loading";
                state.error = null;
            })
            .addCase(getCurrentGame.fulfilled, (state, action: PayloadAction<Game>) => {
                state.status = "succeeded";
                state.currentGame = action.payload;
                state.error = null;
            })
            .addCase(getCurrentGame.rejected, (state, action) => {
                state.status = "failed";
                state.error = action.payload ?? action.error.message ?? "Unknown error";
            });
    },
});


export const { clearGameState } = gameSessionSlice.actions;
export default gameSessionSlice.reducer