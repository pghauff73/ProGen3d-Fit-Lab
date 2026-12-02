package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Compares source-supported shapes using geometry measured independently of the fitter. */
public final class CirculationGeometryTest {
    private static final int W = 104, H = 96;
    private static final double CX = 50.25, CY = 46.5, EPS = 1e-7;
    private static int checks;

    private static void require(boolean pass, String reason) {
        checks++;
        if (!pass) throw new AssertionError(reason);
    }

    private static double[] rotate(double x, double y) {
        // Off-grid centre and axes distinguish the source mask from a bounding-box prior.
        double a = Math.toRadians(19);
        return new double[]{CX + Math.cos(a)*x - Math.sin(a)*y, CY + Math.sin(a)*x + Math.cos(a)*y};
    }

    private static List<double[]> ellipse(double rx, double ry, double ripple, double missingArc) {
        List<double[]> dense = new ArrayList<>();
        for (int i=0; i<=720; i++) {
            double t = i*(2*Math.PI - missingArc)/720;
            double d = ripple * Math.cos(6*t);
            dense.add(rotate((rx+d)*Math.cos(t),(ry+d)*Math.sin(t)));
        }
        if(missingArc==0) dense.set(dense.size()-1,dense.get(0).clone());
        return resample(dense);
    }

    private static List<double[]> roundedRectangle() {
        final double halfW=24, halfH=23, radius=4;
        double[][] centers={{halfW-radius,-halfH+radius},{halfW-radius,halfH-radius},
                            {-halfW+radius,halfH-radius},{-halfW+radius,-halfH+radius}};
        List<double[]> dense=new ArrayList<>();
        for (int i=0;i<4;i++) {
            for (int s=0;s<=80;s++) {
                double a=(i-1)*Math.PI/2 + Math.PI*s/160;
                dense.add(rotate(centers[i][0]+radius*Math.cos(a),centers[i][1]+radius*Math.sin(a)));
            }
        }
        dense.add(dense.get(0).clone());
        return resample(dense);
    }

