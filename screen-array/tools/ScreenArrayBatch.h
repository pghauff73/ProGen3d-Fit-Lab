#pragma once

#include <cctype>
#include <cmath>
#include <iomanip>
#include <limits>
#include <map>
#include <ostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>
#include <variant>
#include <vector>

struct BatchJsonValue {
    using Array = std::vector<BatchJsonValue>;
    using Object = std::map<std::string, BatchJsonValue>;
    std::variant<std::nullptr_t, bool, double, std::string, Array, Object> value = nullptr;
    std::string numberToken;

    const BatchJsonValue& field(const std::string& name) const
    {
        const auto* object = std::get_if<Object>(&value);
        if (!object) throw std::runtime_error("JSON value is not an object while reading: " + name);
        const auto found = object->find(name);
        if (found == object->end()) throw std::runtime_error("Missing JSON manifest field: " + name);
        return found->second;
    }

    const BatchJsonValue* optionalField(const std::string& name) const
    {
        const auto* object = std::get_if<Object>(&value);
        if (!object) return nullptr;
        const auto found = object->find(name);
        return found == object->end() ? nullptr : &found->second;
    }

    std::string stringValue(const std::string& fieldName) const
    {
        const auto* text = std::get_if<std::string>(&value);
        if (!text) throw std::runtime_error("JSON manifest field must be a string: " + fieldName);
        return *text;
    }

    double numberValue(const std::string& fieldName) const
    {
        const auto* number = std::get_if<double>(&value);
        if (!number || !std::isfinite(*number))
            throw std::runtime_error("JSON manifest field must be a finite number: " + fieldName);
        return *number;
    }

    const Array& arrayValue(const std::string& fieldName) const
    {
        const auto* array = std::get_if<Array>(&value);
        if (!array) throw std::runtime_error("JSON manifest field must be an array: " + fieldName);
        return *array;
    }

    bool isObject() const { return std::holds_alternative<Object>(value); }
    bool isArray() const { return std::holds_alternative<Array>(value); }
    bool isNull() const { return std::holds_alternative<std::nullptr_t>(value); }
    bool isString() const { return std::holds_alternative<std::string>(value); }
    bool isNumber() const { return std::holds_alternative<double>(value); }
    bool boolValue(const std::string& fieldName, bool fallback) const
    {
        if (std::holds_alternative<std::nullptr_t>(value)) return fallback;
        const auto* boolean = std::get_if<bool>(&value);
        if (!boolean) throw std::runtime_error("JSON manifest field must be boolean: " + fieldName);
        return *boolean;
    }
};

class BatchJsonParser {
public:
    explicit BatchJsonParser(const std::string& source) : source_(source) {}

    BatchJsonValue parse()
    {
        BatchJsonValue root = parseValue();
        skipWhitespace();
        if (position_ != source_.size()) fail("Unexpected trailing characters");
        return root;
    }

private:
    void skipWhitespace()
    {
        while (position_ < source_.size() && std::isspace(static_cast<unsigned char>(source_[position_])))
            ++position_;
    }

    [[noreturn]] void fail(const std::string& message) const
    {
        throw std::runtime_error("Invalid JSON batch manifest at byte " +
            std::to_string(position_) + ": " + message);
    }

    bool consume(char expected)
    {
        skipWhitespace();
        if (position_ >= source_.size() || source_[position_] != expected) return false;
        ++position_;
        return true;
    }

    BatchJsonValue parseValue()
    {
        skipWhitespace();
        if (position_ >= source_.size()) fail("Expected a value");
        const char current = source_[position_];
        if (current == '{') return parseObject();
        if (current == '[') return parseArray();
        if (current == '"') return BatchJsonValue{parseString()};
        if (current == 't' && source_.compare(position_, 4, "true") == 0) {
            position_ += 4; return BatchJsonValue{true};
        }
        if (current == 'f' && source_.compare(position_, 5, "false") == 0) {
            position_ += 5; return BatchJsonValue{false};
        }
        if (current == 'n' && source_.compare(position_, 4, "null") == 0) {
            position_ += 4; return BatchJsonValue{};
        }
        return parseNumber();
    }

    BatchJsonValue parseObject()
    {
        consume('{');
        BatchJsonValue::Object object;
        if (consume('}')) return BatchJsonValue{std::move(object)};
        do {
            skipWhitespace();
            if (position_ >= source_.size() || source_[position_] != '"') fail("Expected an object key");
            const std::string key = parseString();
            if (!consume(':')) fail("Expected ':' after an object key");
            if (!object.emplace(key, parseValue()).second) fail("Duplicate object key: " + key);
        } while (consume(','));
        if (!consume('}')) fail("Expected '}'");
        return BatchJsonValue{std::move(object)};
    }

    BatchJsonValue parseArray()
    {
        consume('[');
        BatchJsonValue::Array array;
        if (consume(']')) return BatchJsonValue{std::move(array)};
        do { array.push_back(parseValue()); } while (consume(','));
        if (!consume(']')) fail("Expected ']'");
        return BatchJsonValue{std::move(array)};
    }

    static void appendUtf8(std::string& output, unsigned int codePoint)
    {
        if (codePoint <= 0x7f) output.push_back(static_cast<char>(codePoint));
        else if (codePoint <= 0x7ff) {
            output.push_back(static_cast<char>(0xc0 | (codePoint >> 6)));
            output.push_back(static_cast<char>(0x80 | (codePoint & 0x3f)));
        } else if (codePoint <= 0xffff) {
            output.push_back(static_cast<char>(0xe0 | (codePoint >> 12)));
            output.push_back(static_cast<char>(0x80 | ((codePoint >> 6) & 0x3f)));
            output.push_back(static_cast<char>(0x80 | (codePoint & 0x3f)));
        } else {
            output.push_back(static_cast<char>(0xf0 | (codePoint >> 18)));
            output.push_back(static_cast<char>(0x80 | ((codePoint >> 12) & 0x3f)));
            output.push_back(static_cast<char>(0x80 | ((codePoint >> 6) & 0x3f)));
            output.push_back(static_cast<char>(0x80 | (codePoint & 0x3f)));
        }
    }

