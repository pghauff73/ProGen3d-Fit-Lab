#include "CurveVisibility.h"
#include "ScreenArrayBatch.h"
#include "sor/MatteRegistry.h"

#include <glm/glm.hpp>
#include <glm/trigonometric.hpp>
#include <openssl/evp.h>

#include <algorithm>
#include <cerrno>
#include <charconv>
#include <fcntl.h>
#include <sys/file.h>
#include <array>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <locale>
#include <memory>
#include <optional>
#include <set>
#include <string_view>
#include <unistd.h>

namespace {
namespace fs = std::filesystem;
using Json = BatchJsonValue;
using Object = Json::Object;
using Array = Json::Array;

Json stringJson(const char* value) { return {std::string(value)}; }
Json countJson(std::size_t value) { return {static_cast<double>(value)}; }

const Json& optional(const Json& object, const char* name)
{
    static const Json missing;
    const auto* value = object.optionalField(name);
    return value ? *value : missing;
}

std::string readString(const Json& object, const char* name, std::string fallback = {})
{
    const auto& value = optional(object, name);
    return value.isNull() ? fallback : value.stringValue(name);
}

double readNumber(const Json& object, const char* name, double fallback)
{
    const auto& value = optional(object, name);
    return value.isNull() ? fallback : value.numberValue(name);
}

double requiredNumber(const Json& object, const char* name)
{
    return object.field(name).numberValue(name);
}

Array readArray(const Json& object, const char* name)
{
    const auto& value = optional(object, name);
    return value.isNull() ? Array{} : value.arrayValue(name);
}

fs::path resolvePath(const fs::path& directory, const std::string& path)
{
    if (path.find('\0') != std::string::npos) throw std::runtime_error("Null byte in input path");
    return path.empty() ? fs::path{} : fs::weakly_canonical(directory / path);
}

std::string readFile(const fs::path& path)
{
    if (!fs::is_regular_file(path)) throw std::runtime_error("Expected a readable file: " + path.string());
    std::ifstream input(path, std::ios::binary);
    if (!input) throw std::runtime_error("Could not open: " + path.string());
    std::string contents((std::istreambuf_iterator<char>(input)), {});
    if (input.bad()) throw std::runtime_error("Could not read: " + path.string());
    return contents;
}

std::string sha256(const std::string& contents)
{
    unsigned char hash[EVP_MAX_MD_SIZE];
    unsigned int length = 0;
    if (EVP_Digest(contents.data(), contents.size(), hash, &length, EVP_sha256(), nullptr) != 1)
        throw std::runtime_error("Could not compute SHA-256");
    std::ostringstream out;
    out << std::hex << std::setfill('0');
    for (unsigned int index = 0; index < length; ++index) out << std::setw(2) << unsigned(hash[index]);
    return out.str();
}

template <glm::length_t size>
glm::vec<size, double> readVector(const Json& value, const char* label)
{
    const auto& array = value.arrayValue(label);
    if (array.size() != size) throw std::runtime_error(std::string(label) + " has the wrong number of coordinates");
    glm::vec<size, double> result;
    for (glm::length_t index = 0; index < size; ++index) result[index] = array[index].numberValue(label);
    return result;
}

struct CameraLandmark {
    glm::dvec3 world;
    glm::dvec2 pixel;
    bool visible;
};

struct FitView {
    Object batchFields;
    std::string name;
    std::string role;
    std::string image;
    std::string scoreMask;
    std::string occlusionMask;
    std::string patchMask;
    bool searchPose;
    std::vector<CameraLandmark> landmarks;
};

struct MultiImageFitSettings {
    fs::path directory, baseScene, mesh, registry, output;
    std::string material;
    Json baseColor, patchTexture;
    double minimumFov, maximumFov, coarseStep, fineStep;
    double cameraTolerance, minimumIou, maximumIouSpread, maximumRgb;
    double silhouetteWeight, complexityWeight, poseRgbWeight;
};

class MultiImageManifest {
public:
    explicit MultiImageManifest(const fs::path& path)
        : document(BatchJsonParser(readFile(path)).parse())
    {
        if (!document.isObject()) throw std::runtime_error("Multi-image manifest must be a JSON object");
        settings.directory = fs::canonical(path).parent_path();
        settings.baseScene = inputPath(document, "scene");
        settings.mesh = inputPath(document, "leg_model");
        settings.registry = inputPath(document, "env_registry", false);
        const auto fov = readObject("fov");
        const auto scores = readObject("score_policy");
        const auto warnings = readObject("warning_policy");
        settings.output = resolvePath(settings.directory, readString(document, "output", path.stem().string() + ".report.json"));
        if (settings.output.empty()) throw std::runtime_error("output must be a file path");
        settings.material = readString(document, "material", "SOR_ChairFabric");
        settings.baseColor = optional(document, "base_color");
        if (!settings.baseColor.isNull()) {
            const auto color = readVector<3>(settings.baseColor, "base_color");
            if (glm::any(glm::lessThan(color, glm::dvec3(0))) || glm::any(glm::greaterThan(color, glm::dvec3(1))))
                throw std::runtime_error("base_color channels must be in [0, 1]");
        }
        settings.patchTexture = readObject("patch_texture");
        if (!settings.patchTexture.isNull()) {
            auto& fields = std::get<Object>(settings.patchTexture.value);
            const auto asset = inputPath(settings.patchTexture, "image");
            fields["image"] = {asset.string()};
            fields["sha256"] = {sha256(readFile(asset))};
            if (settings.baseColor.isNull())
                throw std::runtime_error("Patch texture evaluation requires a fixed base_color baseline");
        }
        settings.minimumFov = readNumber(fov, "min", 20);
        settings.maximumFov = readNumber(fov, "max", 80);
        settings.coarseStep = readNumber(fov, "step", 5);
        settings.fineStep = readNumber(fov, "fine_step", std::min(1.0, settings.coarseStep / 2));
        settings.cameraTolerance = readNumber(warnings, "camera_tolerance", 0.03);
        settings.minimumIou = readNumber(warnings, "minimum_model_iou", 0.5);
        settings.maximumIouSpread = readNumber(warnings, "model_score_spread", 0.15);
        settings.maximumRgb = readNumber(warnings, "max_view_rgb_error", 0.35);
        settings.silhouetteWeight = readNumber(scores, "silhouette_weight", 0.25);
        settings.complexityWeight = readNumber(scores, "complexity_weight", 0.002);
        settings.poseRgbWeight = readNumber(scores, "pose_rgb_weight", 0.05);

        if (!(settings.minimumFov > 0 && settings.minimumFov < settings.maximumFov &&
              settings.maximumFov < 179 && settings.coarseStep > 0 && settings.fineStep > 0))
            throw std::runtime_error("FOV requires 0 < min < max < 179 and positive coarse and fine steps");
        if (settings.cameraTolerance <= 0 || settings.maximumIouSpread <= 0 || settings.maximumRgb <= 0 ||
            settings.minimumIou < 0 || settings.minimumIou > 1 ||
            settings.silhouetteWeight < 0 || settings.complexityWeight < 0 || settings.poseRgbWeight < 0)
            throw std::runtime_error("Invalid score or warning policy");

        std::set<std::string> names;
        bool hasFitView = false;
        for (const auto& view : document.field("views").arrayValue("views")) {
            FitView parsed = readView(view);
            if (parsed.name.empty() || !names.insert(parsed.name).second)
                throw std::runtime_error("Every view needs a unique nonempty name");
            hasFitView |= parsed.role == "fit";
            views.push_back(std::move(parsed));
        }
        if (views.size() < 2 || !hasFitView)
            throw std::runtime_error("At least two views and one fit view are required");
    }

