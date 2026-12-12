#pragma once
#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <vector>

namespace fitlab {
// Input triangles are [owner, ax, ay, az, bx, by, bz, cx, cy, cz] in projected
// coordinates with positive eye depths. Probe pairs are continuous (x,y).
inline std::vector<double> curveVisibility(const std::vector<double>& triangles,
                                           const std::vector<double>& probes) {
    if (triangles.size() % 10 || probes.size() % 2 || triangles.size() > 8192 ||
        probes.size() > 4096) throw std::invalid_argument("Invalid probe dimensions");
    auto valid=[](double v) {return std::isfinite(v) && std::abs(v)<1e9;};
    if (!std::all_of(triangles.begin(),triangles.end(),valid) ||
        !std::all_of(probes.begin(),probes.end(),valid))
        throw std::invalid_argument("Invalid projection");
    std::vector<double> result(probes.size(),0);
    for (size_t i=0;i<triangles.size();i+=10) {
        const double *v=triangles.data()+i;
        if (v[3]<=0 || v[6]<=0 || v[9]<=0 || v[0]<1 || std::floor(v[0])!=v[0])
            throw std::invalid_argument("Invalid owner or depth");
        const double area=(v[5]-v[8])*(v[1]-v[7])+(v[7]-v[4])*(v[2]-v[8]);
        if (std::abs(area)<1e-10) continue;
        for (size_t j=0;j<probes.size();j+=2) {
            const double x=probes[j]-v[7], y=probes[j+1]-v[8];
            const double a=((v[5]-v[8])*x+(v[7]-v[4])*y)/area;
            const double b=((v[8]-v[2])*x+(v[1]-v[7])*y)/area;
            const double c=1-a-b;
            if (std::min({a,b,c}) < -1e-7) continue;
            const double z=1/(a/v[3]+b/v[6]+c/v[9]);
            if (result[j]==0 || z<result[j+1]) {
                result[j]=v[0];
                result[j+1]=z;
            }
        }
    }
    return result;
}
}
