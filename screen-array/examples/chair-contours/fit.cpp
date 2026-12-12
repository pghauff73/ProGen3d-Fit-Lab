#include "map.hpp"
// Endpoints and XY chord-length parameters are fixed. Only the two inner
// control points are unknown, so all three coordinates share a 2x2 system.
static Piece candidate(const std::vector<Node> &a, int i, int j) {
    Piece p;
    p.lo = i;
    p.hi = j;
    V first = a[i].p, last = a[j].p;
    p.c = {first, first + (last - first) / 3, last - (last - first) / 3, last};
    double length = a[j].arc - a[i].arc;
    if (j == i + 2) {
        double t = (a[i + 1].arc - a[i].arc) / length, q = 1 - t;
        V quadratic = (a[i + 1].p - first * (q * q) - last * (t * t)) / (2 * q * t);
        p.c[1] = (first + quadratic * 2) / 3;
        p.c[2] = (last + quadratic * 2) / 3;
    } else if (j > i + 2) {
        double aa = 0, ab = 0, bb = 0;
        V ar, br;
        for (int k = i + 1; k < j; ++k) {
            double t = (a[k].arc - a[i].arc) / length, q = 1 - t, b1 = 3 * q * q * t, b2 = 3 * q * t * t;
            V r = a[k].p - first * (q * q * q) - last * (t * t * t);
            aa += b1 * b1;
            ab += b1 * b2;
            bb += b2 * b2;
            ar = ar + r * b1;
            br = br + r * b2;
        }
        double det = aa * bb - ab * ab;
        if (det > 1e-14 * aa * bb) {
            p.c[1] = (ar * bb - br * ab) / det;
            p.c[2] = (br * aa - ar * ab) / det;
        }
    }
    return p;
}
static bool measure(Piece &p, const std::vector<Node> &a, const Surface &s, double limit) {
    double length = a[p.hi].arc - a[p.lo].arc;
    double traceSq = 0, surfaceSq = 0, maximum = 0, limitSq = limit * limit;
    for (int k = p.lo; k < p.hi; ++k) {
        double d = a[k + 1].arc - a[k].arc;
        // Midpoint quadrature in XY arc length, with at least two probes per interval.
        int probes = std::max(2, int(std::ceil(d / (s.pitch * .125))));
        for (int m = 0; m < probes; ++m) {
            double f = (m + .5) / probes;
            V xy = a[k].xy + (a[k + 1].xy - a[k].xy) * f;
            double t = (a[k].arc - a[p.lo].arc + d * f) / length;
            V b = bezier(p.c, t);
            if (!s.inside(b.x / s.pitch, b.y / s.pitch))
                return false;
            double error = norm(b - s.point(xy));
            double surf = b.z - s.z.at(b.x / s.pitch, b.y / s.pitch);
            traceSq += error * error * (d / probes);
            surfaceSq += surf * surf * (d / probes);
            maximum = std::max(maximum, std::abs(surf));
        }
        if (traceSq > length * limitSq || surfaceSq > length * limitSq)
            return false;
    }
    p.rms = std::sqrt(traceSq / length);
    p.surfaceRms = std::sqrt(surfaceSq / length);
    p.peak = maximum;
    return true;
}
static void addInterval(std::vector<Node> &nodes, V finish, const Surface &s, double limit, int depth) {
    Node start = nodes.back();
    double d = norm(finish - start.xy) * s.pitch;
    if (d < 1e-11)
        return;
    Node end{finish, s.point(finish), start.arc + d};
    std::vector<Node> pair{start, end};
    auto trial = candidate(pair, 0, 1);
    if (measure(trial, pair, s, limit)) {
        nodes.push_back(end);
        return;
    }
    if (depth >= 16)
        throw std::runtime_error(
            "A contour interval crosses invalid surface support or exceeds numerical precision.");
    V mid = (start.xy + finish) * .5;
    addInterval(nodes, mid, s, limit, depth + 1);
    addInterval(nodes, finish, s, limit, depth + 1);
}
Fit fitTrace(const Trace &path, const Surface &s, const Options &o) {
    Fit fit;
    auto &a = fit.nodes;
    double limit = o.target + o.band;
    a.push_back({path.xy.front(), s.point(path.xy.front()), 0});
    for (size_t k = 1; k < path.xy.size(); ++k)
        addInterval(a, path.xy[k], s, limit, 0);
    int n = int(a.size());
    if (n < 2)
        return fit;
    auto whole = candidate(a, 0, n - 1);
    if (measure(whole, a, s, limit)) {
        fit.pieces.push_back(whole);
        return fit;
    }
    std::vector<int> count(n, n);
    std::vector<double> cost(n, 0), traceCost(n, 0);
    std::vector<Piece> best(n);
    count.back() = 0;
    for (int i = n - 2; i >= 0; --i) {
        for (int j = n - 1; j > i; --j) {
            int proposal = count[j] + 1;
            if (proposal > count[i])
                continue;
            auto p = candidate(a, i, j);
            if (!measure(p, a, s, limit))
                continue;
            double length = a[j].arc - a[i].arc;
            double e = cost[j] + length * p.surfaceRms * p.surfaceRms;
            double f = traceCost[j] + length * p.rms * p.rms;
            if (proposal < count[i] || e < cost[i] - 1e-14 ||
                (std::abs(e - cost[i]) <= 1e-14 && f < traceCost[i] - 1e-14)) {
                best[i] = p;
                count[i] = proposal;
                cost[i] = e;
                traceCost[i] = f;
            }
            if (count[i] == 1)
                break;
        }
    }
    for (int i = 0; i < n - 1; i = best[i].hi) {
        if (best[i].hi <= i)
            throw std::runtime_error("No admissible curve partition.");
        fit.pieces.push_back(best[i]);
    }
    return fit;
}
