#include "ScreenArrayBatch.h"
#include "LegFrameExport.h"
#include "spatial/model/SpatialBuildingModel.h"
#include "Context.h"
#include "GrammarRuntime.h"
#include "grammar.h"
#include "imgui_render.h"
#include "lighting/model/LightingSceneDefinition.h"
#include "sor/MatteRegistry.h"
#include "stbimage/stb_image.h"

#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <fstream>
#include <functional>
#include <iomanip>
#include <iostream>
#include <limits>
#include <memory>
#include <map>
#include <numeric>
#include <optional>
#include <random>
#include <sstream>
#include <stdexcept>
#include <utility>
#include <variant>
#include <vector>

std::mt19937_64 grammar_rng;
void debugout(const std::string&) {}
void errorout(std::string message) { std::cerr << message << '\n'; }

struct BatchImageBuffer {
    int width = 0, height = 0, channels = 0;
    std::vector<unsigned char> pixels;
};

static std::map<std::string, BatchImageBuffer> batchImageCache;

static std::string batchImageCacheKey(const std::string& path, int channels)
{
    return path + '\x1f' + std::to_string(channels);
}

struct BatchLandmark {
    glm::dvec3 world;
    glm::dvec2 pixel;
    bool visible = true;
    bool occluded = false;
};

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

std::vector<Triangle> readTriangleMesh(std::istream& input)
{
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

std::vector<Triangle> readTriangleMesh(const std::string& path)
{
    std::ifstream input(path);
    if (!input) throw std::runtime_error("Could not open triangle OBJ: " + path);
    return readTriangleMesh(input);
}

class ScreenArray {
public:
    ScreenArray(int width, int height, const PerspectiveCamera& camera, bool collectOwners = false, bool allSurfaces = false)
        : width_(width), height_(height), camera_(camera),
          focalLength_(height / (2 * std::tan(glm::radians(static_cast<double>(camera.fieldOfView)) / 2))),
          cells_(static_cast<std::size_t>(width) * height), owners_(collectOwners ? cells_.size() : 0), allSurfaces_(allSurfaces) {}

    void sample(const SceneGenerationContext& scene)
    {
        const auto cube = build_base_vertex_data();
        std::vector<std::uint8_t> instanceOwners;
        if (!owners_.empty()) {
            instanceOwners.resize(scene.primitive_instances.size(),0);
            if (const auto& model = scene.spatialBuildingModel()) {
                for (const auto& binding : model->geometryBindings())
                    instanceOwners.at(binding.primitiveInstanceIndex()) = leg_frame::ownerId(binding.objectId().value(),allSurfaces_);
            }
        }
        for (std::size_t index=0; index<scene.primitive_instances.size(); ++index) {
            const auto& instance = scene.primitive_instances[index];
            if (instance.removed) continue;
            const auto owner = instanceOwners.empty() ? std::uint8_t{0} : instanceOwners[index];
            if (!owners_.empty()) ++bindingCounts_[owner];
            const auto* matte = sor_matte::lookup(instance.material_name);
            std::vector<float> vertices;
            scene.buildInstanceBuffer(instance, cube.data(), &vertices);
            if (vertices.size() % 24 != 0) throw std::runtime_error("Invalid triangle buffer");
            for (std::size_t i = 0; i < vertices.size(); i += 24) {
                const auto point = [&](std::size_t j) {
                    return glm::vec3(vertices[j], vertices[j + 1], vertices[j + 2]);
                };
                sampleTriangle(point(i), point(i + 8), point(i + 16), matte, owner);
            }
        }
    }

    void sampleMesh(const std::vector<Triangle>& triangles, const sor_matte::Material* material)
    {
        for (const auto& triangle : triangles)
            sampleTriangle(triangle[0], triangle[1], triangle[2], material, 0);
    }

    const std::vector<std::uint8_t>& owners() const { return owners_; }
    const leg_frame::OwnerCounts& bindingCounts() const { return bindingCounts_; }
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

    void sampleTriangle(glm::dvec3 a, glm::dvec3 b, glm::dvec3 c, const sor_matte::Material* matte, std::uint8_t owner)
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
        for (int i = 1; i + 1 < count; ++i) sampleClippedTriangle(polygon[0], polygon[i], polygon[i + 1], matte, owner);
    }

    void sampleClippedTriangle(glm::dvec3 a, glm::dvec3 b, glm::dvec3 c, const sor_matte::Material* matte, std::uint8_t owner)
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
                    if (!owners_.empty()) owners_[y*width_ + x] = owner;
                }
            }
        }
    }

    int width_, height_;
    const PerspectiveCamera& camera_;
    double focalLength_;
    std::vector<ScreenSample> cells_;
    std::vector<std::uint8_t> owners_;
    leg_frame::OwnerCounts bindingCounts_{};
    bool allSurfaces_;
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

class PlanarPatchTexture {
public:
    explicit PlanarPatchTexture(const BatchJsonValue& config)
        : pixels_(nullptr, stbi_image_free)
    {
        const auto vector = [&](const char* name) {
            const auto& items = config.field(name).arrayValue(name);
            if (items.size() != 3) throw std::runtime_error("Patch texture vector requires three coordinates");
            return glm::vec3(items[0].numberValue(name), items[1].numberValue(name), items[2].numberValue(name));
        };
        const auto number = [&](const char* name) { return config.field(name).numberValue(name); };
        origin_ = vector("origin");
        u_ = vector("axis_u");
        v_ = vector("axis_v");
        const float uLength = glm::length(u_), vLength = glm::length(v_);
        if (!std::isfinite(uLength) || !std::isfinite(vLength) ||
            std::abs(uLength - 1) > .001f || std::abs(vLength - 1) > .001f ||
            std::abs(glm::dot(u_, v_)) > .001f)
            throw std::runtime_error("Patch texture axes must be orthonormal");
        const auto* sign = config.optionalField("normal_sign");
        const double normalSign = sign ? sign->numberValue("normal_sign") : 1;
        if (normalSign != 1 && normalSign != -1) throw std::runtime_error("Invalid texture normal sign");
        normal_ = glm::cross(u_, v_) * static_cast<float>(normalSign);
        extent_ = glm::vec2(number("patch_width"), number("patch_height"));
        tile_ = glm::vec2(number("tile_width"), number("tile_height"));
        offset_ = glm::vec2(number("offset_u"), number("offset_v"));
        tolerance_ = number("plane_tolerance");
        if (extent_.x <= 0 || extent_.y <= 0 || tile_.x <= 0 || tile_.y <= 0 ||
            tolerance_ <= 0 || !std::isfinite(tolerance_) ||
            !std::isfinite(extent_.x) || !std::isfinite(extent_.y) ||
            !std::isfinite(tile_.x) || !std::isfinite(tile_.y) ||
            !std::isfinite(offset_.x) || !std::isfinite(offset_.y) ||
            !std::isfinite(origin_.x) || !std::isfinite(origin_.y) || !std::isfinite(origin_.z))
            throw std::runtime_error("Invalid patch texture placement");
        const double angle = glm::radians(number("rotation_degrees"));
        cosine_ = std::cos(angle);
        sine_ = std::sin(angle);
        repeat_ = config.field("repeat").boolValue("repeat", false);
        enabled_ = config.field("enabled").boolValue("enabled", false);
        const auto path = config.field("image").stringValue("image");
        int channels = 0;
        if (!stbi_info(path.c_str(), &width_, &height_, &channels) ||
            width_ < 2 || height_ < 2 || width_ > 1024 || height_ > 1024)
            throw std::runtime_error("Patch texture dimensions must be between 2 and 1024");
        pixels_.reset(stbi_load(path.c_str(), &width_, &height_, &channels, 4));
        if (!pixels_) throw std::runtime_error("Could not decode patch texture");
    }

    bool enabled() const { return enabled_; }

    bool contains(const ScreenSample& cell) const
    {
        if (!std::isfinite(cell.depth)) return false;
        const auto local = cell.position - origin_;
        return std::abs(glm::dot(local, normal_)) <= tolerance_ &&
               glm::dot(cell.normal, normal_) > .8f &&
               std::abs(glm::dot(local, u_)) <= extent_.x * .5f &&
               std::abs(glm::dot(local, v_)) <= extent_.y * .5f;
    }

