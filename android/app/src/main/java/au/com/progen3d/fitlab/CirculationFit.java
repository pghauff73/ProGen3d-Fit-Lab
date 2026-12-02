package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Local shape negotiation in original pixel-centre coordinates. A route identity supplies no RGB evidence. */
public final class CirculationFit {
    private CirculationFit() {}
    public static final class Seed {
        public final boolean boundary;
        public final double[] xs,ys;
        final int side;
        public Seed(boolean boundary,double[] xs,double[] ys) { this(boundary,xs,ys,1); }
        Seed(boolean boundary,double[] xs,double[] ys,int side) {
            if(xs==null||ys==null||xs.length!=ys.length||xs.length<2) throw new IllegalArgumentException("Path needs at least two positions");
            this.boundary=boundary; this.xs=xs.clone(); this.ys=ys.clone(); this.side=side;
            for(int i=0;i<xs.length;i++) if(!Double.isFinite(xs[i])||!Double.isFinite(ys[i]))
                throw new IllegalArgumentException("Finite source coordinates required");
        }
    }
    public static final class Track {
        public final double[] xs,ys;
        public final boolean boundary,initiallyClosed,closed,supported,circular;
        public final double energyBefore,energyAfter,overlapBefore,overlapAfter,rmsDisplacement,
                roundness,roundnessBefore,turnRms,turnRmsBefore;
        public final String reason;
        Track(State s,double after,double overlap) {
            boundary=s.seed.boundary; initiallyClosed=s.initiallyClosed; closed=s.closed&&s.ok; supported=s.ok;
            Geometry g=new Geometry(s.p,s.closed), first=new Geometry(s.initial,s.closed);
            int length=s.p.length+(closed?1:0); xs=new double[length];ys=new double[length];
            double delta=0.;
            for(int i=0;i<length;i++) {
                int j=i%s.p.length; xs[i]=s.p[j][0]; ys[i]=s.p[j][1];
                if(i<s.p.length) delta+=square(distance(s.p[j],s.initial[j]));
            }
            rmsDisplacement=Math.sqrt(delta/s.p.length); energyBefore=s.initialEnergy; energyAfter=after;
            overlapBefore=s.initialOverlap; overlapAfter=overlap; turnRms=g.rms*180/Math.PI; turnRmsBefore=first.rms*180/Math.PI;
            roundness=g.roundness; roundnessBefore=first.roundness;
            circular=closed && s.p.length>=8 && roundness>=.965 && g.turnCV<=.48 && g.maxTurn<=Math.PI/4;
            reason=!supported?s.reason:!closed?"open: endpoints retained":circular?"supported closure with distributed turning":"supported closure, nonuniform turning";
        }
    }
    public static final class Result {
        public final List<Track> tracks;
        public final int iterations;
        public final boolean converged;
        Result(List<Track> tracks,int iterations,boolean converged) {
            this.tracks=Collections.unmodifiableList(tracks);this.iterations=iterations;this.converged=converged;
        }
    }

