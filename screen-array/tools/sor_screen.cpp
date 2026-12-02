#include "Context.h"
#include "GrammarRuntime.h"
#include "grammar.h"
#include "imgui_render.h"
#include "lighting/model/LightingSceneDefinition.h"
#include "sor/MatteRegistry.h"
#include "stbimage/stb_image.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <memory>
#include <optional>
#include <random>
#include <sstream>
#include <stdexcept>
#include <utility>
#include <vector>

std::mt19937_64 grammar_rng;
void debugout(const std::string&) {}
void errorout(std::string message) { std::cerr << message << '\n'; }

namespace {
struct PerspectiveCamera {
    PerspectiveCamera(glm::dvec3 position, glm::dvec3 lookAt, float verticalFov)
        : eye(position), fieldOfView(verticalFov)
    {
        const auto direction = lookAt - eye;
        const double length = glm::length(direction);
        if (!std::isfinite(length) || length <= 0 || !(verticalFov > 0 && verticalFov < 179)) {
            throw std::runtime_error("Camera needs distinct finite positions and a vertical FOV between 0 and 179 degrees");
        }
        forward = direction / length;
        const glm::dvec3 worldUp = std::abs(forward.y) > 0.9999f
            ? glm::dvec3(0, 0, 1) : glm::dvec3(0, 1, 0);
        right = glm::normalize(glm::cross(forward, worldUp));
        up = glm::cross(right, forward);
    }

    double depth(glm::dvec3 point) const { return glm::dot(point - eye, forward); }

    glm::dvec3 eye, forward, right, up;
    float fieldOfView;
};

struct CameraHelixParameters {
    double lookAtRadius = 0;
    double pitchPerTurn = 0;
    double cameraRadiusStart = 0;
    double radiusStep = 0;
    double thetaStepDegrees = 0;
    double startThetaDegrees = 0;
    double phaseDegrees = 0;
    int stepsPerTurn = 0;
};

struct CameraPoseAudit {
    PerspectiveCamera camera;
    glm::dvec3 lookAt;
    int helixTurn = -1;
    double thetaDegrees = 0;
    double cameraRadius = 0;
};

CameraPoseAudit cameraPoseForIndex(const CameraHelixParameters& helix,
                                   glm::dvec3 initialEye, glm::dvec3 lookAtCenter,
                                   float fieldOfView, int index)
{
    if (index < 0) throw std::runtime_error("Camera helix index cannot be negative");
    const int turn = index / helix.stepsPerTurn;
    const int stepInTurn = index % helix.stepsPerTurn;
    const double thetaDegrees = helix.startThetaDegrees + index * helix.thetaStepDegrees;
    const double theta = glm::radians(thetaDegrees);
    const double lookAtY = lookAtCenter.y + helix.pitchPerTurn *
        (static_cast<double>(turn) + static_cast<double>(stepInTurn) / helix.stepsPerTurn);
    const glm::dvec3 lookAt(
        lookAtCenter.x + helix.lookAtRadius * std::cos(theta),
        lookAtY,
        lookAtCenter.z + helix.lookAtRadius * std::sin(theta));
    const double cameraRadius = helix.cameraRadiusStart - turn * helix.radiusStep;
    if (!std::isfinite(cameraRadius) || cameraRadius <= 0)
        throw std::runtime_error("Camera helix radius reached zero; shorten the sequence or reduce dR");
    const double cameraTheta = theta + glm::radians(helix.phaseDegrees);
    const glm::dvec3 initialOffset = initialEye - lookAtCenter;
    const double initialDistance = glm::length(initialOffset);
    if (!std::isfinite(initialDistance) || initialDistance <= 0)
        throw std::runtime_error("Camera helix needs distinct initial eye and look-at positions");
    const double elevation = std::asin(std::clamp(initialOffset.y / initialDistance, -1.0, 1.0));
    const double horizontalRadius = cameraRadius * std::cos(elevation);
    const glm::dvec3 eye(
        lookAt.x + horizontalRadius * std::cos(cameraTheta),
        lookAt.y + cameraRadius * std::sin(elevation),
        lookAt.z + horizontalRadius * std::sin(cameraTheta));
    PerspectiveCamera camera(eye, lookAt, fieldOfView);
    return {camera, lookAt, turn, thetaDegrees, cameraRadius};
}

struct ScreenSample {
    float depth = std::numeric_limits<float>::infinity();
    glm::vec3 position{};
    glm::vec3 normal{};
    const sor_matte::Material* material = nullptr;
};

// CPU translation of sor_oren_nayar from SOR M2.1B.
float matteResponse(glm::vec3 normal, glm::vec3 light, glm::vec3 view, float degrees)
{
    const float nl = std::clamp(glm::dot(normal, light), 0.0f, 1.0f);
    const float nv = std::clamp(glm::dot(normal, view), 0.0f, 1.0f);
    if (nl == 0 || nv == 0) return 0;
    const float sigma = glm::radians(degrees);
    const float square = sigma * sigma;
    const float a = 1 - 0.5f * square / (square + 0.33f);
    const float b = 0.45f * square / (square + 0.09f);
    const float tangent = std::max(glm::dot(light, view) - nl * nv, 0.0f);
    return a * nl + b * tangent * nl / std::max(nl, nv);
}

using Triangle = std::array<glm::dvec3, 3>;

std::vector<Triangle> readTriangleMesh(const std::string& path)
{
    std::ifstream input(path);
    if (!input) throw std::runtime_error("Could not open triangle OBJ: " + path);
    std::vector<glm::dvec3> vertices;
    std::vector<Triangle> triangles;
    for (std::string line; std::getline(input, line);) {
        std::istringstream row(line);
        std::string kind;
        row >> kind;
        if (kind == "v") {
            glm::dvec3 vertex;
            if (!(row >> vertex.x >> vertex.y >> vertex.z) ||
                !std::isfinite(vertex.x) || !std::isfinite(vertex.y) || !std::isfinite(vertex.z))
                throw std::runtime_error("Invalid OBJ vertex");
            vertices.push_back(vertex);
        } else if (kind == "f") {
            Triangle triangle;
            for (auto& vertex : triangle) {
                std::size_t index = 0;
                if (!(row >> index) || index == 0 || index > vertices.size())
                    throw std::runtime_error("Expected positive vertex indices in triangle OBJ");
                vertex = vertices[index - 1];
            }
            std::string extra;
            if (row >> extra && extra.front() != '#')
                throw std::runtime_error("Expected triangle faces in OBJ");
            triangles.push_back(triangle);
        }
    }
    if (input.bad() || triangles.empty()) throw std::runtime_error("Could not read any OBJ triangles");
    return triangles;
}

class ScreenArray {
public:
    ScreenArray(int width, int height, const PerspectiveCamera& camera)
        : width_(width), height_(height), camera_(camera),
          focalLength_(height / (2 * std::tan(glm::radians(static_cast<double>(camera.fieldOfView)) / 2))),
          cells_(static_cast<std::size_t>(width) * height) {}