    std::optional<glm::vec3> sample(const ScreenSample& cell) const
    {
        if (!contains(cell)) return std::nullopt;
        const auto local = cell.position - origin_;
        const auto q = glm::vec2(glm::dot(local, u_), glm::dot(local, v_)) - offset_;
        auto uv = glm::vec2(cosine_ * q.x + sine_ * q.y, -sine_ * q.x + cosine_ * q.y) / tile_ + .5f;
        if (repeat_) uv = glm::fract(uv);
        else if (uv.x < 0 || uv.y < 0 || uv.x > 1 || uv.y > 1) return std::nullopt;
        const auto location = uv * glm::vec2(width_, height_) - .5f;
        const int x = static_cast<int>(std::floor(location.x)), y = static_cast<int>(std::floor(location.y));
        const auto at = [&](int xIndex, int yIndex) {
            if (repeat_) {
                xIndex = (xIndex + width_) % width_;
                yIndex = (yIndex + height_) % height_;
            } else {
                xIndex = std::clamp(xIndex, 0, width_ - 1);
                yIndex = std::clamp(yIndex, 0, height_ - 1);
            }
            return pixels_.get() + (yIndex * width_ + xIndex) * 4;
        };
        const std::array<const unsigned char*,4> taps{at(x,y),at(x+1,y),at(x,y+1),at(x+1,y+1)};
        if (std::any_of(taps.begin(), taps.end(), [](const auto* pixel) { return pixel[3] < 128; }))
            return std::nullopt;
        const auto colour = [](const unsigned char* pixel) {
            return glm::vec3(linear(pixel[0]), linear(pixel[1]), linear(pixel[2]));
        };
        const auto t = glm::fract(location);
        return glm::mix(glm::mix(colour(taps[0]), colour(taps[1]), t.x),
                        glm::mix(colour(taps[2]), colour(taps[3]), t.x), t.y);
    }

private:
    std::unique_ptr<unsigned char, decltype(&stbi_image_free)> pixels_;
    glm::vec3 origin_, u_, v_, normal_;
    glm::vec2 extent_, tile_, offset_;
    float tolerance_, cosine_, sine_;
    int width_ = 0, height_ = 0;
    bool repeat_, enabled_;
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
        out << "{\"name\":" << batchJsonText({light.name()}) << ",\"type\":\"" << type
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

class SilhouetteBoundaryDistance {
public:
    static std::optional<double> measurePixels(
        const std::vector<unsigned char>& targetMask,
        const std::vector<unsigned char>& renderedMask,
        const std::vector<unsigned char>& validPixels,
        int width,
        int height)
    {
        const auto targetBoundary = findBoundary(targetMask, validPixels, width, height);
        const auto renderedBoundary = findBoundary(renderedMask, validPixels, width, height);
        if (targetBoundary.empty() || renderedBoundary.empty()) return std::nullopt;
        double accumulatedDistance = 0;
        auto distanceToBoundary = distanceTransform(targetBoundary, width, height);
        for (const int pixel : renderedBoundary) accumulatedDistance += distanceToBoundary[pixel];
        distanceToBoundary = distanceTransform(renderedBoundary, width, height);
        for (const int pixel : targetBoundary) accumulatedDistance += distanceToBoundary[pixel];
        return accumulatedDistance / (targetBoundary.size() + renderedBoundary.size());
    }

private:
    static std::vector<int> findBoundary(
        const std::vector<unsigned char>& mask,
        const std::vector<unsigned char>& validPixels,
        int width,
        int height)
    {
        std::vector<int> boundary;
        for (int y = 0; y < height; ++y) {
            for (int x = 0; x < width; ++x) {
                const int pixel = y * width + x;
                if (!validPixels[pixel] || !mask[pixel]) continue;
                bool isBoundary = false;
                for (const auto [dx, dy] : std::array<std::pair<int, int>, 4>{{
                         {-1, 0}, {1, 0}, {0, -1}, {0, 1}}}) {
                    const int neighborX = x + dx;
                    const int neighborY = y + dy;
                    if (neighborX < 0 || neighborX >= width || neighborY < 0 || neighborY >= height) {
                        isBoundary = true;
                        break;
                    }
                    const int neighbor = neighborY * width + neighborX;
                    if (validPixels[neighbor] && !mask[neighbor]) {
                        isBoundary = true;
                        break;
                    }
                }
                if (isBoundary) boundary.push_back(pixel);
            }
        }
        return boundary;
    }

    static std::vector<double> distanceTransform(
        const std::vector<int>& boundary,
        int width,
        int height)
    {
        constexpr double diagonalCost = 1.4142135623730951;
        const double maximumDistance = std::hypot(width, height);
        std::vector<double> distance(static_cast<std::size_t>(width) * height, maximumDistance);
        for (const int pixel : boundary) distance[pixel] = 0;
        for (int y = 0; y < height; ++y) {
            for (int x = 0; x < width; ++x) {
                const int pixel = y * width + x;
                if (x > 0) distance[pixel] = std::min(distance[pixel], distance[pixel - 1] + 1);
                if (y > 0) distance[pixel] = std::min(distance[pixel], distance[pixel - width] + 1);
                if (x > 0 && y > 0)
                    distance[pixel] = std::min(distance[pixel], distance[pixel - width - 1] + diagonalCost);
                if (x + 1 < width && y > 0)
                    distance[pixel] = std::min(distance[pixel], distance[pixel - width + 1] + diagonalCost);
            }
        }
        for (int y = height - 1; y >= 0; --y) {
            for (int x = width - 1; x >= 0; --x) {
                const int pixel = y * width + x;
                if (x + 1 < width) distance[pixel] = std::min(distance[pixel], distance[pixel + 1] + 1);
                if (y + 1 < height) distance[pixel] = std::min(distance[pixel], distance[pixel + width] + 1);
                if (x + 1 < width && y + 1 < height)
                    distance[pixel] = std::min(distance[pixel], distance[pixel + width + 1] + diagonalCost);
                if (x > 0 && y + 1 < height)
                    distance[pixel] = std::min(distance[pixel], distance[pixel + width - 1] + diagonalCost);
            }
        }
        return distance;
    }
};

void replace(std::string& source, const std::string& token, const std::string& value)
{
    for (auto offset = source.find(token); offset != std::string::npos;
         offset = source.find(token, offset + value.size()))
        source.replace(offset, token.size(), value);
}
} // namespace

struct ScreenArraySearchRequest {
    std::string scenePath, imagePath, meshPath, meshMaterial, scoreMaskPath, occlusionMaskPath;
    glm::vec3 eye, lookAt;
    std::array<double, 3> fovSweep;
    std::optional<CameraHelixParameters> cameraHelix;
    int poseCount;
    double dt;
    int dimensions;
    unsigned long long seed;
    float threshold;
    std::optional<glm::vec3> baseColor;
    const PlanarPatchTexture* patchTexture;
    const BatchImageBuffer* patchMask;
};

using ScreenArrayMetricReceiver = std::function<void(BatchJsonValue, const std::string&)>;