    private static double square(double v){return v*v;}
    private static double distance(double[] a,double[] b){return Math.hypot(a[0]-b[0],a[1]-b[1]);}
    private static double cross(double ax,double ay,double bx,double by){return ax*by-ay*bx;}
    private static double dot(double ax,double ay,double bx,double by){return ax*bx+ay*by;}
    private static double[] mix(double[] a,double[] b,double t){return new double[]{a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])};}
    private static int wrap(int i,int n){return (i+n)%n;}
    private static double[][] copy(double[][] p){double[][] v=new double[p.length][];for(int i=0;i<p.length;i++)v[i]=p[i].clone();return v;}
    private static double signedArea(double[][] p){
        double a=0;for(int i=0;i<p.length;i++){double[] u=p[i],v=p[(i+1)%p.length];a+=cross(u[0],u[1],v[0],v[1]);}return .5*a;
    }
    private static final class Geometry {
        final double area,length,roundness,rms,turnCV,maxTurn,cost;
        Geometry(double[][] p,boolean closed){
            int n=p.length,edges=closed?n:n-1;
            double len=0,sq=0,max=0,turnSum=0,change=0,uneven=0,prev=0,first=0;
            for(int i=0;i<edges;i++)len+=distance(p[i],p[(i+1)%n]);
            double mean=len/Math.max(1,edges);
            for(int i=0;i<edges;i++)uneven+=square(distance(p[i],p[(i+1)%n])/Math.max(1e-8,mean)-1);
            int turns=closed?n:Math.max(0,n-2);
            for(int j=0;j<turns;j++) {
                int i=closed?j:1+j;
                double[] a=p[wrap(i-1,n)],b=p[i],c=p[(i+1)%n];
                double ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-b[0],vy=c[1]-b[1];
                double t=Math.atan2(cross(ux,uy,vx,vy),dot(ux,uy,vx,vy));
                if(j==0) first=t; else change+=square(t-prev);
                prev=t; max=Math.max(max,Math.abs(t)); sq+=t*t; turnSum+=t;
            }
            if(closed)change+=square(first-prev);
            area=closed?signedArea(p):0;length=len;roundness=closed?4*Math.PI*Math.abs(area)/Math.max(1e-8,len*len):0;
            int k=Math.max(1,turns);
            rms=Math.sqrt(sq/k);maxTurn=max;
            turnCV=Math.sqrt(Math.max(0,sq/k-square(turnSum/k)))/Math.max(1e-7,Math.abs(turnSum/k));
            cost=(sq+.45*change)/k + .17*uneven/Math.max(1,edges) + (closed?.9*(1-roundness):0);
        }
    }

    /** A cardinal transition checks the whole footprint. Cache common source comparisons during fitting. */
    private static final class Support {
        final PixelField f;final int side;
        final Map<Long,Boolean> cache=new HashMap<>();
        Support(PixelField f,int side){this.f=f;this.side=side;}
        boolean link(int x,int y,int xx,int yy){
            if(side==1)return f.linked(x,y,xx,yy);
            long key=((long)(Math.min(y,yy)*f.width+Math.min(x,xx))<<1)+(x==xx?1:0);
            Boolean known=cache.get(key);if(known!=null)return known;
            int low=-(side/2),high=low+side;
            boolean pass=true;
            for(int j=low;j<high&&pass;j++)for(int i=low;i<high;i++){
                if(!f.linked(x+i,y+j,xx+i,yy+j)){pass=false;break;}
            }
            cache.put(key,pass);return pass;
        }
        boolean connected(double[] a,double[] b){
            int x=(int)Math.floor(a[0]+.5),y=(int)Math.floor(a[1]+.5),tx=(int)Math.floor(b[0]+.5),ty=(int)Math.floor(b[1]+.5);
            if(!f.valid(x,y)||!f.valid(tx,ty))return false;
            double dx=b[0]-a[0],dy=b[1]-a[1];int sx=Integer.compare(tx,x),sy=Integer.compare(ty,y);
            double mx=sx==0?Double.POSITIVE_INFINITY:(x+sx*.5-a[0])/dx;
            double my=sy==0?Double.POSITIVE_INFINITY:(y+sy*.5-a[1])/dy;
            while(x!=tx||y!=ty){
                if(x==tx)mx=Double.POSITIVE_INFINITY;if(y==ty)my=Double.POSITIVE_INFINITY;
                if(Math.abs(mx-my)<1e-10){
                    // A diagonal pixel corner needs both cardinal routes around the corner.
                    if(!link(x,y,x+sx,y)||!link(x+sx,y,x+sx,y+sy)||!link(x,y,x,y+sy)||!link(x,y+sy,x+sx,y+sy))return false;
                    x+=sx;y+=sy;mx+=1/Math.abs(dx);my+=1/Math.abs(dy);
                }else if(mx<my){if(!link(x,y,x+sx,y))return false;x+=sx;mx+=1/Math.abs(dx);}
                else{if(!link(x,y,x,y+sy))return false;y+=sy;my+=1/Math.abs(dy);}
            }
            return true;
        }
        boolean failed(int x,int y,int xx,int yy){return f.distance2(x,y,xx,yy)>=0&&!f.linked(x,y,xx,yy);}
        // Failed adjacencies are unit dual-grid edges, not the centres of failed foreground pixels.
        boolean nearMeasuredEdge(double px,double py){
            int ix=(int)Math.floor(px),iy=(int)Math.floor(py);
            for(int y=iy-1;y<=iy+1;y++)for(int x=ix-1;x<=ix+1;x++){
                if(Math.hypot(px-(x+.5),Math.max(0,Math.abs(py-y)-.5))<=.36 && failed(x,y,x+1,y))return true;
                if(Math.hypot(py-(y+.5),Math.max(0,Math.abs(px-x)-.5))<=.36 && failed(x,y,x,y+1))return true;
            }
            return false;
        }
        boolean measured(double[] a,double[] b){
            int n=Math.max(1,(int)Math.ceil(distance(a,b)*4));
            for(int j=0;j<=n;j++){
                double t=(double)j/n;if(!nearMeasuredEdge(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t))return false;
            }
            return true;
        }
    }
    private static final class State {
        final Seed seed;final Support support;
        double[][] p,initial;
        boolean initiallyClosed,closed,ok;
        String reason="unsupported source segment";
        double area,initialEnergy,initialOverlap;
        State(PixelField f,Seed seed){
            this.seed=seed;support=new Support(f,seed.side);
            ArrayList<double[]> raw=new ArrayList<>();
            for(int i=0;i<seed.xs.length;i++){
                double[] q={seed.xs[i],seed.ys[i]};
                if(raw.isEmpty()||distance(raw.get(raw.size()-1),q)>1e-7)raw.add(q);
            }
            if(raw.size()<2){raw.add(raw.get(0).clone());}
            initiallyClosed=raw.size()>=4&&distance(raw.get(0),raw.get(raw.size()-1))<1e-6;
            closed=initiallyClosed;
            if(closed)raw.remove(raw.size()-1);
            else if(raw.size()>=5) {
                double[] end=raw.get(raw.size()-1),first=raw.get(0);
                double gap=distance(end,first);
                if(gap<=2 && gap>1e-6 && forward(raw.get(raw.size()-2),end,first) && forward(end,first,raw.get(1))
                    && segment(end,first)) closed=true;
            }
            double[][] source=raw.toArray(new double[0][]);
            double len=new Geometry(source,closed).length;
            p=source;
            if(source.length<=1024 && len>=1 && valid(source)) {
                int count=Math.min(48,Math.max(closed?16:2,(int)Math.ceil(len/3)+(closed?0:1)));
                double[][] sampled=resample(source,closed,count);
                if(valid(sampled))p=sampled;
                else if(source.length>128){reason="supported route exceeds negotiation control budget";initial=copy(source);return;}
                area=signedArea(p);
                ok=(!closed||Math.abs(area)>=2)&&simple(p,closed);
                if(!ok)reason="degenerate or self-contacting source route";
            }else if(source.length>1024)reason="route exceeds source evidence budget";
            initial=copy(p);
        }
        boolean segment(double[] a,double[] b){return seed.boundary?support.measured(a,b):support.connected(a,b);}
        boolean valid(double[][] v) {
            for(int i=0;i<v.length-(closed?0:1);i++)
                if(distance(v[i],v[(i+1)%v.length])<1e-6||!segment(v[i],v[(i+1)%v.length]))return false;
            return true;
        }
    }
    private static boolean forward(double[] a,double[] b,double[] c) {
        return dot(b[0]-a[0],b[1]-a[1],c[0]-b[0],c[1]-b[1])>=.9063*distance(a,b)*distance(b,c);
    }
    private static double[][] resample(double[][] p,boolean closed,int count) {
        int edges=p.length-(closed?0:1);
        double[] s=new double[edges+1];
        for(int i=0;i<edges;i++)s[i+1]=s[i]+distance(p[i],p[(i+1)%p.length]);
        double[][] v=new double[count][];int edge=0;
        for(int i=0;i<count;i++) {
            double at=s[edges]*i/(closed?count:count-1);
            while(edge+1<edges&&s[edge+1]<at)edge++;
            v[i]=mix(p[edge],p[(edge+1)%p.length],(at-s[edge])/(s[edge+1]-s[edge]));
        }return v;
    }
    private static double orient(double[] a,double[] b,double[] c){
        return cross(b[0]-a[0],b[1]-a[1],c[0]-a[0],c[1]-a[1]);
    }
    private static boolean hit(double[] a,double[] b,double[] c,double[] d){
        if(Math.max(a[0],b[0])+1e-7<Math.min(c[0],d[0])||Math.max(c[0],d[0])+1e-7<Math.min(a[0],b[0])
          ||Math.max(a[1],b[1])+1e-7<Math.min(c[1],d[1])||Math.max(c[1],d[1])+1e-7<Math.min(a[1],b[1]))return false;
        double ac=orient(a,b,c),ad=orient(a,b,d),ca=orient(c,d,a),cb=orient(c,d,b);
        return ac*ad<=1e-12 && ca*cb<=1e-12;
    }
    private static boolean simple(double[][] p,boolean closed) {
        int edges=p.length-(closed?0:1);
        for(int i=0;i<edges;i++)for(int j=i+2;j<edges;j++){
            if(closed&&i==0&&j==edges-1)continue;
            if(hit(p[i],p[(i+1)%p.length],p[j],p[(j+1)%p.length]))return false;
        }return true;
    }
    /** Build an eight-ray outline inside the source-connected neighbourhood bounded by the selected square ROI. */
    public static List<Seed> connectedSeeds(PixelField f,int cx,int cy,int side,int radius){
        if(side<1||radius<2||!f.valid(cx,cy))return Collections.emptyList();
        Support support=new Support(f,side);
        if(radius>256||side>64)throw new IllegalArgumentException("Selected pixel neighbourhood too large");
        int left=Math.max(0,cx-radius),right=Math.min(f.width-1,cx+radius);
        int top=Math.max(0,cy-radius),bottom=Math.min(f.height-1,cy+radius);
        List<Seed> direct=outline(cx,cy,left,top,right,bottom,side,support);
        if(!direct.isEmpty())return direct;
        // An off-centre click can have no room on one side. Find the reachable component
        // inside this same ROI; use its closest member to the barycentre as a second start.
        int w=right-left+1,h=bottom-top+1,total=w*h;
        boolean[] seen=new boolean[total];int[] queue=new int[total];
        int start=(cy-top)*w+(cx-left),tail=1;queue[0]=start;seen[start]=true;
        long sumX=0,sumY=0;
        int[] dx={1,0,-1,0},dy={0,1,0,-1};
        for(int i=0;i<tail;i++){
            if((i&255)==0)PixelField.checkCancelled();
            int x=queue[i]%w+left,y=queue[i]/w+top;sumX+=x;sumY+=y;
            for(int d=0;d<4;d++){
                int xx=x+dx[d],yy=y+dy[d];
                if(xx<left||xx>right||yy<top||yy>bottom)continue;
                int id=(yy-top)*w+xx-left;
                if(!seen[id]&&support.link(x,y,xx,yy)){seen[id]=true;queue[tail++]=id;}
            }
        }
        double mx=(double)sumX/tail,my=(double)sumY/tail,best=Double.POSITIVE_INFINITY;
        int bx=cx,by=cy;
        for(int i=0;i<tail;i++){
            int x=queue[i]%w+left,y=queue[i]/w+top;double ds=square(x-mx)+square(y-my);
            if(ds<best){best=ds;bx=x;by=y;}
        }
        return outline(bx,by,left,top,right,bottom,side,support);
    }
    private static List<Seed> outline(int cx,int cy,int left,int top,int right,int bottom,int side,Support support){
        int[][] directions={{1,0},{1,1},{0,1},{-1,1},{-1,0},{-1,-1},{0,-1},{1,-1}};
        double[][] p=new double[8][2];
        for(int i=0;i<8;i++) {
            int dx=directions[i][0],dy=directions[i][1],k=0;
            for(;;k++){
                double[] from={cx+dx*k,cy+dy*k},to={from[0]+dx,from[1]+dy};
                if(to[0]<left||to[0]>right||to[1]<top||to[1]>bottom||!support.connected(from,to))break;
            }
            double reach=.65*k;
            if(reach<1.5)return Collections.emptyList();
            p[i]=new double[]{cx+reach*dx,cy+reach*dy};
        }
        double[] xs=new double[9],ys=new double[9];
        for(int i=0;i<=8;i++){
            double[] a=p[i%8],b=p[(i+1)%8];
            if(!support.connected(a,b))return Collections.emptyList();
            xs[i]=a[0];ys[i]=a[1];
        }
        return Collections.singletonList(new Seed(false,xs,ys,side));
    }
    // Longitudinal encounters use projected overlap and transverse clearance. Remove genuine
    // crossings of straight trajectories even when the acute angle is very small.
    private static boolean straight(double[][] v){
        double[] a=v[0],b=v[v.length-1];double d=distance(a,b);
        if(d<1e-6)return false;
        for(double[] p:v)if(Math.abs(orient(a,b,p))>.035*d)return false;
        return true;
    }
    private static double segmentDistance(double[] p,double[] a,double[] b) {
        double dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
        double t=den<1e-12?0:Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/den));
        return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
    }
    /** Identify the connected neighbourhood of a point contact on two polylines.
     * A rejoined, collinear stretch keeps its separate longitudinal claim. */
    private static boolean[] crossingCells(double[][] v,boolean vc,double[][] w,boolean wc,double space){
        int n=v.length-(vc?0:1),m=w.length-(wc?0:1);
        int[] queue=null;boolean[] seen=null;int tail=0;
        for(int i=0;i<n;i++)for(int j=0;j<m;j++){
            double[] a=v[i],b=v[(i+1)%v.length],c=w[j],d=w[(j+1)%w.length];
            if(!vc&&!wc && ((i==0&&j==0&&distance(a,c)<1e-7)
                  ||(i==0&&j==m-1&&distance(a,d)<1e-7)
                  ||(i==n-1&&j==0&&distance(b,c)<1e-7)
                  ||(i==n-1&&j==m-1&&distance(b,d)<1e-7)))continue;
            if(hit(a,b,c,d)&&Math.abs(cross(b[0]-a[0],b[1]-a[1],d[0]-c[0],d[1]-c[1]))>1e-6){
                if(queue==null){queue=new int[n*m];seen=new boolean[n*m];}
                int id=i*m+j;queue[tail++]=id;seen[id]=true;
            }
        }
        if(queue==null)return null;
        for(int k=0;k<tail;k++) {
            int iv=queue[k]/m,iw=queue[k]%m;
            for(int di=-1;di<=1;di++)for(int dj=-1;dj<=1;dj++){
                int i=iv+di,j=iw+dj;
                if(vc)i=wrap(i,n);if(wc)j=wrap(j,m);
                if(i<0||i>=n||j<0||j>=m||seen[i*m+j])continue;
                double[] a=v[i],b=v[(i+1)%v.length],c=w[j],d=w[(j+1)%w.length];
                double dx=b[0]-a[0],dy=b[1]-a[1],len=distance(a,b);
                if(len<1e-8)continue;
                double t1=dot(c[0]-a[0],c[1]-a[1],dx,dy)/len;
                double t2=dot(d[0]-a[0],d[1]-a[1],dx,dy)/len;
                // A collinear, projected run is separate evidence of shared length.
                if(Math.abs(orient(a,b,c))<.04*len && Math.abs(orient(a,b,d))<.04*len
                    && Math.min(len,Math.max(t1,t2))-Math.max(0,Math.min(t1,t2))>.15)continue;
                if(!hit(a,b,c,d) && Math.min(Math.min(segmentDistance(a,c,d),segmentDistance(b,c,d)),
                        Math.min(segmentDistance(c,a,b),segmentDistance(d,a,b)))>space)continue;
                seen[i*m+j]=true;queue[tail++]=i*m+j;
            }
        }
        return seen;
    }
    private static double shared(double[][] v,boolean closed,double[][] w,boolean otherClosed,double space){
        int nv=v.length-(closed?0:1),nw=w.length-(otherClosed?0:1);
        if(!closed&&!otherClosed&&straight(v)&&straight(w)&&hit(v[0],v[nv],w[0],w[nw])
             && Math.abs(orient(v[0],v[nv],w[0]))+Math.abs(orient(v[0],v[nv],w[nw]))>1e-6)return 0;
        boolean[] encountered=crossingCells(v,closed,w,otherClosed,space);
        double total=0,len=0;
        for(int i=0;i<nv;i++){
            double[] a=v[i],b=v[(i+1)%v.length];double ab=distance(a,b);len+=ab;
            if(ab<1e-8)continue;
            double ax=(b[0]-a[0])/ab,ay=(b[1]-a[1])/ab;
            double best=0;
            for(int j=0;j<nw;j++) {
                if(encountered!=null&&encountered[i*nw+j])continue;
                double[] c=w[j],d=w[(j+1)%w.length];double dx=d[0]-c[0],dy=d[1]-c[1];
                if(Math.max(a[0],b[0])+space<Math.min(c[0],d[0])||Math.max(c[0],d[0])+space<Math.min(a[0],b[0])
                 ||Math.max(a[1],b[1])+space<Math.min(c[1],d[1])||Math.max(c[1],d[1])+space<Math.min(a[1],b[1]))continue;
                double cd=Math.hypot(dx,dy);
                if(Math.abs(dot(ax,ay,dx,dy))<.98*cd)continue;
                double tc=dot(c[0]-a[0],c[1]-a[1],ax,ay),td=dot(d[0]-a[0],d[1]-a[1],ax,ay);
                double lo=Math.max(0,Math.min(tc,td)),hi=Math.min(ab,Math.max(tc,td));
                if(hi-lo<1e-6||Math.abs(td-tc)<1e-8)continue;
                double dc=cross(ax,ay,c[0]-a[0],c[1]-a[1]),dd=cross(ax,ay,d[0]-a[0],d[1]-a[1]);
                if(dc*dd< -1e-8 && hit(a,b,c,d))continue;
                double across=Math.abs(dc+(dd-dc)*((lo+hi)*.5-tc)/(td-tc));
                best=Math.max(best,(hi-lo)*Math.max(0,1-across/space));
            }
            total+=best;
        }
        return total/Math.max(1e-8,len);
    }
    private static double overlap(State self,double[][] v,List<State> states,double spacing) {
        double val=0;
        for(State other:states)if(other!=self&&other.ok&&other.seed.boundary==self.seed.boundary)
            val+=.5*(shared(v,self.closed,other.p,other.closed,spacing)+shared(other.p,other.closed,v,self.closed,spacing));
        return Math.min(1,val);
    }
    private static double energy(State s,double[][] v,double ov){
        Geometry g=new Geometry(v,s.closed);
        return g.cost+(s.closed?.25*square(g.area/s.area-1):0)+1.65*ov;
    }
    private static double[][] relax(State s,double factor,double offset){
        double[][] p=s.p,v=copy(p);int n=v.length;
        for(int i=s.closed?0:1;i<n-(s.closed?0:1);i++){
            double[] a=p[wrap(i-1,n)],b=p[i],c=p[(i+1)%n];
            double tx=c[0]-a[0],ty=c[1]-a[1],span=Math.hypot(tx,ty);
            if(span<1e-7)continue;
            double off=s.closed?offset:offset*Math.sin(Math.PI*i/(n-1));
            v[i][0]=b[0]+factor*((a[0]+c[0])*.5-b[0])-off*ty/span;
            v[i][1]=b[1]+factor*((a[1]+c[1])*.5-b[1])+off*tx/span;
        }
        if(s.closed && factor!=0 && offset==0) {
            double area=signedArea(v),old=signedArea(p);
            if(area*old>0) {
                double scale=Math.sqrt(old/area),cx=0,cy=0;
                for(double[] b:v){cx+=b[0]/n;cy+=b[1]/n;}
                for(double[] b:v){b[0]=cx+(b[0]-cx)*scale;b[1]=cy+(b[1]-cy)*scale;}
            }
        }
        return v;
    }
    private static boolean admissible(State s,double[][] v){
        if(s.closed) {
            double ratio=signedArea(v)/s.area;
            if(!(ratio>=.82&&ratio<=1.18))return false;
        }
        if(!simple(v,s.closed))return false;
        if(s.seed.boundary)for(int i=0;i<v.length;i++)if(distance(v[i],s.initial[i])>1.2)return false;
        return s.valid(v);
    }
    public static Result negotiate(PixelField field,List<Seed> seeds,int rounds,double spacing){
        if(field==null||seeds==null||rounds<1||rounds>512||spacing<=0||!Double.isFinite(spacing))
            throw new IllegalArgumentException("Expected an original image, 1–512 sweeps, and positive source spacing");
        List<State> all=new ArrayList<>();
        for(Seed seed:seeds){PixelField.checkCancelled();all.add(new State(field,seed));}
        for(State s:all)if(s.ok) {
            s.initialOverlap=overlap(s,s.p,all,spacing);s.initialEnergy=energy(s,s.p,s.initialOverlap);
        }
        int iterations=0;boolean stable=false;
        while(iterations<rounds&&!stable) {
            PixelField.checkCancelled();stable=true;iterations++;
            for(State s:all)if(s.ok) {
                double startOv=overlap(s,s.p,all,spacing);
                double best=energy(s,s.p,startOv);double[][] picked=null;
                double[] factors={.83,.40,.13,0,0,0,0};
                double[] offsets={0,0,0,.65,-.65,.20,-.20};
                for(int j=0;j<factors.length;j++){
                    if(j>=3 && startOv<1e-7)break;
                    double[][] v=relax(s,factors[j],offsets[j]);
                    if(!admissible(s,v))continue;
                    double e=energy(s,v,overlap(s,v,all,spacing));
                    if(e<best-1e-6){best=e;picked=v;}
                }
                // A pinned corner or an obstructed arm should not lock unrelated stretches.
                if(picked==null && s.p.length<=64) {
                    double[][] free=relax(s,.65,0);
                    for(int i=s.closed?0:1;i<s.p.length-(s.closed?0:1);i++){
                        if(distance(s.p[i],free[i])<.003)continue;
                        double[][] v=s.p.clone();v[i]=free[i];
                        if(!admissible(s,v))continue;
                        double e=energy(s,v,overlap(s,v,all,spacing));
                        if(e<best-1e-6){best=e;picked=v;}
                    }
                }
                if(picked!=null){s.p=picked;stable=false;}
            }
        }
        ArrayList<Track> output=new ArrayList<>();
        for(State s:all) {
            double ov=s.ok?overlap(s,s.p,all,spacing):0;
            output.add(new Track(s,s.ok?energy(s,s.p,ov):0,ov));
        }
        return new Result(output,iterations,stable);
    }
}