    void sample(const SceneGenerationContext& scene)
    {
        const auto cube = build_base_vertex_data();
        for (const auto& instance : scene.primitive_instances) {
            if (instance.removed) continue;
            const auto* matte = sor_matte::lookup(instance.material_name);
            std::vector<float> vertices;
            scene.buildInstanceBuffer(instance, cube.data(), &vertices);
            if (vertices.size() % 24 != 0) throw std::runtime_error("Invalid triangle buffer");
            for (std::size_t i = 0; i < vertices.size(); i += 24) {
                const auto point = [&](std::size_t j) {
                    return glm::vec3(vertices[j], vertices[j + 1], vertices[j + 2]);
                };
                sampleTriangle(point(i), point(i + 8), point(i + 16), matte);
            }
        }
    }

    void sampleMesh(const std::vector<Triangle>& triangles, const sor_matte::Material* material)
    {
        for (const auto& triangle : triangles)
            sampleTriangle(triangle[0], triangle[1], triangle[2], material);
    }

    const ScreenSample& at(int x, int y) const { return cells_[y * width_ + x]; }

private:
    static double cross(glm::dvec2 a, glm::dvec2 b) { return a.x * b.y - a.y * b.x; }

    glm::dvec2 project(glm::dvec3 p) const
    {
        const auto relative = p - camera_.eye;
        const double perspectiveScale = focalLength_ / camera_.depth(p);
        return {width_ / 2.0f + glm::dot(relative, camera_.right) * perspectiveScale,
                height_ / 2.0f - glm::dot(relative, camera_.up) * perspectiveScale};
    }

    void sampleTriangle(glm::dvec3 a, glm::dvec3 b, glm::dvec3 c, const sor_matte::Material* matte)
    {
        constexpr double nearDepth = 0.001;
        const std::array<glm::dvec3, 3> triangle{a, b, c};
        std::array<glm::dvec3, 4> polygon;
        int count = 0;
        for (int i = 0; i < 3; ++i) {
            const auto start = triangle[(i + 2) % 3], end = triangle[i];
            const double startDepth = camera_.depth(start), endDepth = camera_.depth(end);
            if ((startDepth >= nearDepth) != (endDepth >= nearDepth)) {
                polygon[count++] = start + (end - start) * ((nearDepth - startDepth) / (endDepth - startDepth));
            }
            if (endDepth >= nearDepth) polygon[count++] = end;
        }
        for (int i = 1; i + 1 < count; ++i) sampleClippedTriangle(polygon[0], polygon[i], polygon[i + 1], matte);
    }

    void sampleClippedTriangle(glm::dvec3 a, glm::dvec3 b, glm::dvec3 c, const sor_matte::Material* matte)
    {
        const auto pa = project(a), pb = project(b), pc = project(c);
        const double inverseA = 1 / camera_.depth(a);
        const double inverseB = 1 / camera_.depth(b);
        const double inverseC = 1 / camera_.depth(c);
        const double area = cross(pb - pa, pc - pa);
        if (!std::isfinite(area) || std::abs(area) < 1e-8f) return;
        const auto low = glm::max(glm::min(pa, glm::min(pb, pc)), glm::dvec2(0));
        const auto high = glm::min(glm::max(pa, glm::max(pb, pc)), glm::dvec2(width_, height_));
        if (low.x >= high.x || low.y >= high.y) return;
        auto normal = glm::normalize(glm::cross(b - a, c - a));
        if (glm::dot(normal, camera_.eye - a) < 0) normal = -normal;
        for (int y = static_cast<int>(low.y); y < std::ceil(high.y); ++y) {
            for (int x = static_cast<int>(low.x); x < std::ceil(high.x); ++x) {
                const glm::dvec2 p{x + 0.5, y + 0.5};
                const double v = cross(p - pa, pc - pa) / area;
                const double w = cross(pb - pa, p - pa) / area;
                const double u = 1 - v - w;
                if (u < 0 || v < 0 || w < 0) continue;
                const double depth = 1 / (u * inverseA + v * inverseB + w * inverseC);
                auto& cell = cells_[y * width_ + x];
                if (depth < cell.depth) {
                    const auto position = depth * (u * inverseA * a + v * inverseB * b + w * inverseC * c);
                    cell = {static_cast<float>(depth), glm::vec3(position), glm::vec3(normal), matte};
                }
            }
        }
    }

    int width_, height_;
    const PerspectiveCamera& camera_;
    double focalLength_;
    std::vector<ScreenSample> cells_;
};

float readVariable(const GrammarDocument& grammar, const std::string& name, float fallback)
{
    GrammarRuntimeVariableSnapshot value;
    return getGrammarRuntimeVariableSnapshot(&grammar, name, &value) ? value.value : fallback;
}

std::optional<float> readOptionalVariable(const GrammarDocument& grammar, const std::string& name)
{
    GrammarRuntimeVariableSnapshot value;
    if (!getGrammarRuntimeVariableSnapshot(&grammar, name, &value)) return std::nullopt;
    return value.value;
}

float linear(unsigned char channel)
{
    const float s = channel / 255.0f;
    return s <= 0.04045f ? s / 12.92f : std::pow((s + 0.055f) / 1.055f, 2.4f);
}

class SurfaceResponseParameters {
public:
    SurfaceResponseParameters(std::optional<float> sigmaDegrees, std::optional<float> ambientGain)
        : sigmaDegrees_(sigmaDegrees), ambientGain_(ambientGain)
    {
        if (sigmaDegrees_ && (!std::isfinite(*sigmaDegrees_) || *sigmaDegrees_ < 0 || *sigmaDegrees_ > 90))
            throw std::runtime_error("surfaceSigma must be between 0 and 90 degrees");
        if (ambientGain_ && (!std::isfinite(*ambientGain_) || *ambientGain_ < 0 || *ambientGain_ > 10))
            throw std::runtime_error("surfaceAmbient must be between 0 and 10");
    }

    float sigmaDegrees(const ScreenSample& cell) const
    {
        return sigmaDegrees_.value_or(cell.material ? cell.material->sigma : 0);
    }

    float ambientGain(const ScreenSample& cell) const
    {
        return ambientGain_.value_or(cell.material ? cell.material->ambient : 0.05f);
    }

    const std::optional<float>& sigmaOverride() const { return sigmaDegrees_; }
    const std::optional<float>& ambientOverride() const { return ambientGain_; }

private:
    std::optional<float> sigmaDegrees_;
    std::optional<float> ambientGain_;
};

class WorldSpaceTriplanarTexture {
public:
    explicit WorldSpaceTriplanarTexture(const std::string& path)
        : pixels_(nullptr, stbi_image_free)
    {
        int channels = 0;
        if (!stbi_info(path.c_str(), &width_, &height_, &channels) || width_ <= 0 || height_ <= 0 ||
            static_cast<long long>(width_) * height_ > 16000000)
            throw std::runtime_error("Expected a texture image with at most 16 million pixels");
        pixels_.reset(stbi_load(path.c_str(), &width_, &height_, &channels, 3));
        if (!pixels_) throw std::runtime_error("Could not decode texture image");
    }