static int screenArrayRun(int argc, char** argv, std::ostream& output = std::cout,
    const ScreenArraySearchRequest* search = nullptr, const std::string* sceneSource = nullptr,
    const std::vector<Triangle>* sharedMesh = nullptr, const ScreenArrayMetricReceiver& receiveMetric = {},
    std::unique_ptr<GrammarDocument>* preparedScene = nullptr)
{
    std::string meshPath, meshMaterial, scoreMaskPath, occlusionMaskPath, texturePath;
    std::optional<glm::vec3> fixedBaseColor;
    std::string frameDirectory, palettePath;
    bool allSurfaces = false;
    leg_frame::Palette palette{};
    std::optional<CameraHelixParameters> cameraHelix;
    std::optional<std::array<double, 3>> fovSweep;
    int scoreFrame = -1;
    int sequenceCount = 0;
    int fovCandidateCount = 1;
    int cameraPoseCount = 0;
    bool scoresOnlyRequested = false;
    bool staticGeometry = false;
    std::string scenePath, imagePath, direction = "forward";
    double dt;
    int dimensions;
    unsigned long long seed;
    float threshold, fieldOfView = 40;
    glm::vec3 eye(0, 0, 3), lookAt(0);
    try {
        if (search) {
            scenePath = search->scenePath;
            imagePath = search->imagePath;
            meshPath = search->meshPath;
            meshMaterial = search->meshMaterial;
            scoreMaskPath = search->scoreMaskPath;
            occlusionMaskPath = search->occlusionMaskPath;
            eye = search->eye;
            lookAt = search->lookAt;
            fovSweep = search->fovSweep;
            cameraHelix = search->cameraHelix;
            sequenceCount = search->poseCount;
            dt = search->dt;
            dimensions = search->dimensions;
            seed = search->seed;
            threshold = search->threshold;
            fixedBaseColor = search->baseColor;
            scoresOnlyRequested = true;
        } else {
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
                } else if (std::string(argv[argc - 2]) == "--surface-palette") {
                    if (!palettePath.empty() || !*argv[argc-1]) throw std::runtime_error("Supply one surface palette");
                    palettePath = argv[argc-1];
                    argc -= 2;
                } else if (std::string(argv[argc - 2]) == "--export-leg-frame" ||
                           std::string(argv[argc - 2]) == "--export-surface-frame") {
                    allSurfaces = std::string(argv[argc-2]) == "--export-surface-frame";
                    if (!frameDirectory.empty() || !*argv[argc - 1])
                        throw std::runtime_error("Frame export needs one new output directory");
                    frameDirectory = argv[argc - 1];
                    argc -= 2;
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
                             " [--base-color LINEAR_R LINEAR_G LINEAR_B] [--export-leg-frame NEW_DIR | --export-surface-frame NEW_DIR [--surface-palette FILE]]\n";
                return 2;
            }
            dt = std::stod(argv[3]);
            dimensions = std::stoi(argv[4]);
            seed = std::stoull(argv[5]);
            direction = argv[6];
            const bool hasThreshold = argc == 8 || argc == 16;
            threshold = hasThreshold ? std::stof(argv[7]) : 0.5f;
            const int cameraArgument = hasThreshold ? 8 : 7;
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
            scenePath = argv[1];
            imagePath = argv[2];
        }
        if (fovSweep) {
            const auto [minimumFov, maximumFov, stepFov] = *fovSweep;
            const int requestedPoseCount = sequenceCount;
            if (requestedPoseCount > 0 && !cameraHelix)
                throw std::runtime_error("--fov-sweep can combine with --sequence only when --camera-helix is also supplied");
            if (scoreFrame >= 0)
                throw std::runtime_error("--fov-sweep cannot be combined with --score-frame");
            if (minimumFov <= 0 || maximumFov < minimumFov || maximumFov >= 180 || stepFov <= 0)
                throw std::runtime_error("--fov-sweep requires 0 < MIN <= MAX < 180 and STEP > 0");
            const double intervalCount = std::floor((maximumFov - minimumFov) / stepFov + 1e-10);
            if (intervalCount + 1 > 1000000)
                throw std::runtime_error("--fov-sweep exceeds the 1,000,000 frame limit");
            fovCandidateCount = static_cast<int>(intervalCount) + 1;
            cameraPoseCount = cameraHelix ? requestedPoseCount : 1;
            if (cameraHelix && cameraPoseCount < 1)
                throw std::runtime_error("--camera-helix plus --fov-sweep requires --sequence POSE_COUNT");
            const long long totalFrames = static_cast<long long>(fovCandidateCount) * cameraPoseCount;
            if (totalFrames > 1000000)
                throw std::runtime_error("combined FOV and camera-helix search exceeds the 1,000,000 frame limit");
            sequenceCount = static_cast<int>(totalFrames);
        } else if (cameraHelix) {
            cameraPoseCount = sequenceCount;
        }
        if (!std::isfinite(threshold) || threshold < 0)
            throw std::runtime_error("Threshold must be finite and nonnegative");
        if (direction != "forward" && direction != "backward")
            throw std::runtime_error("Direction must be forward or backward");
        const EvaluationSchedule schedule(dt, dimensions, seed, direction == "backward", sequenceCount);
        if (cameraHelix) {
            if (cameraPoseCount <= 0)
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
            const int lastTurn = (cameraPoseCount - 1) / helix.stepsPerTurn;
            if (helix.cameraRadiusStart - lastTurn * helix.radiusStep <= 0)
                throw std::runtime_error("--camera-helix dR makes the camera radius nonpositive within the sequence");
        }
        std::string source;
        if (sceneSource) source = *sceneSource;
        else {
            std::ifstream file(scenePath);
            if (!file) throw std::runtime_error("Could not open grammar");
            source.assign(std::istreambuf_iterator<char>(file), {});
        }
        const bool fixedCandidateScene = fovSweep.has_value() || cameraHelix.has_value();
        std::ostringstream stepValue;
        stepValue << std::setprecision(17)
                  << (fixedCandidateScene ? 1.0 : schedule.grammarStep());
        replace(source, "@DT@", stepValue.str());
        replace(source, "@LEVELS@", std::to_string(fixedCandidateScene ? 1 : schedule.levels()));
        replace(source, "@FRAMES@", std::to_string(fixedCandidateScene ? 1 : schedule.count()));
        int width = 0, height = 0, channels = 0;
        const auto cachedImage = batchImageCache.find(batchImageCacheKey(imagePath, 3));
        std::unique_ptr<unsigned char, decltype(&stbi_image_free)> image(nullptr, stbi_image_free);
        const unsigned char* imagePixels = nullptr;
        if (cachedImage != batchImageCache.end()) {
            width = cachedImage->second.width;
            height = cachedImage->second.height;
            channels = cachedImage->second.channels;
            imagePixels = cachedImage->second.pixels.data();
        } else {
            if (!stbi_info(imagePath.c_str(), &width, &height, &channels) || width <= 0 || height <= 0 ||
                static_cast<long long>(width) * height > 16000000)
                throw std::runtime_error("Expected an input image with at most 16 million pixels");
            image.reset(stbi_load(imagePath.c_str(), &width, &height, &channels, 3));
            imagePixels = image.get();
        }
        if (!imagePixels) throw std::runtime_error("Could not decode image");
        std::unique_ptr<WorldSpaceTriplanarTexture> worldTexture;
        if (!texturePath.empty())
            worldTexture = std::make_unique<WorldSpaceTriplanarTexture>(texturePath);

        if (scoreFrame >= schedule.count()) throw std::runtime_error("Score frame is outside the evaluation schedule");
        if (!palettePath.empty()) {
            if (!allSurfaces) throw std::runtime_error("--surface-palette requires --export-surface-frame");
            palette = leg_frame::readPalette(palettePath);
        }
        if (!frameDirectory.empty()) {
            if (!meshPath.empty()) throw std::runtime_error("Surface IDs require a labelled grammar scene; external OBJ triangles carry no ownership");
            if (!fixedBaseColor) throw std::runtime_error("A labelled frame requires --base-color R G B so rendered appearances are independent of the target image");
            if (scoreFrame < 0 && schedule.count() != 1)
                throw std::runtime_error("Select a single labelled export frame with --score-frame INDEX or --sequence 1");
        }
        const bool scoreOnly = scoresOnlyRequested || scoreFrame >= 0 || !frameDirectory.empty();
        std::unique_ptr<unsigned char, decltype(&stbi_image_free)> scoreMask(nullptr, stbi_image_free);
        std::unique_ptr<unsigned char, decltype(&stbi_image_free)> occlusionMask(nullptr, stbi_image_free);
        const unsigned char* scoreMaskPixels = nullptr;
        const unsigned char* occlusionPixels = nullptr;
        std::vector<int> scoreMaskOffsets;
        if (!scoreMaskPath.empty()) {
            const auto cachedMask = batchImageCache.find(batchImageCacheKey(scoreMaskPath, 1));
            int maskWidth = 0, maskHeight = 0, maskChannels = 0;
            if (cachedMask != batchImageCache.end()) {
                maskWidth = cachedMask->second.width;
                maskHeight = cachedMask->second.height;
                maskChannels = cachedMask->second.channels;
                scoreMaskPixels = cachedMask->second.pixels.data();
            } else {
                if (!stbi_info(scoreMaskPath.c_str(), &maskWidth, &maskHeight, &maskChannels))
                    throw std::runtime_error("Could not read score mask dimensions");
                scoreMask.reset(stbi_load(scoreMaskPath.c_str(), &maskWidth, &maskHeight, &maskChannels, 1));
                scoreMaskPixels = scoreMask.get();
            }
            if (maskWidth != width || maskHeight != height)
                throw std::runtime_error("Score mask must match the input image dimensions");
            if (!scoreMaskPixels) throw std::runtime_error("Could not decode score mask");
            const auto maskPixelCount = static_cast<std::size_t>(width) * height;
            scoreMaskOffsets.reserve(maskPixelCount);
            for (std::size_t offset = 0; offset < maskPixelCount; ++offset)
                if (scoreMaskPixels[offset] >= 128) scoreMaskOffsets.push_back(static_cast<int>(offset));
            if (scoreMaskOffsets.empty()) throw std::runtime_error("Score mask has no selected pixels");
        }
        if (!occlusionMaskPath.empty()) {
            const auto cachedMask = batchImageCache.find(batchImageCacheKey(occlusionMaskPath, 1));
            int maskWidth = 0, maskHeight = 0, maskChannels = 0;
            if (cachedMask != batchImageCache.end()) {
                maskWidth = cachedMask->second.width;
                maskHeight = cachedMask->second.height;
                maskChannels = cachedMask->second.channels;
                occlusionPixels = cachedMask->second.pixels.data();
            } else {
                if (!stbi_info(occlusionMaskPath.c_str(), &maskWidth, &maskHeight, &maskChannels))
                    throw std::runtime_error("Could not read occlusion mask dimensions");
                occlusionMask.reset(stbi_load(occlusionMaskPath.c_str(), &maskWidth, &maskHeight,
                                              &maskChannels, 1));
                occlusionPixels = occlusionMask.get();
            }
            if (maskWidth != width || maskHeight != height)
                throw std::runtime_error("Occlusion mask must match the input image dimensions");
            if (!occlusionPixels) throw std::runtime_error("Could not decode occlusion mask");
        }

        const auto pixelCount = static_cast<std::size_t>(width) * height;
        std::vector<glm::dvec3> superposition(scoreOnly ? 0 : pixelCount, glm::dvec3(0));
        std::vector<unsigned int> coverage(scoreOnly ? 0 : pixelCount, 0);
        const auto localMesh = sharedMesh || meshPath.empty() ? std::vector<Triangle>{} : readTriangleMesh(meshPath);
        const auto& triangles = sharedMesh ? *sharedMesh : localMesh;
        const auto* meshMatte = meshPath.empty() ? nullptr : sor_matte::lookup(sor_matte::resolve(meshMaterial));
        if (!meshPath.empty() && !meshMatte) throw std::runtime_error("OBJ material needs a SOR registry entry");
        std::optional<sor_matte::Material> meshMaterialState;
        if (meshMatte) meshMaterialState = *meshMatte;
        std::unique_ptr<ScreenArray> cachedScreen;
        std::vector<int> cachedGeometryOffsets;
        output << std::setprecision(9);
        std::unique_ptr<GrammarDocument> localScene;
        auto& fixedScene = preparedScene ? *preparedScene : localScene;
        const int evaluationCount = scoreFrame >= 0 ? 1 : schedule.count();
        for (int step = 0; step < evaluationCount; ++step) {
            const int index = scoreFrame >= 0 ? scoreFrame : schedule.index(step);
            const int fovIndex = fovSweep ? index % fovCandidateCount : 0;
            const int cameraPoseIndex = cameraHelix
                ? (fovSweep ? index / fovCandidateCount : index) : 0;
            glm::dvec3 frameEye(eye), frameLookAt(lookAt);
            int cameraHelixTurn = -1;
            double cameraHelixTheta = 0;
            double cameraDistance = glm::length(frameEye - frameLookAt);
            const float frameFieldOfView = fovSweep
                ? static_cast<float>((*fovSweep)[0] + fovIndex * (*fovSweep)[2])
                : fieldOfView;
            if (cameraHelix) {
                const auto pose = cameraPoseForIndex(*cameraHelix, glm::dvec3(eye),
                                                     glm::dvec3(lookAt), frameFieldOfView, cameraPoseIndex);
                frameEye = pose.camera.eye;
                frameLookAt = pose.lookAt;
                cameraHelixTurn = pose.helixTurn;
                cameraHelixTheta = pose.thetaDegrees;
                cameraDistance = pose.cameraRadius;
            }
            const PerspectiveCamera frameCamera(frameEye, frameLookAt, frameFieldOfView);
            const double grammarTime = fixedCandidateScene ? 0.0 : schedule.time(index);
            if (!fixedCandidateScene || !fixedScene) {
                auto scene = std::make_unique<GrammarDocument>();
                grammar_rng.seed(seed);
                if (!setGrammarEvaluationTime(scene.get(), grammarTime))
                    throw std::runtime_error("Invalid grammar time");
                setGrammarEvaluationDiagnosticsQuiet(scene.get(), true);
                std::istringstream input(source);
                scene->loadFromStream(input, scenePath);
                if (scene->error_details.empty()) {
                    scene->addContext();
                    scene->context->genPrimitives();
                    scene->generateGeometry();
                }
                if (!scene->error_details.empty())
                    throw std::runtime_error(scene->error_details.front().message);
                fixedScene = std::move(scene);
            }
            auto& grammar = *fixedScene;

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
                frameScreen = std::make_unique<ScreenArray>(width, height, frameCamera, !frameDirectory.empty(), allSurfaces);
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
            std::ostringstream audit;
            std::ostream& out = receiveMetric ? static_cast<std::ostream&>(audit) : output;
            out << std::setprecision(9);
            out << "{\"index\":" << index << ",\"t\":" << grammarTime
                      << ",\"fovIndex\":" << fovIndex
                      << ",\"cameraPoseIndex\":" << cameraPoseIndex
                      << ",\"coordinates\":";
            schedule.writeCoordinates(out, index);
            out << ",\"cameraEye\":[" << frameEye.x << ',' << frameEye.y << ',' << frameEye.z
                      << "],\"cameraLookAt\":[" << frameLookAt.x << ',' << frameLookAt.y << ',' << frameLookAt.z
                      << "],\"cameraDistance\":" << cameraDistance
                      << ",\"cameraHelixTurn\":" << cameraHelixTurn
                      << ",\"cameraHelixThetaDegrees\":" << cameraHelixTheta;
            out << ',';
            writeCameraModelAudit(out, frameCamera, width, height);
            out << ',';
            writeLightModelAudit(out, lighting);
            writePointLightAudit(out, lighting);
            out << ",\"surfaceSigma\":";
            writeOptionalFloat(out, surface.sigmaOverride());
            out << ",\"surfaceAmbient\":";
            writeOptionalFloat(out, surface.ambientOverride());
            out << ",\"texturePeriod\":" << textureParameters.period
                      << ",\"textureStrength\":" << textureParameters.strength
                      << ",\"baseColor\":[";
            const auto baseColorAudit = fixedBaseColor.value_or(glm::vec3(-1));
            out << baseColorAudit.r << ',' << baseColorAudit.g << ',' << baseColorAudit.b << ']'
                      << ",\"walker\":{\"xx\":" << walker[0].x
                      << ",\"xy\":" << walker[1].x
                      << ",\"yx\":" << walker[0].y
                      << ",\"yy\":" << walker[1].y
                      << ",\"u\":" << walker[2].x
                      << ",\"v\":" << walker[2].y << '}';
            double visualDistance = 0, patchDistance = 0;
            std::size_t visualDistancePixels = 0, patchSupport = 0, patchSamples = 0;
            const auto* patch = search ? search->patchTexture : nullptr;
            std::size_t targetMaskPixels = 0;
            std::size_t geometryPixels = 0;
            std::size_t silhouetteIntersectionPixels = 0;
            std::optional<double> silhouetteBoundaryDistancePixels;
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
                const auto* pixel = imagePixels + (sy * width + sx) * 3;
                const auto gain = lightAt(cell, lighting, glm::vec3(frameCamera.eye), surface);
                glm::vec3 baseColor = fixedBaseColor.value_or(
                    glm::vec3(linear(pixel[0]), linear(pixel[1]), linear(pixel[2])));
                if (allSurfaces) {
                    const auto& colour = palette[screen->owners()[offset]];
                    if (colour) baseColor = *colour;
                }
                if (worldTexture && textureParameters.strength > 0 && std::isfinite(cell.depth))
                    baseColor = worldTexture->apply(baseColor, cell.position, cell.normal,
                                                    textureParameters.period, textureParameters.strength);
                if (patch && patch->enabled())
                    if (auto mapped = patch->sample(cell)) baseColor = *mapped;
                return std::pair<glm::vec3, glm::vec3>(gain * baseColor, gain);
            };

            if (!frameDirectory.empty()) {
                leg_frame::write(frameDirectory, width, height, screen->owners(), screen->bindingCounts(), allSurfaces, palette,
                    index, grammarTime, seed, frameCamera, frameLookAt, *fixedBaseColor,
                    [&](int offset) { return shadePixel(offset).first; });
            }

            const auto accumulateScore = [&](int offset, glm::vec3 color) {
                const auto* target = imagePixels + offset * 3;
                const glm::vec3 reference(linear(target[0]), linear(target[1]), linear(target[2]));
                const glm::dvec3 difference = glm::dvec3(color) - glm::dvec3(reference);
                const double distance = std::sqrt(glm::dot(difference, difference));
                visualDistance += distance;
                ++visualDistancePixels;
                if (patch && (!search->patchMask || search->patchMask->pixels[offset] >= 128)) {
                    const auto& cell = screen->at(offset % width, offset / width);
                    if (patch->contains(cell)) ++patchSupport;
                    if (patch->sample(cell)) { patchDistance += distance; ++patchSamples; }
                }
            };

            const auto isOccluded = [&](int offset) {
                return occlusionPixels && occlusionPixels[offset] >= 128;
            };

            std::vector<unsigned char> targetSilhouette;
            std::vector<unsigned char> renderedSilhouette;
            std::vector<unsigned char> validSilhouettePixels;
            if (scoreMaskPixels) {
                targetSilhouette.resize(pixelCount);
                renderedSilhouette.resize(pixelCount);
                validSilhouettePixels.resize(pixelCount);
            }
            for (std::size_t offset = 0; offset < pixelCount; ++offset) {
                const int integerOffset = static_cast<int>(offset);
                if (isOccluded(integerOffset)) continue;
                const bool targetSelected = scoreMaskPixels && scoreMaskPixels[offset] >= 128;
                const auto& cell = screen->at(integerOffset % width, integerOffset / width);
                const bool geometrySelected = std::isfinite(cell.depth);
                if (scoreMaskPixels) {
                    validSilhouettePixels[offset] = 1;
                    targetSilhouette[offset] = targetSelected;
                    renderedSilhouette[offset] = geometrySelected;
                }
                targetMaskPixels += targetSelected ? 1 : 0;
                geometryPixels += geometrySelected ? 1 : 0;
                silhouetteIntersectionPixels += targetSelected && geometrySelected ? 1 : 0;
            }
            if (scoreMaskPixels)
                silhouetteBoundaryDistancePixels = SilhouetteBoundaryDistance::measurePixels(
                    targetSilhouette, renderedSilhouette, validSilhouettePixels, width, height);

            if (scoreOnly) {
                const std::vector<int>* scoringOffsets = nullptr;
                if (scoreMaskPixels) {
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
                out << ",\"rgb\":[";
                for (int y = 0; y < height; ++y) {
                    if (y) out << ',';
                    out << '[';
                    for (int x = 0; x < width; ++x) {
                        const int offset = y * width + x;
                        const auto& cell = screen->at(x, y);
                        const bool selected = std::isfinite(cell.depth) &&
                            !isOccluded(offset) &&
                            (!scoreMaskPixels || scoreMaskPixels[offset] >= 128);
                        const auto shaded = shadePixel(offset);
                        const auto color = shaded.first;
                        const auto gain = shaded.second;
                        if (selected) accumulateScore(offset, color);
                        if (x) out << ',';
                        writeRgb(out, color);
                        lightArray.push_back(gain);
                        const glm::vec3 luminanceWeights(0.2126f, 0.7152f, 0.0722f);
                        const bool passes = !isOccluded(offset) &&
                            glm::dot(color, luminanceWeights) > threshold;
                        mask.push_back(passes);
                        superposition[offset] += glm::dvec3(color);
                        coverage[offset] += passes;
                    }
                    out << ']';
                }
                out << "],\"screen\":";
                writeGrid(out, width, height, [&](int i) { writeRgb(out, lightArray[i]); });
                out << ",\"threshold\":" << threshold << ",\"mask\":";
                writeGrid(out, width, height, [&](int i) { out << static_cast<int>(mask[i]); });
            }
            const std::size_t occlusionMaskPixels = occlusionPixels
                ? static_cast<std::size_t>(std::count_if(occlusionPixels,
                    occlusionPixels + pixelCount,
                    [](unsigned char value) { return value >= 128; })) : 0;
            const double silhouetteIou = scoreMaskPixels
                ? static_cast<double>(silhouetteIntersectionPixels) /
                    std::max<std::size_t>(1, targetMaskPixels + geometryPixels - silhouetteIntersectionPixels)
                : 0.0;
            out << ",\"visual_distance\":" << visualDistance
                      << ",\"visual_distance_pixels\":" << visualDistancePixels
                      << ",\"mean_linear_rgb_error\":"
                      << (visualDistancePixels ? visualDistance / visualDistancePixels : std::sqrt(3.0))
                      << ",\"rgb_pixel_coverage\":"
                      << static_cast<double>(visualDistancePixels) /
                          std::max<std::size_t>(1, targetMaskPixels ? targetMaskPixels : geometryPixels)
                      << ",\"geometry_pixels\":" << geometryPixels
                      << ",\"target_mask_pixels\":" << targetMaskPixels
                      << ",\"silhouette_intersection_pixels\":" << silhouetteIntersectionPixels
                      << ",\"occlusion_mask_pixels\":" << occlusionMaskPixels
                      << ",\"silhouette_iou\":";
            if (scoreMaskPixels) out << silhouetteIou;
            else out << "null";
            out << ",\"silhouette_boundary_distance_px\":";
            if (silhouetteBoundaryDistancePixels) out << *silhouetteBoundaryDistancePixels;
            else out << "null";
            out << ",\"silhouette_boundary_distance_normalized\":";
            if (silhouetteBoundaryDistancePixels)
                out << *silhouetteBoundaryDistancePixels / std::hypot(width, height);
            else out << "null";
            out << ",\"silhouette_fit_loss\":";
            if (scoreMaskPixels && silhouetteBoundaryDistancePixels) {
                const double normalizedBoundaryDistance =
                    *silhouetteBoundaryDistancePixels / std::hypot(width, height);
                out << (1.0 - silhouetteIou + normalizedBoundaryDistance);
            } else {
                out << "null";
            }
            if (patch) {
                out << ",\"rendered_patch\":{\"compared_pixels\":" << patchSamples
                    << ",\"eligible_pixels\":" << patchSupport << ",\"mean_linear_rgb_error\":";
                if (patchSamples) out << patchDistance / patchSamples;
                else out << "null";
                out << '}';
            }
            out << "}\n";
            if (!out) throw std::runtime_error("Could not write screen array");
            if (receiveMetric) {
                const auto rowText = audit.str();
                receiveMetric(BatchJsonParser(rowText).parse(), rowText);
            }
        }
        if (scoreOnly) return 0;
        output << "{\"type\":\"superposition\",\"frames\":" << schedule.count() << ",\"rgb_sum\":";
        writeGrid(output, width, height, [&](int i) { writeRgb(output, superposition[i]); });
        output << ",\"coverage\":";
        writeGrid(output, width, height, [&](int i) { output << coverage[i]; });
        output << "}\n";
        if (!output) throw std::runtime_error("Could not write superposition");
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "screen-array: " << error.what() << '\n';
        return 1;
    }
}

