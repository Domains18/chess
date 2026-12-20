/**
 * Simple Move Validation for Chess
 */
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Color = 'white' | 'black';

export interface Piece {
  type: PieceType;
  color: Color;
}

export type Board = (Piece | null)[][];

/**
 * Validates if a move is legal for a specific piece.
 * @param board The current state of the board
 * @param from [row, col] starting position
 * @param to [row, col] ending position
 * @param piece The piece being moved
 * @param turn The current turn
 * @returns boolean whether the move is valid
 */
export function isValidMove(
  board: Board,
  from: [number, number],
  to: [number, number],
  piece: Piece,
  turn: Color
): boolean {
  const [fromRow, fromCol] = from;
  const [toRow, toCol] = to;

  // Basic check: is the move to an occupied square by a friendly piece?
  const targetPiece = board[toRow][toCol];
  if (targetPiece && targetPiece.color === piece.color) {
    return false;
  }

  switch (piece.type) {
    case 'p':
      return isValidPawnMove(board, from, to, piece.color);
    case 'n':
      return isValidKnightMove(board, from, to);
    case 'b':
      return isValidBishopMove(board, from, to);
    case 'r':
      return isValidRookMove(board, from, to);
    case 'q':
      return isValidQueenMove(board, from, to);
    case 'k':
      return isValidKingMove(board, from, to);
    default:
      return false;
  }
}

/**
 * Pawn movement:
 * - One square forward
 * - Two squares forward from starting position
 * - Capture diagonally
 */
function isValidPawnMove(board: Board, from: [number, number], to: [number, number], color: Color): boolean {
  const [fromRow, fromCol] = from;
  const [toRow, toCol] = to;
  const direction = color === 'white' ? -1 : 1;

  // Forward move
  if (fromCol === toCol && board[toRow][toCol] === null) {
    if (toRow === fromRow + direction) {
      return true;
    }
    if (fromRow === 6 || fromRow === 1) { // Starting positions
      if (toRow === fromRow + 2 * direction && board[toRow][toCol] === null && board[fromRow + direction][toCol] === null) {
        return true;
      }
    }
  }

  // Capture
  if (Math.abs(fromCol - toCol) === 1 && toRow === fromRow + direction) {
    return board[toRow][toCol] !== null;
  }

  return false;
}

/**
 * Knight movement:
 * - L-shape (2,1) or (1,2)
 */
function isValidKnightMove(board: Board, from: [number, number], to: [number, number]): boolean {
  const [fromRow, fromCol] = from;
  const [toRow, toCol] = to;
  const rowDiff = Math.abs(fromRow - toRow);
  const colDiff = Math.abs(fromCol - toCol);

  return (rowDiff === 2 && colDiff === 1) || (rowDiff === 1 && colDiff === 2);
}

/**
 * Bishop movement:
 * - Diagonals
 */
function isValidBishopMove(board: Board, from: [number, number], to: [number, number]): boolean {
  const [fromRow, fromCol] = from;
  const [toRow, toCol] = to;
  
  if (Math.abs(fromRow - toRow) !== Math.abs(fromCol - toCol)) {
    return false;
  }

  // Check if path is clear
  const rowStep = toRow === fromRow ? 0 : (toRow > fromRow ? 1 : -1);
  const colStep = toCol === fromCol ? 0 : (toCol > fromCol ? 1 : -1);
  
  let currRow = fromRow + rowStep;
  let currCol = fromCol + colStep;
  
  while (currRow !== toRow || currCol !== toCol) {
    if (board[currRow][currCol] !== null) return false;
    currRow += rowStep;
    currCol += colStep;
  }

  return true;
}

/**
 * Rook movement:
 * - Horizontals and verticals
 */
function isValidRookMove(board: Board, from: [number, number], to: [number, number]): boolean {
  const [fromRow, fromCol] = from;
  const [toRow, toCol] = to;

  if (fromRow !== toRow && fromCol !== toCol) {
    return false;
  }

  // Check if path is clear
  let currRow, currCol;
  if (fromRow === toRow) {
    currRow = fromRow;
    currCol = fromCol + (toCol > fromCol ? 1 : -1);
    while (currCol !== toCol) {
      if (board[currRow][currCol] !== null) return false;
      currCol += (toCol > fromCol ? 1 : -1);
    }
  } else {
    currRow = fromRow + (toRow > fromRow ? 1 : -1);
    currCol = fromCol;
    while (currRow !== toRow) {
      if (board[currRow][currCol] !== null) return false;
      currRow += (toRow > fromRow ? 1 : -1);
    }
  }

  return true;
}

/**
 * Queen movement:
 * - Bishop or Rook
 */
function isValidQueenMove(board: Board, from: [number, number], to: [number, number]): boolean {
  return isValidBishopMove(board, from, to) || isValidRookMove(board, from, to);
}

/**
 * King movement:
 * - One square in any direction
 */
function isValidKingMove(board: Board, from: [number, number], to: [number, number]): boolean {
  const [fromRow, fromCol] = from;
  const [toRow, toCol] = to;
  const rowDiff = Math.abs(fromRow - toRow);
  const colDiff = Math.abs(fromCol - toCol);
  
  return rowDiff <= 1 && colDiff <= 1 && (rowDiff + colDiff > 0);
}