    glm::vec3 apply(glm::vec3 baseColor, glm::vec3 position, glm::vec3 normal,
                    float period, float strength) const
    {
        if (strength == 0) return baseColor;
        const glm::vec3 detail = sampleTriplanar(position, normal, period);
        const glm::vec3 modulation = glm::max(glm::vec3(0),
            glm::vec3(1) + strength * (2.0f * detail - glm::vec3(1)));
        return baseColor * modulation;
    }

private:
    static int wrapIndex(int index, int extent)
    {
        index %= extent;
        return index < 0 ? index + extent : index;
    }

    glm::vec3 texel(int x, int y) const
    {
        const auto* pixel = pixels_.get() + (wrapIndex(y, height_) * width_ + wrapIndex(x, width_)) * 3;
        return {linear(pixel[0]), linear(pixel[1]), linear(pixel[2])};
    }

    glm::vec3 sampleWrapped(glm::vec2 uv) const
    {
        const glm::vec2 wrapped = glm::fract(uv);
        const float pixelX = wrapped.x * width_ - 0.5f;
        const float pixelY = wrapped.y * height_ - 0.5f;
        const int x0 = static_cast<int>(std::floor(pixelX));
        const int y0 = static_cast<int>(std::floor(pixelY));
        const float xFraction = pixelX - x0;
        const float yFraction = pixelY - y0;
        const glm::vec3 top = glm::mix(texel(x0, y0), texel(x0 + 1, y0), xFraction);
        const glm::vec3 bottom = glm::mix(texel(x0, y0 + 1), texel(x0 + 1, y0 + 1), xFraction);
        return glm::mix(top, bottom, yFraction);
    }

    glm::vec3 sampleTriplanar(glm::vec3 position, glm::vec3 normal, float period) const
    {
        glm::vec3 weights = glm::abs(normal);
        weights *= weights;
        weights *= weights;
        const float weightSum = weights.x + weights.y + weights.z;
        weights = weightSum > 1e-12f ? weights / weightSum : glm::vec3(1.0f / 3.0f);
        const glm::vec3 projectedX = sampleWrapped(glm::vec2(position.z, position.y) / period);
        const glm::vec3 projectedY = sampleWrapped(glm::vec2(position.x, position.z) / period);
        const glm::vec3 projectedZ = sampleWrapped(glm::vec2(position.x, position.y) / period);
        return projectedX * weights.x + projectedY * weights.y + projectedZ * weights.z;
    }

    int width_ = 0;
    int height_ = 0;
    std::unique_ptr<unsigned char, decltype(&stbi_image_free)> pixels_;
};

struct TextureSamplingParameters {
    float period = 0.12f;
    float strength = 0;

    void validate(bool hasTexture) const
    {
        if (!std::isfinite(period) || period < 1e-5f || period > 1e4f)
            throw std::runtime_error("texturePeriod must be between 0.00001 and 10000 model units");
        if (!std::isfinite(strength) || strength < 0 || strength > 4)
            throw std::runtime_error("textureStrength must be between 0 and 4");
        if (strength > 0 && !hasTexture)
            throw std::runtime_error("textureStrength is positive but --texture was not supplied");
    }
};

glm::vec3 lightAt(const ScreenSample& cell, const LightingSceneDefinition& lighting, glm::vec3 eye,
                  const SurfaceResponseParameters& surface)
{
    if (!std::isfinite(cell.depth)) return glm::vec3(0);
    const float sigma = surface.sigmaDegrees(cell);
    glm::vec3 gain(surface.ambientGain(cell));
    for (const auto& light : lighting.lights()) {
        if (!light.enabled() || !light.visible()) continue;
        glm::vec3 toLight;
        float attenuation = 1.0f;
        if (light.type() == SceneLightType::Directional) {
            // SceneLight direction is the direction light rays travel; shading needs
            // the vector from the surface toward the source.
            const auto rayDirection = light.emissionDirection();
            if (glm::length(rayDirection) <= 1e-6f) continue;
            toLight = -glm::normalize(rayDirection);
        } else if (light.type() == SceneLightType::Point) {
            const auto delta = light.position() - cell.position;
            const float distanceSquared = glm::dot(delta, delta);
            if (distanceSquared <= 1e-12f) continue;
            toLight = delta / std::sqrt(distanceSquared);
            attenuation = 1.0f / (distanceSquared + 0.05f);
        } else {
            continue;
        }
        const float response = matteResponse(cell.normal, toLight,
                                             glm::normalize(eye - cell.position), sigma);
        const auto& emission = light.emission();
        // Existing scorer uses a relative intensity scale. Keep it consistent for
        // point and directional candidates so model comparisons share one fit scale.
        gain += emission.linearRgb() * (emission.intensity() * 0.001f * response * attenuation);
    }
    return gain;
}

class VolumeWalk {
public:
    VolumeWalk(double dt, int dimensions, unsigned long long seed, bool reverse)
        : dt_(dt), dimensions_(dimensions), reverse_(reverse)
    {
        if (!std::isfinite(dt) || dt < 0.001 || dt > 1 || dimensions < 2 || dimensions > 3)
            throw std::runtime_error("Expected 0.001 <= dt <= 1 and 2 or 3 dimensions");
        levels_ = static_cast<int>(std::ceil(1 / dt - 1e-12)) + 1;
        for (int axis = 0; axis < dimensions; ++axis) count_ *= levels_;
        if (count_ > 100000) throw std::runtime_error("Grid exceeds 100,000 samples");
        std::mt19937_64 random(seed);
        start_ = random() % count_;
    }

    int count() const { return count_; }
    int levels() const { return levels_; }
    int index(int step) const { return (start_ + (reverse_ ? count_ - step : step)) % count_; }
    double time(int index) const { return index * dt_; }

    void writeCoordinates(std::ostream& out, int index) const
    {
        out << '[';
        for (int axis = 0; axis < dimensions_; ++axis) {
            if (axis) out << ',';
            out << std::min(1.0, (index % levels_) * dt_);
            index /= levels_;
        }
        out << ']';
    }

private:
    double dt_;
    int dimensions_;
    bool reverse_;
    int levels_ = 0, count_ = 1, start_ = 0;
};

class SequenceWalk {
public:
    SequenceWalk(int count, unsigned long long seed, bool reverse)
        : count_(count), reverse_(reverse)
    {
        if (count < 1 || count > 1000000)
            throw std::runtime_error("--sequence requires between 1 and 1,000,000 frames");
        std::mt19937_64 random(seed);
        start_ = static_cast<int>(random() % static_cast<unsigned long long>(count_));
    }

