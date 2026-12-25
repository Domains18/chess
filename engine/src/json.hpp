#pragma once

#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <iomanip>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace json {

class Value {
public:
    enum class Type { Null, Bool, Int, Double, String, Array, Object };

    using Array = std::vector<Value>;
    using Object = std::map<std::string, Value>;

    Value() : type_(Type::Null) {}
    Value(std::nullptr_t) : type_(Type::Null) {}
    Value(bool b) : type_(Type::Bool), bool_val_(b) {}
    Value(int i) : type_(Type::Int), int_val_(i) {}
    Value(int64_t i) : type_(Type::Int), int_val_(i) {}
    Value(uint64_t i) : type_(Type::Int), int_val_(static_cast<int64_t>(i)) {}
    Value(double d) : type_(Type::Double), double_val_(d) {}
    Value(const char* s) : type_(Type::String), str_val_(s) {}
    Value(std::string s) : type_(Type::String), str_val_(std::move(s)) {}
    Value(Array a) : type_(Type::Array), arr_val_(std::move(a)) {}
    Value(Object o) : type_(Type::Object), obj_val_(std::move(o)) {}

    static Value array() { return Value(Array{}); }
    static Value object() { return Value(Object{}); }

    Type type() const { return type_; }
    bool is_null() const { return type_ == Type::Null; }
    bool is_bool() const { return type_ == Type::Bool; }
    bool is_int() const { return type_ == Type::Int; }
    bool is_double() const { return type_ == Type::Double; }
    bool is_number() const { return type_ == Type::Int || type_ == Type::Double; }
    bool is_string() const { return type_ == Type::String; }
    bool is_array() const { return type_ == Type::Array; }
    bool is_object() const { return type_ == Type::Object; }

    bool as_bool(bool def = false) const { return is_bool() ? bool_val_ : def; }
    int64_t as_int(int64_t def = 0) const {
        if (type_ == Type::Int) return int_val_;
        if (type_ == Type::Double) return static_cast<int64_t>(double_val_);
        return def;
    }
    double as_double(double def = 0.0) const {
        if (type_ == Type::Double) return double_val_;
        if (type_ == Type::Int) return static_cast<double>(int_val_);
        return def;
    }
    const std::string& as_string() const {
        static const std::string empty;
        return is_string() ? str_val_ : empty;
    }
    std::string as_string_or(const std::string& def) const {
        return is_string() ? str_val_ : def;
    }
    const Array& as_array() const {
        static const Array empty;
        return is_array() ? arr_val_ : empty;
    }
    Array& as_array_mut() {
        if (!is_array()) {
            type_ = Type::Array;
            arr_val_.clear();
        }
        return arr_val_;
    }
    const Object& as_object() const {
        static const Object empty;
        return is_object() ? obj_val_ : empty;
    }
    Object& as_object_mut() {
        if (!is_object()) {
            type_ = Type::Object;
            obj_val_.clear();
        }
        return obj_val_;
    }

    bool contains(const std::string& key) const {
        return is_object() && obj_val_.find(key) != obj_val_.end();
    }

    const Value& get(const std::string& key) const {
        static const Value null_val;
        if (!is_object()) return null_val;
        auto it = obj_val_.find(key);
        return it == obj_val_.end() ? null_val : it->second;
    }

    Value& operator[](const std::string& key) {
        return as_object_mut()[key];
    }

    void push_back(Value v) {
        as_array_mut().push_back(std::move(v));
    }

    std::string dump() const {
        std::string out;
        dump_into(out);
        return out;
    }

