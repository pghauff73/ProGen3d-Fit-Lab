#include "map.hpp"
Grid<V> smooth(const Grid<V> &in, double sigma) {
    int r = int(std::ceil(3 * sigma));
    std::vector<double> k(2 * r + 1);
    double sum = 0;
    for (int d = -r; d <= r; ++d) {
        k[d + r] = std::exp(-d * d / (2 * sigma * sigma));
        sum += k[d + r];
    }
    for (auto &a : k)
        a /= sum;
    Grid<V> tmp(in.w, in.h), out(in.w, in.h);
    for (int y = 0; y < in.h; ++y)
        for (int x = 0; x < in.w; ++x)
            for (int d = -r; d <= r; ++d)
                tmp(x, y) = tmp(x, y) + in.get(x + d, y) * k[d + r];
    for (int y = 0; y < in.h; ++y)
        for (int x = 0; x < in.w; ++x)
            for (int d = -r; d <= r; ++d)
                out(x, y) = out(x, y) + tmp.get(x, y + d) * k[d + r];
    return out;
}
struct Response {
    Grid<double> value;
    Grid<V> normal;
    Grid<double> shift;
};
static V principal(double a, double b, double c) {
    double theta = .5 * std::atan2(2 * b, a - c);
    return {std::cos(theta), std::sin(theta), 0};
}
static Response response(const Grid<V> &img, bool valley, double sigma) {
    int w = img.w, h = img.h;
    Response out{Grid<double>(w, h), Grid<V>(w, h), Grid<double>(w, h)};
    for (int y = 1; y < h - 1; ++y)
        for (int x = 1; x < w - 1; ++x) {
            V gx = (img(x + 1, y) - img(x - 1, y)) * .5, gy = (img(x, y + 1) - img(x, y - 1)) * .5;
            if (!valley) {
                double a = dot(gx, gx), b = dot(gx, gy), c = dot(gy, gy);
                V n = principal(a, b, c);
                out.normal(x, y) = n;
                out.value(x, y) = norm(gx * n.x + gy * n.y);
            } else {
                double a = luminance(img(x + 1, y) + img(x - 1, y) - img(x, y) * 2);
                double c = luminance(img(x, y + 1) + img(x, y - 1) - img(x, y) * 2);
                double b = luminance(img(x + 1, y + 1) + img(x - 1, y - 1) - img(x + 1, y - 1) -
                                     img(x - 1, y + 1)) *
                           .25;
                double gap = std::hypot(a - c, 2 * b), k = (a + c + gap) * .5;
                if (k <= 0 || k < 1.3 * std::abs(k - gap))
                    continue;
                V n = principal(a, b, c);
                out.normal(x, y) = n;
                out.value(x, y) = sigma * sigma * k;
                out.shift(x, y) = -luminance(gx * n.x + gy * n.y) / k;
            }
        }
    return out;
}
struct Vertex {
    V p, t;
    double score;
    std::array<int, 2> next{{-1, -1}};
};
// Check every pixel region crossed by the subpixel link (nearest-pixel mask).
static bool supportedLink(V a, V b, const Surface &s) {
    std::vector<double> cuts{0, 1};
    auto boundaries = [&](double lo, double hi) {
        if (lo == hi)
            return;
        for (double edge = std::floor(std::min(lo, hi) + .5) + .5; edge < std::max(lo, hi); edge += 1)
            cuts.push_back((edge - lo) / (hi - lo));
    };
    boundaries(a.x, b.x);
    boundaries(a.y, b.y);
    std::sort(cuts.begin(), cuts.end());
    for (size_t i = 1; i < cuts.size(); ++i) {
        V mid = a + (b - a) * ((cuts[i] + cuts[i - 1]) * .5);
        if (!s.inside(mid.x, mid.y))
            return false;
    }
    return true;
}
static std::vector<Trace> link(const Response &r, const Surface &s, bool valley, double minLength) {
    int w = s.z.w, h = s.z.h;
    std::vector<double> values;
    for (size_t id = 0; id < r.value.a.size(); id += 3)
        if (s.mask.a[id])
            values.push_back(r.value.a[id]);
    double m = median(values);
    for (double &a : values)
        a = std::abs(a - m);
    double high = std::max(valley ? 1.6 : 4., m + 4 * 1.4826 * median(values));
    Grid<int> index(w, h, -1);
    std::vector<Vertex> points;
    for (int y = 1; y < h - 1; ++y)
        for (int x = 1; x < w - 1; ++x) {
            double v = r.value(x, y);
            if (!s.mask(x, y) || v < .45 * high)
                continue;
            V n = r.normal(x, y);
            double a = r.value.at(x - n.x, y - n.y), b = r.value.at(x + n.x, y + n.y);
            double shift = r.shift(x, y);
            if (valley) {
                if (std::abs(shift) > .51)
                    continue;
            } else {
                if (v < a || v <= b)
                    continue;
                double d = a - 2 * v + b;
                shift = d < 0 ? std::clamp(.5 * (a - b) / d, -.5, .5) : 0;
            }
            V p = V{double(x), double(y), 0} + n * shift;
            if (!s.inside(p.x, p.y))
                continue;
            index(x, y) = int(points.size());
            points.push_back({p, {-n.y, n.x, 0}, v});
        }
    for (int y = 1; y < h - 1; ++y)
        for (int x = 1; x < w - 1; ++x) {
            int i = index(x, y);
            if (i < 0)
                continue;
            auto &p = points[i];
            double best[2] = {0, 0};
            for (int dy = -1; dy <= 1; ++dy)
                for (int dx = -1; dx <= 1; ++dx) {
                    int j = index(x + dx, y + dy);
                    if (j < 0 || i == j)
                        continue;
                    V sep = points[j].p - p.p;
                    double len = norm(sep);
                    if (len < .2)
                        continue;
                    V u = sep / len;
                    double proj = dot(u, p.t), other = std::abs(dot(u, points[j].t));
                    if (std::abs(proj) < .5 || other < .5 || std::abs(dot(p.t, points[j].t)) < .45)
                        continue;
                    int side = proj > 0;
                    double score = (std::abs(proj) + other) / std::sqrt(len);
                    if (score > best[side] && supportedLink(p.p, points[j].p, s)) {
                        best[side] = score;
                        p.next[side] = j;
                    }
                }
        }
    for (int i = 0; i < int(points.size()); ++i)
        for (int &j : points[i].next)
            if (j >= 0 && points[j].next[0] != i && points[j].next[1] != i)
                j = -1;
    std::vector<bool> used(points.size());
    std::vector<Trace> traces;
    for (int pass = 0; pass < 2; ++pass)
        for (int i = 0; i < int(points.size()); ++i) {
            if (used[i] || (!pass && points[i].next[0] >= 0 && points[i].next[1] >= 0))
                continue;
            Trace path;
            int prev = -1, at = i;
            double length = 0, maxScore = 0;
            while (at >= 0 && !used[at]) {
                used[at] = true;
                auto p = points[at];
                maxScore = std::max(maxScore, p.score);
                if (prev >= 0)
                    length += norm(p.p - points[prev].p);
                path.xy.push_back(p.p);
                int next = p.next[0] >= 0 && p.next[0] != prev ? p.next[0] : p.next[1];
                if (next == prev)
                    next = -1;
                prev = at;
                at = next;
            }
            if (at == i && path.xy.size() >= 3) {
                length += norm(path.xy.back() - path.xy.front());
                path.xy.push_back(path.xy.front());
                path.closed = true;
            }
            if (length < minLength || maxScore < high || path.xy.size() < 3)
                continue;
            path.kind = valley ? "valley" : "edge";
            traces.push_back(std::move(path));
        }
    return traces;
}
Fields detect(const Surface &s, const Options &o) {
    auto fine = smooth(s.rgb, 1.0);
    auto edge = response(fine, false, 1);
    auto traces = link(edge, s, false, o.minLength);
    auto narrow = response(fine, true, 1), wide = response(smooth(s.rgb, 2.5), true, 2.5);
    for (size_t i = 0; i < wide.value.a.size(); ++i)
        if (narrow.value.a[i] > wide.value.a[i]) {
            wide.value.a[i] = narrow.value.a[i];
            wide.normal.a[i] = narrow.normal.a[i];
            wide.shift.a[i] = narrow.shift.a[i];
        }
    auto valleys = link(wide, s, true, o.minLength);
    for (auto &path : valleys)
        traces.push_back(std::move(path));
    return {std::move(edge.value), std::move(traces)};
}
