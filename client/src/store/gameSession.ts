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

// 2. Added `sliceName` so multiple instances don't collide
interface CreateGameSliceArgs<FetchArgs = void> {
    sliceName: string;
    fetchGameFn: (arg: FetchArgs) => Promise<Game>;
}

export const createGameSessionSlice = <FetchArg = void>({ sliceName, fetchGameFn }: CreateGameSliceArgs<FetchArg>) => {
    const getCurrentGame = createAsyncThunk<Game, FetchArg, { rejectValue: string }>(
        `${sliceName}/getCurrentGame`, // 3. Dynamic action prefix
        async (arg, { rejectWithValue }) => {
            try {
                return await fetchGameFn(arg);
            } catch (error) {
                return rejectWithValue(error instanceof Error ? error.message : "failed to fetch game");
            }
        },
    );

    const initialState: GameState = {
        currentGame: null,
        status: "idle",
        error: null,
    };

    const slice = createSlice({
        name: sliceName, // 4. Dynamic slice name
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
                    state.currentGame = action.payload; // 5. Save the fetched game
                    state.error = null;
                })
                .addCase(getCurrentGame.rejected, (state, action) => {
                    state.status = "failed";
                    state.error = action.payload ?? action.error.message ?? "unknown error";
                });
        },
    });

    return { ...slice, thunks: { getCurrentGame } };
};