    fs::path inputPath(const Json& object, const char* field, bool required = true) const
    {
        auto path = resolvePath(settings.directory, readString(object, field));
        if (path.empty() && !required) return path;
        if (!fs::is_regular_file(path)) throw std::runtime_error(std::string(field) + " requires an existing file: " + path.string());
        return path;
    }

    Json document;
    MultiImageFitSettings settings;
    std::vector<FitView> views;

private:
    Json readObject(const char* name) const
    {
        const auto& value = optional(document, name);
        if (!value.isNull() && !value.isObject()) throw std::runtime_error(std::string(name) + " must be an object");
        return value;
    }

    void validateFrameCount(double poseCount, const std::string& name) const
    {
        const double span = settings.maximumFov - settings.minimumFov;
        const double fineSpan = std::min(span, 2 * settings.coarseStep);
        const double frameCount = std::max(std::floor(span / settings.coarseStep + 1e-10),
                                          std::floor(fineSpan / settings.fineStep + 1e-10)) + 1;
        if (frameCount * poseCount > 1000000) throw std::runtime_error("FOV/pose search exceeds frame limit: " + name);
    }

    FitView readView(const Json& view) const
    {
        FitView parsed{};
        parsed.name = view.field("name").stringValue("view.name");
        parsed.role = readString(view, "role", "fit");
        if (parsed.role != "fit" && parsed.role != "holdout") throw std::runtime_error("Invalid view role: " + parsed.role);
        parsed.image = inputPath(view, "image").string();
        parsed.scoreMask = inputPath(view, "score_mask", false).string();
        parsed.occlusionMask = inputPath(view, "occlusion_mask", false).string();
        parsed.patchMask = inputPath(view, "patch_mask", false).string();
        const auto& camera = view.field("camera");
        const auto eye = readVector<3>(camera.field("eye"), "camera.eye");
        const auto look = readVector<3>(camera.field("lookat"), "camera.lookat");
        const auto distance = glm::length(glm::vec3(look) - glm::vec3(eye));
        if (!std::isfinite(distance) || distance <= 1e-9)
            throw std::runtime_error("Camera eye and lookat must be distinct and in range: " + parsed.name);
        const Array landmarks = readArray(view, "leg_landmarks");
        parsed.batchFields = {
            {"name", {parsed.name}}, {"role", {parsed.role}}, {"image", {parsed.image}}, {"camera", camera},
            {"score_mask", {parsed.scoreMask}}, {"occlusion_mask", {parsed.occlusionMask}}, {"leg_landmarks", {landmarks}}};
        if (!parsed.patchMask.empty()) parsed.batchFields.emplace("patch_mask", Json{parsed.patchMask});
        for (const auto& landmark : landmarks) {
            parsed.landmarks.push_back({readVector<3>(landmark.field("world"), "landmark.world"),
                readVector<2>(landmark.field("pixel"), "landmark.pixel"),
                optional(landmark, "visible").boolValue("landmark.visible", true) &&
                !optional(landmark, "occluded").boolValue("landmark.occluded", false)});
        }

        double poses = 1;
        const auto& search = optional(view, "camera_search");
        if (!search.isNull() && !search.isObject()) throw std::runtime_error("camera_search must be an object");
        if (!search.isNull() && parsed.role == "fit") {
            const double radius = readNumber(search, "camera_radius_start", 0);
            const double step = readNumber(search, "radius_step", 0);
            const double theta = readNumber(search, "theta_step_degrees", 0);
            poses = readNumber(search, "pose_count", 0);
            const double stepsPerTurn = theta == 0 ? 0 : 360 / std::abs(theta);
            const double rounded = std::round(stepsPerTurn);
            if (poses < 1 || poses > 1000000 || std::floor(poses) != poses ||
                radius <= 0 || step < 0 || !std::isfinite(rounded) || rounded < 1 ||
                rounded > std::numeric_limits<int>::max() || std::abs(rounded - stepsPerTurn) > 1e-8 ||
                readNumber(search, "lookat_radius", 0) < 0 ||
                radius - std::floor((poses - 1) / rounded) * step <= 0)
                throw std::runtime_error("Invalid camera helix for view: " + parsed.name);
            for (const char* angle : {"pitch_per_turn", "start_theta_degrees", "phase_degrees"})
                readNumber(search, angle, 0);
            parsed.batchFields.emplace("camera_search", search);
            parsed.searchPose = true;
        }
        validateFrameCount(poses, parsed.name);
        return parsed;
    }
};

struct GrammarToken {
    std::string_view text;
    std::size_t begin;
    std::size_t end;
};

std::vector<GrammarToken> lightGrammarTokens(std::string_view source)
{
    std::vector<GrammarToken> tokens;
    const auto word = [](unsigned char c) { return std::isalnum(c) || c == '_'; };
    for (std::size_t offset = 0; offset < source.size();) {
        const unsigned char character = source[offset];
        if (std::isspace(character)) { ++offset; continue; }
        if (character == '#' || source.substr(offset, 2) == "//") {
            const auto end = source.find('\n', offset);
            offset = end == std::string_view::npos ? source.size() : end + 1;
            continue;
        }
        if (source.substr(offset, 2) == "/*") {
            const auto end = source.find("*/", offset + 2);
            if (end == std::string_view::npos) throw std::runtime_error("Unclosed block comment in light grammar");
            offset = end + 2;
            continue;
        }
        const auto start = offset++;
        if (character == '"') {
            while (offset < source.size()) {
                const auto next = source[offset++];
                if (next == '\\' && offset < source.size()) ++offset;
                else if (next == '"') break;
            }
        } else if (word(character)) {
            while (offset < source.size() && word(source[offset])) ++offset;
        }
        tokens.push_back({source.substr(start, offset - start), start, offset});
    }
    return tokens;
}

std::size_t closingToken(const std::vector<GrammarToken>& tokens, std::size_t opening)
{
    int depth = 0;
    for (std::size_t index = opening; index < tokens.size(); ++index) {
        if (tokens[index].text == "(") ++depth;
        else if (tokens[index].text == ")" && --depth == 0) return index;
    }
    throw std::runtime_error("Unclosed parenthesis in light declaration");
}

class LightGrammarDeclaration {
public:
    LightGrammarDeclaration(const std::string& source, const std::string& name)
        : source_(source)
    {
        const auto tokens = lightGrammarTokens(source);
        for (std::size_t index = 0; index + 3 < tokens.size(); ++index) {
            if (tokens[index].text != "Light" || tokens[index + 1].text != "(") continue;
            const auto id = tokens[index + 2].text;
            if (id != name && id != ('"' + name + '"')) continue;
            if (end_) throw std::runtime_error("More than one Light declaration named: " + name);
            start_ = tokens[index].begin;
            end_ = tokens[closingToken(tokens, index + 1)].end;
        }
        if (!end_) throw std::runtime_error("Could not find Light(" + name + " ...) in scene");
    }