    int count() const { return count_; }
    int index(int step) const { return (start_ + (reverse_ ? count_ - step : step)) % count_; }
    double time(int index) const { return index; }

    void writeCoordinates(std::ostream& out, int index) const { out << '[' << index << ']'; }

private:
    int count_ = 1;
    bool reverse_ = false;
    int start_ = 0;
};

class EvaluationSchedule {
public:
    EvaluationSchedule(double dt, int dimensions, unsigned long long seed, bool reverse, int sequenceCount)
    {
        if (sequenceCount > 0) sequence_.emplace(sequenceCount, seed, reverse);
        else volume_.emplace(dt, dimensions, seed, reverse);
    }

    int count() const { return sequence_ ? sequence_->count() : volume_->count(); }
    int levels() const { return sequence_ ? sequence_->count() : volume_->levels(); }
    double grammarStep() const { return sequence_ ? 1.0 : volume_->time(1) - volume_->time(0); }
    int index(int step) const { return sequence_ ? sequence_->index(step) : volume_->index(step); }
    double time(int index) const { return sequence_ ? sequence_->time(index) : volume_->time(index); }

    void writeCoordinates(std::ostream& out, int index) const
    {
        if (sequence_) sequence_->writeCoordinates(out, index);
        else volume_->writeCoordinates(out, index);
    }

private:
    std::optional<VolumeWalk> volume_;
    std::optional<SequenceWalk> sequence_;
};

void writeOptionalFloat(std::ostream& out, const std::optional<float>& value)
{
    if (value) out << *value;
    else out << "null";
}

void writePointLightAudit(std::ostream& out, const LightingSceneDefinition& lighting)
{
    out << ",\"lights\":[";
    bool first = true;
    for (const auto& light : lighting.lights()) {
        if (!light.enabled() || !light.visible()) continue;
        if (!first) out << ',';
        first = false;
        const char* type = light.type() == SceneLightType::Directional ? "directional" :
                           light.type() == SceneLightType::Point ? "point" :
                           light.type() == SceneLightType::Spot ? "spot" : "area";
        const auto position = light.position();
        const auto direction = light.emissionDirection();
        const auto& emission = light.emission();
        const auto& color = emission.linearRgb();
        const char* intensityUnit = emission.intensityUnit() == PhotometricIntensityUnit::Lumens ? "lumens" :
            emission.intensityUnit() == PhotometricIntensityUnit::Candela ? "candela" : "lux";
        out << "{\"name\":\"" << light.name() << "\",\"type\":\"" << type
            << "\",\"intensity\":" << emission.intensity()
            << ",\"intensityUnit\":\"" << intensityUnit << "\",\"linearRgb\":["
            << color.r << ',' << color.g << ',' << color.b << ']'
            << ",\"usesColorTemperature\":" << (emission.usesColorTemperature() ? "true" : "false")
            << ",\"colorTemperatureKelvin\":" << emission.colorTemperatureKelvin()
            << ",\"exposureCompensation\":" << emission.exposureCompensation()
            << ",\"lightExposureCompensation\":" << light.effectiveExposureCompensation()
            << ",\"position\":[" << position.x << ',' << position.y << ',' << position.z
            << "],\"rayDirection\":[" << direction.x << ',' << direction.y << ',' << direction.z
            << "],\"castsShadow\":" << (light.shadow().enabled() ? "true" : "false")
            << ",\"shadowSoftness\":" << light.shadow().softness();
        if (const auto* point = std::get_if<PointLightData>(&light.data()))
            out << ",\"range\":" << point->range;
        else if (const auto* spot = std::get_if<SpotLightData>(&light.data()))
            out << ",\"range\":" << spot->range << ",\"innerConeRadians\":"
                << spot->inner_cone_radians << ",\"outerConeRadians\":" << spot->outer_cone_radians;
        else if (const auto* area = std::get_if<RectangularAreaLightData>(&light.data()))
            out << ",\"range\":" << area->range << ",\"areaDimensions\":["
                << area->dimensions.x << ',' << area->dimensions.y << "]"
                << ",\"twoSided\":" << (area->two_sided ? "true" : "false");
        out << '}';
    }
    out << ']';
}

void writeCameraModelAudit(std::ostream& out, const PerspectiveCamera& camera,
                           int width, int height)
{
    const double focalLength = height /
        (2.0 * std::tan(glm::radians(static_cast<double>(camera.fieldOfView)) / 2.0));
    const double horizontalFieldOfView = glm::degrees(
        2.0 * std::atan(width / (2.0 * focalLength)));
    out << "\"cameraModel\":{\"projection\":\"perspective\",\"calibrationSource\":\"screen-array camera parameter\",\"verticalFovDegrees\":"
        << camera.fieldOfView << ",\"horizontalFovDegrees\":" << horizontalFieldOfView
        << ",\"focalLengthPixels\":" << focalLength
        << ",\"normalizedFocalLength\":" << focalLength / height
        << ",\"aspectRatio\":" << static_cast<double>(width) / height
        << ",\"principalPointPixels\":[" << width / 2.0 << ',' << height / 2.0
        << "],\"imageSize\":[" << width << ',' << height << "]}";
}

void writeLightModelAudit(std::ostream& out, const LightingSceneDefinition& lighting)
{
    int points = 0;
    int directionals = 0;
    int spots = 0;
    int areas = 0;
    for (const auto& light : lighting.lights()) {
        if (!light.enabled() || !light.visible()) continue;
        switch (light.type()) {
            case SceneLightType::Point: ++points; break;
            case SceneLightType::Directional: ++directionals; break;
            case SceneLightType::Spot: ++spots; break;
            case SceneLightType::RectangularArea: ++areas; break;
        }
    }
    const int total = points + directionals + spots + areas;
    const char* family = total == 0 ? "none" :
        (points > 0 && points == total) ? "point" :
        (directionals > 0 && directionals == total) ? "directional" :
        (total > 1) ? "mixed" : "single_other";
    out << "\"lightModel\":{\"family\":\"" << family << "\",\"activeCount\":" << total
        << ",\"pointCount\":" << points << ",\"directionalCount\":" << directionals
        << ",\"spotCount\":" << spots << ",\"areaCount\":" << areas << '}';
}

template <class WriteCell>
void writeGrid(std::ostream& out, int width, int height, WriteCell writeCell)
{
    out << '[';
    for (int y = 0; y < height; ++y) {
        if (y) out << ',';
        out << '[';
        for (int x = 0; x < width; ++x) {
            if (x) out << ',';
            writeCell(y * width + x);
        }
        out << ']';
    }
    out << ']';
}

template <class Vector>
void writeRgb(std::ostream& out, const Vector& rgb)
{
    out << '[' << rgb.x << ',' << rgb.y << ',' << rgb.z << ']';
}

void replace(std::string& source, const std::string& token, const std::string& value)
{
    for (auto offset = source.find(token); offset != std::string::npos;
         offset = source.find(token, offset + value.size()))
        source.replace(offset, token.size(), value);
}
} // namespace

