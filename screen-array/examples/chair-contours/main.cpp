#include "map.hpp"
#include <iostream>
#include <random>
#define STB_IMAGE_IMPLEMENTATION
#include "third_party/stb_image.h"
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "third_party/stb_image_write.h"

void writePNG(const fs::path &path, const Grid<V> &g) {
    std::vector<unsigned char> b;
    b.reserve(g.a.size() * 3);
    for (V v : g.a)
        for (double c : {v.x, v.y, v.z})
            b.push_back(static_cast<unsigned char>(std::lround(std::clamp(c, 0., 255.))));
    if (!stbi_write_png(path.string().c_str(), g.w, g.h, 3, b.data(), 3 * g.w))
        throw std::runtime_error("Cannot write " + path.string());
}
static Grid<V> loadRGB(const fs::path &path) {
    int w, h, ch;
    auto *raw = stbi_load(path.string().c_str(), &w, &h, &ch, 3);
    if (!raw)
        throw std::runtime_error("Cannot decode " + path.string() + ": " + stbi_failure_reason());
    Grid<V> img(w, h);
    for (size_t i = 0; i < img.a.size(); ++i)
        img.a[i] = {double(raw[3 * i]), double(raw[3 * i + 1]), double(raw[3 * i + 2])};
    stbi_image_free(raw);
    return img;
}
static Grid<double> loadHeight(const fs::path &path, int w, int h, double scale) {
    Grid<double> z(w, h);
    int iw, ih, ch;
    auto copy = [&](auto *data) {
        if (!data)
            throw std::runtime_error("Cannot decode height image");
        if (iw != w || ih != h || ch != 1) {
            stbi_image_free(data);
            throw std::runtime_error("Height must be registered, single-channel grayscale");
        }
        for (size_t i = 0; i < z.a.size(); ++i)
            z.a[i] = double(data[i]) * scale;
        stbi_image_free(data);
    };
    if (stbi_is_16_bit(path.string().c_str()))
        copy(stbi_load_16(path.string().c_str(), &iw, &ih, &ch, 1));
    else
        copy(stbi_load(path.string().c_str(), &iw, &ih, &ch, 1));
    return z;
}
static Surface load(const Options &o) {
    Surface s;
    s.pitch = o.pitch;
    s.rgb = loadRGB(o.image);
    int w = s.rgb.w, h = s.rgb.h;
    if (w < 5 || h < 5)
        throw std::runtime_error("Input must be at least 5 by 5 pixels");
    s.mask = Grid<unsigned char>(w, h, 1);
    if (!o.mask.empty()) {
        auto m = loadRGB(o.mask);
        if (m.w != w || m.h != h)
            throw std::runtime_error("Mask dimensions differ");
        for (size_t i = 0; i < m.a.size(); ++i)
            s.mask.a[i] = luminance(m.a[i]) >= 128;
    }
    if (!o.height.empty())
        s.z = loadHeight(o.height, w, h, o.zScale);
    else {
        s.z = Grid<double>(w, h);
        for (int y = 0; y < h; ++y)
            for (int x = 0; x < w; ++x) {
                V gx = (s.rgb.get(x + 1, y) - s.rgb.get(x - 1, y)) * .5,
                  gy = (s.rgb.get(x, y + 1) - s.rgb.get(x, y - 1)) * .5;
                s.z(x, y) = o.zScale * std::sqrt(dot(gx, gx) + dot(gy, gy));
            }
    }
    return s;
}
static void stroke(Grid<unsigned char> &map, V a, V b, int radius) {
    int n = int(std::ceil(2 * norm(b - a))) + 1;
    for (int i = 0; i <= n; ++i) {
        V p = a + (b - a) * (double(i) / n);
        for (int j = -radius; j <= radius; ++j)
            for (int k = -radius; k <= radius; ++k) {
                int x = int(std::round(p.x)) + k, y = int(std::round(p.y)) + j;
                if (x >= 0 && y >= 0 && x < map.w && y < map.h)
                    map(x, y) = 1;
            }
    }
}
static int panels(const Surface &s, const Grid<unsigned char> &barrier, const fs::path &out) {
    auto f = output(out / "panels.csv");
    f << "candidate,area_px2,centroid_x,centroid_y,digital_perimeter_px,k_min,k_max,plane_rms,quadratic_"
         "rms,geometry_candidate\n";
    Grid<unsigned char> seen = barrier;
    Grid<V> overlay = s.rgb;
    int count = 0;
    const int dx[] = {1, -1, 0, 0}, dy[] = {0, 0, 1, -1};
    for (int y = 0; y < seen.h; ++y)
        for (int x = 0; x < seen.w; ++x) {
            if (seen(x, y) || !s.mask(x, y))
                continue;
            std::vector<int> region{y * seen.w + x};
            bool open = false;
            seen(x, y) = 1;
            V sum;
            size_t perimeter = 0;
            for (size_t head = 0; head < region.size(); ++head) {
                int i = region[head] % seen.w, j = region[head] / seen.w;
                sum = sum + V{double(i), double(j), 0};
                for (int d = 0; d < 4; ++d) {
                    int xx = i + dx[d], yy = j + dy[d];
                    if (xx < 0 || yy < 0 || xx >= seen.w || yy >= seen.h || !s.mask(xx, yy)) {
                        open = true;
                        continue;
                    }
                    if (barrier(xx, yy)) {
                        ++perimeter;
                        continue;
                    }
                    if (!seen(xx, yy)) {
                        seen(xx, yy) = 1;
                        region.push_back(yy * seen.w + xx);
                    }
                }
            }
            if (open || region.size() < 20)
                continue;
            ++count;
            V c = sum / double(region.size());
            auto shape = panelCurvature(s, region, c);
            f << count << ',' << region.size() << ',' << c.x << ',' << c.y << ',' << perimeter;
            for (double a : shape) {
                f << ',';
                if (std::isfinite(a))
                    f << a;
            }
            bool curved = std::isfinite(shape[3]) && shape[2] > 1e-9 && shape[3] < .8 * shape[2];
            f << ',' << (curved ? "curved_panel_candidate" : "enclosed_region") << '\n';
            V tint{double(50 + (count * 41) % 170), double(65 + (count * 79) % 165),
                   double(80 + (count * 29) % 140)};
            for (int i : region)
                overlay.a[i] = overlay.a[i] * .55 + tint * .45;
        }
    writePNG(out / "panels.png", overlay);
    return count;
}
struct Scan {
    double offset;
    V xy, p, rgb;
    double response;
};
struct Profile {
    std::vector<Scan> samples;
    V left, right;
    double leftWidth = 0, rightWidth = 0;
    bool clipped = false;
};
static Profile profile(V xy, V direction, bool valley, const Surface &s, const Grid<double> &edge,
                       const Options &o) {
    Profile r;
    V center = s.point(xy);
    r.left = r.right = center;
    auto sample = [&](double off) {
        V pos = xy + direction * off;
        V rgb = s.rgb.at(pos.x, pos.y);
        return Scan{off, pos, s.point(pos), rgb, valley ? luminance(rgb) : edge.at(pos.x, pos.y)};
    };
    Scan middle = sample(0);
    r.samples.push_back(middle);
    for (int side : {-1, 1}) {
        std::vector<Scan> wing{middle};
        double high = middle.response;
        for (int i = 1; i <= int(std::ceil(o.reach / o.step)); ++i) {
            double off = side * std::min(o.reach, i * o.step);
            V p = xy + direction * off;
            if (!s.inside(p.x, p.y))
                break;
            Scan v = sample(off);
            wing.push_back(v);
            r.samples.push_back(v);
            high = std::max(high, v.response);
        }
        double threshold = valley ? (high + middle.response) * .5 : middle.response * .5;
        bool found = false;
        double width = 0;
        V end = center;
        for (size_t i = 1; i < wing.size(); ++i) {
            const Scan &a = wing[i - 1];
            const Scan &b = wing[i];
            bool crosses = valley ? b.response >= threshold && high > middle.response + .01
                                  : b.response <= threshold;
            if (crosses && b.response != a.response) {
                double fraction =
                    std::clamp((threshold - a.response) / (b.response - a.response), 0., 1.);
                end = sample(a.offset + (b.offset - a.offset) * fraction).p;
                width += norm(end - a.p);
                found = true;
                break;
            }
            width += norm(b.p - a.p);
            end = b.p;
        }
        if (!found)
            r.clipped = true;
        if (side < 0) {
            r.left = end;
            r.leftWidth = width;
        } else {
            r.right = end;
            r.rightWidth = width;
        }
    }
    std::sort(r.samples.begin(), r.samples.end(),
              [](const Scan &a, const Scan &b) { return a.offset < b.offset; });
    return r;
}
static V derivative(const Piece &p, double t) {
    const auto &c = p.c;
    double q = 1 - t;
    return (c[1] - c[0]) * (3 * q * q) + (c[2] - c[1]) * (6 * q * t) + (c[3] - c[2]) * (3 * t * t);
}
static std::string kind(const Trace &path, const Surface &s, const Fields &g, const Options &o) {
    if (path.kind != "valley")
        return path.kind;
    std::vector<double> widths;
    for (size_t i = 1; i + 1 < path.xy.size(); i += 3) {
        V t = unit(path.xy[i + 1] - path.xy[i - 1]);
        auto r = profile(path.xy[i], {-t.y, t.x, 0}, true, s, g.edge, o);
        if (!r.clipped)
            widths.push_back(std::hypot(r.right.x - r.left.x, r.right.y - r.left.y) / s.pitch);
    }
    return widths.empty()        ? "valley_uncertain"
           : median(widths) <= 4 ? "seam_candidate"
                                 : "crease_candidate";
}
static void vertex(std::ostream &f, V p) {
    f << "v " << p.x << ' ' << p.y << ' ' << p.z << '\n';
}
struct Exports {
    std::ofstream curves, centers, profiles, across, upright, splines, areas;
    size_t nv = 0, cv = 0;
    explicit Exports(const fs::path &d)
        : curves(output(d / "beziers.csv")), centers(output(d / "surface_frames.csv")),
          profiles(output(d / "normal_profiles.csv")), across(output(d / "surface_ribbons.obj")),
          upright(output(d / "normal_ribbons.obj")), splines(output(d / "curves.obj")),
          areas(output(d / "ribbon_areas.csv")) {
        areas << "feature,type,xy_length,surface_ribbon_area,normal_ribbon_area,censored_stations,"
                 "stations\n";
        curves
            << "feature,type,closed,segment,s0,s1,trace_rms,surface_rms,max_surface_error,band_status";
        for (int i = 0; i < 4; i++)
            for (char axis : std::string("xyz"))
                curves << ",p" << i << axis;
        curves << '\n';
        centers << "feature,station,type,segment,t,arc_xy,x,y,z,tx,ty,tz,nx,ny,nz,bx,by,bz,left_width,"
                   "right_width,width_censored,model_sigma_normal,texture_normal_detail\n";
        profiles << "feature,station,arc_xy,offset_px,image_x,image_y,z,r,g,b,sigma_r,sigma_g,sigma_b,"
                    "sigma_normal,texture_normal_detail,detail_over_sigma\n";
    }
};
static void exportTrace(int id, const std::string &type, const Trace &path, const Fit &fit,
                        const Surface &s, const Fields &g, const NoiseMap &nm, const Options &o,
                        Exports &e, Grid<V> &overlay) {
    e.across << "g " << type << '_' << id << '\n';
    e.upright << "g " << type << '_' << id << '\n';
    bool first = true;
    int station = 0;
    double nextProfile = 0, areaAcross = 0, areaNormal = 0;
    int seg = 0, censored = 0;
    V priorLeft, priorRight, priorLow, priorHigh;
    auto area = [](V a, V b, V c, V d) {
        return .5 * (norm(cross(b - a, c - a)) + norm(cross(c - a, d - a)));
    };
    for (const auto &piece : fit.pieces) {
        ++seg;
        double s0 = fit.nodes[piece.lo].arc, s1 = fit.nodes[piece.hi].arc;
        e.curves << id << ',' << type << ',' << path.closed << ',' << seg << ',' << s0 << ',' << s1
                 << ',' << piece.rms << ',' << piece.surfaceRms << ',' << piece.peak << ','
                 << (std::max(piece.rms, piece.surfaceRms) < o.target - o.band ? "below" : "in_band");
        for (V v : piece.c)
            e.curves << ',' << v.x << ',' << v.y << ',' << v.z;
        e.curves << '\n';
        e.splines << "g " << type << '_' << id << "_segment_" << seg << '\n';
        for (V ctrl : piece.c)
            vertex(e.splines, ctrl);
        e.splines << "cstype bezier\ndeg 3\ncurv 0 1";
        for (int k = 0; k < 4; ++k)
            e.splines << ' ' << ++e.cv;
        e.splines << "\nparm u 0 1\nend\n";
        int steps = std::max(1, int(std::ceil((s1 - s0) / (.5 * o.pitch))));
        for (int i = seg == 1 ? 0 : 1; i <= steps; ++i) {
            double t = double(i) / steps, arc = s0 + t * (s1 - s0);
            V p = bezier(piece.c, t), xy{p.x / s.pitch, p.y / s.pitch, 0};
            V N = s.normal(xy.x, xy.y), T = derivative(piece, t);
            T = unit(T - N * dot(T, N));
            if (norm(T) < .5) {
                auto begin = fit.nodes.begin() + piece.lo, end = fit.nodes.begin() + piece.hi + 1;
                auto next = std::lower_bound(begin + 1, end, arc,
                                             [](const Node &a, double v) { return a.arc < v; });
                if (next == end)
                    --next;
                T = next->p - (next - 1)->p;
                T = unit(T - N * dot(T, N));
            }
            V B = unit(cross(N, T)), line = unit({B.x, B.y, 0});
            Profile r = profile(xy, line, path.kind == "valley", s, g.edge, o);
            ++station;
            e.centers << id << ',' << station << ',' << type << ',' << seg << ',' << t << ',' << arc;
            for (V v : {p, T, N, B})
                e.centers << ',' << v.x << ',' << v.y << ',' << v.z;
            e.centers << ',' << r.leftWidth << ',' << r.rightWidth << ',' << r.clipped << ',';
            auto centerNoise = nm.stats(int(xy.x) / nm.tile, int(xy.y) / nm.tile);
            if (centerNoise.valid)
                e.centers << centerNoise.height;
            double detail = nm.detail.get(int(std::round(xy.x)), int(std::round(xy.y)));
            e.centers << ',';
            if (std::isfinite(detail))
                e.centers << detail;
            e.centers << '\n';
            if (arc >= nextProfile || (seg == int(fit.pieces.size()) && i == steps)) {
                nextProfile = arc + 2 * o.pitch;
                for (const auto &scan : r.samples) {
                    e.profiles << id << ',' << station << ',' << arc << ',' << scan.offset << ','
                               << scan.xy.x << ',' << scan.xy.y << ',' << scan.p.z << ',' << scan.rgb.x
                               << ',' << scan.rgb.y << ',' << scan.rgb.z;
                    auto n = nm.stats(int(scan.xy.x) / nm.tile, int(scan.xy.y) / nm.tile);
                    if (n.valid)
                        e.profiles << ',' << n.sx << ',' << n.sy << ',' << n.sz << ',' << n.height;
                    else
                        e.profiles << ",,,,";
                    double residual =
                        nm.detail.get(int(std::round(scan.xy.x)), int(std::round(scan.xy.y)));
                    e.profiles << ',';
                    if (std::isfinite(residual))
                        e.profiles << residual;
                    e.profiles << ',';
                    if (n.valid && n.height > 0 && std::isfinite(residual))
                        e.profiles << residual / n.height;
                    e.profiles << '\n';
                }
            }
            vertex(e.across, r.left);
            vertex(e.across, r.right);
            V low = p - N * r.leftWidth, high = p + N * r.rightWidth;
            vertex(e.upright, low);
            vertex(e.upright, high);
            if (!first) {
                areaAcross += area(priorLeft, priorRight, r.right, r.left);
                areaNormal += area(priorLow, priorHigh, high, low);
            }
            priorLeft = r.left;
            priorRight = r.right;
            priorLow = low;
            priorHigh = high;
            if (r.clipped)
                ++censored;
            e.nv += 2;
            if (!first)
                for (auto *obj : {&e.across, &e.upright})
                    *obj << "f " << e.nv - 3 << ' ' << e.nv - 2 << ' ' << e.nv << ' ' << e.nv - 1
                         << '\n';
            first = false;
            int x = int(std::round(xy.x)), y = int(std::round(xy.y));
            if (x >= 0 && y >= 0 && x < overlay.w && y < overlay.h)
                overlay(x, y) = type == "edge"             ? V{22, 189, 205}
                                : type == "seam_candidate" ? V{255, 178, 28}
                                                           : V{217, 68, 133};
        }
    }
    e.areas << id << ',' << type << ',' << fit.nodes.back().arc << ',' << areaAcross << ',' << areaNormal
            << ',' << censored << ',' << station << '\n';
}
static void generate(const Options &o) {
    Surface s = load(o);
    Fields g = detect(s, o);
    Grid<unsigned char> barrier(s.z.w, s.z.h), excluded(s.z.w, s.z.h);
    for (const auto &path : g.traces)
        for (size_t i = 1; i < path.xy.size(); ++i) {
            stroke(barrier, path.xy[i - 1], path.xy[i], 1);
            stroke(excluded, path.xy[i - 1], path.xy[i], 2);
        }
    auto model = estimateNoise(s, excluded, o);
    fs::create_directories(o.out);
    writeNoise(s, model, o.out);
    int panelsFound = panels(s, barrier, o.out);
    Grid<V> overlay = s.rgb;
    Exports e(o.out);
    size_t total = 0;
    int id = 0;
    double worst = 0, maxSurf = 0;
    for (const auto &path : g.traces) {
        Fit fit = fitTrace(path, s, o);
        auto type = kind(path, s, g, o);
        exportTrace(++id, type, path, fit, s, g, model, o, e, overlay);
        total += fit.pieces.size();
        for (const auto &p : fit.pieces) {
            worst = std::max(worst, p.rms);
            maxSurf = std::max(maxSurf, p.surfaceRms);
        }
    }
    writePNG(o.out / "features.png", overlay);
    auto summary = output(o.out / "summary.txt");
    summary << "height_source="
            << (o.height.empty() ? "RGB_gradient_magnitude" : "registered_height_image")
            << "\npitch=" << o.pitch << "\nz_scale=" << o.zScale << "\ntarget=" << o.target
            << "\nband=" << o.band << "\nfeatures=" << id << "\nsegments=" << total
            << "\npanel_candidates=" << panelsFound << "\nmax_trace_RMS=" << worst
            << "\nmax_surface_RMS=" << maxSurf << "\nnoise_tiles=" << model.stats.a.size()
            << "\nvalid_noise_tiles="
            << std::count_if(model.stats.a.begin(), model.stats.a.end(), [](Noise n) { return n.valid; })
            << '\n';
    std::cout << id << " traces, " << total << " Beziers, " << panelsFound << " panel candidates.\n";
}
static void run(Options o) {
    const fs::path destination = fs::absolute(o.out).lexically_normal();
    if (fs::exists(destination) && (!fs::is_directory(destination) || !fs::is_empty(destination)))
        throw std::runtime_error("Choose a new or empty output directory.");
    fs::create_directories(destination.parent_path());
    std::random_device random;
    do {
        o.out = destination.parent_path() / (".chairmap-build-" + std::to_string(random()));
    } while (!fs::create_directory(o.out));
    try {
        generate(o);
        if (fs::exists(destination)) {
            if (!fs::is_directory(destination) || !fs::is_empty(destination))
                throw std::runtime_error("Output path changed during the run.");
            fs::remove(destination);
        }
        fs::rename(o.out, destination);
    } catch (...) {
        std::error_code ignored;
        fs::remove_all(o.out, ignored);
        throw;
    }
    std::cout << "Results in " << destination << '\n';
}
int main(int argc, char **argv) {
    if (argc < 3 || std::string(argv[1]) == "--help") {
        std::cout << "chairmap IMAGE OUTPUT_DIRECTORY [--height GRAY] [--mask MASK] [--pitch N] "
                     "[--z-scale N]\n"
                  << "  [--target 0.1] [--band 0.025] [--min-length 7] [--reach 10] [--tile 32]\n";
        return argc >= 2 && std::string(argv[1]) == "--help" ? 0 : 2;
    }
    try {
        Options o;
        o.image = argv[1];
        o.out = argv[2];
        for (int i = 3; i < argc; i += 2) {
            if (i + 1 >= argc)
                throw std::runtime_error("Missing option value");
            std::string key = argv[i], value = argv[i + 1];
            if (key == "--height") {
                o.height = value;
                continue;
            }
            if (key == "--mask") {
                o.mask = value;
                continue;
            }
            size_t end = 0;
            double n = std::stod(value, &end);
            if (end != value.size() || !std::isfinite(n) || n < 0)
                throw std::runtime_error("Invalid number for " + key);
            if (key == "--pitch")
                o.pitch = n;
            else if (key == "--z-scale")
                o.zScale = n;
            else if (key == "--target")
                o.target = n;
            else if (key == "--band")
                o.band = n;
            else if (key == "--min-length")
                o.minLength = n;
            else if (key == "--reach")
                o.reach = n;
            else if (key == "--tile" && n >= 8 && n <= 4096 && n == std::floor(n))
                o.tile = int(n);
            else
                throw std::runtime_error("Invalid option or value: " + key);
        }
        if (o.pitch <= 0 || o.zScale <= 0 || o.target <= 0 || o.band > o.target || o.reach <= 0 ||
            o.reach > 10000)
            throw std::runtime_error("Check positive scales, reach, target and tolerance band");
        run(o);
        return 0;
    } catch (const std::exception &e) {
        std::cerr << "chairmap: " << e.what() << '\n';
        return 1;
    }
}
