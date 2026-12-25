#include "../src/chess.hpp"
#include "../src/json.hpp"

#include <cassert>
#include <cstdlib>
#include <iostream>
#include <string>
#include <vector>

using namespace chess;

static bool contains_uci(const std::vector<Move>& moves, const std::string& uci) {
    for (const auto& m : moves) {
        if (m.to_uci() == uci) return true;
    }
    return false;
}

static std::string apply_seq_move(Position& pos, const std::string& uci,
                                  std::string* san_out = nullptr) {
    auto legal = pos.generate_legal_moves();
    for (const auto& m : legal) {
        if (m.to_uci() == uci) {
            Position next = pos.apply_move_unchecked(m);
            if (san_out) *san_out = pos.move_to_san(m, legal, next);
            pos = next;
            return pos.to_fen();
        }
    }
    std::cerr << "Illegal move in test: " << uci << " at FEN " << pos.to_fen() << "\n";
    std::exit(1);
}

static void test_perft() {
    Position start;
    assert(start.perft(1) == 20);
    assert(start.perft(2) == 400);
    assert(start.perft(3) == 8902);

    Position kiwipete;
    std::string err;
    assert(kiwipete.parse_fen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", err));
    assert(kiwipete.perft(1) == 48);
    assert(kiwipete.perft(2) == 2039);
    std::cout << "[PASS] perft (start & kiwipete)\n";
}

static void test_scholars_mate() {
    Position pos;
    std::string san;
    apply_seq_move(pos, "e2e4", &san);
    assert(san == "e4");
    apply_seq_move(pos, "e7e5", &san);
    assert(san == "e5");
    apply_seq_move(pos, "d1h5", &san);
    assert(san == "Qh5");
    apply_seq_move(pos, "b8c6", &san);
    assert(san == "Nc6");
    apply_seq_move(pos, "f1c4", &san);
    assert(san == "Bc4");
    apply_seq_move(pos, "g8f6", &san);
    assert(san == "Nf6");
    apply_seq_move(pos, "h5f7", &san);
    assert(san == "Qxf7#");
    assert(pos.in_check(pos.turn));
    assert(pos.generate_legal_moves().empty());
    std::cout << "[PASS] Scholar's mate & SAN\n";
}

static void test_stalemate() {
    Position pos;
    std::string err;
    assert(pos.parse_fen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", err));
    assert(!pos.in_check(Color::Black));
    assert(pos.generate_legal_moves().empty());

    assert(pos.parse_fen("7k/5Q2/5K2/8/8/8/8/8 w - - 0 1", err));
    apply_seq_move(pos, "f6g6");
    assert(!pos.in_check(Color::Black));
    assert(pos.generate_legal_moves().empty());
    std::cout << "[PASS] Stalemate detection\n";
}

static void test_castling_and_rook_capture() {
    Position pos;
    std::string err;
    // Both castling moves allowed
    assert(pos.parse_fen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", err));
    auto legal = pos.generate_legal_moves();
    assert(contains_uci(legal, "e1g1"));
    assert(contains_uci(legal, "e1c1"));

    // Blocked when passing through attacked square (f1 attacked by rook on f8)
    assert(pos.parse_fen("4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1", err));
    legal = pos.generate_legal_moves();
    assert(!contains_uci(legal, "e1g1"));
    assert(contains_uci(legal, "e1c1"));

    // Blocked when in check
    assert(pos.parse_fen("4rk2/8/8/8/8/8/8/R3K2R w KQ - 0 1", err));
    legal = pos.generate_legal_moves();
    assert(!contains_uci(legal, "e1g1"));
    assert(!contains_uci(legal, "e1c1"));

    // Rook captured on home corner clears castling right
    assert(pos.parse_fen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", err));
    apply_seq_move(pos, "h1h8");
    assert((pos.castling & kCastleWK) == 0);
    assert((pos.castling & kCastleBK) == 0);
    assert((pos.castling & kCastleWQ) != 0);
    assert((pos.castling & kCastleBQ) != 0);
    std::cout << "[PASS] Castling rules & rook capture rights\n";
}

static void test_en_passant_and_pin() {
    Position pos;
    std::string err;
    // Legal en passant
    assert(pos.parse_fen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1", err));
    auto legal = pos.generate_legal_moves();
    assert(contains_uci(legal, "e5d6"));
    std::string san;
    apply_seq_move(pos, "e5d6", &san);
    assert(san == "exd6");
    assert(pos.board[3][3].empty()); // black pawn removed from d5

    // Horizontally pinned en passant MUST be illegal
    assert(pos.parse_fen("8/8/8/K2pP2r/8/8/8/7k w - d6 0 1", err));
    legal = pos.generate_legal_moves();
    assert(!contains_uci(legal, "e5d6"));
    std::cout << "[PASS] En passant & horizontal pin legality\n";
}

static void test_promotion() {
    Position pos;
    std::string err;
    assert(pos.parse_fen("k7/4P3/8/8/8/8/8/4K3 w - - 0 1", err));
    auto legal = pos.generate_legal_moves();
    assert(contains_uci(legal, "e7e8q"));
    assert(contains_uci(legal, "e7e8r"));
    assert(contains_uci(legal, "e7e8b"));
    assert(contains_uci(legal, "e7e8n"));
    std::string san;
    apply_seq_move(pos, "e7e8q", &san);
    assert(san == "e8=Q+");
    assert(pos.board[0][4].type == PieceType::Queen);
    std::cout << "[PASS] Pawn promotion & SAN\n";
}

static void test_draw_rules() {
    Position pos;
    std::string err;
    assert(pos.parse_fen("4k3/8/8/8/8/8/8/4K3 w - - 0 1", err));
    assert(pos.is_insufficient_material());
    assert(pos.parse_fen("4k3/8/8/8/8/2B5/8/4K3 w - - 0 1", err));
    assert(pos.is_insufficient_material());
    assert(pos.parse_fen("4k3/8/8/8/8/2N5/8/4K3 w - - 0 1", err));
    assert(pos.is_insufficient_material());
    // Same color bishops -> insufficient
    assert(pos.parse_fen("4k3/8/8/3b4/8/2B5/8/4K3 w - - 0 1", err));
    // Wait: (3,3) is light (6%2=0), (5,2) is dark (7%2=1) -> opposite colors, NOT insufficient
    assert(!pos.is_insufficient_material());
    // (2,3) is dark (5%2=1), (5,2) is dark (7%2=1) -> same color, insufficient
    assert(pos.parse_fen("4k3/8/3b4/8/8/2B5/8/4K3 w - - 0 1", err));
    assert(pos.is_insufficient_material());
    // Pawn present -> sufficient
    assert(pos.parse_fen("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", err));
    assert(!pos.is_insufficient_material());

    // 50-move clock parse check
    assert(pos.parse_fen("4k3/8/8/8/8/8/4P3/4K3 w - - 99 60", err));
    apply_seq_move(pos, "e1d1");
    assert(pos.halfmove_clock == 100);
    std::cout << "[PASS] Draw rules (insufficient material & 50-move)\n";
}

static void test_settings_and_elo() {
    ChessSettings s;
    std::string err;
    assert(validate_settings(s, err));

    ChessSettings bad_time = s;
    bad_time.initial_time_ms = 5000;
    assert(!validate_settings(bad_time, err));

    ChessSettings bad_fen = s;
    bad_fen.starting_fen = "not a fen";
    assert(!validate_settings(bad_fen, err));

    ChessSettings unlimited = s;
    unlimited.initial_time_ms = 0;
    unlimited.increment_ms = 0;
    assert(validate_settings(unlimited, err));

    EloResult eq = compute_elo(1200, 1200, "white");
    assert(eq.white_delta == 16 && eq.black_delta == -16);
    assert(eq.white_elo == 1216 && eq.black_elo == 1184);

    EloResult draw = compute_elo(1200, 1200, "draw");
    assert(draw.white_delta == 0 && draw.black_delta == 0);
    std::cout << "[PASS] Settings validation & ELO\n";
}

static void test_json_roundtrip() {
    json::Value obj = json::Value::object();
    obj["msg"] = "hello \"world\"\nline2";
    obj["num"] = 42;
    obj["ok"] = true;
    obj["none"] = nullptr;
    std::string dumped = obj.dump();
    assert(dumped.find('\n') == std::string::npos);
    json::Value parsed = json::parse(dumped);
    assert(parsed.get("msg").as_string() == "hello \"world\"\nline2");
    assert(parsed.get("num").as_int() == 42);
    assert(parsed.get("ok").as_bool() == true);
    assert(parsed.get("none").is_null());
    std::cout << "[PASS] JSON roundtrip\n";
}

int main() {
    test_perft();
    test_scholars_mate();
    test_stalemate();
    test_castling_and_rook_capture();
    test_en_passant_and_pin();
    test_promotion();
    test_draw_rules();
    test_settings_and_elo();
    test_json_roundtrip();
    std::cout << "All C++ chess engine tests passed!\n";
    return 0;
}
