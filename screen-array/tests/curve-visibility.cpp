#include "../tools/CurveVisibility.h"
#include <cassert>
int main() {
    const std::vector<double> data{3, 0,0,8, 10,0,8, 0,10,8,
                                   2, 0,0,1, 10,0,2, 0,10,2};
    const auto hits=fitlab::curveVisibility(data,{2.5,2.5,0,0,9,9});
    assert(hits[0]==2 && std::abs(hits[1]-4./3)<1e-12);
    assert(hits[2]==2 && hits[3]==1 && hits[4]==0 && hits[5]==0);
    try { fitlab::curveVisibility(data,{1}); return 2; }
    catch(const std::invalid_argument&) {}
}
