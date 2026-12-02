package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;

/** Endpoint-guided cubic study. All inputs are measured RGB and four supplied source-pixel centres. */
final class GuidedBoundaryFit {
    private static final double RADIUS=2, STATION_CONTRAST=2.25;
    private static final int GAUSS_RADIUS=5;
    private static final double[] GAUSS=new double[2*GAUSS_RADIUS+1];
    static {
        double sum=0;
        for(int i=-GAUSS_RADIUS;i<=GAUSS_RADIUS;i++){double v=Math.exp(-.5*i*i/(1.25*1.25));GAUSS[i+GAUSS_RADIUS]=v;sum+=v;}
        for(int i=0;i<GAUSS.length;i++)GAUSS[i]/=sum;
    }
    private GuidedBoundaryFit() {}
    private static void check(){if(Thread.currentThread().isInterrupted())throw new CancellationException();}
    private static List<Double> xy(double x,double y){return Arrays.asList(x,y);}
    private static Map<String,Object> row(Object... args){
        Map<String,Object> r=new LinkedHashMap<>();for(int i=0;i<args.length;i+=2)r.put((String)args[i],args[i+1]);return r;
    }
    private static double clip(double x){return Math.min(1,Math.max(0,x));}
    private static int reflect(int index,int length){
        if(length==1)return 0;
        while(index<0 || index>=length)index=index<0?-1-index:2*length-index-1;
        return index;
    }
    private static final class Source {
        final int w,h,x0,y0;
        final float[] gray;
        final boolean[] marks;
        Source(PixelField f,double[][] corners,double length) {
            int xmin=f.width,ymin=f.height,xmax=0,ymax=0;
            for(double[] p:corners){xmin=Math.min(xmin,(int)Math.floor(p[0]));xmax=Math.max(xmax,(int)Math.ceil(p[0]));
                ymin=Math.min(ymin,(int)Math.floor(p[1]));ymax=Math.max(ymax,(int)Math.ceil(p[1]));}
            int pad=(int)Math.ceil(Math.min(225,.85*length))+13;
            x0=Math.max(0,xmin-pad);y0=Math.max(0,ymin-pad);
            w=Math.min(f.width,xmax+pad+1)-x0;h=Math.min(f.height,ymax+pad+1)-y0;
            gray=new float[w*h];float[] raw=new float[w*h],tmp=new float[w*h];marks=new boolean[w*h];
            for(int j=0;j<h;j++){check();for(int i=0;i<w;i++){
                int x=x0+i,y=y0+j,o=j*w+i;
                if(!f.valid(x,y)){raw[o]=Float.NaN;continue;}
                int c=f.argb[y*f.width+x];raw[o]=(((c>>>16)&255)+((c>>>8)&255)+(c&255))/3f;
                if(i+1<w && f.valid(x+1,y) && !f.linked(x,y,x+1,y)){marks[o]=true;marks[o+1]=true;}
                if(j+1<h && f.valid(x,y+1) && !f.linked(x,y,x,y+1)){marks[o]=true;marks[o+w]=true;}
            }}
            for(int j=0;j<h;j++){check();for(int i=0;i<w;i++){
                double s=0;for(int a=-GAUSS_RADIUS;a<=GAUSS_RADIUS;a++)s+=raw[reflect(j+a,h)*w+i]*GAUSS[a+GAUSS_RADIUS];
                tmp[j*w+i]=(float)s;
            }}
            for(int j=0;j<h;j++){check();for(int i=0;i<w;i++){
                double s=0;for(int a=-GAUSS_RADIUS;a<=GAUSS_RADIUS;a++)s+=tmp[j*w+reflect(i+a,w)]*GAUSS[a+GAUSS_RADIUS];
                gray[j*w+i]=(float)s;
            }}
        }
        double brightness(double x,double y) {
            double xx=Math.max(0,Math.min(w-1,x-x0)), yy=Math.max(0,Math.min(h-1,y-y0));
            int i=(int)xx,j=(int)yy;
            int a=j*w+i,b=j*w+Math.min(i+1,w-1),c=Math.min(j+1,h-1)*w+i,d=Math.min(j+1,h-1)*w+Math.min(i+1,w-1);
            double fx=xx-i,fy=yy-j;
            return (1-fy)*((1-fx)*gray[a]+fx*gray[b])+fy*((1-fx)*gray[c]+fx*gray[d]);
        }
        double contrast(double x,double y,double nx,double ny){
            if(x<x0||x>x0+w-1||y<y0||y>y0+h-1)return -100;
            double center=brightness(x,y);
            double a=(brightness(x+5*nx,y+5*ny)+brightness(x+8*nx,y+8*ny))*.5-center;
            double b=(brightness(x-5*nx,y-5*ny)+brightness(x-8*nx,y-8*ny))*.5-center;
            return Double.isFinite(a+b)?.65*Math.min(a,b)+.175*(a+b):-100;
        }
        // Return nearest literal failed-link endpoint within twice the support radius.
        int nearest(double x,double y){
            int at=-1;double best=4*RADIUS*RADIUS+1e-12;
            int xx=(int)Math.floor(x-x0),yy=(int)Math.floor(y-y0);
            for(int j=Math.max(0,yy-4);j<=Math.min(h-1,yy+4);j++)
                for(int i=Math.max(0,xx-4);i<=Math.min(w-1,xx+4);i++)if(marks[j*w+i]){
                    double dx=i+x0-x,dy=j+y0-y,dist=dx*dx+dy*dy;
                    if(dist<best){best=dist;at=j*w+i;}
                }
            return at;
        }
        double distance(int at,double x,double y){return at<0?Double.POSITIVE_INFINITY:Math.hypot(at%w+x0-x,at/w+y0-y);}
    }
    private static final class Anchor {
        final double angle,rank,median,raw,coverage;
        Anchor(double a,double r,double m,double hits,double s){angle=a;rank=r;median=m;raw=hits;coverage=s;}
        boolean valid(){return median>=3.5 && raw>=.52 && coverage>=.58;}
    }
    private static Anchor anchor(Source src,double x,double y,double fx,double fy,double length) {
        List<Anchor> choices=new ArrayList<>();double best=-Double.MAX_VALUE;
        int samples=Math.max(1,(int)Math.floor(Math.min(24,length*.23))-3);
        for(int k=-14;k<=14;k++){
            double angle=k*2.5,r=Math.toRadians(angle),ux=fx*Math.cos(r)-fy*Math.sin(r),uy=fy*Math.cos(r)+fx*Math.sin(r);
            double[] values=new double[samples];int hits=0,above=0;double value=0;
            for(int i=0;i<samples;i++){
                double s=length*.23<4?Math.max(1,length*.2):4+i;
                double px=x+s*ux,py=y+s*uy;
                values[i]=src.contrast(px,py,-uy,ux);value+=clip(values[i]/12);
                if(src.distance(src.nearest(px,py),px,py)<=RADIUS)hits++;
                if(values[i]>=STATION_CONTRAST)above++;
            }
            Arrays.sort(values);
            double rank=(.52*value+.23*above+.25*hits)/samples;best=Math.max(best,rank);
            choices.add(new Anchor(angle,rank,.5*(values[(samples-1)/2]+values[samples/2]),(double)hits/samples,(double)above/samples));
        }
        Anchor result=null;
        for(Anchor a:choices)if(a.rank>=best-.007 && (result==null || Math.abs(a.angle)<Math.abs(result.angle)))result=a;
        return result;
    }
    private static final class Side {
        final double[] a,b;
        final double length,fx,fy,nx,ny;
        final int samples;
        final boolean[] held;
        final Anchor start,end;
        Side(Source src,double[] a,double[] b){
            this.a=a;this.b=b;length=Math.hypot(b[0]-a[0],b[1]-a[1]);fx=(b[0]-a[0])/length;fy=(b[1]-a[1])/length;
            nx=-fy;ny=fx;samples=Math.max(20,(int)Math.ceil(length)+1);held=new boolean[samples];
            for(int i=0;i<samples;i++){double t=(double)i/(samples-1);held[i]=t>=.30 && t<=.42 || t>=.64 && t<=.76;}
            start=anchor(src,a[0],a[1],fx,fy,length);end=anchor(src,b[0],b[1],-fx,-fy,length);
        }
    }
    private static final class Candidate {
        final int da,db;
        final double merit;
        final double p1,p2;
        final double[] profile,angle;
        final int[] support;
        Candidate(Source src,Side s,int da,int db){
            this.da=da;this.db=db;p1=s.length*Math.tan(Math.toRadians(s.start.angle+da))/3;
            p2=-s.length*Math.tan(Math.toRadians(s.end.angle+db))/3;
            support=new int[s.samples];Arrays.fill(support,-1);profile=new double[s.samples];angle=new double[s.samples];
            double sum=0;int n=0;
            for(int i=0;i<s.samples;i++){
                double t=(double)i/(s.samples-1),v=1-t;
                profile[i]=3*t*v*(v*p1+t*p2);
                double slope=(3*v*(1-3*t)*p1+3*t*(2-3*t)*p2)/s.length;
                angle[i]=Math.toDegrees(Math.atan(slope));
                double px=s.a[0]+t*s.length*s.fx+profile[i]*s.nx, py=s.a[1]+t*s.length*s.fy+profile[i]*s.ny;
                double factor=Math.hypot(1,slope);
                double contrast=src.contrast(px,py,(s.nx-slope*s.fx)/factor,(s.ny-slope*s.fy)/factor);
                int mark=src.nearest(px,py);
                double distance=src.distance(mark,px,py);
                boolean hit=mark>=0 && distance<=RADIUS && contrast>=STATION_CONTRAST;
                if(hit)support[i]=mark;
                if(!s.held[i]){n++;sum+=.50*clip(contrast/12)+.32*(hit?1:0)+.18*clip(1-distance/(2*RADIUS));}
            }
            merit=sum/n;
        }
        List<List<Double>> controls(Side s){
            return Arrays.asList(xy(s.a[0],s.a[1]),xy(s.a[0]+s.length*s.fx/3+p1*s.nx,s.a[1]+s.length*s.fy/3+p1*s.ny),
                    xy(s.b[0]-s.length*s.fx/3+p2*s.nx,s.b[1]-s.length*s.fy/3+p2*s.ny),xy(s.b[0],s.b[1]));
        }
    }
    private static Map<String,Object> fitSide(Source src,Side s,List<List<Double>> polygon){
        Map<Integer,Candidate> options=new LinkedHashMap<>();
        Candidate best=null;
        for(int i=-12;i<=12;i+=3){check();for(int j=-12;j<=12;j+=3){
            Candidate c=new Candidate(src,s,i,j);options.put(25*i+j,c);
            if(best==null || c.merit>best.merit)best=c;
        }}
        int ai=best.da,bi=best.db;
        for(int i=Math.max(-12,ai-2);i<=Math.min(12,ai+2);i++)
            for(int j=Math.max(-12,bi-2);j<=Math.min(12,bi+2);j++)if(!options.containsKey(25*i+j)){
                Candidate c=new Candidate(src,s,i,j);options.put(25*i+j,c);if(c.merit>best.merit)best=c;
            }
        Candidate rival=null;int n=s.samples;
        for(Candidate c:options.values())if(c!=best && c.merit>=best.merit-.030){
            int training=0,separate=0,covered=0;
            for(int i=0;i<n;i++)if(!s.held[i]){
                training++;if(Math.abs(c.profile[i]-best.profile[i])>=3.5)separate++;
                if(c.support[i]>=0)covered++;
            }
            if(separate>=.25*training && covered>=.60*training && (rival==null||c.merit>rival.merit))rival=c;
        }
        Set<Integer> seen=new HashSet<>();int valid=0,testing=0,hits=0,maxGap=0,run=0;
        int[] qn=new int[4],qh=new int[4];
        int lag=Math.max(1,(int)Math.rint(5*(n-1)/s.length));double turn=0;
        List<List<Double>> points=new ArrayList<>();
        for(int i=0;i<n;i++){
            int q=(i<n%4*(n/4+1))?i/(n/4+1):n%4+(i-n%4*(n/4+1))/(n/4);
            qn[q]++;if(s.held[i])testing++;
            if(best.support[i]>=0){seen.add(best.support[i]);valid++;if(s.held[i])hits++;qh[q]++;run=0;}
            else maxGap=Math.max(maxGap,++run);
            if(i>=lag)turn=Math.max(turn,Math.abs(best.angle[i]-best.angle[i-lag]));
            double t=(double)i/(n-1);
            List<Double> pt=xy(s.a[0]+t*s.length*s.fx+best.profile[i]*s.nx,s.a[1]+t*s.length*s.fy+best.profile[i]*s.ny);
            points.add(pt);if(i+1<n)polygon.add(pt);
        }
        List<String> why=new ArrayList<>();
        if(!s.start.valid())why.add("start_tangent_unverified");
        if(!s.end.valid())why.add("end_tangent_unverified");
        if(seen.size()<10)why.add("insufficient_observed_marks");
        double train=(double)(valid-hits)/(n-testing),test=(double)hits/testing;
        if(train<.60)why.add("insufficient_training_coverage");if(test<.50)why.add("insufficient_station_coverage");
        for(int i=0;i<4;i++)if(qh[i]<.35*qn[i]){why.add("missing_quarter");break;}
        double gap=maxGap*s.length/(n-1);
        if(gap>Math.max(10,.18*s.length))why.add("gap_too_long");if(turn>25)why.add("excessive_turn");
        if(rival!=null)why.add("competing_curve");
        return row("accepted",why.isEmpty(),"reasons",why,"points",points,"controls",best.controls(s),
                "coverage",(double)valid/n,"trainingCoverage",train,"stationCoverage",test,"maxGap",gap,"distinctMarks",seen.size(),
                "competitor",rival==null?null:rival.controls(s));
    }

