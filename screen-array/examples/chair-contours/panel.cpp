#include "map.hpp"
// Fit a low-frequency Monge patch z=a+bx+cy+dx²+exy+fy². Solve both
// quadratic and planar normal systems on scaled, centered coordinates.
static bool solve(const double m[6][7], int n, std::array<double, 6> &coeff) {
    double a[6][7] = {};
    for (int i = 0; i < n; ++i) {
        std::copy_n(m[i], n, a[i]);
        a[i][n] = m[i][6];
    }
    for (int j = 0; j < n; ++j) {
        int pivot = j;
        for (int i = j + 1; i < n; ++i)
            if (std::abs(a[i][j]) > std::abs(a[pivot][j]))
                pivot = i;
        if (std::abs(a[pivot][j]) < 1e-10 * m[0][0])
            return false;
        for (int k = j; k <= n; ++k)
            std::swap(a[j][k], a[pivot][k]);
        double p = a[j][j];
        for (int k = j; k <= n; ++k)
            a[j][k] /= p;
        for (int i = 0; i < n; ++i)
            if (i != j) {
                double u = a[i][j];
                for (int k = j; k <= n; ++k)
                    a[i][k] -= u * a[j][k];
            }
    }
    for (int i = 0; i < n; ++i)
        coeff[i] = a[i][n];
    return true;
}
std::array<double, 4> panelCurvature(const Surface &s, const std::vector<int> &ids, V center) {
    double scale = 1;
    for (int id : ids)
        scale = std::max({scale, std::abs(id % s.z.w - center.x), std::abs(id / s.z.w - center.y)});
    auto basis = [&](int id) {
        double x = (id % s.z.w - center.x) / scale, y = (id / s.z.w - center.y) / scale;
        return std::array<double, 6>{1, x, y, x * x, x * y, y * y};
    };
    double m[6][7] = {};
    for (int id : ids) {
        auto b = basis(id);
        for (int i = 0; i < 6; ++i) {
            for (int j = 0; j < 6; ++j)
                m[i][j] += b[i] * b[j];
            m[i][6] += b[i] * s.z.a[id];
        }
    }
    std::array<double, 6> a{}, plane{};
    double missing = std::numeric_limits<double>::quiet_NaN();
    if (!solve(m, 6, a) || !solve(m, 3, plane))
        return {missing, missing, missing, missing};
    double e1 = 0, e2 = 0;
    for (int id : ids) {
        auto b = basis(id);
        double d1 = std::inner_product(b.begin(), b.end(), plane.begin(), -s.z.a[id]);
        double d2 = std::inner_product(b.begin(), b.end(), a.begin(), -s.z.a[id]);
        e1 += d1 * d1;
        e2 += d2 * d2;
    }
    double L = s.pitch * scale, p = a[1] / L, q = a[2] / L, xx = 2 * a[3] / (L * L), xy = a[4] / (L * L),
           yy = 2 * a[5] / (L * L);
    double f = 1 + p * p + q * q,
           H = ((1 + q * q) * xx - 2 * p * q * xy + (1 + p * p) * yy) / (2 * std::pow(f, 1.5));
    double K = (xx * yy - xy * xy) / (f * f), gap = std::sqrt(std::max(0., H * H - K));
    return {H - gap, H + gap, std::sqrt(e1 / ids.size()), std::sqrt(e2 / ids.size())};
}