    static std::string escape_string(const std::string& s) {
        std::string out;
        out.reserve(s.size() + 2);
        out.push_back('"');
        for (unsigned char c : s) {
            switch (c) {
                case '"': out += "\\\""; break;
                case '\\': out += "\\\\"; break;
                case '\b': out += "\\b"; break;
                case '\f': out += "\\f"; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                default:
                    if (c < 0x20) {
                        char buf[7];
                        std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                        out += buf;
                    } else {
                        out.push_back(static_cast<char>(c));
                    }
                    break;
            }
        }
        out.push_back('"');
        return out;
    }

private:
    void dump_into(std::string& out) const {
        switch (type_) {
            case Type::Null:
                out += "null";
                break;
            case Type::Bool:
                out += bool_val_ ? "true" : "false";
                break;
            case Type::Int:
                out += std::to_string(int_val_);
                break;
            case Type::Double: {
                if (!std::isfinite(double_val_)) {
                    out += "null";
                } else {
                    std::ostringstream oss;
                    oss << std::setprecision(15) << double_val_;
                    out += oss.str();
                }
                break;
            }
            case Type::String:
                out += escape_string(str_val_);
                break;
            case Type::Array:
                out.push_back('[');
                for (size_t i = 0; i < arr_val_.size(); ++i) {
                    if (i > 0) out.push_back(',');
                    arr_val_[i].dump_into(out);
                }
                out.push_back(']');
                break;
            case Type::Object: {
                out.push_back('{');
                bool first = true;
                for (const auto& [k, v] : obj_val_) {
                    if (!first) out.push_back(',');
                    first = false;
                    out += escape_string(k);
                    out.push_back(':');
                    v.dump_into(out);
                }
                out.push_back('}');
                break;
            }
        }
    }

    Type type_ = Type::Null;
    bool bool_val_ = false;
    int64_t int_val_ = 0;
    double double_val_ = 0.0;
    std::string str_val_;
    Array arr_val_;
    Object obj_val_;
};

class Parser {
public:
    explicit Parser(const std::string& input) : s_(input) {}

    Value parse() {
        skip_ws();
        Value v = parse_value();
        skip_ws();
        if (pos_ != s_.size()) {
            throw std::runtime_error("Unexpected trailing characters in JSON");
        }
        return v;
    }

private:
    void skip_ws() {
        while (pos_ < s_.size() &&
               (s_[pos_] == ' ' || s_[pos_] == '\t' || s_[pos_] == '\n' || s_[pos_] == '\r')) {
            ++pos_;
        }
    }

    char peek() const {
        if (pos_ >= s_.size()) throw std::runtime_error("Unexpected end of JSON");
        return s_[pos_];
    }

    Value parse_value() {
        skip_ws();
        char c = peek();
        if (c == '{') return parse_object();
        if (c == '[') return parse_array();
        if (c == '"') return Value(parse_string());
        if (c == 't') return parse_literal("true", Value(true));
        if (c == 'f') return parse_literal("false", Value(false));
        if (c == 'n') return parse_literal("null", Value(nullptr));
        if (c == '-' || std::isdigit(static_cast<unsigned char>(c))) return parse_number();
        throw std::runtime_error(std::string("Unexpected character in JSON: ") + c);
    }

    Value parse_literal(const char* lit, Value val) {
        for (size_t i = 0; lit[i] != '\0'; ++i) {
            if (pos_ >= s_.size() || s_[pos_] != lit[i]) {
                throw std::runtime_error(std::string("Expected literal ") + lit);
            }
            ++pos_;
        }
        return val;
    }

    static void append_utf8(std::string& out, uint32_t cp) {
        if (cp <= 0x7F) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | (cp >> 18)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }

    uint32_t parse_hex4() {
        if (pos_ + 4 > s_.size()) throw std::runtime_error("Incomplete \\u escape");
        uint32_t val = 0;
        for (int i = 0; i < 4; ++i) {
            char c = s_[pos_++];
            val <<= 4;
            if (c >= '0' && c <= '9') val |= static_cast<uint32_t>(c - '0');
            else if (c >= 'a' && c <= 'f') val |= static_cast<uint32_t>(10 + c - 'a');
            else if (c >= 'A' && c <= 'F') val |= static_cast<uint32_t>(10 + c - 'A');
            else throw std::runtime_error("Invalid hex digit in \\u escape");
        }
        return val;
    }

