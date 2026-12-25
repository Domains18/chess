#include "chess.hpp"

#include <cmath>
#include <cstdlib>
#include <sstream>

namespace chess {

Position::Position() {
    std::string err;
    parse_fen(kStartingFen, err);
}

static std::vector<std::string> split_ws(const std::string& s) {
    std::vector<std::string> parts;
    std::istringstream iss(s);
    std::string tok;
    while (iss >> tok) parts.push_back(tok);
    return parts;
}

static bool parse_nonneg_int(const std::string& s, int& out) {
    if (s.empty()) return false;
    for (char c : s) {
        if (c < '0' || c > '9') return false;
    }
    try {
        long long v = std::stoll(s);
        if (v < 0 || v > 1000000) return false;
        out = static_cast<int>(v);
        return true;
    } catch (...) {
        return false;
    }
}

bool Position::parse_fen(const std::string& fen, std::string& err) {
    auto parts = split_ws(fen);
    if (parts.size() < 4 || parts.size() > 6) {
        err = "Invalid FEN: expected 4 to 6 fields";
        return false;
    }

    // Clear board
    for (int r = 0; r < 8; ++r) {
        for (int c = 0; c < 8; ++c) {
            board[r][c] = Piece{};
        }
    }

    // 1. Piece placement
    const std::string& placement = parts[0];
    int r = 0;
    int c = 0;
    int white_kings = 0;
    int black_kings = 0;
    for (char ch : placement) {
        if (ch == '/') {
            if (c != 8) {
                err = "Invalid FEN: rank does not have 8 squares";
                return false;
            }
            ++r;
            c = 0;
            if (r >= 8) {
                err = "Invalid FEN: too many ranks";
                return false;
            }
        } else if (ch >= '1' && ch <= '8') {
            c += (ch - '0');
            if (c > 8) {
                err = "Invalid FEN: rank overflow";
                return false;
            }
        } else {
            PieceType pt = char_to_piece_type(ch);
            if (pt == PieceType::None) {
                err = std::string("Invalid FEN: unknown piece char '") + ch + "'";
                return false;
            }
            if (c >= 8) {
                err = "Invalid FEN: rank overflow";
                return false;
            }
            Color col = (ch >= 'A' && ch <= 'Z') ? Color::White : Color::Black;
            board[r][c] = Piece{pt, col};
            if (pt == PieceType::King) {
                if (col == Color::White) ++white_kings;
                else ++black_kings;
            }
            ++c;
        }
    }
    if (r != 7 || c != 8) {
        err = "Invalid FEN: board must be 8x8";
        return false;
    }
    if (white_kings != 1 || black_kings != 1) {
        err = "Invalid FEN: must contain exactly one white king and one black king";
        return false;
    }

    // 2. Active color
    if (parts[1] == "w") turn = Color::White;
    else if (parts[1] == "b") turn = Color::Black;
    else {
        err = "Invalid FEN: active color must be 'w' or 'b'";
        return false;
    }

    // 3. Castling availability
    castling = 0;
    if (parts[2] != "-") {
        for (char ch : parts[2]) {
            if (ch == 'K') castling |= kCastleWK;
            else if (ch == 'Q') castling |= kCastleWQ;
            else if (ch == 'k') castling |= kCastleBK;
            else if (ch == 'q') castling |= kCastleBQ;
            else {
                err = "Invalid FEN: invalid castling flag";
                return false;
            }
        }
    }

    // 4. En passant target square
    ep_r = -1;
    ep_c = -1;
    if (parts[3] != "-") {
        if (!uci_to_square(parts[3], ep_r, ep_c)) {
            err = "Invalid FEN: invalid en passant square";
            return false;
        }
        if (ep_r != 2 && ep_r != 5) {
            err = "Invalid FEN: en passant square must be on rank 3 or 6";
            return false;
        }
    }

    // 5. Halfmove clock (optional)
    halfmove_clock = 0;
    if (parts.size() >= 5) {
        if (!parse_nonneg_int(parts[4], halfmove_clock)) {
            err = "Invalid FEN: invalid halfmove clock";
            return false;
        }
    }

    // 6. Fullmove number (optional)
    fullmove_number = 1;
    if (parts.size() >= 6) {
        if (!parse_nonneg_int(parts[5], fullmove_number) || fullmove_number < 1) {
            err = "Invalid FEN: invalid fullmove number";
            return false;
        }
    }

    return true;
}

std::string Position::position_key() const {
    std::string out;
    for (int r = 0; r < 8; ++r) {
        int empty_run = 0;
        for (int c = 0; c < 8; ++c) {
            const Piece& p = board[r][c];
            if (p.empty()) {
                ++empty_run;
            } else {
                if (empty_run > 0) {
                    out.push_back(static_cast<char>('0' + empty_run));
                    empty_run = 0;
                }
                char ch = piece_type_to_lower(p.type);
                if (p.color == Color::White) {
                    ch = static_cast<char>(ch - 'a' + 'A');
                }
                out.push_back(ch);
            }
        }
        if (empty_run > 0) {
            out.push_back(static_cast<char>('0' + empty_run));
        }
        if (r < 7) out.push_back('/');
    }

    out.push_back(' ');
    out.push_back(turn == Color::White ? 'w' : 'b');
    out.push_back(' ');

    if (castling == 0) {
        out.push_back('-');
    } else {
        if (castling & kCastleWK) out.push_back('K');
        if (castling & kCastleWQ) out.push_back('Q');
        if (castling & kCastleBK) out.push_back('k');
        if (castling & kCastleBQ) out.push_back('q');
    }

    out.push_back(' ');
    if (ep_r >= 0 && ep_c >= 0) {
        out += square_to_uci(ep_r, ep_c);
    } else {
        out.push_back('-');
    }
    return out;
}

std::string Position::to_fen() const {
    return position_key() + " " + std::to_string(halfmove_clock) + " " +
           std::to_string(fullmove_number);
}

static inline bool in_bounds(int r, int c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
}

bool Position::is_square_attacked(int r, int c, Color by_color) const {
    // Pawns: white pawns sit at r+1 and attack upward (toward r-1);
    // black pawns sit at r-1 and attack downward (toward r+1).
    int pawn_src_r = (by_color == Color::White) ? r + 1 : r - 1;
    if (in_bounds(pawn_src_r, c - 1)) {
        const Piece& p = board[pawn_src_r][c - 1];
        if (p.type == PieceType::Pawn && p.color == by_color) return true;
    }
    if (in_bounds(pawn_src_r, c + 1)) {
        const Piece& p = board[pawn_src_r][c + 1];
        if (p.type == PieceType::Pawn && p.color == by_color) return true;
    }

    // Knights
    static constexpr int kKnightDr[8] = {-2, -2, -1, -1, 1, 1, 2, 2};
    static constexpr int kKnightDc[8] = {-1, 1, -2, 2, -2, 2, -1, 1};
    for (int i = 0; i < 8; ++i) {
        int nr = r + kKnightDr[i];
        int nc = c + kKnightDc[i];
        if (in_bounds(nr, nc)) {
            const Piece& p = board[nr][nc];
            if (p.type == PieceType::Knight && p.color == by_color) return true;
        }
    }

    // Kings
    for (int dr = -1; dr <= 1; ++dr) {
        for (int dc = -1; dc <= 1; ++dc) {
            if (dr == 0 && dc == 0) continue;
            int nr = r + dr;
            int nc = c + dc;
            if (in_bounds(nr, nc)) {
                const Piece& p = board[nr][nc];
                if (p.type == PieceType::King && p.color == by_color) return true;
            }
        }
    }

    // Bishops / Queens (diagonals)
    static constexpr int kDiagDr[4] = {-1, -1, 1, 1};
    static constexpr int kDiagDc[4] = {-1, 1, -1, 1};
    for (int d = 0; d < 4; ++d) {
        int nr = r + kDiagDr[d];
        int nc = c + kDiagDc[d];
        while (in_bounds(nr, nc)) {
            const Piece& p = board[nr][nc];
            if (!p.empty()) {
                if (p.color == by_color &&
                    (p.type == PieceType::Bishop || p.type == PieceType::Queen)) {
                    return true;
                }
                break;
            }
            nr += kDiagDr[d];
            nc += kDiagDc[d];
        }
    }

    // Rooks / Queens (orthogonals)
    static constexpr int kOrthDr[4] = {-1, 1, 0, 0};
    static constexpr int kOrthDc[4] = {0, 0, -1, 1};
    for (int d = 0; d < 4; ++d) {
        int nr = r + kOrthDr[d];
        int nc = c + kOrthDc[d];
        while (in_bounds(nr, nc)) {
            const Piece& p = board[nr][nc];
            if (!p.empty()) {
                if (p.color == by_color &&
                    (p.type == PieceType::Rook || p.type == PieceType::Queen)) {
                    return true;
                }
                break;
            }
            nr += kOrthDr[d];
            nc += kOrthDc[d];
        }
    }

    return false;
}

std::pair<int, int> Position::find_king(Color c) const {
    for (int r = 0; r < 8; ++r) {
        for (int col = 0; col < 8; ++col) {
            if (board[r][col].type == PieceType::King && board[r][col].color == c) {
                return {r, col};
            }
        }
    }
    return {-1, -1};
}

bool Position::in_check(Color c) const {
    auto [kr, kc] = find_king(c);
    if (kr < 0) return false;
    return is_square_attacked(kr, kc, opposite(c));
}

static void add_pawn_move_with_promos(std::vector<Move>& out, int fr, int fc, int tr, int tc,
                                      int promo_row) {
    if (tr == promo_row) {
        out.push_back(Move{fr, fc, tr, tc, PieceType::Queen});
        out.push_back(Move{fr, fc, tr, tc, PieceType::Rook});
        out.push_back(Move{fr, fc, tr, tc, PieceType::Bishop});
        out.push_back(Move{fr, fc, tr, tc, PieceType::Knight});
    } else {
        out.push_back(Move{fr, fc, tr, tc, PieceType::None});
    }
}

void Position::generate_pseudo_legal_moves(std::vector<Move>& out) const {
    const Color me = turn;
    const Color them = opposite(me);

    for (int r = 0; r < 8; ++r) {
        for (int c = 0; c < 8; ++c) {
            const Piece& p = board[r][c];
            if (p.empty() || p.color != me) continue;

            switch (p.type) {
                case PieceType::Pawn: {
                    int dir = (me == Color::White) ? -1 : 1;
                    int start_row = (me == Color::White) ? 6 : 1;
                    int promo_row = (me == Color::White) ? 0 : 7;

                    int nr = r + dir;
                    if (in_bounds(nr, c) && board[nr][c].empty()) {
                        add_pawn_move_with_promos(out, r, c, nr, c, promo_row);
                        int nr2 = r + 2 * dir;
                        if (r == start_row && board[nr2][c].empty()) {
                            out.push_back(Move{r, c, nr2, c, PieceType::None});
                        }
                    }

                    for (int dc : {-1, 1}) {
                        int nc = c + dc;
                        if (!in_bounds(nr, nc)) continue;
                        if (!board[nr][nc].empty() && board[nr][nc].color == them) {
                            add_pawn_move_with_promos(out, r, c, nr, nc, promo_row);
                        } else if (nr == ep_r && nc == ep_c) {
                            out.push_back(Move{r, c, nr, nc, PieceType::None});
                        }
                    }
                    break;
                }
                case PieceType::Knight: {
                    static constexpr int kDr[8] = {-2, -2, -1, -1, 1, 1, 2, 2};
                    static constexpr int kDc[8] = {-1, 1, -2, 2, -2, 2, -1, 1};
                    for (int i = 0; i < 8; ++i) {
                        int nr = r + kDr[i];
                        int nc = c + kDc[i];
                        if (!in_bounds(nr, nc)) continue;
                        if (board[nr][nc].empty() || board[nr][nc].color == them) {
                            out.push_back(Move{r, c, nr, nc, PieceType::None});
                        }
                    }
                    break;
                }
                case PieceType::Bishop:
                case PieceType::Rook:
                case PieceType::Queen: {
                    static constexpr int kDirs[8][2] = {
                        {-1, -1}, {-1, 1}, {1, -1}, {1, 1},
                        {-1, 0},  {1, 0},  {0, -1}, {0, 1},
                    };
                    int begin = (p.type == PieceType::Rook) ? 4 : 0;
                    int end = (p.type == PieceType::Bishop) ? 4 : 8;
                    for (int d = begin; d < end; ++d) {
                        int nr = r + kDirs[d][0];
                        int nc = c + kDirs[d][1];
                        while (in_bounds(nr, nc)) {
                            if (board[nr][nc].empty()) {
                                out.push_back(Move{r, c, nr, nc, PieceType::None});
                            } else {
                                if (board[nr][nc].color == them) {
                                    out.push_back(Move{r, c, nr, nc, PieceType::None});
                                }
                                break;
                            }
                            nr += kDirs[d][0];
                            nc += kDirs[d][1];
                        }
                    }
                    break;
                }
                case PieceType::King: {
                    for (int dr = -1; dr <= 1; ++dr) {
                        for (int dc = -1; dc <= 1; ++dc) {
                            if (dr == 0 && dc == 0) continue;
                            int nr = r + dr;
                            int nc = c + dc;
                            if (!in_bounds(nr, nc)) continue;
                            if (board[nr][nc].empty() || board[nr][nc].color == them) {
                                out.push_back(Move{r, c, nr, nc, PieceType::None});
                            }
                        }
                    }

                    // Castling
                    if (me == Color::White && r == 7 && c == 4 && !is_square_attacked(7, 4, them)) {
                        if ((castling & kCastleWK) &&
                            board[7][5].empty() && board[7][6].empty() &&
                            board[7][7].type == PieceType::Rook && board[7][7].color == Color::White &&
                            !is_square_attacked(7, 5, them) && !is_square_attacked(7, 6, them)) {
                            out.push_back(Move{7, 4, 7, 6, PieceType::None});
                        }
                        if ((castling & kCastleWQ) &&
                            board[7][3].empty() && board[7][2].empty() && board[7][1].empty() &&
                            board[7][0].type == PieceType::Rook && board[7][0].color == Color::White &&
                            !is_square_attacked(7, 3, them) && !is_square_attacked(7, 2, them)) {
                            out.push_back(Move{7, 4, 7, 2, PieceType::None});
                        }
                    } else if (me == Color::Black && r == 0 && c == 4 && !is_square_attacked(0, 4, them)) {
                        if ((castling & kCastleBK) &&
                            board[0][5].empty() && board[0][6].empty() &&
                            board[0][7].type == PieceType::Rook && board[0][7].color == Color::Black &&
                            !is_square_attacked(0, 5, them) && !is_square_attacked(0, 6, them)) {
                            out.push_back(Move{0, 4, 0, 6, PieceType::None});
                        }
                        if ((castling & kCastleBQ) &&
                            board[0][3].empty() && board[0][2].empty() && board[0][1].empty() &&
                            board[0][0].type == PieceType::Rook && board[0][0].color == Color::Black &&
                            !is_square_attacked(0, 3, them) && !is_square_attacked(0, 2, them)) {
                            out.push_back(Move{0, 4, 0, 2, PieceType::None});
                        }
                    }
                    break;
                }
                case PieceType::None:
                    break;
            }
        }
    }
}

Position Position::apply_move_unchecked(const Move& m, Piece* captured_out) const {
    Position next = *this;
    const Piece mover = next.board[m.from_r][m.from_c];
    Piece captured = next.board[m.to_r][m.to_c];

    bool is_ep_capture = false;
    if (mover.type == PieceType::Pawn && m.to_r == ep_r && m.to_c == ep_c && captured.empty()) {
        int cap_r = (mover.color == Color::White) ? m.to_r + 1 : m.to_r - 1;
        captured = next.board[cap_r][m.to_c];
        next.board[cap_r][m.to_c] = Piece{};
        is_ep_capture = true;
    }

    if (captured_out) *captured_out = captured;

    // Move piece (with promotion if applicable)
    next.board[m.from_r][m.from_c] = Piece{};
    Piece placed = mover;
    if (m.promotion != PieceType::None) {
        placed.type = m.promotion;
    }
    next.board[m.to_r][m.to_c] = placed;

    // Castling rook movement
    if (mover.type == PieceType::King && std::abs(m.to_c - m.from_c) == 2) {
        if (m.to_c == 6) {
            next.board[m.from_r][5] = next.board[m.from_r][7];
            next.board[m.from_r][7] = Piece{};
        } else if (m.to_c == 2) {
            next.board[m.from_r][3] = next.board[m.from_r][0];
            next.board[m.from_r][0] = Piece{};
        }
    }

    // Update castling rights on king/rook move or rook capture on corner square
    if (mover.type == PieceType::King) {
        if (mover.color == Color::White) next.castling &= static_cast<uint8_t>(~(kCastleWK | kCastleWQ));
        else next.castling &= static_cast<uint8_t>(~(kCastleBK | kCastleBQ));
    }
    auto clear_corner = [&](int r, int c) {
        if (r == 7 && c == 7) next.castling &= static_cast<uint8_t>(~kCastleWK);
        else if (r == 7 && c == 0) next.castling &= static_cast<uint8_t>(~kCastleWQ);
        else if (r == 0 && c == 7) next.castling &= static_cast<uint8_t>(~kCastleBK);
        else if (r == 0 && c == 0) next.castling &= static_cast<uint8_t>(~kCastleBQ);
    };
    clear_corner(m.from_r, m.from_c);
    clear_corner(m.to_r, m.to_c);

    // Update en passant square
    next.ep_r = -1;
    next.ep_c = -1;
    if (mover.type == PieceType::Pawn && std::abs(m.to_r - m.from_r) == 2) {
        next.ep_r = (m.from_r + m.to_r) / 2;
        next.ep_c = m.from_c;
    }

    // Update clocks
    if (mover.type == PieceType::Pawn || !captured.empty() || is_ep_capture) {
        next.halfmove_clock = 0;
    } else {
        next.halfmove_clock += 1;
    }
    if (turn == Color::Black) {
        next.fullmove_number += 1;
    }
    next.turn = opposite(turn);

    return next;
}

std::vector<Move> Position::generate_legal_moves() const {
    std::vector<Move> pseudo;
    pseudo.reserve(64);
    generate_pseudo_legal_moves(pseudo);

    std::vector<Move> legal;
    legal.reserve(pseudo.size());
    const Color mover = turn;
    for (const Move& m : pseudo) {
        Position next = apply_move_unchecked(m);
        if (!next.in_check(mover)) {
            legal.push_back(m);
        }
    }
    return legal;
}

std::string Position::move_to_san(const Move& m, const std::vector<Move>& all_legal,
                                  const Position& after) const {
    const Piece& mover = board[m.from_r][m.from_c];
    bool is_capture = !board[m.to_r][m.to_c].empty() ||
                      (mover.type == PieceType::Pawn && m.to_r == ep_r && m.to_c == ep_c);

    std::string san;
    if (mover.type == PieceType::King && std::abs(m.to_c - m.from_c) == 2) {
        san = (m.to_c == 6) ? "O-O" : "O-O-O";
    } else if (mover.type == PieceType::Pawn) {
        if (is_capture) {
            san.push_back(static_cast<char>('a' + m.from_c));
            san.push_back('x');
        }
        san += square_to_uci(m.to_r, m.to_c);
        if (m.promotion != PieceType::None) {
            san.push_back('=');
            san.push_back(piece_type_to_san(m.promotion));
        }
    } else {
        san.push_back(piece_type_to_san(mover.type));
        bool ambiguous = false;
        bool same_file = false;
        bool same_rank = false;
        for (const Move& o : all_legal) {
            if (o.from_r == m.from_r && o.from_c == m.from_c) continue;
            if (o.to_r != m.to_r || o.to_c != m.to_c) continue;
            if (board[o.from_r][o.from_c].type == mover.type) {
                ambiguous = true;
                if (o.from_c == m.from_c) same_file = true;
                if (o.from_r == m.from_r) same_rank = true;
            }
        }
        if (ambiguous) {
            if (!same_file) {
                san.push_back(static_cast<char>('a' + m.from_c));
            } else if (!same_rank) {
                san.push_back(static_cast<char>('8' - m.from_r));
            } else {
                san += square_to_uci(m.from_r, m.from_c);
            }
        }
        if (is_capture) san.push_back('x');
        san += square_to_uci(m.to_r, m.to_c);
    }

    if (after.in_check(after.turn)) {
        auto opp_moves = after.generate_legal_moves();
        san.push_back(opp_moves.empty() ? '#' : '+');
    }

    return san;
}

bool Position::is_insufficient_material() const {
    int white_minor = 0;
    int black_minor = 0;
    int white_bishops = 0;
    int black_bishops = 0;
    int white_bishop_color = -1;
    int black_bishop_color = -1;

    for (int r = 0; r < 8; ++r) {
        for (int c = 0; c < 8; ++c) {
            const Piece& p = board[r][c];
            if (p.empty() || p.type == PieceType::King) continue;
            if (p.type == PieceType::Pawn || p.type == PieceType::Rook || p.type == PieceType::Queen) {
                return false;
            }
            if (p.color == Color::White) {
                ++white_minor;
                if (p.type == PieceType::Bishop) {
                    ++white_bishops;
                    white_bishop_color = (r + c) % 2;
                }
            } else {
                ++black_minor;
                if (p.type == PieceType::Bishop) {
                    ++black_bishops;
                    black_bishop_color = (r + c) % 2;
                }
            }
        }
    }

    // K vs K, K+B vs K, K+N vs K
    if (white_minor == 0 && black_minor == 0) return true;
    if (white_minor == 1 && black_minor == 0) return true;
    if (white_minor == 0 && black_minor == 1) return true;
    // K+B vs K+B with bishops on same square color
    if (white_minor == 1 && black_minor == 1 && white_bishops == 1 && black_bishops == 1 &&
        white_bishop_color == black_bishop_color) {
        return true;
    }
    return false;
}

uint64_t Position::perft(int depth) const {
    if (depth <= 0) return 1;
    auto moves = generate_legal_moves();
    if (depth == 1) return static_cast<uint64_t>(moves.size());
    uint64_t nodes = 0;
    for (const Move& m : moves) {
        nodes += apply_move_unchecked(m).perft(depth - 1);
    }
    return nodes;
}

EloResult compute_elo(int white_elo, int black_elo, const std::string& winner) {
    constexpr double kFactor = 32.0;
    double expected_white =
        1.0 / (1.0 + std::pow(10.0, static_cast<double>(black_elo - white_elo) / 400.0));
    double score_white = 0.5;
    if (winner == "white") score_white = 1.0;
    else if (winner == "black") score_white = 0.0;

    int white_delta = static_cast<int>(std::llround(kFactor * (score_white - expected_white)));
    int black_delta = -white_delta;
    return EloResult{white_elo + white_delta, black_elo + black_delta, white_delta, black_delta};
}

bool validate_settings(const ChessSettings& s, std::string& err) {
    if (s.initial_time_ms != 0 &&
        (s.initial_time_ms < kMinTimeMs || s.initial_time_ms > kMaxTimeMs)) {
        err = "initial_time_ms must be 0 (unlimited) or between 15000 and 10800000";
        return false;
    }
    if (s.increment_ms < 0 || s.increment_ms > kMaxIncrementMs) {
        err = "increment_ms must be between 0 and 60000";
        return false;
    }
    if (s.initial_time_ms == 0 && s.increment_ms != 0) {
        err = "increment_ms must be 0 for unlimited games";
        return false;
    }
    Position pos;
    if (!pos.parse_fen(s.starting_fen, err)) {
        return false;
    }
    return true;
}

} // namespace chess
