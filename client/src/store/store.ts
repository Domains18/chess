import { configureStore } from '@reduxjs/toolkit'
import { createGameSessionSlice } from './gameSession'

export const gameSessionSlice = createGameSessionSlice({
    sliceName: 'awesomeChessGame',
    fetchGameFn: async () => {
        const response = await fetch('/api/game/current');
        if (!response.ok) throw new Error("failed to fetch game")
        return response.json();
    }
})

export const store = configureStore({
    reducer: {
        gameSession: gameSessionSlice.reducer,
    }
})


export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;