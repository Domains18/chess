import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";

interface Game {
    gameSessionId: string | null;
    userName: string | null;
    score: number;
}

interface gamestate {
    currentGame: Game | null;
    status: "idle" | "loading" | "succeeded" | "failed";
    error: string | null | {};
}

interface CreateGameSliceArgs<FetchArgs = void> {
    fetchGameFn: (arg: FetchArgs) => Promise<Game>;
}

export const createGameSessionSlice = <FetchArg = void>({ fetchGameFn }: CreateGameSliceArgs<FetchArg>) => {
    const getCurrentGame = createAsyncThunk<Game, FetchArg, { rejectValue: string }>(
        `/getCurrentGame`,
        async (arg, { rejectWithValue }) => {
            try {
                return await fetchGameFn(arg);
            } catch (error) {
                return rejectWithValue(error instanceof Error ? error.message : "failed to fetch game");
            }
        },
    );

    const initialState: gamestate = {
        currentGame: null,
        status: "idle",
        error: null,
    };

    const slice = createSlice({
        initialState,
        name: "awesomeChessGame",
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
