#include "chess.hpp"
#include "json.hpp"

#include <algorithm>
#include <iostream>
#include <string>
#include <unordered_map>

namespace {

using chess::ChessSettings;
using chess::Color;
using chess::Move;
using chess::Piece;
using chess::PieceType;
using chess::Position;

json::Value piece_to_json(const Piece& p) {
    if (p.empty()) return json::Value(nullptr);
    json::Value obj = json::Value::object();
    obj["type"] = std::string(1, chess::piece_type_to_lower(p.type));
    obj["color"] = chess::color_to_string(p.color);
    return obj;
}

json::Value board_to_json(const Position& pos) {
    json::Value rows = json::Value::array();
    for (int r = 0; r < 8; ++r) {
        json::Value row = json::Value::array();
        for (int c = 0; c < 8; ++c) {
            row.push_back(piece_to_json(pos.board[r][c]));
        }
        rows.push_back(std::move(row));
    }
    return rows;
}

json::Value legal_moves_to_json(const std::vector<Move>& moves) {
    json::Value map = json::Value::object();
    std::unordered_map<std::string, bool> seen_pairs;

    for (const Move& m : moves) {
        std::string from = m.from_uci();
        std::string to = m.to_uci_sq();
        std::string pair_key = from + to;
        bool is_promo = (m.promotion != PieceType::None);

        if (is_promo) {
            if (seen_pairs.count(pair_key)) continue;
            seen_pairs[pair_key] = true;
            json::Value entry = json::Value::object();
            entry["to"] = to;
            entry["uci"] = pair_key;
            entry["promotion"] = true;
            map[from].push_back(std::move(entry));
        } else {
            json::Value entry = json::Value::object();
            entry["to"] = to;
            entry["uci"] = m.to_uci();
            entry["promotion"] = false;
            map[from].push_back(std::move(entry));
        }
    }
    return map;
}

json::Value settings_to_json(const ChessSettings& s) {
    json::Value o = json::Value::object();
    o["preset"] = s.preset;
    o["initial_time_ms"] = s.initial_time_ms;
    o["increment_ms"] = s.increment_ms;
    o["starting_fen"] = s.starting_fen;
    o["draw_by_insufficient_material"] = s.draw_by_insufficient_material;
    o["draw_by_fifty_move_rule"] = s.draw_by_fifty_move_rule;
    o["draw_by_threefold_repetition"] = s.draw_by_threefold_repetition;
    o["allow_draw_offers"] = s.allow_draw_offers;
    o["rated"] = s.rated;
    return o;
}

ChessSettings parse_settings(const json::Value& v) {
    ChessSettings s;
    if (!v.is_object()) return s;

    if (v.contains("preset") && v.get("preset").is_string()) {
        s.preset = v.get("preset").as_string();
        if (const auto* p = chess::find_preset(s.preset)) {
            s.initial_time_ms = p->initial_time_ms;
            s.increment_ms = p->increment_ms;
        }
    }

    if (v.contains("initial_time_ms") && v.get("initial_time_ms").is_number()) {
        s.initial_time_ms = v.get("initial_time_ms").as_int();
    }
    if (v.contains("increment_ms") && v.get("increment_ms").is_number()) {
        s.increment_ms = v.get("increment_ms").as_int();
    }
    if (v.contains("starting_fen") && v.get("starting_fen").is_string() &&
        !v.get("starting_fen").as_string().empty()) {
        s.starting_fen = v.get("starting_fen").as_string();
    }
    if (v.contains("draw_by_insufficient_material") &&
        v.get("draw_by_insufficient_material").is_bool()) {
        s.draw_by_insufficient_material = v.get("draw_by_insufficient_material").as_bool();
    }
    if (v.contains("draw_by_fifty_move_rule") && v.get("draw_by_fifty_move_rule").is_bool()) {
        s.draw_by_fifty_move_rule = v.get("draw_by_fifty_move_rule").as_bool();
    }
    if (v.contains("draw_by_threefold_repetition") &&
        v.get("draw_by_threefold_repetition").is_bool()) {
        s.draw_by_threefold_repetition = v.get("draw_by_threefold_repetition").as_bool();
    }
    if (v.contains("allow_draw_offers") && v.get("allow_draw_offers").is_bool()) {
        s.allow_draw_offers = v.get("allow_draw_offers").as_bool();
    }
    if (v.contains("rated") && v.get("rated").is_bool()) {
        s.rated = v.get("rated").as_bool();
    }

    // If caller tweaked time away from a built-in preset, normalize preset id to "custom"
    if (const auto* p = chess::find_preset(s.preset)) {
        if (s.initial_time_ms != p->initial_time_ms || s.increment_ms != p->increment_ms) {
            s.preset = "custom";
        }
    }

    return s;
}

json::Value make_error(const std::string& msg) {
    json::Value res = json::Value::object();
    res["ok"] = false;
    res["error"] = msg;
    return res;
}

json::Value clocks_to_json(int64_t white_ms, int64_t black_ms) {
    json::Value c = json::Value::object();
    c["white_ms"] = white_ms;
    c["black_ms"] = black_ms;
    return c;
}

json::Value handle_presets() {
    json::Value res = json::Value::object();
    res["ok"] = true;
    json::Value arr = json::Value::array();
    for (const auto& p : chess::builtin_presets()) {
        json::Value o = json::Value::object();
        o["id"] = p.id;
        o["label"] = p.label;
        o["category"] = p.category;
        o["initial_time_ms"] = p.initial_time_ms;
        o["increment_ms"] = p.increment_ms;
        arr.push_back(std::move(o));
    }
    res["presets"] = std::move(arr);
    res["default_settings"] = settings_to_json(ChessSettings{});
    return res;
}

json::Value handle_init_game(const json::Value& req) {
    ChessSettings settings = parse_settings(req.get("settings"));
    std::string err;
    if (!chess::validate_settings(settings, err)) {
        return make_error(err);
    }

    Position pos;
    if (!pos.parse_fen(settings.starting_fen, err)) {
        return make_error(err);
    }

    auto legal = pos.generate_legal_moves();
    bool check = pos.in_check(pos.turn);
    std::string checked_king;
    if (check) {
        auto [kr, kc] = pos.find_king(pos.turn);
        if (kr >= 0) checked_king = chess::square_to_uci(kr, kc);
    }

    std::string status = "active";
    if (legal.empty()) {
        status = check ? "checkmate" : "stalemate";
    } else if (settings.draw_by_insufficient_material && pos.is_insufficient_material()) {
        status = "draw_insufficient_material";
    } else if (settings.draw_by_fifty_move_rule && pos.halfmove_clock >= 100) {
        status = "draw_fifty_move";
    }

    json::Value winner = json::Value(nullptr);
    if (status == "checkmate") {
        winner = chess::color_to_string(chess::opposite(pos.turn));
    }

    json::Value res = json::Value::object();
    res["ok"] = true;
    res["settings"] = settings_to_json(settings);
    res["fen"] = pos.to_fen();
    res["board"] = board_to_json(pos);
    res["turn"] = chess::color_to_string(pos.turn);
    res["legal_moves"] = legal_moves_to_json(legal);
    res["position_key"] = pos.position_key();
    res["in_check"] = check;
    res["checked_king"] = check ? json::Value(checked_king) : json::Value(nullptr);
    res["status"] = status;
    res["winner"] = winner;
    res["clocks"] = clocks_to_json(settings.initial_time_ms, settings.initial_time_ms);
    return res;
}

json::Value handle_apply_move(const json::Value& req) {
    ChessSettings settings = parse_settings(req.get("settings"));
    std::string fen = req.get("fen").as_string_or(settings.starting_fen);
    std::string move_uci = req.get("move").as_string();
    std::transform(move_uci.begin(), move_uci.end(), move_uci.begin(),
                   [](unsigned char ch) { return static_cast<char>(std::tolower(ch)); });

    Position pos;
    std::string err;
    if (!pos.parse_fen(fen, err)) {
        return make_error(err);
    }

    int64_t white_ms = req.contains("white_time_ms") ? req.get("white_time_ms").as_int()
                                                     : settings.initial_time_ms;
    int64_t black_ms = req.contains("black_time_ms") ? req.get("black_time_ms").as_int()
                                                     : settings.initial_time_ms;
    int64_t elapsed_ms = std::max<int64_t>(0, req.get("elapsed_ms").as_int(0));

    // Clock check before applying move
    if (settings.initial_time_ms > 0) {
        if (pos.turn == Color::White) {
            white_ms = std::max<int64_t>(0, white_ms - elapsed_ms);
            if (white_ms <= 0) {
                json::Value res = json::Value::object();
                res["ok"] = true;
                res["status"] = "timeout";
                res["winner"] = "black";
                res["fen"] = pos.to_fen();
                res["board"] = board_to_json(pos);
                res["turn"] = chess::color_to_string(pos.turn);
                res["legal_moves"] = json::Value::object();
                res["position_key"] = pos.position_key();
                res["in_check"] = pos.in_check(pos.turn);
                res["checked_king"] = json::Value(nullptr);
                res["captured"] = json::Value(nullptr);
                res["clocks"] = clocks_to_json(white_ms, black_ms);
                return res;
            }
        } else {
            black_ms = std::max<int64_t>(0, black_ms - elapsed_ms);
            if (black_ms <= 0) {
                json::Value res = json::Value::object();
                res["ok"] = true;
                res["status"] = "timeout";
                res["winner"] = "white";
                res["fen"] = pos.to_fen();
                res["board"] = board_to_json(pos);
                res["turn"] = chess::color_to_string(pos.turn);
                res["legal_moves"] = json::Value::object();
                res["position_key"] = pos.position_key();
                res["in_check"] = pos.in_check(pos.turn);
                res["checked_king"] = json::Value(nullptr);
                res["captured"] = json::Value(nullptr);
                res["clocks"] = clocks_to_json(white_ms, black_ms);
                return res;
            }
        }
    }

    auto legal = pos.generate_legal_moves();
    const Move* matched = nullptr;
    for (const Move& m : legal) {
        if (m.to_uci() == move_uci) {
            matched = &m;
            break;
        }
    }
    if (!matched) {
        return make_error("Illegal move");
    }

    Piece captured;
    Position next = pos.apply_move_unchecked(*matched, &captured);
    std::string san = pos.move_to_san(*matched, legal, next);
    std::string next_key = next.position_key();

    // Add increment to mover's clock
    if (settings.initial_time_ms > 0 && settings.increment_ms > 0) {
        if (pos.turn == Color::White) white_ms += settings.increment_ms;
        else black_ms += settings.increment_ms;
    }

    auto next_legal = next.generate_legal_moves();
    bool check = next.in_check(next.turn);
    std::string checked_king;
    if (check) {
        auto [kr, kc] = next.find_king(next.turn);
        if (kr >= 0) checked_king = chess::square_to_uci(kr, kc);
    }

    int repetitions = 1;
    if (req.contains("position_history") && req.get("position_history").is_array()) {
        for (const auto& item : req.get("position_history").as_array()) {
            if (item.is_string() && item.as_string() == next_key) {
                ++repetitions;
            }
        }
    }

    std::string status = "active";
    json::Value winner = json::Value(nullptr);
    if (next_legal.empty()) {
        if (check) {
            status = "checkmate";
            winner = chess::color_to_string(pos.turn);
        } else {
            status = "stalemate";
        }
    } else if (settings.draw_by_insufficient_material && next.is_insufficient_material()) {
        status = "draw_insufficient_material";
    } else if (settings.draw_by_fifty_move_rule && next.halfmove_clock >= 100) {
        status = "draw_fifty_move";
    } else if (settings.draw_by_threefold_repetition && repetitions >= 3) {
        status = "draw_threefold";
    }

    json::Value res = json::Value::object();
    res["ok"] = true;
    res["san"] = san;
    res["uci"] = matched->to_uci();
    res["from"] = matched->from_uci();
    res["to"] = matched->to_uci_sq();
    res["fen"] = next.to_fen();
    res["board"] = board_to_json(next);
    res["turn"] = chess::color_to_string(next.turn);
    res["legal_moves"] =
        (status == "active") ? legal_moves_to_json(next_legal) : json::Value::object();
    res["position_key"] = next_key;
    res["in_check"] = check;
    res["checked_king"] = check ? json::Value(checked_king) : json::Value(nullptr);
    res["captured"] = piece_to_json(captured);
    res["status"] = status;
    res["winner"] = winner;
    res["clocks"] = clocks_to_json(white_ms, black_ms);
    return res;
}

json::Value handle_check_clock(const json::Value& req) {
    ChessSettings settings = parse_settings(req.get("settings"));
    std::string turn = req.get("turn").as_string_or("white");
    int64_t white_ms = req.contains("white_time_ms") ? req.get("white_time_ms").as_int()
                                                     : settings.initial_time_ms;
    int64_t black_ms = req.contains("black_time_ms") ? req.get("black_time_ms").as_int()
                                                     : settings.initial_time_ms;
    int64_t elapsed_ms = std::max<int64_t>(0, req.get("elapsed_ms").as_int(0));

    bool timed_out = false;
    json::Value winner = json::Value(nullptr);

    if (settings.initial_time_ms > 0) {
        if (turn == "white") {
            white_ms = std::max<int64_t>(0, white_ms - elapsed_ms);
            if (white_ms <= 0) {
                timed_out = true;
                winner = "black";
            }
        } else {
            black_ms = std::max<int64_t>(0, black_ms - elapsed_ms);
            if (black_ms <= 0) {
                timed_out = true;
                winner = "white";
            }
        }
    }

    json::Value res = json::Value::object();
    res["ok"] = true;
    res["timed_out"] = timed_out;
    res["winner"] = winner;
    res["clocks"] = clocks_to_json(white_ms, black_ms);
    return res;
}

json::Value handle_compute_elo(const json::Value& req) {
    int white_elo = static_cast<int>(req.get("white_elo").as_int(1200));
    int black_elo = static_cast<int>(req.get("black_elo").as_int(1200));
    std::string winner = req.get("winner").as_string_or("draw");
    chess::EloResult er = chess::compute_elo(white_elo, black_elo, winner);

    json::Value res = json::Value::object();
    res["ok"] = true;
    res["white_elo"] = er.white_elo;
    res["black_elo"] = er.black_elo;
    res["white_delta"] = er.white_delta;
    res["black_delta"] = er.black_delta;
    return res;
}

json::Value handle_request(const json::Value& req) {
    if (!req.is_object()) {
        return make_error("Request must be a JSON object");
    }
    std::string cmd = req.get("cmd").as_string();
    json::Value res;
    if (cmd == "presets") res = handle_presets();
    else if (cmd == "init_game") res = handle_init_game(req);
    else if (cmd == "apply_move") res = handle_apply_move(req);
    else if (cmd == "check_clock") res = handle_check_clock(req);
    else if (cmd == "compute_elo") res = handle_compute_elo(req);
    else res = make_error("Unknown command: " + cmd);

    if (req.contains("id")) {
        res["id"] = req.get("id");
    }
    return res;
}

} // namespace

int main(int argc, char** argv) {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    if (argc >= 3 && std::string(argv[1]) == "--cmd") {
        try {
            json::Value req = json::parse(argv[2]);
            std::cout << handle_request(req).dump() << '\n' << std::flush;
            return 0;
        } catch (const std::exception& e) {
            std::cout << make_error(e.what()).dump() << '\n' << std::flush;
            return 1;
        }
    }

    // Default / --serve mode: persistent NDJSON-over-stdio
    std::string line;
    while (std::getline(std::cin, line)) {
        bool all_ws = true;
        for (char c : line) {
            if (c != ' ' && c != '\t' && c != '\r' && c != '\n') {
                all_ws = false;
                break;
            }
        }
        if (all_ws) continue;

        try {
            json::Value req = json::parse(line);
            std::cout << handle_request(req).dump() << '\n' << std::flush;
        } catch (const std::exception& e) {
            std::cout << make_error(std::string("Parse error: ") + e.what()).dump() << '\n'
                      << std::flush;
        }
    }
    return 0;
}
