import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Color = 'white' | 'black';

export interface Piece {
  type: PieceType;
  color: Color;
}

export interface Game {
    gameSessionId: string | null;
    userName: string | null;
    score: number;
}

interface GameState {
    currentGame: Game | null;
    board: (Piece | null)[][];
    turn: 'white' | 'black';
    selectedSquare: [number, number] | null;
    history: string[];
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

const initialBoard: (Piece | null)[][] = [
    [
      { type: 'r', color: 'black' }, { type: 'n', color: 'black' }, { type: 'b', color: 'black' }, { type: 'q', color: 'black' },
      { type: 'k', color: 'black' }, { type: 'b', color: 'black' }, { type: 'n', color: 'black' }, { type: 'r', color: 'black' },
    ],
    Array(8).fill(null),
    Array(8).fill(null),
    Array(8).fill(null),
    Array(8).fill(null),
    Array(8).fill(null),
    Array(8).fill(null),
    [
      { type: 'r', color: 'white' }, { type: 'n', color: 'white' }, { type: 'b', color: 'white' }, { type: 'q', color: 'white' },
      { type: 'k', color: 'white' }, { type: 'b', color: 'white' }, { type: 'n', color: 'white' }, { type: 'r', color: 'white' },
    ],
  ];

const initialState: GameState = {
    currentGame: null,
    board: initialBoard,
    turn: 'white',
    selectedSquare: null,
    history: [],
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
            state.history = [];
        },
        setBoard: (state, action: PayloadAction<(Piece | null)[][]>) => {
            state.board = action.payload;
        },
        selectSquare: (state, action: PayloadAction<[number, number] | null>) => {
            state.selectedSquare = action.payload;
        },
        setTurn: (state, action: PayloadAction<'white' | 'black'>) => {
            state.turn = action.payload;
        },
        addHistory: (state, action: PayloadAction<string>) => {
            state.history.push(action.payload);
        }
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

export const { clearGameState, setBoard, selectSquare, setTurn, addHistory } = gameSessionSlice.actions;
export default gameSessionSlice.reducer;