    std::string parse_string() {
        if (peek() != '"') throw std::runtime_error("Expected '\"'");
        ++pos_;
        std::string out;
        while (pos_ < s_.size()) {
            char c = s_[pos_++];
            if (c == '"') return out;
            if (c == '\\') {
                if (pos_ >= s_.size()) throw std::runtime_error("Incomplete escape sequence");
                char e = s_[pos_++];
                switch (e) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cp = parse_hex4();
                        if (cp >= 0xD800 && cp <= 0xDBFF) {
                            if (pos_ + 2 <= s_.size() && s_[pos_] == '\\' && s_[pos_ + 1] == 'u') {
                                pos_ += 2;
                                uint32_t low = parse_hex4();
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                            }
                        }
                        append_utf8(out, cp);
                        break;
                    }
                    default:
                        throw std::runtime_error("Invalid escape sequence");
                }
            } else {
                out.push_back(c);
            }
        }
        throw std::runtime_error("Unterminated JSON string");
    }

    Value parse_number() {
        size_t start = pos_;
        bool is_float = false;
        if (s_[pos_] == '-') ++pos_;
        if (pos_ >= s_.size() || !std::isdigit(static_cast<unsigned char>(s_[pos_]))) {
            throw std::runtime_error("Invalid JSON number");
        }
        if (s_[pos_] == '0') {
            ++pos_;
        } else {
            while (pos_ < s_.size() && std::isdigit(static_cast<unsigned char>(s_[pos_]))) ++pos_;
        }
        if (pos_ < s_.size() && s_[pos_] == '.') {
            is_float = true;
            ++pos_;
            if (pos_ >= s_.size() || !std::isdigit(static_cast<unsigned char>(s_[pos_]))) {
                throw std::runtime_error("Invalid fractional JSON number");
            }
            while (pos_ < s_.size() && std::isdigit(static_cast<unsigned char>(s_[pos_]))) ++pos_;
        }
        if (pos_ < s_.size() && (s_[pos_] == 'e' || s_[pos_] == 'E')) {
            is_float = true;
            ++pos_;
            if (pos_ < s_.size() && (s_[pos_] == '+' || s_[pos_] == '-')) ++pos_;
            if (pos_ >= s_.size() || !std::isdigit(static_cast<unsigned char>(s_[pos_]))) {
                throw std::runtime_error("Invalid exponent in JSON number");
            }
            while (pos_ < s_.size() && std::isdigit(static_cast<unsigned char>(s_[pos_]))) ++pos_;
        }
        std::string num_str = s_.substr(start, pos_ - start);
        if (is_float) {
            return Value(std::stod(num_str));
        }
        return Value(static_cast<int64_t>(std::stoll(num_str)));
    }

    Value parse_array() {
        ++pos_; // skip '['
        Value::Array arr;
        skip_ws();
        if (peek() == ']') {
            ++pos_;
            return Value(std::move(arr));
        }
        while (true) {
            arr.push_back(parse_value());
            skip_ws();
            char c = peek();
            if (c == ']') {
                ++pos_;
                return Value(std::move(arr));
            }
            if (c != ',') throw std::runtime_error("Expected ',' or ']' in array");
            ++pos_;
        }
    }

    Value parse_object() {
        ++pos_; // skip '{'
        Value::Object obj;
        skip_ws();
        if (peek() == '}') {
            ++pos_;
            return Value(std::move(obj));
        }
        while (true) {
            skip_ws();
            std::string key = parse_string();
            skip_ws();
            if (peek() != ':') throw std::runtime_error("Expected ':' after object key");
            ++pos_;
            obj[std::move(key)] = parse_value();
            skip_ws();
            char c = peek();
            if (c == '}') {
                ++pos_;
                return Value(std::move(obj));
            }
            if (c != ',') throw std::runtime_error("Expected ',' or '}' in object");
            ++pos_;
        }
    }

    const std::string& s_;
    size_t pos_ = 0;
};

inline Value parse(const std::string& input) {
    return Parser(input).parse();
}

} // namespace json