static BatchJsonValue solveScreenArrayBatch(const char* manifestPath, const BatchJsonValue* nativeDocument,
    const std::map<std::string, std::string>& sceneSources, const std::string* meshSource, std::ostream* trace)
{
    std::ifstream manifestFile;
    if (manifestPath) {
        manifestFile.open(manifestPath);
        if (!manifestFile) throw std::runtime_error("Could not open batch manifest");
    }
    const auto splitTabs = [](const std::string& line) {
        std::vector<std::string> fields;
        std::size_t start = 0;
        for (std::size_t i = 0; i <= line.size(); ++i) {
            if (i == line.size() || line[i] == '\t') {
                fields.push_back(line.substr(start, i - start));
                start = i + 1;
            }
        }
        return fields;
    };
    std::string line;
    if (manifestPath && !std::getline(manifestFile, line)) throw std::runtime_error("Empty batch manifest");
    std::vector<std::string> config;
    std::vector<std::vector<std::string>> jsonCandidateRows;
    std::vector<std::vector<std::string>> jsonViewRows;
    std::map<std::string, std::vector<BatchLandmark>> viewLandmarks;
    std::map<std::string, std::string> patchMasks;
    double silhouetteWeight = 1.0;
    double complexityWeight = 0.01;
    double poseRgbWeight = 0.01;
    double searchMinimumFov = 0;
    double searchMaximumFov = 0;
    double coarseFovStep = 0;
    double fineFovStep = 0;
    std::optional<glm::vec3> baseColor;
    std::unique_ptr<PlanarPatchTexture> patchTexture;
    const auto firstContent = line.find_first_not_of(" \t\r\n");
    const bool isJson = nativeDocument || (firstContent != std::string::npos && line[firstContent] == '{');
    if (isJson) {
        BatchJsonValue fileDocument;
        if (!nativeDocument) {
            manifestFile.clear();
            manifestFile.seekg(0);
            const std::string jsonText((std::istreambuf_iterator<char>(manifestFile)), {});
            fileDocument = BatchJsonParser(jsonText).parse();
        }
        const auto& document = nativeDocument ? *nativeDocument : fileDocument;
        if (!document.isObject()) throw std::runtime_error("JSON batch manifest root must be an object");
        if (const auto* patch = document.optionalField("patch_texture"))
            patchTexture = std::make_unique<PlanarPatchTexture>(*patch);
        const auto numberAsText = [](double number) {
            std::ostringstream text;
            text << std::setprecision(17) << number;
            return text.str();
        };
        const auto jsonNumber = [](const BatchJsonValue& value, const std::string& field) {
            return value.numberValue(field);
        };
        const auto numberText = [&](const BatchJsonValue& object, const std::string& key, double fallback) {
            const auto* value = object.optionalField(key);
            return numberAsText(value ? jsonNumber(*value, key) : fallback);
        };
        const auto optionalString = [](const BatchJsonValue& object, const std::string& key) {
            const auto* value = object.optionalField(key);
            return value ? value->stringValue(key) : std::string();
        };
        const auto vector3 = [&](const BatchJsonValue& value, const std::string& field) {
            const auto& array = value.arrayValue(field);
            if (array.size() != 3)
                throw std::runtime_error("JSON manifest field must contain three numbers: " + field);
            return std::array<std::string, 3>{
                numberAsText(jsonNumber(array[0], field)),
                numberAsText(jsonNumber(array[1], field)),
                numberAsText(jsonNumber(array[2], field))};
        };
        const auto vector2 = [&](const BatchJsonValue& value, const std::string& field) {
            const auto& array = value.arrayValue(field);
            if (array.size() != 2)
                throw std::runtime_error("JSON manifest field must contain two numbers: " + field);
            return std::array<std::string, 2>{
                numberAsText(jsonNumber(array[0], field)),
                numberAsText(jsonNumber(array[1], field))};
        };
        config = {"CONFIG", "", document.field("mesh").stringValue("mesh"),
            document.field("material").stringValue("material"),
            numberText(document, "dt", 1), numberText(document, "dimensions", 2),
            numberText(document, "seed", 1), numberText(document, "threshold", 0),
            numberText(document.field("fov"), "min", 25), numberText(document.field("fov"), "max", 70),
            numberText(document.field("fov"), "step", 5)};
        if (const auto* scorePolicy = document.optionalField("score_policy")) {
            silhouetteWeight = std::stod(numberText(*scorePolicy, "silhouette_weight", silhouetteWeight));
            complexityWeight = std::stod(numberText(*scorePolicy, "complexity_weight", complexityWeight));
            poseRgbWeight = std::stod(numberText(*scorePolicy, "pose_rgb_weight", poseRgbWeight));
        }
        if (const auto* schedule = document.optionalField("search_schedule");
            schedule && schedule->isObject()) {
            searchMinimumFov = std::stod(numberText(*schedule, "minimum_fov", 0));
            searchMaximumFov = std::stod(numberText(*schedule, "maximum_fov", 0));
            coarseFovStep = std::stod(numberText(*schedule, "coarse_step", 0));
            fineFovStep = std::stod(numberText(*schedule, "fine_step", 0));
            if (searchMinimumFov <= 0 || searchMaximumFov <= searchMinimumFov ||
                coarseFovStep <= 0 || fineFovStep <= 0)
                throw std::runtime_error("search_schedule requires valid FOV bounds and positive coarse/fine steps");
        }
        const BatchJsonValue* candidatesValue = document.optionalField("candidates");
        if (candidatesValue && candidatesValue->isArray()) {
            for (const auto& candidate : candidatesValue->arrayValue("candidates")) {
                const auto& fov = candidate.field("fov");
                jsonCandidateRows.push_back({"CANDIDATE", candidate.field("name").stringValue("candidate.name"),
                    candidate.field("scene").stringValue("candidate.scene"), numberText(fov, "min", 25),
                    numberText(fov, "max", 70), numberText(fov, "step", 5),
                    numberText(candidate, "complexity", -1)});
            }
        }
        if (const auto* values = document.optionalField("base_color")) {
            auto components = vector3(*values, "base_color");
            baseColor = glm::vec3(std::stof(components[0]), std::stof(components[1]), std::stof(components[2]));
            if (glm::any(glm::lessThan(*baseColor, glm::vec3(0))) ||
                glm::any(glm::greaterThan(*baseColor, glm::vec3(1))))
                throw std::runtime_error("base_color channels must be in [0, 1]");
        }
        const auto& viewsValue = document.field("views").arrayValue("views");
        for (const auto& view : viewsValue) {
            const auto eye = vector3(view.field("camera").field("eye"), "view.camera.eye");
            const auto look = vector3(view.field("camera").field("lookat"), "view.camera.lookat");
            const auto* search = view.optionalField("camera_search");
            const bool isFitView = optionalString(view, "role").empty() || optionalString(view, "role") == "fit";
            const bool usePoseSearch = isFitView && search && search->isObject();
            const BatchJsonValue emptySearch{BatchJsonValue::Object{}};
            const BatchJsonValue& searchValues = usePoseSearch ? *search : emptySearch;
            jsonViewRows.push_back({"VIEW", view.field("name").stringValue("view.name"),
                view.field("image").stringValue("view.image"), eye[0], eye[1], eye[2],
                look[0], look[1], look[2], optionalString(view, "score_mask"),
                optionalString(view, "occlusion_mask"),
                numberText(searchValues, "pose_count", 0), numberText(searchValues, "lookat_radius", 0),
                numberText(searchValues, "pitch_per_turn", 0), numberText(searchValues, "camera_radius_start", 0),
                numberText(searchValues, "radius_step", 0), numberText(searchValues, "theta_step_degrees", 0),
                numberText(searchValues, "start_theta_degrees", 0), numberText(searchValues, "phase_degrees", 0),
                optionalString(view, "role").empty() ? "fit" : optionalString(view, "role")});
            if (const auto* patchMask = view.optionalField("patch_mask"))
                patchMasks.emplace(view.field("name").stringValue("view.name"), patchMask->stringValue("patch_mask"));
            if (const auto* landmarks = view.optionalField("leg_landmarks")) {
                for (const auto& landmark : landmarks->arrayValue("view.leg_landmarks")) {
                    const auto worldValues = vector3(landmark.field("world"), "landmark.world");
                    const auto pixelValues = vector2(landmark.field("pixel"), "landmark.pixel");
                    viewLandmarks[view.field("name").stringValue("view.name")].push_back({
                        glm::dvec3(std::stod(worldValues[0]), std::stod(worldValues[1]), std::stod(worldValues[2])),
                        glm::dvec2(std::stod(pixelValues[0]), std::stod(pixelValues[1])),
                        landmark.optionalField("visible") ? landmark.field("visible").boolValue("landmark.visible", true) : true,
                        landmark.optionalField("occluded") ? landmark.field("occluded").boolValue("landmark.occluded", false) : false});
                }
            }
        }
    } else {
        config = splitTabs(line);
    }
    if (config.size() != 11 || config[0] != "CONFIG")
        throw std::runtime_error("Batch manifest must be a JSON object or start with a CONFIG TSV row");
    const std::string& defaultScene = config[1];
    const std::string& mesh = config[2];
    const std::string& material = config[3];
    const std::string& dtText = config[4];
    const std::string& dimensionsText = config[5];
    const std::string& seed = config[6];
    const std::string& threshold = config[7];
    const std::string& fovMinText = config[8];
    const std::string& fovMaxText = config[9];
    const std::string& fovStepText = config[10];
    if (mesh.empty()) throw std::runtime_error("Batch manifest needs a mesh path");
    struct BatchCandidate {
        std::string name, scene, fovMin, fovMax, fovStep;
        double complexity = -1;
    };
    std::vector<BatchCandidate> candidates;
    std::vector<std::vector<std::string>> viewRows;
    candidates.reserve(jsonCandidateRows.size());
    viewRows = std::move(jsonViewRows);
    for (const auto& fields : jsonCandidateRows)
        candidates.push_back({fields[1], fields[2], fields[3], fields[4], fields[5], std::stod(fields[6])});
    while (!isJson && std::getline(manifestFile, line)) {
        if (line.empty()) continue;
        auto fields = splitTabs(line);
        if (!fields.empty() && fields[0] == "CANDIDATE") {
            if (fields.size() != 6 || fields[1].empty() || fields[2].empty())
                throw std::runtime_error("CANDIDATE row needs name, scene, and FOV min/max/step");
            candidates.push_back({fields[1], fields[2], fields[3], fields[4], fields[5], -1});
        } else if (!fields.empty() && fields[0] == "VIEW") {
            if (fields.size() != 19 || fields[1].empty() || fields[2].empty())
                throw std::runtime_error("Each batch view row needs 18 tab-separated values");
            viewRows.push_back(std::move(fields));
        } else {
            throw std::runtime_error("Batch manifest rows must be CANDIDATE or VIEW");
        }
    }
    if (viewRows.empty()) throw std::runtime_error("Batch manifest contains no VIEW rows");
    if (candidates.empty()) {
        if (defaultScene.empty()) throw std::runtime_error("Batch manifest needs a scene or at least one candidate");
            candidates.push_back({"shared", defaultScene, fovMinText, fovMaxText, fovStepText, -1});
    }

    batchImageCache.clear();
    struct CacheLifetime {
        ~CacheLifetime() { batchImageCache.clear(); }
    } cacheLifetime;
    std::size_t cacheBytes = 0;
    constexpr std::size_t maximumBatchImageBytes = 512u * 1024u * 1024u;
    const auto preload = [&](const std::string& path, int outputChannels) {
        if (path.empty()) return;
        const std::string key = batchImageCacheKey(path, outputChannels);
        if (batchImageCache.find(key) != batchImageCache.end()) return;
        int width = 0, height = 0, inputChannels = 0;
        if (!stbi_info(path.c_str(), &width, &height, &inputChannels) || width <= 0 || height <= 0 ||
            static_cast<long long>(width) * height > 16000000)
            throw std::runtime_error("Batch image/mask is unreadable or exceeds 16 million pixels: " + path);
        std::unique_ptr<unsigned char, decltype(&stbi_image_free)> decoded(
            stbi_load(path.c_str(), &width, &height, &inputChannels, outputChannels), stbi_image_free);
        if (!decoded) throw std::runtime_error("Could not decode batch image/mask: " + path);
        const std::size_t byteCount = static_cast<std::size_t>(width) * height * outputChannels;
        if (cacheBytes + byteCount > maximumBatchImageBytes)
            throw std::runtime_error("Batch decoded images exceed the 512 MiB memory limit");
        BatchImageBuffer buffer;
        buffer.width = width;
        buffer.height = height;
        buffer.channels = outputChannels;
        buffer.pixels.assign(decoded.get(), decoded.get() + byteCount);
        batchImageCache.emplace(key, std::move(buffer));
        cacheBytes += byteCount;
    };
    for (const auto& view : viewRows) {
        preload(view[2], 3);
        preload(view[9], 1);
        preload(view[10], 1);
        if (const auto mask = patchMasks.find(view[1]); mask != patchMasks.end())
            preload(mask->second, 1);
        const auto& image = batchImageCache.at(batchImageCacheKey(view[2], 3));
        if (const auto mask = patchMasks.find(view[1]); mask != patchMasks.end()) {
            const auto& decoded = batchImageCache.at(batchImageCacheKey(mask->second, 1));
            if (decoded.width != image.width || decoded.height != image.height)
                throw std::runtime_error("Patch mask dimensions do not match view: " + view[1]);
        }
        for (std::size_t index : {9, 10}) {
            if (view[index].empty()) continue;
            const auto& mask = batchImageCache.at(batchImageCacheKey(view[index], 1));
            if (mask.width != image.width || mask.height != image.height)
                throw std::runtime_error("Mask dimensions do not match view: " + view[1]);
            if (index == 9 && std::none_of(mask.pixels.begin(), mask.pixels.end(),
                     [](unsigned char pixel) { return pixel >= 128; }))
                throw std::runtime_error("Score mask has no selected pixels in view: " + view[1]);
        }
    }
    std::istringstream meshInput;
    if (meshSource) meshInput.str(*meshSource);
    const auto sharedMesh = meshSource ? readTriangleMesh(meshInput) : readTriangleMesh(mesh);

    struct RenderedBatchMetric {
        std::string viewName;
        std::string role;
        BatchJsonValue metrics;
        double rgbError = std::sqrt(3.0);
        std::optional<double> silhouetteIou;
        std::optional<double> silhouetteLoss;
        double poseScore = std::numeric_limits<double>::infinity();
        int activeLights = 0;
    };
    using ViewMetrics = std::map<std::string, RenderedBatchMetric>;
    std::map<std::string, std::map<double, ViewMetrics>> bestViewMetrics;
    const auto jsonNumber = [](const BatchJsonValue& row, const char* name) -> std::optional<double> {
        const auto* value = row.optionalField(name);
        return value && !value->isNull() ? std::optional<double>(value->numberValue(name)) : std::nullopt;
    };
    const auto poseFitScore = [&](const BatchJsonValue& row, const std::string& viewName,
                                  double rgbError, std::optional<double> silhouetteLoss) {
        std::vector<double> terms;
        if (silhouetteLoss) terms.push_back(*silhouetteLoss);
        const auto landmarks = viewLandmarks.find(viewName);
        if (landmarks != viewLandmarks.end() && !landmarks->second.empty()) {
            const auto vector = [](const BatchJsonValue& object, const char* field) {
                const auto& elements = object.field(field).arrayValue(field);
                return glm::dvec3(elements.at(0).numberValue(field),
                                  elements.at(1).numberValue(field), elements.at(2).numberValue(field));
            };
            const auto& cameraModel = row.field("cameraModel");
            const auto& imageSize = cameraModel.field("imageSize").arrayValue("imageSize");
            const double fov = cameraModel.field("verticalFovDegrees").numberValue("verticalFovDegrees");
            const auto eye = vector(row, "cameraEye");
            const PerspectiveCamera camera(eye, vector(row, "cameraLookAt"), static_cast<float>(fov));
            const double width = imageSize.at(0).numberValue("width");
            const double height = imageSize.at(1).numberValue("height");
            const double focal = height / (2 * std::tan(glm::radians(fov) / 2));
            double squaredResidual = 0;
            std::size_t usedLandmarks = 0;
            for (const auto& landmark : landmarks->second) {
                if (!landmark.visible || landmark.occluded) continue;
                const glm::dvec3 relative = landmark.world - eye;
                const double depth = camera.depth(landmark.world);
                if (depth <= 1e-6) continue;
                const double projectedX = width / 2 + focal * glm::dot(relative, camera.right) / depth;
                const double projectedY = height / 2 - focal * glm::dot(relative, camera.up) / depth;
                const double dx = projectedX - landmark.pixel.x;
                const double dy = projectedY - landmark.pixel.y;
                squaredResidual += dx * dx + dy * dy;
                ++usedLandmarks;
            }
            if (usedLandmarks > 0)
                terms.push_back(std::sqrt(squaredResidual / usedLandmarks) / std::hypot(width, height));
        }
        const double geometryScore = terms.empty() ? 0.0 :
            std::accumulate(terms.begin(), terms.end(), 0.0) / terms.size();
        return geometryScore + poseRgbWeight * rgbError;
    };

    const auto renderCandidates = [&]() {
        for (const auto& candidate : candidates) {
            std::unique_ptr<GrammarDocument> preparedScene;
            const auto source = sceneSources.find(candidate.name);
            for (const auto& view : viewRows) {
                const auto& name = view[1];
                const auto patchMask = patchMasks.find(name);
                const auto* patchPixels = patchMask == patchMasks.end() ? nullptr :
                    &batchImageCache.at(batchImageCacheKey(patchMask->second, 1));
                ScreenArraySearchRequest request{
                    candidate.scene, view[2], mesh, material, view[9], view[10],
                    glm::vec3(std::stof(view[3]), std::stof(view[4]), std::stof(view[5])),
                    glm::vec3(std::stof(view[6]), std::stof(view[7]), std::stof(view[8])),
                    {std::stod(candidate.fovMin), std::stod(candidate.fovMax), std::stod(candidate.fovStep)},
                    std::nullopt, std::stoi(view[11]), std::stod(dtText), std::stoi(dimensionsText),
                    std::stoull(seed), std::stof(threshold), baseColor, patchTexture.get(), patchPixels};
                if (request.poseCount > 0) {
                    request.cameraHelix = CameraHelixParameters{
                        std::stod(view[12]), std::stod(view[13]), std::stod(view[14]),
                        std::stod(view[15]), std::stod(view[16]), std::stod(view[17]),
                        std::stod(view[18]), 0};
                }
                if (trace) {
                    writeBatchJson(*trace, BatchJsonValue{BatchJsonValue::Object{
                        {"batchCandidate", {candidate.name}}, {"batchView", {name}}}});
                    *trace << '\n';
                }
                const auto receive = [&](BatchJsonValue row, const std::string& rowText) {
                    if (trace) *trace << rowText;
                    const auto fov = jsonNumber(row.field("cameraModel"), "verticalFovDegrees");
                    const auto rgb = jsonNumber(row, "mean_linear_rgb_error");
                    if (!fov || !rgb)
                        throw std::runtime_error("screen-array row is missing candidate score metrics");
                    const auto iou = jsonNumber(row, "silhouette_iou");
                    const auto loss = jsonNumber(row, "silhouette_fit_loss");
                    const auto lights = jsonNumber(row.field("lightModel"), "activeCount");
                    const auto poseScore = poseFitScore(row, name, *rgb, loss);
                    auto& best = bestViewMetrics[candidate.name][*fov][name];
                    if (poseScore < best.poseScore) {
                        best = {name, view.size() > 19 ? view[19] : "fit", std::move(row), *rgb,
                            iou, loss, poseScore, lights ? static_cast<int>(*lights) : 0};
                    }
                };
                std::ostringstream unusedOutput;
                const int result = screenArrayRun(0, nullptr, unusedOutput, &request,
                    source == sceneSources.end() ? nullptr : &source->second, &sharedMesh,
                    receive, &preparedScene);
                if (result != 0)
                    throw std::runtime_error("Render failed for candidate " + candidate.name + ", view " + name);
            }
        }
    };
    renderCandidates();

    struct CandidateFovScore {
        const BatchCandidate* candidate = nullptr;
        double fov = 0;
        double score = 0;
        double meanRgbError = 0;
        double meanSilhouetteLoss = 0;
        double meanSilhouetteIou = 0;
        bool hasSilhouetteIou = false;
        double complexity = 0;
        double complexityPenalty = 0;
        std::vector<const RenderedBatchMetric*> selectedViews;
    };
    const auto rankCandidates = [&]() {
        std::vector<CandidateFovScore> rankedScores;
        for (const auto& candidate : candidates) {
            for (const auto& [fov, viewMetrics] : bestViewMetrics.at(candidate.name)) {
                CandidateFovScore candidateScore;
                candidateScore.candidate = &candidate;
                candidateScore.fov = fov;
                std::vector<const RenderedBatchMetric*> fitViews;
                for (const auto& view : viewRows) {
                    const auto selected = viewMetrics.find(view[1]);
                    if (selected == viewMetrics.end())
                        throw std::runtime_error("Missing result for view: " + view[1]);
                    const auto* best = &selected->second;
                    candidateScore.selectedViews.push_back(best);
                    if (best->role == "fit") fitViews.push_back(best);
                }
                if (fitViews.empty()) continue;
                double rgbTotal = 0, shapeTotal = 0, iouTotal = 0;
                std::size_t shapeCount = 0, iouCount = 0;
                for (const auto* view : fitViews) {
                    rgbTotal += view->rgbError;
                    if (view->silhouetteLoss) { shapeTotal += *view->silhouetteLoss; ++shapeCount; }
                    if (view->silhouetteIou) { iouTotal += *view->silhouetteIou; ++iouCount; }
                }
                candidateScore.meanRgbError = rgbTotal / fitViews.size();
                candidateScore.meanSilhouetteIou = iouCount ? iouTotal / iouCount : 0;
                candidateScore.hasSilhouetteIou = iouCount > 0;
                candidateScore.meanSilhouetteLoss = shapeCount ? shapeTotal / shapeCount :
                    (iouCount ? 1.0 - candidateScore.meanSilhouetteIou : 0.0);
                candidateScore.complexity = candidate.complexity >= 0
                    ? candidate.complexity : fitViews.front()->activeLights;
                candidateScore.complexityPenalty = complexityWeight * candidateScore.complexity;
                candidateScore.score = candidateScore.meanRgbError +
                    silhouetteWeight * candidateScore.meanSilhouetteLoss + candidateScore.complexityPenalty;
                rankedScores.push_back(std::move(candidateScore));
            }
        }
        std::stable_sort(rankedScores.begin(), rankedScores.end(),
            [](const CandidateFovScore& left, const CandidateFovScore& right) {
                return left.score < right.score;
            });
        return rankedScores;
    };
    auto rankedScores = rankCandidates();

    if (fineFovStep > 0) {
        for (auto& candidate : candidates) {
            const CandidateFovScore* bestForCandidate = nullptr;
            for (const auto& score : rankedScores) {
                if (score.candidate == &candidate &&
                    (!bestForCandidate || score.score < bestForCandidate->score))
                    bestForCandidate = &score;
            }
            if (!bestForCandidate) continue;
            const double refinedMinimum = std::max(searchMinimumFov,
                bestForCandidate->fov - coarseFovStep);
            const double refinedMaximum = std::min(searchMaximumFov,
                bestForCandidate->fov + coarseFovStep);
            candidate.fovMin = std::to_string(refinedMinimum);
            candidate.fovMax = std::to_string(refinedMaximum);
            candidate.fovStep = std::to_string(fineFovStep);
        }
        bestViewMetrics.clear();
        renderCandidates();
        rankedScores = rankCandidates();
    }
    BatchJsonValue::Array ranking;
    for (std::size_t index = 0; index < rankedScores.size(); ++index) {
        const auto& score = rankedScores[index];
        BatchJsonValue::Array views;
        for (const auto* view : score.selectedViews) {
            views.push_back({BatchJsonValue::Object{
                {"name", {view->viewName}}, {"poseScore", {view->poseScore}}, {"metrics", view->metrics}}});
        }
        ranking.push_back({BatchJsonValue::Object{
            {"rank", {static_cast<double>(index + 1)}}, {"candidate", {score.candidate->name}},
            {"scene", {score.candidate->scene}}, {"fovDegrees", {score.fov}}, {"score", {score.score}},
            {"meanRgbError", {score.meanRgbError}},
            {"meanFitSilhouetteIoU", score.hasSilhouetteIou ? BatchJsonValue{score.meanSilhouetteIou} : BatchJsonValue{}},
            {"silhouetteLoss", {score.meanSilhouetteLoss}}, {"complexity", {score.complexity}},
            {"complexityPenalty", {score.complexityPenalty}}, {"views", {std::move(views)}}}});
    }
    return {BatchJsonValue::Object{{"type", {std::string("batchSelection")}}, {"ranked", {std::move(ranking)}}}};
}