    std::string declaration() const { return source_.substr(start_, end_ - start_); }
    std::string replace(const std::string& light) const
    {
        return source_.substr(0, start_) + light + source_.substr(end_);
    }

    static void setField(std::string& light, std::string_view field, const std::string& value)
    {
        if (auto previous = findField(light, field))
            light.replace(previous->argumentBegin, previous->argumentEnd - previous->argumentBegin, value);
        else
            light.insert(light.size() - 1, " " + std::string(field) + "(" + value + ")");
    }

    static void setIntensity(std::string& light, const std::string& unit, const std::string& value)
    {
        for (const auto* previousUnit : {"lumens", "candela", "lux"})
            if (const auto previous = findField(light, previousUnit))
                light.erase(previous->begin, previous->end - previous->begin);
        setField(light, unit, value);
    }

private:
    struct FieldSpan { std::size_t begin, end, argumentBegin, argumentEnd; };

    static std::optional<FieldSpan> findField(const std::string& declaration, std::string_view field)
    {
        const auto tokens = lightGrammarTokens(declaration);
        for (std::size_t index = 3; index + 2 < tokens.size();) {
            if (tokens[index + 1].text != "(") { ++index; continue; }
            const auto end = closingToken(tokens, index + 1);
            if (tokens[index].text == field)
                return FieldSpan{tokens[index].begin, tokens[end].end, tokens[index + 1].end, tokens[end].begin};
            index = end + 1;
        }
        return std::nullopt;
    }

    const std::string& source_;
    std::size_t start_ = 0, end_ = 0;
};

struct LightCandidate {
    std::string name, sourcePath, sha;
    double complexity;
    Json parameters;
};

class LightCandidateSet {
public:
    explicit LightCandidateSet(const MultiImageManifest& manifest) : manifest_(manifest)
    {
        const auto explicitCandidates = readArray(manifest.document, "light_candidates");
        if (explicitCandidates.empty()) {
            add("provided-shared-light-rig", manifest.settings.baseScene, load(manifest.settings.baseScene), -1, {});
        }
        for (const auto& candidate : explicitCandidates) {
            if (!candidate.isObject()) throw std::runtime_error("light_candidates entries must be objects");
            const auto path = scenePath(candidate);
            add(readString(candidate, "name", path.stem().string()), path, load(path),
                readNumber(candidate, "complexity", -1), optional(candidate, "parameters"));
        }
        const auto& grid = optional(manifest.document, "light_search");
        const auto specifications = grid.isObject() ? Array{grid} : readArray(manifest.document, "light_search");
        for (std::size_t index = 0; index < specifications.size(); ++index)
            expand(specifications[index], index + 1);
    }

    const LightCandidate& named(const std::string& name) const { return candidates_.at(name); }
    const std::map<std::string, std::string>& sources() const { return sources_; }
    const std::set<fs::path>& sourcePaths() const { return paths_; }
    std::size_t size() const { return order_.size(); }

    Array batchCandidates(const Json& fov) const
    {
        Array result;
        for (const auto& name : order_) {
            const auto& candidate = named(name);
            result.push_back({Object{{"name", {name}}, {"scene", {candidate.sourcePath}},
                {"complexity", {candidate.complexity}}, {"fov", fov}}});
        }
        return result;
    }

private:
    fs::path scenePath(const Json& input) const
    {
        auto path = manifest_.inputPath(input, "scene", false);
        return path.empty() ? manifest_.settings.baseScene : path;
    }

    const std::string& load(const fs::path& path)
    {
        const auto found = files_.find(path);
        if (found != files_.end()) return found->second;
        return files_.emplace(path, readFile(path)).first->second;
    }

    void add(std::string name, const fs::path& path, const std::string& source, double complexity,
             Json parameters, const std::string& gridPrefix = {})
    {
        const auto hash = sha256(source);
        paths_.insert(path);
        if (!seenHashes_.insert(hash).second) return;
        if (!parameters.isNull() && !parameters.isObject()) throw std::runtime_error("Candidate parameters must be an object");
        if (!gridPrefix.empty()) name = gridPrefix + "-grid-" + hash.substr(0, 12);
        if (name.empty()) throw std::runtime_error("Light candidate name cannot be empty");
        if (candidates_.count(name)) {
            const auto prefix = name + "-" + hash.substr(0, 8);
            name = prefix;
            for (int suffix = 2; candidates_.count(name); ++suffix) name = prefix + "-" + std::to_string(suffix);
        }
        candidates_.emplace(name, LightCandidate{name, path.string(), hash, complexity,
            parameters.isNull() ? Json{Object{}} : std::move(parameters)});
        sources_.emplace(name, source);
        order_.push_back(name);
    }

    static Array gridValues(const Json& specification, const char* name, const Json& fallback = {})
    {
        const auto* configured = specification.optionalField(name);
        const auto& value = configured ? *configured : fallback;
        return value.isArray() ? value.arrayValue(name) : Array{value};
    }

    static std::string grammarNumber(const Json& value)
    {
        std::ostringstream text;
        text.imbue(std::locale::classic());
        text << std::setprecision(9) << value.numberValue("light search parameter");
        return text.str();
    }

    static std::string intensityNumber(const Json& value)
    {
        const auto number = value.numberValue("light intensity");
        const auto& token = value.numberToken;
        if (!token.empty() && token.find_first_of(".eE") == std::string::npos)
            return number == 0 ? "0" : token;

        // Preserve the old grid's distinction between JSON integers and
        // floating-point values because grammar text is hashed byte for byte.
        const auto magnitude = std::abs(number);
        const auto format = (magnitude == 0 || (magnitude >= 1e-4 && magnitude < 1e16))
            ? std::chars_format::fixed : std::chars_format::scientific;
        std::array<char, 64> buffer;
        const auto converted = std::to_chars(buffer.data(), buffer.data() + buffer.size(), number, format);
        if (converted.ec != std::errc{}) throw std::runtime_error("Could not format light intensity");
        std::string result(buffer.data(), converted.ptr);
        if (format == std::chars_format::fixed && result.find('.') == std::string::npos)
            result += ".0";
        return result;
    }

