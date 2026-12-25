#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace chess {

inline constexpr const char* kStartingFen =
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

enum class Color : uint8_t { White = 0, Black = 1 };

inline Color opposite(Color c) {
    return c == Color::White ? Color::Black : Color::White;
}

inline const char* color_to_string(Color c) {
    return c == Color::White ? "white" : "black";
}

enum class PieceType : uint8_t {
    None = 0,
    Pawn = 1,
    Knight = 2,
    Bishop = 3,
    Rook = 4,
    Queen = 5,
    King = 6
};

inline char piece_type_to_lower(PieceType t) {
    switch (t) {
        case PieceType::Pawn: return 'p';
        case PieceType::Knight: return 'n';
        case PieceType::Bishop: return 'b';
        case PieceType::Rook: return 'r';
        case PieceType::Queen: return 'q';
        case PieceType::King: return 'k';
        default: return ' ';
    }
}

inline char piece_type_to_san(PieceType t) {
    switch (t) {
        case PieceType::Knight: return 'N';
        case PieceType::Bishop: return 'B';
        case PieceType::Rook: return 'R';
        case PieceType::Queen: return 'Q';
        case PieceType::King: return 'K';
        default: return '\0';
    }
}

inline PieceType char_to_piece_type(char c) {
    switch (c) {
        case 'p': case 'P': return PieceType::Pawn;
        case 'n': case 'N': return PieceType::Knight;
        case 'b': case 'B': return PieceType::Bishop;
        case 'r': case 'R': return PieceType::Rook;
        case 'q': case 'Q': return PieceType::Queen;
        case 'k': case 'K': return PieceType::King;
        default: return PieceType::None;
    }
}

struct Piece {
    PieceType type = PieceType::None;
    Color color = Color::White;

    bool empty() const { return type == PieceType::None; }
};

inline std::string square_to_uci(int r, int c) {
    std::string s;
    s.push_back(static_cast<char>('a' + c));
    s.push_back(static_cast<char>('8' - r));
    return s;
}

inline bool uci_to_square(const std::string& s, int& r, int& c) {
    if (s.size() != 2) return false;
    if (s[0] < 'a' || s[0] > 'h') return false;
    if (s[1] < '1' || s[1] > '8') return false;
    c = s[0] - 'a';
    r = '8' - s[1];
    return true;
}

struct Move {
    int from_r = 0;
    int from_c = 0;
    int to_r = 0;
    int to_c = 0;
    PieceType promotion = PieceType::None;

    std::string from_uci() const { return square_to_uci(from_r, from_c); }
    std::string to_uci_sq() const { return square_to_uci(to_r, to_c); }

    std::string to_uci() const {
        std::string s = from_uci() + to_uci_sq();
        if (promotion != PieceType::None) {
            s.push_back(piece_type_to_lower(promotion));
        }
        return s;
    }

    bool operator==(const Move& o) const {
        return from_r == o.from_r && from_c == o.from_c &&
               to_r == o.to_r && to_c == o.to_c &&
               promotion == o.promotion;
    }
};

struct TimePreset {
    const char* id;
    const char* label;
    const char* category;
    int64_t initial_time_ms;
    int64_t increment_ms;
};

inline const std::vector<TimePreset>& builtin_presets() {
    static const std::vector<TimePreset> presets = {
        {"bullet_1_0", "1+0 Bullet", "bullet", 60000, 0},
        {"bullet_2_1", "2+1 Bullet", "bullet", 120000, 1000},
        {"blitz_3_0", "3+0 Blitz", "blitz", 180000, 0},
        {"blitz_3_2", "3+2 Blitz", "blitz", 180000, 2000},
        {"blitz_5_0", "5+0 Blitz", "blitz", 300000, 0},
        {"rapid_10_0", "10+0 Rapid", "rapid", 600000, 0},
        {"rapid_10_5", "10+5 Rapid", "rapid", 600000, 5000},
        {"unlimited", "Unlimited", "casual", 0, 0},
    };
    return presets;
}

inline const TimePreset* find_preset(const std::string& id) {
    for (const auto& p : builtin_presets()) {
        if (id == p.id) return &p;
    }
    return nullptr;
}

struct ChessSettings {
    std::string preset = "blitz_5_0";
    int64_t initial_time_ms = 300000;
    int64_t increment_ms = 0;
    std::string starting_fen = kStartingFen;
    bool draw_by_insufficient_material = true;
    bool draw_by_fifty_move_rule = true;
    bool draw_by_threefold_repetition = true;
    bool allow_draw_offers = true;
    bool rated = true;
};

struct EloResult {
    int white_elo;
    int black_elo;
    int white_delta;
    int black_delta;
};

// Castling rights bitmask
inline constexpr uint8_t kCastleWK = 1;
inline constexpr uint8_t kCastleWQ = 2;
inline constexpr uint8_t kCastleBK = 4;
inline constexpr uint8_t kCastleBQ = 8;

inline constexpr int64_t kMinTimeMs = 15000;     // 15 seconds
inline constexpr int64_t kMaxTimeMs = 10800000;  // 180 minutes
inline constexpr int64_t kMaxIncrementMs = 60000; // 60 seconds

} // namespace chess