BatchJsonValue runScreenArrayBatch(const BatchJsonValue& document,
    const std::map<std::string, std::string>& sceneSources, const std::string& meshSource)
{
    return solveScreenArrayBatch(nullptr, &document, sceneSources, &meshSource, nullptr);
}

#ifndef FITLAB_SCREEN_ARRAY_LIBRARY
int main(int argc, char** argv)
{
    try {
        if (argc >= 2 && std::string(argv[1]) == "--multi-image") {
            if (argc != 3) throw std::runtime_error("Usage: screen-array --multi-image MANIFEST.json");
            return runScreenArrayMultiImage(argv[2], std::cout);
        }
        if (argc == 2 && std::string(argv[1]) == "--help") {
            std::cout << "screen-array --multi-image MANIFEST.json\n"
                         "screen-array --batch-manifest MANIFEST.json|MANIFEST.tsv\n"
                         "screen-array SCENE.p3d IMAGE DT DIMENSIONS SEED forward|backward [options]\n"
                         "  --export-leg-frame NEW_DIR  Export one labelled grammar frame with explicit --base-color to rgb.npy and owner_id.npy\n"
                         "  --export-surface-frame NEW_DIR  Export chair surface IDs 1..8 with optional --surface-palette FILE\n";
            return 0;
        }
        if (argc == 3 && std::string(argv[1]) == "--batch-manifest") {
            writeBatchJson(std::cout, solveScreenArrayBatch(argv[2], nullptr, {}, nullptr, &std::cout));
            std::cout << '\n';
            return 0;
        }
        return screenArrayRun(argc, argv);
    } catch (const std::exception& error) {
        std::cerr << "screen-array: " << error.what() << '\n';
        return 1;
    }
}

#endif
