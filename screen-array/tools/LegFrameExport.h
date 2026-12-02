#pragma once

#include <array>
#include <algorithm>
#include <glm/glm.hpp>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <locale>
#include <optional>
#include <sstream>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

namespace leg_frame {

inline constexpr std::array<const char*,9> ownerNames = {
    "other_or_background", "LegFL", "LegFR", "LegRL", "LegRR", "SeatSupport", "Backrest", "ArmLeft", "ArmRight"
};
inline constexpr std::size_t legOwnerCount = 5;
using OwnerCounts = std::array<std::size_t,ownerNames.size()>;
using Palette = std::array<std::optional<glm::vec3>,ownerNames.size()>;

inline std::uint8_t ownerId(const std::string& name, bool allSurfaces)
{
    const auto count = allSurfaces ? ownerNames.size() : legOwnerCount;
    for (std::size_t i=1; i<count; ++i)
        if (name==ownerNames[i]) return static_cast<std::uint8_t>(i);
    return 0;
}

inline Palette readPalette(const std::string& file)
{
    Palette colors{};
    std::ifstream stream(file);
    if (!stream) throw std::runtime_error("Cannot open surface palette: "+file);
    std::string line;
    while (std::getline(stream,line)) {
        std::istringstream row(line);
        row.imbue(std::locale::classic());
        std::string name, extra;
        glm::vec3 c;
        if (!(row>>name)) continue;
        const auto id = ownerId(name,true);
        if (!id || colors[id] || !(row>>c.r>>c.g>>c.b) || row>>extra)
            throw std::runtime_error("Invalid or duplicate surface palette row: "+name);
        for (int k=0; k<3; ++k)
            if (!(c[k]>=0 && c[k]<=1)) throw std::runtime_error("Invalid linear surface colour");
        colors[id] = c;
    }
    if (stream.bad()) throw std::runtime_error("Cannot read surface palette");
    return colors;
}

inline void writeNpyHeader(std::ostream& out, const char* dtype, const std::string& shape)
{
    std::string header = "{'descr': '" + std::string(dtype) +
        "', 'fortran_order': False, 'shape': (" + shape + "), }";
    header.append((64 - (10 + header.size() + 1) % 64) % 64, ' ');
    header += '\n';
    const auto n = header.size();
    if (n > 65535) throw std::runtime_error("NumPy header exceeds version 1 limit");
    const unsigned char prefix[] = {0x93,'N','U','M','P','Y',1,0,
        static_cast<unsigned char>(n & 255), static_cast<unsigned char>(n >> 8)};
    out.write(reinterpret_cast<const char*>(prefix), sizeof(prefix));
    out.write(header.data(), header.size());
}

inline std::ofstream outputFile(const std::filesystem::path& path)
{
    std::ofstream file;
    file.exceptions(std::ios::failbit | std::ios::badbit);
    file.open(path, std::ios::binary | std::ios::out);
    file.imbue(std::locale::classic());
    return file;
}

// Publish matching RGB, IDs and metadata together. Never replace an earlier frame.
class FrameDirectory {
public:
    explicit FrameDirectory(const std::filesystem::path& finalPath) : final_(finalPath)
    {
        namespace fs = std::filesystem;
        if (final_.filename().empty() || fs::exists(fs::symlink_status(final_)))
            throw std::runtime_error("Leg export needs a new output directory: " + final_.string());
        const fs::path parent = final_.has_parent_path() ? final_.parent_path() : fs::path(".");
        std::random_device random;
        for (int i = 0; i < 16; ++i) {
            auto temp = parent / (".leg-frame-" + std::to_string(random()) + "-" + std::to_string(random()));
            if (fs::create_directory(temp)) { temporary_ = std::move(temp); return; }
        }
        throw std::runtime_error("Could not reserve a temporary leg export directory");
    }
    FrameDirectory(const FrameDirectory&) = delete;
    FrameDirectory& operator=(const FrameDirectory&) = delete;
    ~FrameDirectory()
    {
        if (!temporary_.empty()) { std::error_code ignored; std::filesystem::remove_all(temporary_, ignored); }
    }
    const std::filesystem::path& path() const { return temporary_; }
    void publish()
    {
        if (std::filesystem::exists(std::filesystem::symlink_status(final_)))
            throw std::runtime_error("Leg export directory already exists");
        std::filesystem::rename(temporary_, final_);
        temporary_.clear();
    }
private:
    std::filesystem::path temporary_, final_;
};

// C-contiguous rows, top-left origin. Write little-endian IEEE float explicitly.
template<class Shade, class Camera, class Vector>
void write(const std::string& destination, int width, int height,
    const std::vector<std::uint8_t>& owners, const OwnerCounts& bindings, bool allSurfaces, const Palette& palette,
    int frameIndex, double grammarTime, unsigned long long seed, const Camera& camera,
    const Vector& look, const glm::vec3& baseColor, Shade shade)
{
    static_assert(sizeof(float)==4 && std::numeric_limits<float>::is_iec559, "IEEE float32 required");
    if (owners.size() != static_cast<std::size_t>(width)*height) throw std::runtime_error("Missing leg owner plane");
    FrameDirectory directory(destination);
    const auto shape = std::to_string(height) + ", " + std::to_string(width);
    auto ids = outputFile(directory.path()/"owner_id.npy");
    writeNpyHeader(ids, "|u1", shape);
    ids.write(reinterpret_cast<const char*>(owners.data()), owners.size());
    ids.close();

    auto rgb = outputFile(directory.path()/"rgb.npy");
    writeNpyHeader(rgb, "<f4", shape + ", 3");
    std::vector<unsigned char> row(static_cast<std::size_t>(width)*12);
    OwnerCounts pixels{};
    std::size_t clipped = 0;
    for (int y=0; y<height; ++y) {
        for (int x=0; x<width; ++x) {
            const int offset = y*width + x;
            ++pixels.at(owners[offset]);
            const auto colour = shade(offset);
            for (int channel=0; channel<3; ++channel) {
                const float input = colour[channel];
                if (!std::isfinite(input)) throw std::runtime_error("Non-finite native rendered RGB in leg export");
                const float value = std::clamp(input,0.0f,1.0f);
                clipped += input != value;
                std::uint32_t bits;
                std::memcpy(&bits,&value,sizeof(bits));
                const auto start = static_cast<std::size_t>(x)*12 + channel*4;
                for (unsigned byte=0; byte<4; ++byte) row[start+byte] = static_cast<unsigned char>(bits >> (byte*8));
            }
        }
        rgb.write(reinterpret_cast<const char*>(row.data()),row.size());
    }
    rgb.close();

    auto metadata = outputFile(directory.path()/"frame.json");
    metadata << std::setprecision(17);
    const auto vector = [&](const auto& v) { metadata << '[' << v[0] << ',' << v[1] << ',' << v[2] << ']'; };
    const std::size_t count = allSurfaces ? ownerNames.size() : legOwnerCount;
    const auto counts = [&](const auto& v) {
        metadata << '[';
        for (std::size_t i=0; i<count; ++i) { if (i) metadata << ','; metadata << v[i]; }
        metadata << ']';
    };
    metadata << "{\"schema\":" << (allSurfaces ? 2 : 1) << ",\"width\":" << width << ",\"height\":" << height
        << ",\"frame_index\":" << frameIndex << ",\"grammar_time\":" << grammarTime << ",\"seed\":" << seed
        << ",\"origin\":\"top-left\",\"sampling\":\"pixel centres at (x+0.5,y+0.5) in image-edge coordinates\""
        << ",\"camera\":{\"eye\":"; vector(camera.eye);
    metadata << ",\"look_at\":"; vector(look);
    metadata << ",\"vertical_fov_degrees\":" << camera.fieldOfView << "},\"base_color\":"; vector(baseColor);
    metadata << ",\"owner_ids\":{";
    for (std::size_t i=0; i<count; ++i) {
        if (i) metadata << ',';
        metadata << '"' << ownerNames[i] << "\":" << i;
    }
    metadata << '}';
    if (allSurfaces) {
        metadata << ",\"surface_albedos\":{";
        for (std::size_t i=1; i<count; ++i) {
            if (i>1) metadata << ',';
            metadata << '"' << ownerNames[i] << "\":";
            vector(palette[i].value_or(baseColor));
        }
        metadata << '}';
    }
    metadata << ",\"visible_pixel_counts_by_id\":"; counts(pixels);
    metadata << ",\"rasterized_primitive_counts_by_id\":"; counts(bindings);
    metadata << ",\"clipped_rgb_channels\":" << clipped
        << ",\"render\":{\"rgb\":{\"path\":\"rgb.npy\",\"encoding\":\"linear_npy\"},\"owner_id\":\"owner_id.npy\"}}\n";
    metadata.close();
    directory.publish();
}

} // namespace leg_frame
