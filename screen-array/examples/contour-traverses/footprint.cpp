#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>

struct Point { double x, y; };
using Polygon = std::array<Point, 16>;

int clip(const Polygon& in, int n, Polygon& out, int axis, double edge, int side) {
    if (!n) return 0;
    auto signed_distance = [&](Point p) { return side * ((axis ? p.y : p.x) - edge); };
    int count = 0;
    Point prev = in[n - 1];
    double a = signed_distance(prev);
    for (int j = 0; j < n; ++j) {
        Point curr = in[j];
        double b = signed_distance(curr);
        if ((a >= 0) != (b >= 0)) {
            double t = a / (a - b);
            out[count++] = {prev.x + t * (curr.x - prev.x), prev.y + t * (curr.y - prev.y)};
        }
        if (b >= 0) out[count++] = curr;
        prev = curr;
        a = b;
    }
    return count;
}

// Each source pixel is a unit square with integer centre. Use local coordinates for area.
extern "C" double rgb_patch(const uint8_t* rgb, int width, int height, double cx, double cy,
                            double ux, double uy, double* out) {
    double max_error = 0;
    Polygon corners{}, tmp{}, work{};
    const Point unit[] = {{-.5,-.5},{.5,-.5},{.5,.5},{-.5,.5}};
    for(int i=0;i<4;++i) corners[i]={unit[i].x*ux-unit[i].y*uy,unit[i].x*uy+unit[i].y*ux};
    for(int j=-4;j<=4;++j) for(int i=-4;i<=4;++i) {
        double x=cx+i*ux-j*uy, y=cy+i*uy+j*ux;
        double mass=0, sums[3]={};
        int mx=int(std::round(x)), my=int(std::round(y));
        for(int iy=my-1;iy<=my+1;++iy) for(int ix=mx-1;ix<=mx+1;++ix) {
            if(ix<0 || iy<0 || ix>=width || iy>=height) continue;
            double tx=ix-x, ty=iy-y;
            int n=clip(corners,4,tmp,0,tx-.5,1);
            n=clip(tmp,n,work,0,tx+.5,-1);
            n=clip(work,n,tmp,1,ty-.5,1);
            n=clip(tmp,n,work,1,ty+.5,-1);
            double a=0;
            for(int k=0;k<n;++k) a+=work[k].x*work[(k+1)%n].y-work[k].y*work[(k+1)%n].x;
            a=std::abs(a)*.5;
            mass+=a;
            for(int c=0;c<3;++c) sums[c]+=a*rgb[3*(iy*width+ix)+c];
        }
        for(int c=0;c<3;++c) *out++=mass?sums[c]/mass:0;
        max_error=std::max(max_error,std::abs(1-mass));
    }
    return max_error;
}

// Approximate the two curved edges by short chords. Shared rails partition the grid.
// path stores (x,y,normal_x,normal_y) at the 9*sub+1 column boundary stations.
extern "C" double curved_patch(const uint8_t* rgb, int width, int height, const double* path,
                               int sub, double* out, double* area) {
    double max_loss=0;
    for(int j=0;j<9;++j) for(int i=0;i<9;++i) {
        double v=j-4., mass=0., expected=0., sum[3]={};
        for(int g=i*sub;g<(i+1)*sub;++g) {
            const double *a=path+4*g, *b=a+4;
            Polygon quad{},work{},tmp{};
            auto at=[](const double* q,double d){return Point{q[0]+q[2]*d,q[1]+q[3]*d};};
            quad[0]=at(a,v-.5);quad[1]=at(b,v-.5);quad[2]=at(b,v+.5);quad[3]=at(a,v+.5);
            int ox=int(std::round(quad[0].x)),oy=int(std::round(quad[0].y));
            double xmin=0,xmax=0,ymin=0,ymax=0;
            for(int h=0;h<4;++h) {
                quad[h].x-=ox;quad[h].y-=oy;
                xmin=std::min(xmin,quad[h].x);xmax=std::max(xmax,quad[h].x);
                ymin=std::min(ymin,quad[h].y);ymax=std::max(ymax,quad[h].y);
            }
            double whole=0;
            for(int h=0;h<4;++h)whole+=quad[h].x*quad[(h+1)%4].y-quad[h].y*quad[(h+1)%4].x;
            expected+=std::abs(whole)*.5;
            for(int py=int(std::ceil(ymin-.5));py<=int(std::floor(ymax+.5));++py)
                for(int px=int(std::ceil(xmin-.5));px<=int(std::floor(xmax+.5));++px) {
                    int ix=ox+px,iy=oy+py;
                    if(ix<0||iy<0||ix>=width||iy>=height)continue;
                    int n=clip(quad,4,tmp,0,px-.5,1);
                    n=clip(tmp,n,work,0,px+.5,-1);n=clip(work,n,tmp,1,py-.5,1);n=clip(tmp,n,work,1,py+.5,-1);
                    double a2=0;
                    for(int h=0;h<n;++h)a2+=work[h].x*work[(h+1)%n].y-work[h].y*work[(h+1)%n].x;
                    double w=std::abs(a2)*.5;mass+=w;
                    for(int c=0;c<3;++c)sum[c]+=w*rgb[3*(iy*width+ix)+c];
                }
        }
        *area++=mass;
        max_loss=std::max(max_loss,std::abs(mass-expected));
        for(int c=0;c<3;++c)*out++=mass?sum[c]/mass:0;
    }
    return max_loss;
}
