#pragma once

#include "types.hpp"

#include <cstdint>
#include <string>
#include <utility>
#include <vector>

namespace chess {

class Position {
public:
    Piece board[8][8];
    Color turn = Color::White;
    uint8_t castling = kCastleWK | kCastleWQ | kCastleBK | kCastleBQ;
    int ep_r = -1;
    int ep_c = -1;
    int halfmove_clock = 0;
    int fullmove_number = 1;

    Position();

    bool parse_fen(const std::string& fen, std::string& err);
    std::string to_fen() const;
    std::string position_key() const;

    bool is_square_attacked(int r, int c, Color by_color) const;
    std::pair<int, int> find_king(Color c) const;
    bool in_check(Color c) const;

    std::vector<Move> generate_legal_moves() const;
    Position apply_move_unchecked(const Move& m, Piece* captured_out = nullptr) const;
    std::string move_to_san(const Move& m, const std::vector<Move>& all_legal,
                            const Position& after) const;
    bool is_insufficient_material() const;
    uint64_t perft(int depth) const;

private:
    void generate_pseudo_legal_moves(std::vector<Move>& out) const;
};

EloResult compute_elo(int white_elo, int black_elo, const std::string& winner);
bool validate_settings(const ChessSettings& s, std::string& err);

} // namespace chess