    unsigned int readCodeUnit()
    {
        if (position_ + 4 > source_.size()) fail("Incomplete Unicode escape");
        unsigned int codeUnit = 0;
        for (int index = 0; index < 4; ++index) {
            const char digit = source_[position_++];
            codeUnit <<= 4;
            if (digit >= '0' && digit <= '9') codeUnit |= digit - '0';
            else if (digit >= 'a' && digit <= 'f') codeUnit |= digit - 'a' + 10;
            else if (digit >= 'A' && digit <= 'F') codeUnit |= digit - 'A' + 10;
            else fail("Invalid Unicode escape");
        }
        return codeUnit;
    }

    std::string parseString()
    {
        if (!consume('"')) fail("Expected a quoted string");
        std::string result;
        while (position_ < source_.size()) {
            const unsigned char character = static_cast<unsigned char>(source_[position_++]);
            if (character == '"') return result;
            if (character < 0x20) fail("Control character in string");
            if (character != '\\') { result.push_back(static_cast<char>(character)); continue; }
            if (position_ >= source_.size()) fail("Incomplete escape sequence");
            const char escape = source_[position_++];
            switch (escape) {
                case '"': result.push_back('"'); break;
                case '\\': result.push_back('\\'); break;
                case '/': result.push_back('/'); break;
                case 'b': result.push_back('\b'); break;
                case 'f': result.push_back('\f'); break;
                case 'n': result.push_back('\n'); break;
                case 'r': result.push_back('\r'); break;
                case 't': result.push_back('\t'); break;
                case 'u': {
                    auto codePoint = readCodeUnit();
                    if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
                        if (source_.compare(position_, 2, "\\u") != 0) fail("Missing low Unicode surrogate");
                        position_ += 2;
                        const auto low = readCodeUnit();
                        if (low < 0xdc00 || low > 0xdfff) fail("Invalid low Unicode surrogate");
                        codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + low - 0xdc00;
                    } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) fail("Unexpected low Unicode surrogate");
                    appendUtf8(result, codePoint);
                    break;
                }
                default: fail("Unknown escape sequence");
            }
        }
        fail("Unterminated string");
    }

    BatchJsonValue parseNumber()
    {
        const std::size_t start = position_;
        if (position_ < source_.size() && source_[position_] == '-') ++position_;
        const auto digitAvailable = [&] {
            return position_ < source_.size() && source_[position_] >= '0' && source_[position_] <= '9';
        };
        const auto consumeDigits = [&] {
            if (!digitAvailable()) fail("Expected a digit");
            do { ++position_; } while (digitAvailable());
        };
        if (digitAvailable() && source_[position_] == '0') ++position_;
        else consumeDigits();
        if (position_ < source_.size() && source_[position_] == '.') {
            ++position_;
            consumeDigits();
        }
        if (position_ < source_.size() && (source_[position_] == 'e' || source_[position_] == 'E')) {
            ++position_;
            if (position_ < source_.size() && (source_[position_] == '+' || source_[position_] == '-')) ++position_;
            consumeDigits();
        }
        const auto token = source_.substr(start, position_ - start);
        try { return BatchJsonValue{std::stod(token), token}; }
        catch (...) { fail("Invalid number"); }
    }

    const std::string& source_;
    std::size_t position_ = 0;
};


inline void writeBatchJson(std::ostream& out, const BatchJsonValue& json)
{
    if (json.isNull()) out << "null";
    else if (json.isNumber()) out << std::setprecision(std::numeric_limits<double>::max_digits10)
                                  << json.numberValue("JSON output");
    else if (json.isString()) {
        out << '"';
        constexpr char digits[] = "0123456789abcdef";
        for (unsigned char c : std::get<std::string>(json.value)) {
            if (c == '"' || c == '\\') out << '\\' << static_cast<char>(c);
            else if (c < 32) out << "\\u00" << digits[c >> 4] << digits[c & 15];
            else out << static_cast<char>(c);
        }
        out << '"';
    } else if (json.isArray()) {
        out << '[';
        bool first = true;
        for (const auto& item : std::get<BatchJsonValue::Array>(json.value)) {
            if (!first) out << ',';
            first = false;
            writeBatchJson(out, item);
        }
        out << ']';
    } else if (json.isObject()) {
        out << '{';
        bool first = true;
        for (const auto& [key, value] : std::get<BatchJsonValue::Object>(json.value)) {
            if (!first) out << ',';
            first = false;
            writeBatchJson(out, BatchJsonValue{key});
            out << ':';
            writeBatchJson(out, value);
        }
        out << '}';
    } else out << (std::get<bool>(json.value) ? "true" : "false");
}

inline std::string batchJsonText(const BatchJsonValue& json)
{
    std::ostringstream out;
    writeBatchJson(out, json);
    return out.str();
}

BatchJsonValue runScreenArrayBatch(const BatchJsonValue& document,
    const std::map<std::string, std::string>& sceneSources, const std::string& meshSource);
int runScreenArrayMultiImage(const char* manifestPath, std::ostream& summary);

// Screen-array visibility at continuous Bézier sample locations.
std::vector<double> screenArrayCurveOwners(const std::vector<double>& triangles,
                                           const std::vector<double>& probes);