    private static List<double[]> resample(List<double[]> dense) {
        double[] arcs=new double[dense.size()];
        for(int i=1;i<dense.size();i++) arcs[i]=arcs[i-1]+distance(dense.get(i-1),dense.get(i));
        double total=arcs[arcs.length-1];
        int segments=(int)Math.ceil(total/1.8), edge=1;
        List<double[]> out=new ArrayList<>();
        for (int i=0;i<segments;i++) {
            double s=total*i/segments;
            while(arcs[edge]<s)edge++;
            double f=(s-arcs[edge-1])/(arcs[edge]-arcs[edge-1]);
            double[] a=dense.get(edge-1),b=dense.get(edge);
            out.add(new double[]{a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1])});
        }
        out.add(dense.get(dense.size()-1).clone());
        return out;
    }

    private static double distance(double[] a,double[] b) {
        return Math.hypot(a[0]-b[0],a[1]-b[1]);
    }

    private static double lineDistance(double x,double y,double[] a,double[] b) {
        double dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy;
        double t=d==0 ? 0 : Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/d));
        return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
    }

    private static PixelField field(List<double[]> observed,double radius) {
        int[] rgb=new int[W*H]; Arrays.fill(rgb,0xff858585);
        if(radius==0)return new PixelField(W,H,rgb,null,12);
        boolean[] mask=new boolean[W*H];
        for(int y=0;y<H;y++)for(int x=0;x<W;x++) {
            for(int i=1;i<observed.size();i++) {
                if(lineDistance(x,y,observed.get(i-1),observed.get(i))<=radius) {
                    mask[y*W+x]=true;
                    break;
                }
            }
        }
        return new PixelField(W,H,rgb,mask,12);
    }

    private static double[] axis(List<double[]> p,int axis) {
        double[] v=new double[p.size()];
        for(int i=0;i<v.length;i++)v[i]=p.get(i)[axis];
        return v;
    }

    /** Signed area and radial CV are independent of the optimiser's energy and circular flag. */
    private static final class Metrics {
        double signedArea,width,height,radialCV,minRadius=Double.POSITIVE_INFINITY,maxRadius;
        int unsupported;
        Metrics(double[] xs,double[] ys,PixelField image) {
            double minX=xs[0],minY=ys[0],maxX=xs[0],maxY=ys[0],sumR=0,sumR2=0;
            int samples=0;
            for(int i=1;i<xs.length;i++) {
                double x=xs[i-1],y=ys[i-1],dx=xs[i]-x,dy=ys[i]-y;
                signedArea+=.5*(x*ys[i]-xs[i]*y);
                minX=Math.min(minX,xs[i]);maxX=Math.max(maxX,xs[i]);
                minY=Math.min(minY,ys[i]);maxY=Math.max(maxY,ys[i]);
                int n=Math.max(1,(int)Math.ceil(Math.hypot(dx,dy)*8));
                for(int j=0;j<n;j++) {
                    double u=j/(double)n, px=x+dx*u,py=y+dy*u, r=Math.hypot(px-CX,py-CY);
                    minRadius=Math.min(minRadius,r);maxRadius=Math.max(maxRadius,r);
                    sumR+=r;sumR2+=r*r;samples++;
                    if(!image.valid((int)Math.round(px),(int)Math.round(py)))unsupported++;
                }
            }
            width=maxX-minX;height=maxY-minY;
            double mean=sumR/samples;
            radialCV=Math.sqrt(Math.max(0,sumR2/samples-mean*mean))/mean;
        }
    }

    private static void evaluate(String name,List<double[]> original,double band,boolean expectedClosed,
                                 boolean expectedCircle,boolean backward) {
        List<double[]> order=new ArrayList<>(original);
        if(backward) Collections.reverse(order);
        double[] xs=axis(order,0),ys=axis(order,1);
        PixelField image=field(order,band);
        CirculationFit.Seed seed=new CirculationFit.Seed(false,xs,ys);
        CirculationFit.Result result=CirculationFit.negotiate(image,Arrays.asList(seed),48,1);
        require(result.tracks.size()==1,name+" track count");
        CirculationFit.Track track=result.tracks.get(0);
        require(track.supported,name+" lost measured track");
        require(track.closed==expectedClosed,name+" closure state");
        require(track.circular==expectedCircle,name+" circular flag");
        require(Double.isFinite(track.energyAfter) && track.energyAfter<=track.energyBefore+EPS,name+" energy growth");
        Metrics in=new Metrics(xs,ys,image),out=new Metrics(track.xs,track.ys,image);
        require(in.unsupported==0,name+" fixture's own seed exceeds its measured mask");
        require(out.unsupported==0,name+" fitted path leaves the measured band");
        double sx=out.width/in.width,sy=out.height/in.height;
        if(expectedClosed) {
            require(Math.signum(in.signedArea)==Math.signum(out.signedArea),name+" winding flipped");
            double area=out.signedArea/in.signedArea;
            require(Math.abs(area-1)<.15,name+" area retention "+area);
            require(Math.abs(sx-1)<.16 && Math.abs(sy-1)<.16,name+" extent ratios "+sx+","+sy);
        }
        if(name.equals("rough circle"))require(out.radialCV<in.radialCV,name+" smoothing from a noisy seed");
        if(!expectedClosed) {
            require(Math.hypot(track.xs[0]-track.xs[track.xs.length-1], track.ys[0]-track.ys[track.ys.length-1])>3,
                    name+" unsupported gap disappeared");
        }
        System.out.printf(Locale.ROOT,"%s %s circular=%s closed=%s area_ratio=%.4f extent=%.4fx%.4f "+
                        "radial_cv=%.4f->%.4f source_violations=%d%n",name,backward?"CW":"CCW",track.circular,
                track.closed,out.signedArea/in.signedArea,sx,sy,in.radialCV,out.radialCV,out.unsupported);
    }

    /** A two-pixel gap between collinear tangents closes only with direct RGB links across it. */
    private static void nearGapEvidence(boolean reverse) {
        final double radius=19.5,a=Math.asin(.98/radius);
        List<double[]> raw=new ArrayList<>();
        for(int i=0;i<=640;i++) {
            double t=a+(2*Math.PI-2*a)*i/640.;
            raw.add(new double[]{50+radius*Math.sin(t),46.5-radius*Math.cos(t)});
        }
        List<double[]> path=resample(raw);
        if(reverse)Collections.reverse(path);
        double[] xs=axis(path,0),ys=axis(path,1);
        for(boolean barrier:new boolean[]{false,true}) {
            int[] colors=new int[W*H];Arrays.fill(colors,0xff858585);
            if(barrier)colors[27*W+50]=0xff101010;
            PixelField image=new PixelField(W,H,colors,null,12);
            CirculationFit.Result result=CirculationFit.negotiate(image,Collections.singletonList(
                new CirculationFit.Seed(false,xs,ys)),48,1);
            CirculationFit.Track tr=result.tracks.get(0);
            require(tr.supported,"original open curve must remain measured");
            require(tr.closed!=barrier,"same 1.96px gap responds to actual front RGB support");
            if(barrier)require(!tr.circular,"failed RGB link cannot complete the circular perimeter");
            System.out.printf(Locale.ROOT,"1.96px gap %s failed-link=%s detected-closed=%s%n",reverse?"CW":"CCW",barrier,tr.closed);
        }
    }
    public static void main(String[] args) {
        for(boolean reverse:new boolean[]{false,true}) {
            nearGapEvidence(reverse);
            evaluate("circle",ellipse(19,19,0,0),2.0,true,true,reverse);
            evaluate("rough circle",ellipse(19,19,1.15,0),3.25,true,true,reverse);
            evaluate("thin ellipse",ellipse(29,7.5,0,0),1.35,true,false,reverse);
            evaluate("rounded rectangle",roundedRectangle(),1.35,true,false,reverse);
            evaluate("unobserved gap",ellipse(19,19,0,.29),1.4,false,false,reverse);
        }
        System.out.println(checks+" circulation geometry controls passed");
    }
}
