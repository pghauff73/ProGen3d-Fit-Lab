#include "map.hpp"
// Unit-norm diagonal Haar details cancel a locally planar signal in each
// channel. On independent pixel noise their covariance equals pixel covariance.
NoiseMap estimateNoise(const Surface &s, const Grid<unsigned char> &excluded, const Options &o) {
    int size = o.tile;
    NoiseMap result{size, Grid<Noise>((s.z.w - 1) / size + 1, (s.z.h - 1) / size + 1)};
    for (int ty = 0; ty < result.stats.h; ++ty)
        for (int tx = 0; tx < result.stats.w; ++tx) {
            std::vector<std::array<double, 4>> values;
            for (int y = ty * size; y + 1 < std::min(s.z.h, (ty + 1) * size); y += 2) {
                for (int x = tx * size; x + 1 < std::min(s.z.w, (tx + 1) * size); x += 2) {
                    bool valid = true;
                    for (int j = 0; j < 2; ++j)
                        for (int i = 0; i < 2; ++i)
                            valid = valid && s.mask(x + i, y + j) && !excluded(x + i, y + j);
                    if (!valid)
                        continue;
                    V v = (s.rgb(x, y) + s.rgb(x + 1, y + 1) - s.rgb(x + 1, y) - s.rgb(x, y + 1)) * .5;
                    double h = (s.z(x, y) + s.z(x + 1, y + 1) - s.z(x + 1, y) - s.z(x, y + 1)) * .5;
                    values.push_back({v.x, v.y, v.z, h * s.normal(x + .5, y + .5).z});
                }
            }
            auto &tile = result.stats(tx, ty);
            tile.n = int(values.size());
            if (tile.n < 12)
                continue;
            tile.valid = true;
            std::array<double, 4> center{}, sd{};
            for (int c = 0; c < 4; ++c) {
                std::vector<double> channel;
                for (auto v : values)
                    channel.push_back(v[c]);
                center[c] = median(channel);
                for (auto &x : channel)
                    x = std::abs(x - center[c]);
                sd[c] = median(channel) * 1.4826022185;
            }
            // Estimate correlations on centered, winsorized detail vectors. Rescale
            // to the robust marginal variances. This preserves positive semidefiniteness.
            double gram[3][3] = {};
            V mean;
            for (auto &v : values) {
                for (int c = 0; c < 3; ++c)
                    v[c] = std::clamp(v[c] - center[c], -3 * sd[c], 3 * sd[c]);
                mean = mean + V{v[0], v[1], v[2]};
            }
            mean = mean / tile.n;
            for (auto v : values) {
                double u[] = {v[0] - mean.x, v[1] - mean.y, v[2] - mean.z};
                for (int i = 0; i < 3; ++i)
                    for (int j = 0; j < 3; ++j)
                        gram[i][j] += u[i] * u[j];
            }
            auto cov = [&](int i, int j) {
                double denom = std::sqrt(gram[i][i] * gram[j][j]);
                return denom > 0 ? sd[i] * sd[j] * gram[i][j] / denom : 0.;
            };
            tile.sx = sd[0];
            tile.sy = sd[1];
            tile.sz = sd[2];
            tile.height = sd[3];
            tile.rg = cov(0, 1);
            tile.rb = cov(0, 2);
            tile.gb = cov(1, 2);
        }
    result.detail = Grid<double>(s.z.w, s.z.h, std::numeric_limits<double>::quiet_NaN());
    for (int y = 1; y < s.z.h - 1; ++y)
        for (int x = 1; x < s.z.w - 1; ++x) {
            auto usable = [&](int i, int j) { return s.mask(i, j) && !excluded(i, j); };
            if (!usable(x, y) || !usable(x - 1, y) || !usable(x + 1, y) || !usable(x, y - 1) ||
                !usable(x, y + 1))
                continue;
            double trend = (s.z(x - 1, y) + s.z(x + 1, y) + s.z(x, y - 1) + s.z(x, y + 1)) * .25;
            // Zero on a plane. Division by sqrt(1 + 4/16) gives unit white-noise gain.
            result.detail(x, y) = (s.z(x, y) - trend) * s.normal(x, y).z / std::sqrt(1.25);
        }
    return result;
}
// Lag-one correlation of the signed detail field, with pairwise complete support.
static void writeLag(std::ostream &out, const NoiseMap &m, int tx, int ty, int dx, int dy) {
    int count = 0;
    double meanA = 0, meanB = 0, varA = 0, varB = 0, cov = 0;
    const int xEnd = std::min((tx + 1) * m.tile, m.detail.w) - dx;
    const int yEnd = std::min((ty + 1) * m.tile, m.detail.h) - dy;
    for (int y = ty * m.tile; y < yEnd; ++y) {
        for (int x = tx * m.tile; x < xEnd; ++x) {
            double a = m.detail(x, y), b = m.detail(x + dx, y + dy);
            if (!std::isfinite(a) || !std::isfinite(b))
                continue;
            ++count;
            double da = a - meanA, db = b - meanB;
            meanA += da / count;
            meanB += db / count;
            varA += da * (a - meanA);
            varB += db * (b - meanB);
            cov += da * (b - meanB);
        }
    }
    out << ',' << count << ',';
    if (count >= 12 && varA > 0 && varB > 0)
        out << std::clamp(cov / std::sqrt(varA * varB), -1., 1.);
}