    static std::string fieldValue(const Json& value, std::size_t axis)
    {
        if (axis == 0) {
            const auto type = value.stringValue("types");
            std::string folded = type;
            std::transform(type.begin(), type.end(), folded.begin(), [](unsigned char c) { return std::tolower(c); });
            if (folded != "point" && folded != "directional" && folded != "spot" &&
                folded != "area" && folded != "rectangulararea" && folded != "rectarea")
                throw std::runtime_error("Unknown light type: " + type);
            return type;
        }
        if (axis == 4) {
            const auto unit = value.stringValue("intensity_units");
            if (unit != "lumens" && unit != "candela" && unit != "lux")
                throw std::runtime_error("Light intensity unit must be lumens, candela, or lux");
            return unit;
        }
        if (axis == 1 || axis == 2 || axis == 5) {
            const auto& values = value.arrayValue("light vector");
            if (values.size() != 3) throw std::runtime_error("Light vector needs three coordinates");
            return grammarNumber(values[0]) + " " + grammarNumber(values[1]) + " " + grammarNumber(values[2]);
        }
        if (value.numberValue("light intensity or range") < 0)
            throw std::runtime_error("Light intensity and range must be nonnegative");
        return axis == 3 ? intensityNumber(value) : grammarNumber(value);
    }

    void expand(const Json& specification, std::size_t index)
    {
        const auto id = specification.field("light_id").stringValue("light_id");
        const auto prefix = readString(specification, "name", "light-grid-" + std::to_string(index));
        if (id.empty() || prefix.empty()) throw std::runtime_error("Light search name and light_id must be nonempty");
        const auto path = scenePath(specification);
        const LightGrammarDeclaration grammar(load(path), id);
        const auto& lumens = optional(specification, "lumens");
        const std::array<Array, 7> axes{gridValues(specification, "types"), gridValues(specification, "positions"),
            gridValues(specification, "directions"), gridValues(specification, "intensities", lumens),
            gridValues(specification, "intensity_units", stringJson("lumens")),
            gridValues(specification, "colors"), gridValues(specification, "ranges")};
        const auto limit = readNumber(specification, "max_candidates", 256);
        if (limit < 1 || std::floor(limit) != limit || limit > 1000000)
            throw std::runtime_error("light_search max_candidates must be an integer from 1 to 1000000");
        std::size_t total = 1;
        std::array<std::vector<std::string>, 7> values;
        for (std::size_t axis = 0; axis < axes.size(); ++axis) {
            if (axes[axis].empty() || total > static_cast<std::size_t>(limit) / axes[axis].size())
                throw std::runtime_error("light_search grid is empty or exceeds max_candidates");
            total *= axes[axis].size();
            for (const auto& value : axes[axis]) {
                if (axis == 4 && value.isNull()) throw std::runtime_error("Light intensity unit cannot be null");
                values[axis].push_back(value.isNull() ? std::string{} : fieldValue(value, axis));
            }
        }
        const double complexity = readNumber(specification, "complexity", -1);
        const char* fields[] = {"type", "position", "direction", "intensity", "intensityUnit", "color", "range"};
        for (std::size_t iteration = 0; iteration < total; ++iteration) {
            std::array<std::size_t, 7> choice{};
            std::size_t ordinal = iteration;
            for (std::size_t axis = axes.size(); axis-- > 0;) {
                choice[axis] = ordinal % axes[axis].size();
                ordinal /= axes[axis].size();
            }
            auto light = grammar.declaration();
            Object parameters;
            for (std::size_t axis = 0; axis < axes.size(); ++axis) {
                if (axis == 3 || axes[axis][choice[axis]].isNull()) continue;
                if (axis == 4) {
                    if (axes[3][choice[3]].isNull()) continue;
                    grammar.setIntensity(light, values[4][choice[4]], values[3][choice[3]]);
                    parameters.emplace("intensity", axes[3][choice[3]]);
                } else grammar.setField(light, fields[axis], values[axis][choice[axis]]);
                parameters.emplace(fields[axis], axes[axis][choice[axis]]);
            }
            add({}, path, grammar.replace(light), complexity, {std::move(parameters)}, prefix);
        }
    }