int main(int argc, char** argv)
{
    std::string meshPath, meshMaterial, scoreMaskPath, occlusionMaskPath, texturePath;
    std::optional<glm::vec3> fixedBaseColor;
    std::optional<CameraHelixParameters> cameraHelix;
    std::optional<std::array<double, 3>> fovSweep;
    int scoreFrame = -1;
    int sequenceCount = 0;
    bool scoresOnlyRequested = false;
    bool staticGeometry = false;
    try {
        while (argc > 7) {
            const std::string lastArgument(argv[argc - 1]);
            if (lastArgument == "--scores-only") {
                if (scoresOnlyRequested) throw std::runtime_error("--scores-only was supplied more than once");
                scoresOnlyRequested = true;
                --argc;
            } else if (lastArgument == "--static-geometry") {
                if (staticGeometry) throw std::runtime_error("--static-geometry was supplied more than once");
                staticGeometry = true;
                --argc;
            } else if (argc >= 11 && std::string(argv[argc - 4]) == "--fov-sweep") {
                if (fovSweep) throw std::runtime_error("--fov-sweep was supplied more than once");
                const auto number = [&](int index) {
                    const std::string value(argv[index]);
                    std::size_t parsed = 0;
                    const double result = std::stod(value, &parsed);
                    if (parsed != value.size() || !std::isfinite(result))
                        throw std::runtime_error("--fov-sweep values must be finite numbers");
                    return result;
                };
                fovSweep = std::array<double, 3>{number(argc - 3), number(argc - 2), number(argc - 1)};
                argc -= 4;
            } else if (argc >= 15 && std::string(argv[argc - 8]) == "--camera-helix") {
                if (cameraHelix) throw std::runtime_error("--camera-helix was supplied more than once");
                const auto number = [&](int index) {
                    const std::string value(argv[index]);
                    std::size_t parsed = 0;
                    const double result = std::stod(value, &parsed);
                    if (parsed != value.size() || !std::isfinite(result))
                        throw std::runtime_error("--camera-helix values must be finite numbers");
                    return result;
                };
                cameraHelix = CameraHelixParameters{
                    number(argc - 7), number(argc - 6), number(argc - 5), number(argc - 4),
                    number(argc - 3), number(argc - 2), number(argc - 1), 0};
                argc -= 8;
            } else if (argc >= 10 && std::string(argv[argc - 3]) == "--mesh") {
                if (!meshPath.empty()) throw std::runtime_error("--mesh was supplied more than once");
                meshPath = argv[argc - 2];
                meshMaterial = argv[argc - 1];
                argc -= 3;
            } else if (std::string(argv[argc - 2]) == "--score-mask") {
                if (!scoreMaskPath.empty()) throw std::runtime_error("--score-mask was supplied more than once");
                scoreMaskPath = argv[argc - 1];
                argc -= 2;
            } else if (std::string(argv[argc - 2]) == "--occlusion-mask") {
                if (!occlusionMaskPath.empty()) throw std::runtime_error("--occlusion-mask was supplied more than once");
                occlusionMaskPath = argv[argc - 1];
                argc -= 2;
            } else if (std::string(argv[argc - 2]) == "--score-frame") {
                if (scoreFrame >= 0) throw std::runtime_error("--score-frame was supplied more than once");
                const std::string value = argv[argc - 1];
                std::size_t parsed = 0;
                scoreFrame = std::stoi(value, &parsed);
                if (parsed != value.size() || scoreFrame < 0)
                    throw std::runtime_error("--score-frame requires a nonnegative frame index");
                argc -= 2;
            } else if (std::string(argv[argc - 2]) == "--sequence") {
                if (sequenceCount > 0) throw std::runtime_error("--sequence was supplied more than once");
                const std::string value = argv[argc - 1];
                std::size_t parsed = 0;
                sequenceCount = std::stoi(value, &parsed);
                if (parsed != value.size() || sequenceCount < 1 || sequenceCount > 1000000)
                    throw std::runtime_error("--sequence requires an integer from 1 to 1,000,000");
                argc -= 2;
            } else if (std::string(argv[argc - 2]) == "--texture") {
                if (!texturePath.empty()) throw std::runtime_error("--texture was supplied more than once");
                texturePath = argv[argc - 1];
                argc -= 2;
            } else if (argc >= 11 && std::string(argv[argc - 4]) == "--base-color") {
                if (fixedBaseColor) throw std::runtime_error("--base-color was supplied more than once");
                const auto channel = [&](int index) {
                    const std::string value(argv[index]);
                    std::size_t parsed = 0;
                    const float result = std::stof(value, &parsed);
                    if (parsed != value.size() || !std::isfinite(result) || result < 0 || result > 1)
                        throw std::runtime_error("--base-color requires three linear RGB channels from 0 to 1");
                    return result;
                };
                fixedBaseColor = glm::vec3(channel(argc - 3), channel(argc - 2), channel(argc - 1));
                argc -= 4;
            } else {
                break;
            }
        }
        if (argc != 7 && argc != 8 && argc != 15 && argc != 16) {
            std::cerr << "Usage: screen-array SCENE.p3d IMAGE DT DIMENSIONS SEED forward|backward"
                         " [THRESHOLD] [--camera EYE_X EYE_Y EYE_Z LOOK_X LOOK_Y LOOK_Z VFOV]"
                         " [--camera-helix LOOK_RADIUS PITCH_PER_TURN CAMERA_RADIUS dR dTHETA_DEG START_THETA_DEG PHASE_DEG]"
                         " [--fov-sweep MIN_DEGREES MAX_DEGREES STEP_DEGREES]"
                         " [--mesh TRIANGLES.obj MATERIAL] [--score-mask MASK.png] [--occlusion-mask MASK.png] [--score-frame INDEX]"
                         " [--sequence COUNT] [--scores-only] [--static-geometry] [--texture IMAGE]"
                         " [--base-color LINEAR_R LINEAR_G LINEAR_B]\n";
            return 2;
        }
        if (fovSweep) {
            const auto [minimumFov, maximumFov, stepFov] = *fovSweep;
            if (sequenceCount > 0)
                throw std::runtime_error("--fov-sweep determines its own frame count and cannot be combined with --sequence");
            if (scoreFrame >= 0)
                throw std::runtime_error("--fov-sweep cannot be combined with --score-frame");
            if (minimumFov <= 0 || maximumFov < minimumFov || maximumFov >= 180 || stepFov <= 0)
                throw std::runtime_error("--fov-sweep requires 0 < MIN <= MAX < 180 and STEP > 0");
            const double intervalCount = std::floor((maximumFov - minimumFov) / stepFov + 1e-10);
            if (intervalCount + 1 > 1000000)
                throw std::runtime_error("--fov-sweep exceeds the 1,000,000 frame limit");
            sequenceCount = static_cast<int>(intervalCount) + 1;
            if (cameraHelix)
                throw std::runtime_error("--fov-sweep cannot be combined with --camera-helix");
        }
        const double dt = std::stod(argv[3]);
        const int dimensions = std::stoi(argv[4]);
        const auto seed = std::stoull(argv[5]);
        const std::string direction = argv[6];
        const bool hasThreshold = argc == 8 || argc == 16;
        const float threshold = hasThreshold ? std::stof(argv[7]) : 0.5f;
        const int cameraArgument = hasThreshold ? 8 : 7;
        glm::vec3 eye(0, 0, 3), lookAt(0);
        float fieldOfView = 40;
        if (argc > cameraArgument) {
            if (std::string(argv[cameraArgument]) != "--camera")
                throw std::runtime_error("Expected --camera before eye, look-at, and field of view");
            const auto number = [&](int i) {
                const std::string value(argv[cameraArgument + i]);
                std::size_t parsed = 0;
                const float result = std::stof(value, &parsed);
                if (parsed != value.size() || !std::isfinite(result))
                    throw std::runtime_error("Camera coordinates and field of view must be finite numbers");
                return result;
            };
            eye = {number(1), number(2), number(3)};
            lookAt = {number(4), number(5), number(6)};
            fieldOfView = number(7);
        }
        if (!std::isfinite(threshold) || threshold < 0)
            throw std::runtime_error("Threshold must be finite and nonnegative");
        if (direction != "forward" && direction != "backward")
            throw std::runtime_error("Direction must be forward or backward");
        const EvaluationSchedule schedule(dt, dimensions, seed, direction == "backward", sequenceCount);
        if (cameraHelix) {
            if (sequenceCount <= 0)
                throw std::runtime_error("--camera-helix requires --sequence so each frame maps to one integer helix index");
            if (staticGeometry)
                throw std::runtime_error("--camera-helix cannot be combined with --static-geometry");
            auto& helix = *cameraHelix;
            if (helix.lookAtRadius < 0 || helix.cameraRadiusStart <= 0 || helix.radiusStep < 0 ||
                helix.thetaStepDegrees == 0)
                throw std::runtime_error("--camera-helix requires look radius >= 0, camera radius > 0, dR >= 0, and nonzero dTheta");
            const double stepsPerTurn = 360.0 / std::abs(helix.thetaStepDegrees);
            const double roundedSteps = std::round(stepsPerTurn);
            if (!std::isfinite(stepsPerTurn) || roundedSteps < 1 ||
                std::abs(stepsPerTurn - roundedSteps) > 1e-8)
                throw std::runtime_error("--camera-helix dTHETA_DEG must divide 360 degrees evenly");
            helix.stepsPerTurn = static_cast<int>(roundedSteps);
            const int lastTurn = (schedule.count() - 1) / helix.stepsPerTurn;
            if (helix.cameraRadiusStart - lastTurn * helix.radiusStep <= 0)
                throw std::runtime_error("--camera-helix dR makes the camera radius nonpositive within the sequence");
        }
        std::ifstream file(argv[1]);
        if (!file) throw std::runtime_error("Could not open grammar");
        std::string source((std::istreambuf_iterator<char>(file)), {});
        std::ostringstream stepValue;
        stepValue << std::setprecision(17) << schedule.grammarStep();
        replace(source, "@DT@", stepValue.str());
        replace(source, "@LEVELS@", std::to_string(schedule.levels()));
        replace(source, "@FRAMES@", std::to_string(schedule.count()));
        int width = 0, height = 0, channels = 0;
        if (!stbi_info(argv[2], &width, &height, &channels) || width <= 0 || height <= 0 ||
            static_cast<long long>(width) * height > 16000000)
            throw std::runtime_error("Expected an input image with at most 16 million pixels");
        const std::unique_ptr<unsigned char, decltype(&stbi_image_free)> image(
            stbi_load(argv[2], &width, &height, &channels, 3), stbi_image_free);
        if (!image) throw std::runtime_error("Could not decode image");
        std::unique_ptr<WorldSpaceTriplanarTexture> worldTexture;
        if (!texturePath.empty())
            worldTexture = std::make_unique<WorldSpaceTriplanarTexture>(texturePath);

        if (scoreFrame >= schedule.count()) throw std::runtime_error("Score frame is outside the evaluation schedule");
        const bool scoreOnly = scoresOnlyRequested || scoreFrame >= 0;
        std::unique_ptr<unsigned char, decltype(&stbi_image_free)> scoreMask(nullptr, stbi_image_free);
        std::unique_ptr<unsigned char, decltype(&stbi_image_free)> occlusionMask(nullptr, stbi_image_free);
        std::vector<int> scoreMaskOffsets;
        if (!scoreMaskPath.empty()) {
            int maskWidth = 0, maskHeight = 0, maskChannels = 0;
            if (!stbi_info(scoreMaskPath.c_str(), &maskWidth, &maskHeight, &maskChannels)
                || maskWidth != width || maskHeight != height)
                throw std::runtime_error("Score mask must match the input image dimensions");
            scoreMask.reset(stbi_load(scoreMaskPath.c_str(), &maskWidth, &maskHeight, &maskChannels, 1));
            if (!scoreMask) throw std::runtime_error("Could not decode score mask");
            const auto maskPixelCount = static_cast<std::size_t>(width) * height;
            scoreMaskOffsets.reserve(maskPixelCount);
            for (std::size_t offset = 0; offset < maskPixelCount; ++offset)
                if (scoreMask.get()[offset] >= 128) scoreMaskOffsets.push_back(static_cast<int>(offset));
            if (scoreMaskOffsets.empty()) throw std::runtime_error("Score mask has no selected pixels");
        }
        if (!occlusionMaskPath.empty()) {
            int maskWidth = 0, maskHeight = 0, maskChannels = 0;
            if (!stbi_info(occlusionMaskPath.c_str(), &maskWidth, &maskHeight, &maskChannels)
                || maskWidth != width || maskHeight != height)
                throw std::runtime_error("Occlusion mask must match the input image dimensions");
            occlusionMask.reset(stbi_load(occlusionMaskPath.c_str(), &maskWidth, &maskHeight,
                                          &maskChannels, 1));
            if (!occlusionMask) throw std::runtime_error("Could not decode occlusion mask");
        }

        const auto pixelCount = static_cast<std::size_t>(width) * height;
        std::vector<glm::dvec3> superposition(scoreOnly ? 0 : pixelCount, glm::dvec3(0));
        std::vector<unsigned int> coverage(scoreOnly ? 0 : pixelCount, 0);
        const auto triangles = meshPath.empty() ? std::vector<Triangle>{} : readTriangleMesh(meshPath);
        const auto* meshMatte = meshPath.empty() ? nullptr : sor_matte::lookup(sor_matte::resolve(meshMaterial));
        if (!meshPath.empty() && !meshMatte) throw std::runtime_error("OBJ material needs a SOR registry entry");
        std::optional<sor_matte::Material> meshMaterialState;
        if (meshMatte) meshMaterialState = *meshMatte;
        std::unique_ptr<ScreenArray> cachedScreen;
        std::vector<int> cachedGeometryOffsets;
        std::cout << std::setprecision(9);
        const int evaluationCount = scoreFrame >= 0 ? 1 : schedule.count();
        for (int step = 0; step < evaluationCount; ++step) {
            const int index = scoreFrame >= 0 ? scoreFrame : schedule.index(step);
            glm::dvec3 frameEye(eye), frameLookAt(lookAt);
            int cameraHelixTurn = -1;
            double cameraHelixTheta = 0;
            double cameraDistance = glm::length(frameEye - frameLookAt);
            const float frameFieldOfView = fovSweep
                ? static_cast<float>((*fovSweep)[0] + index * (*fovSweep)[2])
                : fieldOfView;
            if (cameraHelix) {
                const auto pose = cameraPoseForIndex(*cameraHelix, glm::dvec3(eye),
                                                     glm::dvec3(lookAt), frameFieldOfView, index);
                frameEye = pose.camera.eye;
                frameLookAt = pose.lookAt;
                cameraHelixTurn = pose.helixTurn;
                cameraHelixTheta = pose.thetaDegrees;
                cameraDistance = pose.cameraRadius;
            }
            const PerspectiveCamera frameCamera(frameEye, frameLookAt, frameFieldOfView);
            GrammarDocument grammar;
            grammar_rng.seed(seed);
            // FOV candidates must compare the same scene, light positions, and
            // material state. The schedule index selects FOV only; it must not
            // also advance time-dependent grammar variables.
            const double grammarTime = fovSweep ? 0.0 : schedule.time(index);
            if (!setGrammarEvaluationTime(&grammar, grammarTime))
                throw std::runtime_error("Invalid grammar time");
            setGrammarEvaluationDiagnosticsQuiet(&grammar, true);
            std::istringstream input(source);
            grammar.loadFromStream(input, argv[1]);
            if (grammar.error_details.empty()) {
                grammar.addContext();
                grammar.context->genPrimitives();
                grammar.generateGeometry();
            }
            if (!grammar.error_details.empty())
                throw std::runtime_error(grammar.error_details.front().message);

            const glm::mat3 walker(
                readVariable(grammar, "walkerXX", 1), readVariable(grammar, "walkerYX", 0), 0,
                readVariable(grammar, "walkerXY", 0), readVariable(grammar, "walkerYY", 1), 0,
                readVariable(grammar, "walkerU", 0), readVariable(grammar, "walkerV", 0), 1);
            const SurfaceResponseParameters surface(
                readOptionalVariable(grammar, "surfaceSigma"),
                readOptionalVariable(grammar, "surfaceAmbient"));
            const TextureSamplingParameters textureParameters{
                readVariable(grammar, "texturePeriod", 0.12f),
                readVariable(grammar, "textureStrength", 0)};
            textureParameters.validate(static_cast<bool>(worldTexture));
            if (meshMaterialState) {
                meshMaterialState->sigma = surface.sigmaOverride().value_or(meshMatte->sigma);
                meshMaterialState->ambient = surface.ambientOverride().value_or(meshMatte->ambient);
            }

            std::unique_ptr<ScreenArray> frameScreen;
            ScreenArray* screen = cachedScreen.get();
            if (!screen) {
                frameScreen = std::make_unique<ScreenArray>(width, height, frameCamera);
                frameScreen->sample(*grammar.context);
                frameScreen->sampleMesh(triangles, meshMaterialState ? &*meshMaterialState : nullptr);
                if (staticGeometry) {
                    cachedScreen = std::move(frameScreen);
                    screen = cachedScreen.get();
                } else {
                    screen = frameScreen.get();
                }
            }
            const auto& lighting = grammar.context->lightingSceneDefinition();
            std::cout << "{\"index\":" << index << ",\"t\":" << grammarTime
                      << ",\"coordinates\":";
            schedule.writeCoordinates(std::cout, index);
            std::cout << ",\"cameraEye\":[" << frameEye.x << ',' << frameEye.y << ',' << frameEye.z
                      << "],\"cameraLookAt\":[" << frameLookAt.x << ',' << frameLookAt.y << ',' << frameLookAt.z
                      << "],\"cameraDistance\":" << cameraDistance
                      << ",\"cameraHelixTurn\":" << cameraHelixTurn
                      << ",\"cameraHelixThetaDegrees\":" << cameraHelixTheta;
            std::cout << ',';
            writeCameraModelAudit(std::cout, frameCamera, width, height);
            std::cout << ',';
            writeLightModelAudit(std::cout, lighting);
            std::cout << ',';
            writePointLightAudit(std::cout, lighting);
            std::cout << ",\"surfaceSigma\":";
            writeOptionalFloat(std::cout, surface.sigmaOverride());
            std::cout << ",\"surfaceAmbient\":";
            writeOptionalFloat(std::cout, surface.ambientOverride());
            std::cout << ",\"texturePeriod\":" << textureParameters.period
                      << ",\"textureStrength\":" << textureParameters.strength
                      << ",\"baseColor\":[";
            const auto baseColorAudit = fixedBaseColor.value_or(glm::vec3(-1));
            std::cout << baseColorAudit.r << ',' << baseColorAudit.g << ',' << baseColorAudit.b << ']'
                      << ",\"walker\":{\"xx\":" << walker[0].x
                      << ",\"xy\":" << walker[1].x
                      << ",\"yx\":" << walker[0].y
                      << ",\"yy\":" << walker[1].y
                      << ",\"u\":" << walker[2].x
                      << ",\"v\":" << walker[2].y << '}';
            double visualDistance = 0;
            std::size_t visualDistancePixels = 0;
            std::size_t targetMaskPixels = 0;
            std::size_t geometryPixels = 0;
            std::size_t silhouetteIntersectionPixels = 0;
            std::vector<unsigned char> mask;
            std::vector<glm::vec3> lightArray;

            const auto shadePixel = [&](int offset) {
                const int x = offset % width;
                const int y = offset / width;
                const auto& cell = screen->at(x, y);
                const auto uv = walker * glm::vec3((x + 0.5f) / width, (y + 0.5f) / height, 1);
                const auto wrapped = glm::fract(glm::vec2(uv));
                const int sx = std::min(width - 1, static_cast<int>(wrapped.x * width));
                const int sy = std::min(height - 1, static_cast<int>(wrapped.y * height));
                const auto* pixel = image.get() + (sy * width + sx) * 3;
                const auto gain = lightAt(cell, lighting, glm::vec3(frameCamera.eye), surface);
                glm::vec3 baseColor = fixedBaseColor.value_or(
                    glm::vec3(linear(pixel[0]), linear(pixel[1]), linear(pixel[2])));
                if (worldTexture && textureParameters.strength > 0 && std::isfinite(cell.depth))
                    baseColor = worldTexture->apply(baseColor, cell.position, cell.normal,
                                                    textureParameters.period, textureParameters.strength);
                return std::pair<glm::vec3, glm::vec3>(gain * baseColor, gain);
            };

            const auto accumulateScore = [&](int offset, glm::vec3 color) {
                const auto* target = image.get() + offset * 3;
                const glm::vec3 reference(linear(target[0]), linear(target[1]), linear(target[2]));
                const glm::dvec3 difference = glm::dvec3(color) - glm::dvec3(reference);
                visualDistance += std::sqrt(glm::dot(difference, difference));
                ++visualDistancePixels;
            };

            const auto isOccluded = [&](int offset) {
                return occlusionMask && occlusionMask.get()[offset] >= 128;
            };

            for (std::size_t offset = 0; offset < pixelCount; ++offset) {
                const int integerOffset = static_cast<int>(offset);
                if (isOccluded(integerOffset)) continue;
                const bool targetSelected = scoreMask && scoreMask.get()[offset] >= 128;
                const auto& cell = screen->at(integerOffset % width, integerOffset / width);
                const bool geometrySelected = std::isfinite(cell.depth);
                targetMaskPixels += targetSelected ? 1 : 0;
                geometryPixels += geometrySelected ? 1 : 0;
                silhouetteIntersectionPixels += targetSelected && geometrySelected ? 1 : 0;
            }

            if (scoreOnly) {
                const std::vector<int>* scoringOffsets = nullptr;
                if (scoreMask) {
                    scoringOffsets = &scoreMaskOffsets;
                } else if (staticGeometry) {
                    if (cachedGeometryOffsets.empty()) {
                        cachedGeometryOffsets.reserve(pixelCount);
                        for (std::size_t offset = 0; offset < pixelCount; ++offset) {
                            const int x = static_cast<int>(offset % width);
                            const int y = static_cast<int>(offset / width);
                            if (std::isfinite(screen->at(x, y).depth))
                                cachedGeometryOffsets.push_back(static_cast<int>(offset));
                        }
                    }
                    scoringOffsets = &cachedGeometryOffsets;
                }

                if (scoringOffsets) {
                    for (const int offset : *scoringOffsets) {
                        if (isOccluded(offset)) continue;
                        const auto& cell = screen->at(offset % width, offset / width);
                        if (!std::isfinite(cell.depth)) continue;
                        accumulateScore(offset, shadePixel(offset).first);
                    }
                } else {
                    for (std::size_t offset = 0; offset < pixelCount; ++offset) {
                        const int integerOffset = static_cast<int>(offset);
                        const auto& cell = screen->at(integerOffset % width, integerOffset / width);
                        if (!std::isfinite(cell.depth) || isOccluded(integerOffset)) continue;
                        accumulateScore(integerOffset, shadePixel(integerOffset).first);
                    }
                }
                // Zero overlap is a valid candidate during silhouette search.
                // Keep the zero RGB pixel count so the caller can assign the
                // configured maximum appearance loss while IoU remains zero.
            }

            if (!scoreOnly) {
                mask.reserve(pixelCount);
                lightArray.reserve(pixelCount);
                std::cout << ",\"rgb\":[";
                for (int y = 0; y < height; ++y) {
                    if (y) std::cout << ',';
                    std::cout << '[';
                    for (int x = 0; x < width; ++x) {
                        const int offset = y * width + x;
                        const auto& cell = screen->at(x, y);
                        const bool selected = std::isfinite(cell.depth) &&
                            !isOccluded(offset) &&
                            (!scoreMask || scoreMask.get()[offset] >= 128);
                        const auto shaded = shadePixel(offset);
                        const auto color = shaded.first;
                        const auto gain = shaded.second;
                        if (selected) accumulateScore(offset, color);
                        if (x) std::cout << ',';
                        writeRgb(std::cout, color);
                        lightArray.push_back(gain);
                        const glm::vec3 luminanceWeights(0.2126f, 0.7152f, 0.0722f);
                        const bool passes = !isOccluded(offset) &&
                            glm::dot(color, luminanceWeights) > threshold;
                        mask.push_back(passes);
                        superposition[offset] += glm::dvec3(color);
                        coverage[offset] += passes;
                    }
                    std::cout << ']';
                }
                std::cout << "],\"screen\":";
                writeGrid(std::cout, width, height, [&](int i) { writeRgb(std::cout, lightArray[i]); });
                std::cout << ",\"threshold\":" << threshold << ",\"mask\":";
                writeGrid(std::cout, width, height, [&](int i) { std::cout << static_cast<int>(mask[i]); });
            }
            const std::size_t occlusionMaskPixels = occlusionMask
                ? static_cast<std::size_t>(std::count_if(occlusionMask.get(),
                    occlusionMask.get() + pixelCount,
                    [](unsigned char value) { return value >= 128; })) : 0;
            const double silhouetteIou = scoreMask
                ? static_cast<double>(silhouetteIntersectionPixels) /
                    std::max<std::size_t>(1, targetMaskPixels + geometryPixels - silhouetteIntersectionPixels)
                : 0.0;
            std::cout << ",\"visual_distance\":" << visualDistance
                      << ",\"visual_distance_pixels\":" << visualDistancePixels
                      << ",\"geometry_pixels\":" << geometryPixels
                      << ",\"target_mask_pixels\":" << targetMaskPixels
                      << ",\"silhouette_intersection_pixels\":" << silhouetteIntersectionPixels
                      << ",\"occlusion_mask_pixels\":" << occlusionMaskPixels
                      << ",\"silhouette_iou\":";
            if (scoreMask) std::cout << silhouetteIou;
            else std::cout << "null";
            std::cout << "}\n";
            if (!std::cout) throw std::runtime_error("Could not write screen array");
        }
        if (scoreOnly) return 0;
        std::cout << "{\"type\":\"superposition\",\"frames\":" << schedule.count() << ",\"rgb_sum\":";
        writeGrid(std::cout, width, height, [&](int i) { writeRgb(std::cout, superposition[i]); });
        std::cout << ",\"coverage\":";
        writeGrid(std::cout, width, height, [&](int i) { std::cout << coverage[i]; });
        std::cout << "}\n";
        if (!std::cout) throw std::runtime_error("Could not write superposition");
    } catch (const std::exception& error) {
        std::cerr << "screen-array: " << error.what() << '\n';
        return 1;
    }
}
