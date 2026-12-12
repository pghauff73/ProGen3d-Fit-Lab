#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <numeric>
#include <stdexcept>
#include <string>
#include <vector>
namespace fs = std::filesystem;
struct V {
    double x = 0, y = 0, z = 0;
    V operator+(V b) const {
        return {x + b.x, y + b.y, z + b.z};
    }
    V operator-(V b) const {
        return {x - b.x, y - b.y, z - b.z};
    }
    V operator*(double s) const {
        return {s * x, s * y, s * z};
    }
    V operator/(double s) const {
        return *this * (1 / s);
    }
};
inline double dot(V a, V b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}
inline double norm(V a) {
    return std::sqrt(dot(a, a));
}
inline V unit(V a) {
    double d = norm(a);
    return d > 1e-12 ? a / d : V{};
}
inline V cross(V a, V b) {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline double luminance(V c) {
    return .2126 * c.x + .7152 * c.y + .0722 * c.z;
}
template <class T> struct Grid {
    int w = 0, h = 0;
    std::vector<T> a;
    Grid() = default;
    Grid(int x, int y, T value = {}) : w(x), h(y), a(size_t(x) * y, value) {}
    T &operator()(int x, int y) {
        return a[size_t(y) * w + x];
    }
    T operator()(int x, int y) const {
        return a[size_t(y) * w + x];
    }
    T get(int x, int y) const {
        return (*this)(std::clamp(x, 0, w - 1), std::clamp(y, 0, h - 1));
    }
    T at(double x, double y) const {
        x = std::clamp(x, 0., double(w - 1));
        y = std::clamp(y, 0., double(h - 1));
        int i = int(x), j = int(y);
        double u = x - i, v = y - j;
        return (get(i, j) * (1 - u) + get(i + 1, j) * u) * (1 - v) +
               (get(i, j + 1) * (1 - u) + get(i + 1, j + 1) * u) * v;
    }
};
struct Options {
    double pitch = 1, zScale = 1, target = .1, band = .025, minLength = 7, step = 0.5, reach = 10;
    int tile = 32;
    fs::path image, out, height, mask;
};
struct Surface {
    Grid<V> rgb;
    Grid<double> z;
    Grid<unsigned char> mask;
    double pitch;
    bool inside(double x, double y) const {
        return x >= 0 && y >= 0 && x <= z.w - 1 && y <= z.h - 1 &&
               mask(int(std::round(x)), int(std::round(y)));
    }
    V point(V p) const {
        return {p.x * pitch, p.y * pitch, z.at(p.x, p.y)};
    }
    V normal(double x, double y) const {
        return unit({-(z.at(x + 1, y) - z.at(x - 1, y)) / (2 * pitch),
                     -(z.at(x, y + 1) - z.at(x, y - 1)) / (2 * pitch), 1});
    }
};
struct Trace {
    std::string kind;
    std::vector<V> xy;
    bool closed = false;
};
struct Node {
    V xy, p;
    double arc = 0;
};
struct Piece {
    int lo = 0, hi = 0;
    std::array<V, 4> c;
    double rms = 0, surfaceRms = 0, peak = 0;
};
inline V bezier(const std::array<V, 4> &c, double t) {
    double q = 1 - t;
    return c[0] * (q * q * q) + c[1] * (3 * q * q * t) + c[2] * (3 * q * t * t) + c[3] * (t * t * t);
}
struct Fit {
    std::vector<Node> nodes;
    std::vector<Piece> pieces;
};
struct Fields {
    Grid<double> edge;
    std::vector<Trace> traces;
};
struct Noise {
    double sx = 0, sy = 0, sz = 0, rg = 0, rb = 0, gb = 0, height = 0;
    int n = 0;
    bool valid = false;
};
struct NoiseMap {
    int tile = 0;
    Grid<Noise> stats;
    Grid<double> detail;
};
Grid<V> smooth(const Grid<V> &, double);
Fields detect(const Surface &, const Options &);
std::array<double, 4> panelCurvature(const Surface &, const std::vector<int> &, V center);
Fit fitTrace(const Trace &, const Surface &, const Options &);
NoiseMap estimateNoise(const Surface &, const Grid<unsigned char> &, const Options &);
void writeNoise(const Surface &, const NoiseMap &, const fs::path &);
void writePNG(const fs::path &, const Grid<V> &);
inline std::ofstream output(const fs::path &p) {
    std::ofstream f(p);
    f.exceptions(std::ios::failbit | std::ios::badbit);
    f << std::setprecision(12);
    return f;
}
inline double median(std::vector<double> a) {
    if (a.empty())
        return 0;
    auto mid = a.begin() + a.size() / 2;
    std::nth_element(a.begin(), mid, a.end());
    return a.size() % 2 ? *mid : (*mid + *std::max_element(a.begin(), mid)) * .5;
}