    private static double cross(List<Double> a,List<Double> b,List<Double> c){
        return (b.get(0)-a.get(0))*(c.get(1)-a.get(1))-(b.get(1)-a.get(1))*(c.get(0)-a.get(0));
    }
    private static boolean intersects(List<Double> a,List<Double> b,List<Double> c,List<Double> d) {
        for(int k=0;k<2;k++)
            if(Math.max(a.get(k),b.get(k))<Math.min(c.get(k),d.get(k))-1e-9 ||
                    Math.max(c.get(k),d.get(k))<Math.min(a.get(k),b.get(k))-1e-9)return false;
        return cross(a,b,c)*cross(a,b,d)<=1e-10 && cross(c,d,a)*cross(c,d,b)<=1e-10;
    }
    private static boolean maskComplete(PixelField field,List<List<Double>> polygon){
        // Test original pixel centres on every scan line of the fitted interior.
        double lo=Double.POSITIVE_INFINITY,hi=Double.NEGATIVE_INFINITY;
        for(List<Double> p:polygon){lo=Math.min(lo,p.get(1));hi=Math.max(hi,p.get(1));}
        if(lo<0 || hi>=field.height)return false;
        for(int y=(int)Math.ceil(lo);y<hi;y++){
            List<Double> intersections=new ArrayList<>();
            List<Double> a=polygon.get(polygon.size()-1);
            for(List<Double> b:polygon){
                double ya=a.get(1),yb=b.get(1);
                if((ya>y)!=(yb>y))intersections.add(a.get(0)+(b.get(0)-a.get(0))*(y-ya)/(yb-ya));
                a=b;
            }
            Collections.sort(intersections);
            for(int k=0;k+1<intersections.size();k+=2)
                for(int x=(int)Math.ceil(intersections.get(k));x<intersections.get(k+1);x++)if(!field.valid(x,y))return false;
        }
        return true;
    }
    static Map<String,Object> side(PixelField field,double[] a,double[] b) {
        for(double[] p:new double[][]{a,b})if(p==null || p.length!=2 || !Double.isFinite(p[0]) || !Double.isFinite(p[1]) ||
                p[0]<0 || p[1]<0 || p[0]>field.width-1 || p[1]>field.height-1)throw new IllegalArgumentException("Two in-image endpoints required.");
        double length=Math.hypot(b[0]-a[0],b[1]-a[1]);
        if(length<10 || length>768)throw new IllegalArgumentException("Measure a 10 to 768 pixel seam.");
        Source src=new Source(field,new double[][]{a,b},length);
        Map<String,Object> result=fitSide(src,new Side(src,a,b),new ArrayList<>());
        result.put("source","supplied-endpoints");return result;
    }
    static Map<String,Object> fit(PixelField field,double[][] vertices) {
        if(vertices==null || vertices.length!=4)throw new IllegalArgumentException("Supply four ordered source-pixel corners.");
        List<List<Double>> nodes=new ArrayList<>();
        for(double[] p:vertices){
            if(p==null || p.length!=2 || !Double.isFinite(p[0]) || !Double.isFinite(p[1]) || p[0]<0 || p[0]>field.width-1 || p[1]<0 || p[1]>field.height-1)
                throw new IllegalArgumentException("A guided corner is outside the source.");
            if(nodes.contains(xy(p[0],p[1])))throw new IllegalArgumentException("Supply four distinct ordered corners.");
            nodes.add(xy(p[0],p[1]));
        }
        double max=0;
        for(int k=0;k<4;k++){
            double[] a=vertices[k],b=vertices[(k+1)%4];double len=Math.hypot(b[0]-a[0],b[1]-a[1]);
            if(len<10 || len>512)throw new IllegalArgumentException("Measure guided sides between 10 and 512 source pixels.");
            max=Math.max(max,len);
        }
        Source src=new Source(field,vertices,max);
        List<Map<String,Object>> sides=new ArrayList<>();
        List<List<Double>> polygon=new ArrayList<>();List<String> reasons=new ArrayList<>();
        int supported=0;
        for(int k=0;k<4;k++){
            Map<String,Object> side=fitSide(src,new Side(src,vertices[k],vertices[(k+1)%4]),polygon);
            sides.add(side);if(Boolean.TRUE.equals(side.get("accepted")))supported++;else reasons.add("unsupported_side_"+k);
        }
        double area=0;
        for(int i=0;i<polygon.size();i++){
            List<Double> a=polygon.get(i),b=polygon.get((i+1)%polygon.size());
            area+=a.get(0)*b.get(1)-a.get(1)*b.get(0);
        }
        area=Math.abs(area)/2;
        if(area<Math.max(16,.01*max*max))reasons.add("insufficient_area");
        outer:for(int i=0;i<polygon.size();i++){
            if((i&31)==0)check();
            int j=(i+1)%polygon.size();
            for(int k=i+2;k<polygon.size();k++){
                int l=(k+1)%polygon.size();if(l==i)continue;
                if(intersects(polygon.get(i),polygon.get(j),polygon.get(k),polygon.get(l))){reasons.add("intersecting_sides");break outer;}
            }
        }
        if(!maskComplete(field,polygon))reasons.add("excluded_or_outside_interior");
        return row("source","supplied-corners","nodes",nodes,"accepted",reasons.isEmpty(),"sideCount",supported,"reasons",reasons,
                "sides",sides,"polygon",polygon,"area",area,"thresholdRgb8",field.threshold,
                "stationEvidence","Within-image check; both blocks share the source photograph.");
    }
}
