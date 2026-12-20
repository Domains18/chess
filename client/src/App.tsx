import { ChessBoardGame } from "./components/boardgame";
import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "./store/store";
import { getCurrentGame } from "./store/gameSession";

function App() {
    const dispatch = useDispatch();
    const { currentGame, turn, status } = useSelector((state: RootState) => state.awesomeChessGame);

    useEffect(() => {
        // Initial fetch for game state
        dispatch(getCurrentGame('johndoe'));
    }, [dispatch]);

    return (
        <div className="bg-gray-100 min-h-screen p-8">
            <div className="max-w-4xl mx-auto">
                <div className="flex justify-between items-center mb-8">
                    <h1 className="text-3xl font-bold">Awesome Chess Game</h1>
                    <div className="flex items-center space-x-4">
                        <span className="font-medium">User: John Doe</span>
                        <span className="font-medium">Score: 1200</span>
                    </div>
                </div>

                <div className="flex justify-center">
                    <div className="bg-white p-4 rounded-xl shadow-lg">
                        <div className="mb-4 text-center font-bold text-lg">
                            {status === 'loading' ? 'Loading...' : `Turn: ${turn.toUpperCase()}`}
                        </div>
                        <ChessBoardGame />
                    </div>
                </div>

                <div className="mt-8 flex justify-center">
                    <button className="px-4 py-2 bg-gray-800 text-white rounded-md hover:bg-gray-700 transition-colors">
                        History
                    </button>
                </div>
            </div>
        </div>
    );
}

export default App;

