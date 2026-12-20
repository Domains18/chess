import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store/store';
import { setBoard, selectSquare, setTurn, addHistory } from '../store/gameSession';
import { isValidMove } from '../utils/chessRules';

/**
 * A simple ChessBoard component that renders an 8x8 grid.
 * It uses Tailwind CSS for styling.
 */
export const ChessBoardGame = () => {
  const dispatch = useDispatch();
  const { board, turn, selectedSquare, history } = useSelector((state: RootState) => state.gameSession);

  const handleSquareClick = (row: number, col: number) => {
    if (selectedSquare === null) {
      // If no square is selected, check if there's a piece of the current player's color
      const piece = board[row][col];
      if (piece && piece.color === turn) {
        dispatch(selectSquare([row, col]));
      }
    } else {
      const [selectedRow, selectedCol] = selectedSquare;
      
      // If the user clicked the same square, deselect it
      if (selectedRow === row && selectedCol === col) {
        dispatch(selectSquare(null));
        return;
      }

      // If the user clicked another of their own pieces, switch selection
      const pieceAtSelected = board[selectedRow][selectedCol];
      if (pieceAtSelected && pieceAtSelected.color === turn) {
        dispatch(selectSquare([row, col]));
        return;
      }

      // Otherwise, attempt a move
      const pieceToMove = board[selectedRow][selectedCol];
      const targetSquare = board[row][col];

      if (pieceToMove && isValidMove(board, [selectedRow, selectedCol], [row, col], pieceToMove, turn)) {
        // Execute move
        const newBoard = board.map(r => [...r]);
        newBoard[row][col] = pieceToMove;
        newBoard[selectedRow][selectedCol] = null;
        
        const moveDescription = `${pieceToMove.type.toUpperCase()} ${String.fromCharCode(97 + selectedCol)}${8 - selectedRow} to ${String.fromCharCode(97 + col)}${8 - row}`;
        
        dispatch(setBoard(newBoard));
        dispatch(setTurn(turn === 'white' ? 'black' : 'white'));
        dispatch(selectSquare(null));
        dispatch(addHistory(moveDescription));
      } else {
        // If it was a valid-looking click but not a valid move, just select the target if it's their piece
        const pieceAtTarget = board[row][col];
        if (pieceAtTarget && pieceAtTarget.color === turn) {
          dispatch(selectSquare([row, col]));
        }
      }
    }
  };

  const getPieceEmoji = (type: string, color: string) => {
    const pieces: Record<string, string> = {
      p: '♟',
      n: '♞',
      b: '♝',
      r: '♜',
      q: '♛',
      k: '♚'
    };
    return pieces[type.toLowerCase()];
  };

  return (
    <div className="flex justify-center items-center p-4">
      <div className="flex flex-col md:flex-row gap-8 items-start">
        <div className="border-2 border-gray-800 w-full max-w-[600px] aspect-square bg-gray-200">
          <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
            {board.map((row, rowIdx) =>
              row.map((piece, colIdx) => {
                const isLight = (rowIdx + colIdx) % 2 === 0;
                const isSelected = selectedSquare?.[0] === rowIdx && selectedSquare?.[1] === colIdx;
                
                return (
                  <div
                    key={`${rowIdx}-${colIdx}`}
                    onClick={() => handleSquareClick(rowIdx, colIdx)}
                    className={`w-full h-full flex items-center justify-center cursor-pointer ${
                      isLight ? 'bg-slate-200' : 'bg-slate-800'
                    } ${isSelected ? 'bg-blue-500' : ''}`}
                  >
                    {piece && (
                      <div className={`text-5xl select-none ${piece.color === 'white' ? 'text-white' : 'text-black'}`}>
                        {getPieceEmoji(piece.type, piece.color)}
                      </div>
                    )}
                    {isSelected && (
                      <div className="absolute inset-0 border-4 border-blue-400 opacity-50" />
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="w-64 bg-white p-4 rounded-xl shadow-lg h-[600px] overflow-y-auto">
          <h3 className="font-bold border-b pb-2 mb-4">History</h3>
          <div className="space-y-2">
            {history.map((move, index) => (
              <div key={index} className="text-sm text-gray-600">
                {index + 1}. {move}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
