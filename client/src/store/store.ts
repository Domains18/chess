import { configureStore } from '@reduxjs/toolkit'
import { createGameSessionSlice } from './gameSession'

export const store = configureStore({
    reducer: {
        gameSession: createGameSessionSlice
    }
})