void writeNoise(const Surface &s, const NoiseMap &m, const fs::path &dir) {
    auto f = output(dir / "noise_model.csv");
    f << "x0_px,y0_px,width_px,height_px,detail_count,valid,sigma_r,sigma_g,sigma_b,cov_rg,cov_rb,cov_"
         "gb,sigma_surface_normal,detail_x_pairs,detail_x_lag1_corr,detail_y_pairs,detail_y_lag1_corr\n";
    double maxRGB = 0, maxHeight = 0;
    for (int y = 0; y < m.stats.h; ++y)
        for (int x = 0; x < m.stats.w; ++x) {
            auto n = m.stats(x, y);
            f << x * m.tile << ',' << y * m.tile << ',' << std::min(m.tile, s.z.w - x * m.tile) << ','
              << std::min(m.tile, s.z.h - y * m.tile) << ',' << n.n << ',' << n.valid;
            if (n.valid)
                f << ',' << n.sx << ',' << n.sy << ',' << n.sz << ',' << n.rg << ',' << n.rb << ','
                  << n.gb << ',' << n.height;
            else
                f << ",,,,,,,";
            writeLag(f, m, x, y, 1, 0);
            writeLag(f, m, x, y, 0, 1);
            f << '\n';
            maxRGB = std::max(maxRGB, norm({n.sx, n.sy, n.sz}));
            maxHeight = std::max(maxHeight, n.height);
        }
    for (int k = 0; k < 2; ++k) {
        Grid<V> map(s.z.w, s.z.h);
        for (int y = 0; y < map.h; ++y)
            for (int x = 0; x < map.w; ++x) {
                auto n = m.stats(x / m.tile, y / m.tile);
                double ratio = k ? n.height / std::max(maxHeight, 1e-12)
                                 : norm({n.sx, n.sy, n.sz}) / std::max(maxRGB, 1e-12);
                map(x, y) = !s.mask(x, y) || !n.valid
                                ? V{170, 170, 170}
                                : V{15 + 235 * ratio, 40 + 145 * ratio, 110 - 65 * ratio};
            }
        writePNG(dir / (k ? "noise_surface.png" : "noise_rgb.png"), map);
    }
    std::vector<double> amplitudes;
    for (double value : m.detail.a)
        if (std::isfinite(value))
            amplitudes.push_back(std::abs(value));
    double scale = 0;
    if (!amplitudes.empty()) {
        auto p = amplitudes.begin() + size_t(.99 * (amplitudes.size() - 1));
        std::nth_element(amplitudes.begin(), p, amplitudes.end());
        scale = *p;
        if (scale == 0)
            scale = *std::max_element(amplitudes.begin(), amplitudes.end());
    }
    Grid<V> residual(s.z.w, s.z.h);
    for (size_t i = 0; i < residual.a.size(); ++i) {
        double raw = m.detail.a[i];
        if (!std::isfinite(raw)) {
            residual.a[i] = {170, 170, 170};
            continue;
        }
        double f = std::min(std::abs(raw) / std::max(scale, 1e-12), 1.);
        residual.a[i] = V{249, 248, 242} * (1 - f) + (raw < 0 ? V{39, 85, 170} : V{194, 65, 42}) * f;
    }
    writePNG(dir / "noise_surface_detail.png", residual);
    // Keep signed values and missing support available independently of display colors.
    auto samples = output(dir / "noise_surface_detail.csv");
    samples << "y_px";
    for (int x = 0; x < m.detail.w; ++x)
        samples << ",x_" << x;
    samples << '\n';
    for (int y = 0; y < m.detail.h; ++y) {
        samples << y;
        for (int x = 0; x < m.detail.w; ++x) {
            samples << ',';
            if (std::isfinite(m.detail(x, y)))
                samples << m.detail(x, y);
        }
        samples << '\n';
    }
    auto legend = output(dir / "noise_scale.csv");
    legend << "map,min,max,missing_color\nrgb,0," << maxRGB << ",#aaaaaa\nsurface_normal,0," << maxHeight
           << ",#aaaaaa\nsurface_detail," << -scale << ',' << scale << ",#aaaaaa\n";
}