    const MultiImageManifest& manifest_;
    std::map<fs::path, std::string> files_;
    std::set<fs::path> paths_;
    std::set<std::string> seenHashes_;
    std::map<std::string, LightCandidate> candidates_;
    std::map<std::string, std::string> sources_;
    std::vector<std::string> order_;
};

double median(std::vector<double> values)
{
    std::sort(values.begin(), values.end());
    const auto middle = values.size() / 2;
    return values.size() % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

struct LandmarkRay {
    glm::dvec2 coordinate;
    glm::dvec2 pixel;
};

struct LandmarkDiagnostics {
    Json perspective;
    Json reprojection;
};

LandmarkDiagnostics measureLandmarks(const Json& row, const FitView& view)
{
    const auto eye = readVector<3>(row.field("cameraEye"), "cameraEye");
    const auto look = readVector<3>(row.field("cameraLookAt"), "cameraLookAt");
    const auto forward = glm::normalize(look - eye);
    const glm::dvec3 worldUp = std::abs(forward.y) > 0.9999 ? glm::dvec3(0, 0, 1) : glm::dvec3(0, 1, 0);
    const auto right = glm::normalize(glm::cross(forward, worldUp));
    const auto up = glm::cross(right, forward);
    const auto& camera = row.field("cameraModel");
    const auto imageSize = readVector<2>(camera.field("imageSize"), "imageSize");
    const double focal = imageSize.y / (2 * std::tan(glm::radians(requiredNumber(camera, "verticalFovDegrees")) / 2));

    std::vector<LandmarkRay> rays;
    std::vector<double> residuals;
    double squaredResidual = 0;
    glm::dvec2 meanRay(0), meanPixel(0);
    for (const auto& mark : view.landmarks) {
        if (!mark.visible) continue;
        const auto relative = mark.world - eye;
        const double depth = glm::dot(relative, forward);
        if (depth <= 1e-6) continue;
        const glm::dvec2 ray(glm::dot(relative, right) / depth, -glm::dot(relative, up) / depth);
        const auto difference = imageSize * 0.5 + focal * ray - mark.pixel;
        squaredResidual += glm::dot(difference, difference);
        residuals.push_back(glm::length(difference));
        rays.push_back({ray, mark.pixel});
        meanRay += ray;
        meanPixel += mark.pixel;
    }
    const auto used = rays.size();
    const Object counts{{"used", countJson(used)}, {"ignored", countJson(view.landmarks.size() - used)}};
    Object perspective = counts;
    Object reprojection = counts;
    reprojection["status"] = stringJson(used ? "measured" : "no-visible-landmarks");
    if (used) {
        reprojection["reprojectionRmsPixels"] = {std::sqrt(squaredResidual / used)};
        reprojection["reprojectionMedianPixels"] = {median(residuals)};
    }
    if (used < 3) {
        perspective["status"] = stringJson("insufficient-visible-leg-landmarks");
        return {{std::move(perspective)}, {std::move(reprojection)}};
    }

    meanRay /= static_cast<double>(used);
    meanPixel /= static_cast<double>(used);
    double numerator = 0, denominator = 0;
    for (const auto& ray : rays) {
        const auto centered = ray.coordinate - meanRay;
        numerator += glm::dot(centered, ray.pixel - meanPixel);
        denominator += glm::dot(centered, centered);
    }
    if (denominator <= 1e-14 || numerator <= 0) {
        perspective["status"] = stringJson("degenerate-leg-landmark-configuration");
        return {{std::move(perspective)}, {std::move(reprojection)}};
    }
    const double fittedFocal = numerator / denominator;
    const double normalized = fittedFocal / imageSize.y;
    squaredResidual = 0;
    for (const auto& ray : rays) {
        const auto difference = meanPixel + fittedFocal * (ray.coordinate - meanRay) - ray.pixel;
        squaredResidual += glm::dot(difference, difference);
    }
    perspective["status"] = stringJson("measured");
    perspective["focalLengthPixels"] = {fittedFocal};
    perspective["normalizedFocalLength"] = {normalized};
    perspective["verticalFovDegrees"] = {glm::degrees(2 * std::atan(1 / (2 * normalized)))};
    perspective["reprojectionRmsPixels"] = {std::sqrt(squaredResidual / used)};
    perspective["cameraPerspectiveRelativeDisagreement"] = {std::abs(fittedFocal - focal) / focal};
    return {{std::move(perspective)}, {std::move(reprojection)}};
}

void addWarning(Array& warnings, const char* code, const char* message, Object details = {})
{
    details.emplace("code", stringJson(code));
    details.emplace("message", stringJson(message));
    warnings.push_back({std::move(details)});
}

Json scoreSummary(const Json& candidate, const Array& fitNames)
{
    return {Object{{"score", candidate.field("score")}, {"meanRgbError", candidate.field("meanRgbError")},
        {"meanFitSilhouetteIoU", candidate.field("meanFitSilhouetteIoU")}, {"silhouetteLoss", candidate.field("silhouetteLoss")},
        {"complexityPenalty", candidate.field("complexityPenalty")}, {"fitViewNames", {fitNames}},
        {"nativeRank", candidate.field("rank")}}};
}

const Array& candidateViews(const Json& candidate)
{
    return candidate.field("views").arrayValue("candidate.views");
}

const Json& lightModel(const Json& candidate)
{
    return candidateViews(candidate).at(0).field("metrics").field("lightModel");
}

struct SelectedViewEvidence {
    Array rows, fitNames;
    Object poses;
    std::vector<double> cameraFocals, legFocals, legFovs;
};

class ConsistencyReport {
public:
    ConsistencyReport(const MultiImageManifest& manifest, const LightCandidateSet& lights,
                      const std::string& meshHash, const fs::path& selectedPath)
        : manifest_(manifest), lights_(lights), settings_(manifest.settings), meshHash_(meshHash),
          selectedPath_(selectedPath)
    {}

    Json build(const Array& ranking) const
    {
        const auto& best = ranking.at(0);
        const auto& selected = lights_.named(best.field("candidate").stringValue("candidate"));
        Array warnings;
        auto evidence = readSelectedViews(best, selected);
        checkPerspective(evidence, warnings);
        const auto lightSignature = checkSharedFit(evidence.rows, warnings);
        checkLightAlternatives(ranking, warnings);
        Array candidates;
        for (const auto& candidate : ranking) {
            const auto& light = lights_.named(candidate.field("candidate").stringValue("candidate"));
            candidates.push_back({Object{
                {"lightModelName", {light.name}}, {"lightModelSha256", {light.sha}},
                {"fovDegrees", candidate.field("fovDegrees")}, {"complexity", candidate.field("complexity")},
                {"activeEmitterCount", lightModel(candidate).field("activeCount")},
                {"score", scoreSummary(candidate, evidence.fitNames)}}});
        }

        Object policy{{"sharedSceneGrammarSha256", {selected.sha}}, {"sharedLegModelSha256", {meshHash_}},
            {"sharedLightDefinition", lightSignature}, {"selectedLightHypothesis", {selected.name}},
            {"selectedLightHypothesisSha256", {selected.sha}}, {"selectedSceneGrammar", {selectedPath_.string()}},
            {"selectedLightParameters", selected.parameters}, {"lightHypothesisCount", countJson(lights_.size())},
            {"cameraProjection", stringJson("perspective")},
            {"cameraPolicy", stringJson("one shared vertical FOV, centered principal point, zero lens distortion; per-image extrinsics supplied or searched on a manifest camera helix")},
            {"occlusionPolicy", stringJson("exclude annotated occluded target pixels; screen-array depth buffer hides modeled rear geometry")},
            {"silhouettePolicy", stringJson("score_mask denotes the silhouette of the complete rendered target geometry; it is not a leg-only mask")}};
        if (!manifest_.settings.patchTexture.isNull())
            policy.emplace("patchTexture", manifest_.settings.patchTexture);
        Object perspective{{"verticalFovDegrees", best.field("fovDegrees")},
            {"normalizedFocalLength", {median(evidence.cameraFocals)}},
            {"source", stringJson("shared coarse-to-fine multi-view silhouette/RGB search")},
            {"perViewPoses", {std::move(evidence.poses)}},
            {"landmarkDerivedVerticalFovMedian", evidence.legFovs.empty() ? Json{} : Json{median(evidence.legFovs)}},
            {"landmarkViewCount", countJson(evidence.legFocals.size())}};
        return {Object{{"status", stringJson("measured multi-image screen-array consistency audit")},
            {"modelPolicy", {std::move(policy)}}, {"globalPerspective", {std::move(perspective)}},
            {"jointFitScore", scoreSummary(best, evidence.fitNames)}, {"candidateSummary", {std::move(candidates)}},
            {"views", {std::move(evidence.rows)}}, {"warnings", {std::move(warnings)}}}};
    }

private:
    SelectedViewEvidence readSelectedViews(const Json& best, const LightCandidate& selected) const
    {
        const auto& rendered = candidateViews(best);
        if (rendered.size() != manifest_.views.size())
            throw std::runtime_error("Selected model lacks results for one or more views");
        SelectedViewEvidence evidence;
        for (std::size_t index = 0; index < rendered.size(); ++index) {
            const auto& view = manifest_.views[index];
            const auto& result = rendered[index];
            if (view.name != result.field("name").stringValue("view.name"))
                throw std::runtime_error("Selected results do not match the manifest view order");
            const auto& metrics = result.field("metrics");
            auto diagnostics = measureLandmarks(metrics, view);
            auto row = std::get<Object>(metrics.value);
            row["name"] = {view.name};
            row["role"] = {view.role};
            row["meanRgbError"] = metrics.field("mean_linear_rgb_error");
            row["rgbPixelCoverage"] = metrics.field("rgb_pixel_coverage");
            row["legLandmarkCount"] = countJson(view.landmarks.size());
            row["cameraPoseSource"] = stringJson(view.searchPose ? "camera_helix_search" : "manifest_initial");
            if (!view.patchMask.empty()) row["patchMaskSource"] = {view.patchMask};
            row["occlusionMaskSource"] = view.occlusionMask.empty() ? Json{} : Json{view.occlusionMask};
            row["scoreMaskSource"] = view.scoreMask.empty() ? Json{} : Json{view.scoreMask};
            row["cameraPoseFitScore"] = result.field("poseScore");
            row["legPerspective"] = diagnostics.perspective;
            row["cameraLandmarkReprojection"] = diagnostics.reprojection;
            row["sharedSceneGrammarSha256"] = {selected.sha};
            row["sharedLegModelSha256"] = {meshHash_};
            if (view.role == "fit") evidence.fitNames.push_back({view.name});
            evidence.cameraFocals.push_back(requiredNumber(metrics.field("cameraModel"), "normalizedFocalLength"));
            if (readString(diagnostics.perspective, "status") == "measured") {
                evidence.legFocals.push_back(requiredNumber(diagnostics.perspective, "normalizedFocalLength"));
                evidence.legFovs.push_back(requiredNumber(diagnostics.perspective, "verticalFovDegrees"));
            }
            evidence.poses.emplace(view.name, Json{Object{
                {"source", row.at("cameraPoseSource")}, {"eye", metrics.field("cameraEye")},
                {"lookAt", metrics.field("cameraLookAt")}, {"selectedHelixIndex", metrics.field("cameraPoseIndex")},
                {"poseFitScore", result.field("poseScore")}, {"landmarkReprojection", diagnostics.reprojection}}});
            evidence.rows.push_back({std::move(row)});
        }
        return evidence;
    }

    void checkPerspective(const SelectedViewEvidence& evidence, Array& warnings) const
    {
        if (evidence.legFocals.empty())
            addWarning(warnings, "CAMERA_INTRINSICS_UNVERIFIED",
                "No view provided enough visible, nondegenerate chair/leg landmarks to independently check the shared FOV; the reported FOV is selected by joint silhouette and RGB fit.");
        for (std::size_t index = 0; index < evidence.rows.size(); ++index) {
            const auto& view = manifest_.views[index];
            const auto& row = evidence.rows[index];
            const auto& measure = row.field("legPerspective");
            const Object namedView{{"view", {view.name}}};
            if (view.role == "fit" && !view.searchPose)
                addWarning(warnings, "CAMERA_POSE_ASSUMED", "This fit view uses its supplied camera pose without camera-helix search.", namedView);
            if (view.searchPose && view.scoreMask.empty() && requiredNumber(measure, "used") == 0)
                addWarning(warnings, "CAMERA_POSE_WEAKLY_CONSTRAINED",
                    "Camera-helix candidates were selected without a target silhouette mask or visible landmarks; appearance alone may confound pose with lighting/material.", namedView);
            if (readString(measure, "status") == "measured") {
                const double disagreement = requiredNumber(measure, "cameraPerspectiveRelativeDisagreement");
                if (disagreement > settings_.cameraTolerance)
                    addWarning(warnings, "LEG_CAMERA_PERSPECTIVE_CONFLICT",
                        "Visible leg correspondences imply a focal perspective inconsistent with this camera.",
                        {{"view", {view.name}}, {"relativeDisagreement", {disagreement}}});
            } else if (!view.landmarks.empty())
                addWarning(warnings, "LEG_PERSPECTIVE_UNRESOLVED",
                    "Too few unoccluded leg landmarks or degenerate geometry to estimate perspective.",
                    {{"view", {view.name}}, {"measurement", measure}});
            if (view.occlusionMask.empty())
                addWarning(warnings, "OCCLUSION_ANNOTATION_MISSING",
                    "No target occlusion mask was supplied; only modeled depth-buffer occlusion was applied.", namedView);
            if (view.scoreMask.empty())
                addWarning(warnings, "TARGET_SILHOUETTE_MASK_MISSING",
                    "No complete target silhouette score mask was supplied; silhouette fit quality cannot be assessed for this view.", namedView);
        }

        if (!evidence.legFocals.empty()) {
            const double center = median(evidence.legFocals);
            double spread = 0;
            for (const auto focal : evidence.legFocals)
                spread = std::max(spread, std::abs(focal - center) / std::max(std::abs(center), 1e-12));
            if (spread > settings_.cameraTolerance)
                addWarning(warnings, "CAMERA_INTRINSICS_CONFLICT", "Visible chair/leg landmarks do not support the shared FOV within tolerance.",
                    {{"relativeNormalizedFocalSpread", {spread}}, {"globalNormalizedFocalLength", {center}}});
        }
    }

    Json checkSharedFit(const Array& rows, Array& warnings) const
    {
        std::set<std::string> signatures, sceneHashes, meshHashes;
        std::vector<double> ious;
        Object perViewIou, perViewRgb;
        std::set<std::string> unsupported, shadows;
        bool poorRgb = false;
        for (const auto& row : rows) {
            const auto name = row.field("name").stringValue("view.name");
            signatures.insert(batchJsonText({Object{{"model", row.field("lightModel")}, {"lights", row.field("lights")}}}));
            sceneHashes.insert(row.field("sharedSceneGrammarSha256").stringValue("scene hash"));
            meshHashes.insert(row.field("sharedLegModelSha256").stringValue("mesh hash"));
            const auto& iou = row.field("silhouette_iou");
            perViewIou.emplace(name, iou);
            if (!iou.isNull()) ious.push_back(iou.numberValue("silhouette_iou"));
            if (requiredNumber(row, "visual_distance_pixels") == 0)
                addWarning(warnings, "APPEARANCE_UNCONSTRAINED", "No visible pixels could be compared for appearance.", {{"view", {name}}});
            if (readString(row, "role") == "fit") {
                const auto& rgb = row.field("meanRgbError");
                perViewRgb.emplace(name, rgb);
                poorRgb |= rgb.numberValue("meanRgbError") > settings_.maximumRgb;
            }
            for (const auto& light : row.field("lights").arrayValue("lights")) {
                const auto type = readString(light, "type");
                const auto emitter = readString(light, "name");
                if (type != "point" && type != "directional") unsupported.insert(emitter);
                if (light.field("castsShadow").boolValue("castsShadow", false)) shadows.insert(emitter);
            }
        }
        if (signatures.size() != 1)
            addWarning(warnings, "SHARED_LIGHT_MODEL_CONFLICT", "The per-view light definitions differ; a shared light model was not maintained.",
                {{"distinctDefinitions", countJson(signatures.size())}});
        if (sceneHashes.size() != 1) addWarning(warnings, "SCENE_GRAMMAR_CONFLICT", "Views were not scored with one scene grammar.");
        if (meshHashes.size() != 1) addWarning(warnings, "LEG_MODEL_CONFLICT", "Views were not scored with the same leg geometry model.");
        if (!ious.empty()) {
            const auto [minimum, maximum] = std::minmax_element(ious.begin(), ious.end());
            if (*minimum < settings_.minimumIou || *maximum - *minimum > settings_.maximumIouSpread)
                addWarning(warnings, "SHARED_GEOMETRY_CROSS_VIEW_INCONSISTENCY",
                    "The shared rendered geometry does not explain all supplied target silhouette masks consistently.",
                    {{"perViewIoU", {std::move(perViewIou)}}, {"minimumRequiredIoU", {settings_.minimumIou}},
                     {"maximumAllowedIouRange", {settings_.maximumIouSpread}}});
        }
        if (poorRgb)
            addWarning(warnings, "SHARED_LIGHT_MODEL_POOR_FIT",
                "At least one fit view has high linear-RGB residual under the selected shared light/material model; this may indicate mixed capture lighting, camera/material mismatch, or unsupported emitter geometry.",
                {{"maximumAllowedMeanLinearRgbError", {settings_.maximumRgb}}, {"perViewMeanRgbError", {std::move(perViewRgb)}}});
        const auto emitterList = [](const std::set<std::string>& names) {
            Array values;
            for (const auto& name : names) values.push_back({name});
            return Json{std::move(values)};
        };
        if (!unsupported.empty())
            addWarning(warnings, "CPU_LIGHT_TYPE_UNSUPPORTED", "The CPU scorer does not evaluate these emitters.",
                {{"emitters", emitterList(unsupported)}});
        if (!shadows.empty())
            addWarning(warnings, "CPU_SELF_SHADOW_UNSUPPORTED", "The CPU scorer does not evaluate light cast self-shadowing.",
                {{"emitters", emitterList(shadows)}});
        return signatures.size() == 1 ? Json{*signatures.begin()} : Json{};
    }

    void checkLightAlternatives(const Array& ranking, Array& warnings) const
    {
        if (lights_.size() == 1) {
            addWarning(warnings, "LIGHT_MODEL_NOT_IDENTIFIED",
                "Only one shared light grammar was supplied; the light family was audited but not compared against alternatives.");
            return;
        }
        reportUnsupportedAlternatives(ranking, warnings);
        const double best = requiredNumber(ranking.front(), "score");
        const double limit = best + std::max(1e-6, 0.02 * std::abs(best));
        Array near;
        std::set<std::string> names, families;
        for (const auto& candidate : ranking) {
            if (requiredNumber(candidate, "score") > limit) break;
            const auto& name = candidate.field("candidate");
            const auto& family = lightModel(candidate).field("family");
            names.insert(name.stringValue("candidate"));
            families.insert(family.stringValue("family"));
            near.push_back({Object{{"name", name}, {"family", family}, {"score", candidate.field("score")},
                                   {"fovDegrees", candidate.field("fovDegrees")}}});
        }
        if (names.size() > 1)
            addWarning(warnings, families.size() > 1 ? "LIGHT_TYPE_AMBIGUOUS" : "LIGHT_PARAMETERS_AMBIGUOUS",
                "Multiple shared light hypotheses score within the configured near-best band.", {{"nearBestModels", {std::move(near)}}});
    }

    static void reportUnsupportedAlternatives(const Array& ranking, Array& warnings)
    {
        const auto winner = readString(ranking.front(), "candidate");
        Object affected;
        std::set<std::string> inspected;
        for (const auto& candidate : ranking) {
            const auto name = readString(candidate, "candidate");
            if (name == winner || !inspected.insert(name).second) continue;
            Array emitters;
            const auto& metrics = candidateViews(candidate).front().field("metrics");
            for (const auto& light : metrics.field("lights").arrayValue("lights")) {
                const auto type = readString(light, "type");
                if ((type != "point" && type != "directional") ||
                    light.field("castsShadow").boolValue("castsShadow", false))
                    emitters.push_back(light.field("name"));
            }
            if (!emitters.empty()) affected.emplace(name, Json{std::move(emitters)});
        }
        if (!affected.empty())
            addWarning(warnings, "CPU_ALTERNATIVE_LIGHT_FEATURE_UNSUPPORTED",
                "Some candidate rigs request emitter types or light cast shadows that the CPU scorer cannot evaluate.",
                {{"candidateEmitters", {std::move(affected)}}});
    }

    const MultiImageManifest& manifest_;
    const LightCandidateSet& lights_;
    const MultiImageFitSettings& settings_;
    const std::string& meshHash_;
    const fs::path& selectedPath_;
};

class StagedFitOutput {
public:
    StagedFitOutput(const fs::path& destination, const std::string& bytes)
        : destination_(destination)
    {
        std::string pattern = (destination.parent_path() / ".screen-array-XXXXXX").string();
        const int descriptor = ::mkstemp(pattern.data());
        if (descriptor == -1) throw std::runtime_error("Could not stage output: " + destination.string());
        temporary_ = pattern;
        std::FILE* output = ::fdopen(descriptor, "wb");
        if (!output) {
            ::close(descriptor);
            discard();
            throw std::runtime_error("Could not open staged output: " + destination.string());
        }
        const bool written = std::fwrite(bytes.data(), 1, bytes.size(), output) == bytes.size();
        const bool closed = std::fclose(output) == 0;
        if (!written || !closed) {
            discard();
            throw std::runtime_error("Could not write staged output: " + destination.string());
        }
    }

    StagedFitOutput(const StagedFitOutput&) = delete;
    StagedFitOutput& operator=(const StagedFitOutput&) = delete;
    ~StagedFitOutput() { discard(); }

    void publish()
    {
        fs::rename(temporary_, destination_);
        temporary_.clear();
    }

private:
    void discard() noexcept
    {
        if (!temporary_.empty()) {
            std::error_code error;
            fs::remove(temporary_, error);
        }
    }

    fs::path destination_, temporary_;
};

class OutputDirectoryLock {
public:
    explicit OutputDirectoryLock(const fs::path& directory)
    {
        descriptor_ = ::open(directory.c_str(), O_RDONLY | O_DIRECTORY | O_CLOEXEC);
        if (descriptor_ < 0) throw std::runtime_error("Could not open output directory");
        int result;
        do { result = ::flock(descriptor_, LOCK_EX); } while (result != 0 && errno == EINTR);
        if (result != 0) {
            ::close(descriptor_);
            throw std::runtime_error("Could not lock output directory");
        }
    }

    OutputDirectoryLock(const OutputDirectoryLock&) = delete;
    OutputDirectoryLock& operator=(const OutputDirectoryLock&) = delete;
    ~OutputDirectoryLock() { ::close(descriptor_); }

private:
    int descriptor_;
};

class FitOutputFiles {
public:
    FitOutputFiles(const MultiImageManifest& manifest, const LightCandidateSet& lights,
                   const fs::path& manifestPath)
        : reportPath(manifest.settings.output),
          grammarPath(reportPath.parent_path() / (reportPath.stem().string() + ".selected-light.p3d"))
    {
        std::set<fs::path> inputs = lights.sourcePaths();
        inputs.insert(fs::canonical(manifestPath));
        inputs.insert(manifest.settings.mesh);
        inputs.insert(manifest.settings.baseScene);
        if (!manifest.settings.registry.empty()) inputs.insert(manifest.settings.registry);
        if (!manifest.settings.patchTexture.isNull())
            inputs.insert(manifest.settings.patchTexture.field("image").stringValue("image"));
        for (const auto& view : manifest.views)
            for (const auto& path : {view.image, view.scoreMask, view.occlusionMask, view.patchMask})
                if (!path.empty()) inputs.insert(path);

        if (sameFile(reportPath, grammarPath)) throw std::runtime_error("Report and grammar must use distinct output files");
        for (const auto& target : {reportPath, grammarPath}) {
            ensureFileTarget(target);
            for (const auto& input : inputs)
                if (sameFile(input, target)) throw std::runtime_error("Output would overwrite an input: " + target.string());
        }
    }

    void publish(const Json& report, const std::string& grammar) const
    {
        fs::create_directories(reportPath.parent_path());
        const OutputDirectoryLock lock(reportPath.parent_path());
        ensureFileTarget(reportPath);
        ensureFileTarget(grammarPath);
        StagedFitOutput stagedReport(reportPath, batchJsonText(report) + "\n");
        StagedFitOutput stagedGrammar(grammarPath, grammar);
        std::unique_ptr<StagedFitOutput> previousGrammar;
        if (fs::exists(grammarPath))
            previousGrammar = std::make_unique<StagedFitOutput>(grammarPath, readFile(grammarPath));
        stagedGrammar.publish();
        try {
            stagedReport.publish();
        } catch (...) {
            if (previousGrammar) previousGrammar->publish();
            else fs::remove(grammarPath);
            throw;
        }
    }

    const fs::path reportPath, grammarPath;

private:
    static bool sameFile(const fs::path& left, const fs::path& right)
    {
        return left == right || (fs::exists(left) && fs::exists(right) && fs::equivalent(left, right));
    }

    static void ensureFileTarget(const fs::path& path)
    {
        const auto type = fs::symlink_status(path).type();
        if (type != fs::file_type::not_found && type != fs::file_type::regular)
            throw std::runtime_error("Expected a regular output file: " + path.string());
    }
};

Json batchDocument(const MultiImageManifest& manifest, const LightCandidateSet& lights)
{
    const auto& settings = manifest.settings;
    Array views;
    for (const auto& view : manifest.views) views.push_back({view.batchFields});
    const Json fov{Object{{"min", {settings.minimumFov}}, {"max", {settings.maximumFov}}, {"step", {settings.coarseStep}}}};
    Object document{
        {"mesh", {settings.mesh.string()}}, {"material", {settings.material}}, {"fov", fov},
        {"views", {std::move(views)}}, {"candidates", {lights.batchCandidates(fov)}},
        {"score_policy", {Object{{"silhouette_weight", {settings.silhouetteWeight}},
            {"complexity_weight", {settings.complexityWeight}}, {"pose_rgb_weight", {settings.poseRgbWeight}}}}},
        {"search_schedule", {Object{{"minimum_fov", {settings.minimumFov}}, {"maximum_fov", {settings.maximumFov}},
            {"coarse_step", {settings.coarseStep}}, {"fine_step", {settings.fineStep}}}}}};
    if (!settings.baseColor.isNull()) document.emplace("base_color", settings.baseColor);
    if (!settings.patchTexture.isNull()) document.emplace("patch_texture", settings.patchTexture);
    return {std::move(document)};
}

} // namespace

int runScreenArrayMultiImage(const char* manifestPath, std::ostream& summary)
{
    const MultiImageManifest manifest(manifestPath);
    const auto& settings = manifest.settings;
    std::optional<sor_matte::Registry> registry;
    if (!settings.registry.empty()) {
        std::ifstream input(settings.registry);
        if (!input) throw std::runtime_error("Could not open the SOR material registry");
        registry = sor_matte::Registry::read(input);
    }
    const sor_matte::ScopedRegistry selectedRegistry(registry ? &*registry : nullptr);
    const LightCandidateSet lights(manifest);
    const FitOutputFiles outputs(manifest, lights, manifestPath);
    const std::string meshSource = readFile(settings.mesh);
    const std::string meshHash = sha256(meshSource);
    const auto result = runScreenArrayBatch(batchDocument(manifest, lights), lights.sources(), meshSource);
    const auto& ranking = result.field("ranked").arrayValue("ranked");
    if (ranking.empty()) throw std::runtime_error("Multi-image search produced no ranked candidates");
    const auto selected = ranking.front().field("candidate").stringValue("candidate");
    const auto report = ConsistencyReport(manifest, lights, meshHash, outputs.grammarPath).build(ranking);
    outputs.publish(report, lights.sources().at(selected));
    writeBatchJson(summary, {Object{{"output", {outputs.reportPath.string()}},
        {"selectedSceneGrammar", {outputs.grammarPath.string()}}, {"selectedLightHypothesis", {selected}},
        {"jointFitScore", report.field("jointFitScore")}, {"globalPerspective", report.field("globalPerspective")},
        {"warnings", report.field("warnings")}}});
    summary << '\n';
    return 0;
}

std::vector<double> screenArrayCurveOwners(const std::vector<double>& triangles,
                                           const std::vector<double>& probes)
{
    return fitlab::curveVisibility(triangles, probes);
}
