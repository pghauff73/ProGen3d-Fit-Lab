package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;

/** Measured interfaces on the dual pixel lattice. Graph coordinates are original image edges. */
public final class BoundaryNetwork {
    private static final int[] DX = {1, 0, -1, 0, 1, -1, -1, 1};
    private static final int[] DY = {0, 1, 0, -1, 1, 1, -1, -1};
    private static final int[] BACK = {2, 3, 0, 1, 6, 7, 4, 5};
    private static final double TURN = Math.toRadians(25), NOISE = Math.toRadians(3);
    private static final int MAX_EDGES = 1800;
    private final PixelField field;
    private final int left, top, width, height, stride;
    private final double overlapLimit;
    private final byte[] links, inferred, visited;
    private final int[] nodeAt;
    private final List<Node> nodes = new ArrayList<>();
    private final List<Edge> edges = new ArrayList<>();
    private int measured, bridges;
    private boolean truncated;

    private BoundaryNetwork(PixelField field, int x, int y, int w, int h, double overlap) {
        if (x < 0 || y < 0 || w < 2 || h < 2 || w > 512 || h > 512
                || (long)x+w > field.width || (long)y+h > field.height
                || !Double.isFinite(overlap) || overlap < 0 || overlap > 1)
            throw new IllegalArgumentException("Choose an original-image region between 2 and 512 pixels per side and overlap in [0,1].");
        this.field=field; left=x; top=y; width=w; height=h; stride=w+1; overlapLimit=overlap;
        int n=stride*(h+1);
        links=new byte[n]; inferred=new byte[n]; visited=new byte[n]; nodeAt=new int[n];
        Arrays.fill(nodeAt,-1);
    }

    /** Boundary extraction is limited to the explicit ROI and returns an inspectable partial flag. */
    public static Map<String,Object> analyze(PixelField field, int left, int top, int width, int height, double maxOverlapFraction) {
        return new BoundaryNetwork(field,left,top,width,height,maxOverlapFraction).run();
    }

    /** Fit four measured cubic sides from externally supplied cyclic corner annotations. */
    public static Map<String,Object> guided(PixelField field, double[][] cornerCentres) {
        return GuidedBoundaryFit.fit(field,cornerCentres);
    }

    private static Map<String,Object> row(Object... pairs) {
        Map<String,Object> result=new LinkedHashMap<>();
        for(int i=0;i<pairs.length;i+=2) result.put((String)pairs[i],pairs[i+1]);
        return result;
    }
    private static void checkCancel() {
        if(Thread.currentThread().isInterrupted()) throw new CancellationException();
    }
    private static int count(byte mask){ return Integer.bitCount(mask&255); }
    private static int first(int mask){ return Integer.numberOfTrailingZeros(mask); }
    private int neighbor(int v,int d){ return v+DY[d]*stride+DX[d]; }
    private int x(int v){ return left+v%stride; }
    private int y(int v){ return top+v/stride; }
    private static List<Double> xy(double x,double y){ return Arrays.asList(x,y); }
    private List<Double> point(int v){ return xy(x(v),y(v)); }
    private double distance(int a,int b){ return Math.hypot(x(a)-x(b),y(a)-y(b)); }
    private double heading(int a,int b){ return Math.atan2(y(b)-y(a),x(b)-x(a)); }
    private static double wrap(double a){ return Math.atan2(Math.sin(a),Math.cos(a)); }

    private void add(int v,int d,boolean bridge){
        int next=neighbor(v,d);
        links[v]|=1<<d; links[next]|=1<<BACK[d];
        if(bridge){ inferred[v]|=1<<d; inferred[next]|=1<<BACK[d]; bridges++; }
        else measured++;
    }
    private boolean failed(int x1,int y1,int x2,int y2) {
        return field.valid(x1,y1) && field.valid(x2,y2) && !field.linked(x1,y1,x2,y2);
    }
    private void measure(){
        for(int j=0;j<height;j++){
            checkCancel();
            for(int i=0;i<width;i++) {
                int v=j*stride+i, x=left+i,y=top+j;
                if(i+1<width && failed(x,y,x+1,y)) add(v+1,1,false);
                if(j+1<height && failed(x,y,x,y+1)) add(v+stride,0,false);
            }
        }
    }
    private static final class Tip {
        final int v;
        final double out, bend;
        Tip(int v,double out,double bend){this.v=v;this.out=out;this.bend=bend;}
    }
    /** Measured end tangent and signed turn per pixel, looking out of the fragment. */
    private Tip estimateTip(int v) {
        int previous=-1, at=v;
        int[] history=new int[7]; history[0]=v;
        int n=1;
        while(n<history.length) {
            int mask=links[at]&255;
            if(previous>=0)mask &= ~(1<<previous);
            if(Integer.bitCount(mask)!=1)break;
            int d=first(mask); at=neighbor(at,d); previous=BACK[d]; history[n++]=at;
            if(count(links[at])!=2)break;
        }
        if(n<4)return null;
        int m=(n-1)/2;
        double a=heading(history[n-1],history[m]), b=heading(history[m],v);
        double turn=wrap(b-a);
        if(Math.abs(turn)>TURN*2)return null;
        double bend=turn/Math.max(1,(distance(history[n-1],history[m])+distance(history[m],v))*.5);
        return new Tip(v,wrap(b+bend*distance(history[m],v)*.5),bend);
    }

    private double gapCost(Tip a,Tip b) {
        double chord=distance(a.v,b.v), bearing=heading(a.v,b.v);
        double landingError=Math.abs(wrap(bearing-a.out-a.bend*chord/2));
        double tangentError=Math.abs(wrap(b.out+Math.PI-a.out-a.bend*chord));
        double bendMismatch=Math.abs(a.bend+b.bend);
        if(landingError>TURN || tangentError>TURN || bendMismatch>.25)return Double.POSITIVE_INFINITY;
        return landingError+tangentError+bendMismatch;
    }
    private boolean validGap(int a,int b){
        // Every neighbouring source pixel must be available; never bridge excluded evidence.
        int minX=Math.min(x(a),x(b)),minY=Math.min(y(a),y(b));
        int maxX=Math.max(x(a),x(b)),maxY=Math.max(y(a),y(b));
        for(int j=minY-1;j<=maxY;j++)for(int i=minX-1;i<=maxX;i++)
            if(i<left || j<top || i>=left+width || j>=top+height || !field.valid(i,j))return false;
        return true;
    }
    private void bridge(){
        Map<Integer,Tip> tips=new LinkedHashMap<>();
        for(int v=0;v<links.length;v++)if(count(links[v])==1){
            Tip t=estimateTip(v);if(t!=null)tips.put(v,t);
        }
        Map<Integer,Integer> choices=new HashMap<>();
        for(Tip a:tips.values()){
            int i=a.v%stride, j=a.v/stride;
            double best=Double.POSITIVE_INFINITY,second=best; int id=-1;
            for(int d=0;d<8;d++){
                if(i+DX[d]<0 || i+DX[d]>width || j+DY[d]<0 || j+DY[d]>height || ((links[a.v]>>>d)&1)!=0)continue;
                Tip b=tips.get(neighbor(a.v,d)); if(b==null || !validGap(a.v,b.v))continue;
                double cost=gapCost(a,b);
                if(cost<best){second=best;best=cost;id=b.v;} else if(cost<second)second=cost;
            }
            if(id>=0 && second-best>NOISE)choices.put(a.v,id);
        }
        for(Map.Entry<Integer,Integer> pair:choices.entrySet()){
            int a=pair.getKey(), b=pair.getValue();
            if(a>=b || !Integer.valueOf(a).equals(choices.get(b)))continue;
            if(x(a)!=x(b) && y(a)!=y(b)){
                int c=a+(x(b)-x(a)),other=b+(x(a)-x(b));
                if(Integer.valueOf(other).equals(choices.get(c)) && Integer.valueOf(c).equals(choices.get(other)))continue;
            }
            for(int d=0;d<8;d++)if(neighbor(a,d)==b){add(a,d,true);break;}
        }
    }

    private final class Node {
        final int id,v;
        final List<Edge> arms=new ArrayList<>(4);
        final Map<Integer,Integer> straight=new HashMap<>();
        String kind;
        Node(int v){this.v=v;id=nodes.size();}
    }
    private Node node(int v){
        if(nodeAt[v]<0){Node n=new Node(v);nodeAt[v]=n.id;nodes.add(n);}
        return nodes.get(nodeAt[v]);
    }
    private final class Edge {
        final int id;
        final Node a,b;
        final int[] path;
        final double len;
        final int gaps;
        Edge(int[] p) {
            id=edges.size();path=p; a=node(p[0]);b=node(p[p.length-1]);
            a.arms.add(this);b.arms.add(this);
            double l=0;int g=0;
            for(int i=1;i<p.length;i++){
                l+=distance(p[i-1],p[i]);
                if(inferred[p[i-1]]!=0)for(int d=0;d<8;d++)
                    if((inferred[p[i-1]]&(1<<d))!=0 && neighbor(p[i-1],d)==p[i]){g++;break;}
            }
            len=l;gaps=g;
        }
        Node other(Node n){ return a==n ? b : a; }
        int at(Node n,int i){ return path[n==a ? i : path.length-1-i]; }
        double out(Node n){ return heading(n.v,at(n,Math.min(5,path.length-1))); }
        double bend(Node n){
            if(path.length<7)return 0;
            int m=at(n,3),last=at(n,6);
            return wrap(heading(m,last)-heading(n.v,m))/Math.max(1,(distance(n.v,m)+distance(m,last))*.5);
        }
    }

    private void carve(List<Integer> path,boolean closed) {
        if(path.size()<4)return;
        int n=path.size()-(closed?1:0);
        List<Integer> bends=new ArrayList<>();
        double[] strength=new double[n];
        for(int i=0;i<n;i++){
            if(!closed && (i<3 || n-1-i<3))continue;
            int radius=Math.min(6,closed ? (n-1)/3 : Math.min(i,n-1-i));
            if(radius<3)continue;
            int v=path.get(i);
            int a=path.get((i-radius+n)%n),b=path.get((i+radius)%n);
            double wide=Math.abs(wrap(heading(v,b)-heading(a,v)));
            a=path.get((i-2+n)%n);b=path.get((i+2)%n);
            double near=Math.abs(wrap(heading(v,b)-heading(a,v)));
            if(wide>=Math.toRadians(53) && near>=Math.toRadians(53)){
                strength[i]=wide+near;bends.add(i);
            }
        }
        bends.sort((i,j)->Double.compare(strength[j],strength[i]));
        List<Integer> split=new ArrayList<>();boolean[] suppressed=new boolean[n];
        for(int i:bends)if(!suppressed[i]){
            split.add(i);
            for(int k=-3;k<=3;k++){
                int pos=i+k;
                if(closed)pos=(pos+n)%n;
                if(pos>=0 && pos<n)suppressed[pos]=true;
            }
        }
        if(closed){
            if(split.size()<2){
                // A smooth closed contour needs a seam for storage, not four artificial corners.
                split.clear();split.add(0);split.add(n/2);
            }
        }else {split.add(0);split.add(n-1);}
        Collections.sort(split);
        int pieces=closed ? split.size() : split.size()-1;
        for(int k=0;k<pieces;k++){
            int start=split.get(k),stop=split.get((k+1)%split.size());
            int length=(stop-start+n)%n+1;
            if(length<4 || edges.size()>=MAX_EDGES){if(edges.size()>=MAX_EDGES)truncated=true;continue;}
            int[] part=new int[length];
            for(int j=0;j<length;j++)part[j]=path.get((start+j)%n);
            edges.add(new Edge(part));
        }
    }
    private void collect(int start,int d){
        List<Integer> path=new ArrayList<>();path.add(start);
        int v=start;
        do {
            visited[v]|=1<<d;
            v=neighbor(v,d);
            visited[v]|=1<<BACK[d];
            path.add(v);
            if(v==start || count(links[v])!=2)break;
            d=first((links[v]&255)&~(1<<BACK[d]));
        }while((visited[v]&(1<<d))==0);
        carve(path,v==start);
    }
    private void gather(boolean rings){
        for(int v=0;v<links.length && !truncated;v++) {
            if(v%stride==0)checkCancel();
            if(!rings && count(links[v])==2)continue;
            int mask;
            while((mask=(links[v]&255)&~visited[v])!=0 && !truncated)collect(v,first(mask));
        }
    }

    private double continuation(Node node,Edge in,Edge out){
        // Extrapolate the measured incoming turn forward through the shared node.
        double incoming=in.out(node)+Math.PI;
        double k=-in.bend(node);
        double prediction=incoming+k*(Math.min(5,in.len)+Math.min(5,out.len))/2;
        if(in.path.length>=7 && out.path.length>=7 && Math.abs(k-out.bend(node))>.25)
            return Double.POSITIVE_INFINITY;
        return Math.abs(wrap(out.out(node)-prediction));
    }
    private boolean thresholdStable(Node node,Edge arm){
        int n=Math.min(5,arm.path.length-1),pass=0;
        for(int i=0;i<n;i++){
            int a=arm.at(node,i),b=arm.at(node,i+1);
            int ax=Math.min(x(a),x(b)),ay=Math.min(y(a),y(b)),d=-1;
            if(x(a)==x(b))d=field.distance2(ax-1,ay,ax,ay);
            else if(y(a)==y(b))d=field.distance2(ax,ay-1,ax,ay);
            boolean retained=d>=0 && Math.sqrt(d)>=field.threshold+2;
            if(i==0 && !retained)return false;
            if(retained)pass++;
        }
        return n>=3 && pass*2>n;
    }
    private void classify(){
        for(Node node:nodes){
            for(Edge in:node.arms){
                Edge best=null;double score=Double.POSITIVE_INFINITY,second=score;
                for(Edge out:node.arms)if(in!=out){
                    double c=continuation(node,in,out);
                    if(c<score){second=score;score=c;best=out;}
                    else if(c<second)second=c;
                }
                if(best!=null && score<=TURN && second-score>NOISE)node.straight.put(in.id,best.id);
            }
            int paired=0;
            for(Edge in:node.arms){
                Integer to=node.straight.get(in.id);
                if(to!=null && Integer.valueOf(in.id).equals(node.straight.get(to)))paired++;
            }
            int n=node.arms.size();
            if(n==4 && paired==4){
                boolean stable=true;
                for(Edge edge:node.arms)stable &= thresholdStable(node,edge);
                node.kind=stable?"crossing":"crossing-candidate";
            }else if(n==4)node.kind="unresolved-crossing";
            else if(n==3)node.kind="T";
            else if(n==2)node.kind=paired==2?"smooth":"corner";
            else node.kind="end";
            node.arms.sort(Comparator.comparingDouble(e->e.out(node)));
        }
    }

    private static final class Curve {
        final List<Double> a,b,c,d;
        final double rms,max;
        final int worst;
        final boolean line;
        Curve(List<Double> a,List<Double> b,List<Double> c,List<Double> d,double rms,double max,int worst,boolean line){
            this.a=a;this.b=b;this.c=c;this.d=d;this.rms=rms;this.max=max;this.worst=worst;this.line=line;
        }
    }
    private Curve fitCurve(int[] points,int from,int to){
        double[] t=new double[to-from+1];
        for(int i=1;i<t.length;i++)t[i]=t[i-1]+distance(points[from+i],points[from+i-1]);
        double len=t[t.length-1];
        int s=points[from],e=points[to];double x0=x(s),y0=y(s),x3=x(e),y3=y(e);
        double aa=0,ab=0,bb=0,ax=0,ay=0,bx=0,by=0,lineMax=0;
        for(int i=0;i<t.length;i++){
            double u=t[i]/len,v=1-u,m=3*v*v*u,n=3*v*u*u;
            int p=points[from+i];
            double xx=x(p)-v*v*v*x0-u*u*u*x3,yy=y(p)-v*v*v*y0-u*u*u*y3;
            aa+=m*m;ab+=m*n;bb+=n*n;ax+=m*xx;ay+=m*yy;bx+=n*xx;by+=n*yy;
            lineMax=Math.max(lineMax,Math.hypot(x(p)-(v*x0+u*x3),y(p)-(v*y0+u*y3)));
        }
        double det=aa*bb-ab*ab;
        boolean line=lineMax<=.85 || Math.abs(det)<1e-9;
        double x1=line?(2*x0+x3)/3:(bb*ax-ab*bx)/det;
        double y1=line?(2*y0+y3)/3:(bb*ay-ab*by)/det;
        double x2=line?(x0+2*x3)/3:(aa*bx-ab*ax)/det;
        double y2=line?(y0+2*y3)/3:(aa*by-ab*ay)/det;
        double sum=0,worst=0; int split=from;
        for(int i=0;i<t.length;i++){
            double u=t[i]/len,v=1-u,m=3*v*v*u,n=3*v*u*u;
            double ex=x(points[from+i])-(v*v*v*x0+m*x1+n*x2+u*u*u*x3);
            double ey=y(points[from+i])-(v*v*v*y0+m*y1+n*y2+u*u*u*y3);
            double error=Math.hypot(ex,ey);sum+=error*error;
            if(error>worst){worst=error;split=from+i;}
        }
        return new Curve(xy(x0,y0),xy(x1,y1),xy(x2,y2),xy(x3,y3),Math.sqrt(sum/t.length),worst,split,line);
    }
    private void spans(int[] p,int from,int to,List<Curve> result){
        Curve c=fitCurve(p,from,to);
        if(c.max>1.5 && to-from>=12){
            int split=Math.max(from+4,Math.min(to-4,c.worst));
            spans(p,from,split,result);spans(p,split,to,result);
        }else result.add(c);
    }
    private List<List<Double>> compact(List<Integer> path){
        List<List<Double>> result=new ArrayList<>();
        for(int i=0;i<path.size();i++){
            if(i>0 && i+1<path.size()){
                int a=path.get(i-1),p=path.get(i),b=path.get(i+1);
                if(p-a==b-p)continue;
            }
            result.add(point(path.get(i)));
        }
        return result;
    }
    private Map<String,Object> edgeRow(Edge e){
        List<Integer> raw=new ArrayList<>(e.path.length);
        for(int p:e.path)raw.add(p);
        List<Curve> fits=new ArrayList<>();spans(e.path,0,e.path.length-1,fits);
        List<Object> spans=new ArrayList<>();
        for(Curve c:fits)spans.add(row("controls",Arrays.asList(c.a,c.b,c.c,c.d),"rms",c.rms,"maxError",c.max));
        Curve first=fits.get(0);
        return row("id",e.id,"from",e.a.id,"to",e.b.id,"points",compact(raw),
                "controls",Arrays.asList(first.a,first.b,first.c,first.d),"spans",spans,
                "kind",fits.size()==1 && first.line?"line":"cubic","support",e.path.length-1-e.gaps,
                "bridged",e.gaps,"length",e.len);
    }

    /** Evaluate measured travel in an eight-mark window. No shared-node or inferred-gap samples enter this list. */
    static double sharedFraction(boolean[] history,boolean[] proposed){
        if(proposed.length==0)return 0;
        int recent=Math.min(history.length,7),total=recent+proposed.length,window=Math.min(8,total),count=0,max=0;
        int bits=0;
        for(int i=0;i<total;i++){
            boolean shared=i<recent?history[history.length-recent+i]:proposed[i-recent];
            bits=((bits<<1)|(shared?1:0))&255;
            if(i+1>=window){count=Integer.bitCount(bits);max=Math.max(max,count);}
        }
        return (double)max/window;
    }
    private int stepDirection(int a,int b){
        int dx=x(b)-x(a),dy=y(b)-y(a);
        for(int k=0;k<8;k++)if(DX[k]==dx && DY[k]==dy)return k;
        throw new IllegalStateException("Disconnected lattice step.");
    }
    private boolean[] claimedSamples(Edge e,Node start,byte[] occupied,boolean commit){
        boolean[] flags=new boolean[e.path.length-1-e.gaps];int k=0;
        for(int i=1;i<e.path.length;i++){
            int a=e.at(start,i-1),b=e.at(start,i),dir=stepDirection(a,b);
            if((inferred[a]&(1<<dir))!=0)continue;
            flags[k++]=(occupied[a]&(1<<dir))!=0;
            if(commit){occupied[a]|=1<<dir;occupied[b]|=1<<BACK[dir];}
        }
        return flags;
    }
    private static boolean[] extendHistory(boolean[] previous,boolean[] next){
        int n=Math.min(7,previous.length+next.length);
        boolean[] tail=new boolean[n];
        for(int j=0;j<n;j++){
            int i=previous.length+next.length-n+j;
            tail[j]=i<previous.length?previous[i]:next[i-previous.length];
        }
        return tail;
    }
    private List<Map<String,Object>> flows(){
        boolean[] reached=new boolean[edges.size()];
        byte[] occupied=new byte[links.length];
        List<Map<String,Object>> result=new ArrayList<>();
        int[] order=new int[edges.size()];
        List<Edge> seeds=new ArrayList<>(edges);
        seeds.sort(Comparator.comparingDouble((Edge e)->e.len).reversed());
        for(Edge seed:seeds) {
            if(reached[seed.id])continue;
            List<Integer> rear=new ArrayList<>(),front=new ArrayList<>();
            reached[seed.id]=true;
            int stamp=result.size()+1;
            order[seed.id]=stamp;
            boolean[] initial=claimedSamples(seed,seed.a,occupied,true);
            Map<String,Object> stopA=follow(seed,seed.a,rear,reached,occupied,order,stamp,initial);
            Map<String,Object> stopB=follow(seed,seed.b,front,reached,occupied,order,stamp,initial);
            Collections.reverse(rear);rear.add(seed.id);rear.addAll(front);
            result.add(row("id",result.size(),"edgeIds",rear,"stopA",stopA.get("reason"),"stopB",stopB.get("reason"),
                    "maxSharedA",stopA.get("maximumShared"),"maxSharedB",stopB.get("maximumShared")));
        }
        return result;
    }
    private Map<String,Object> follow(Edge in,Node n,List<Integer> list,boolean[] reached,byte[] occupied,
                                       int[] order,int stamp,boolean[] history){
        String reason;double maximum=0;
        while(true){
            Integer target=n.straight.get(in.id);
            if(target==null){reason=n.arms.size()==1?"endpoint":"no unique forward continuation";break;}
            Edge next=edges.get(target);
            if(order[target]==stamp){reason="closed";break;}
            boolean[] shares=claimedSamples(next,n,occupied,false);
            double fraction=sharedFraction(history,shares);maximum=Math.max(maximum,fraction);
            if(fraction>overlapLimit){reason="shared run exceeds limit";break;}
            claimedSamples(next,n,occupied,true);history=extendHistory(history,shares);
            list.add(target);reached[target]=true;order[target]=stamp;
            n=next.other(n);in=next;
        }
        return row("reason",reason,"maximumShared",maximum);
    }

    private final class Face {
        final List<Edge> sides=new ArrayList<>();
        final List<Node> starts=new ArrayList<>();
        final List<Integer> polygon=new ArrayList<>(),corners=new ArrayList<>();
        double area;
    }
    private List<Face> faces(){
        boolean[] seen=new boolean[edges.size()*2];
        List<Face> faces=new ArrayList<>();
        for(Edge seed:edges)for(Node start:Arrays.asList(seed.a,seed.b)){
            Edge e=seed;Node n=start;
            Face f=new Face();boolean closed=false;
            Set<Integer> distinct=new HashSet<>();
            while(true){
                int directed=2*e.id+(n==e.a?0:1);
                if(seen[directed]){closed=e==seed && n==start;break;}
                seen[directed]=true;
                if(!distinct.add(n.id))break;
                f.sides.add(e);f.starts.add(n);
                for(int i=0;i<e.path.length-1;i++)f.polygon.add(e.at(n,i));
                n=e.other(n);
                int old=n.arms.indexOf(e);
                e=n.arms.get((old+n.arms.size()-1)%n.arms.size());
            }
            if(!closed || f.starts.size()<4 || f.starts.size()>32)continue;
            for(int i=0;i<f.starts.size();i++){
                Node corner=f.starts.get(i);
                Edge prev=f.sides.get((i+f.sides.size()-1)%f.sides.size()),next=f.sides.get(i);
                if(Math.abs(wrap(prev.out(corner)+Math.PI-next.out(corner)))>Math.toRadians(32))f.corners.add(corner.id);
            }
            if(f.corners.size()!=4)continue;
            double twice=0;
            for(int i=0;i<f.polygon.size();i++){
                int a=f.polygon.get(i),b=f.polygon.get((i+1)%f.polygon.size());
                twice+=(double)x(a)*y(b)-(double)x(b)*y(a);
            }
            f.area=twice/2;
            if(f.area>=16)faces.add(f);
        }
        faces.sort(Comparator.comparingDouble((Face f)->f.area).reversed());
        return faces;
    }

    private Map<String,Object> region(Face f,boolean[] occupied,int id){
        // Unit lattice boundaries allow exact odd-even scanline masks at the source pixel centres.
        int lo=height,hi=-1;
        for(int p:f.polygon){lo=Math.min(lo,y(p)-top);hi=Math.max(hi,y(p)-top);}
        List<List<Double>> hits=new ArrayList<>();
        for(int j=lo;j<hi;j++)hits.add(new ArrayList<>());
        for(int k=0;k<f.polygon.size();k++){
            int a=f.polygon.get(k),b=f.polygon.get((k+1)%f.polygon.size());
            if(y(a)!=y(b))hits.get(Math.min(y(a),y(b))-top-lo).add((x(a)+x(b))*.5);
        }
        int count=0;double r=0,g=0,b=0;
        for(int j=lo;j<hi;j++){
            List<Double> scan=hits.get(j-lo);Collections.sort(scan);
            if((scan.size()&1)!=0)return null;
            for(int k=0;k<scan.size();k+=2)for(int i=(int)Math.ceil(scan.get(k)-.5);i<scan.get(k+1)-.5;i++){
                if(occupied[j*width+i-left] || !field.valid(i,j+top))return null;
                int c=field.argb[(j+top)*field.width+i];
                r+=(c>>>16)&255;g+=(c>>>8)&255;b+=c&255;count++;
            }
        }
        if(count<16)return null;
        r/=count;g/=count;b/=count;double error=0;
        for(int j=lo;j<hi;j++){
            List<Double> scan=hits.get(j-lo);
            for(int k=0;k<scan.size();k+=2)for(int i=(int)Math.ceil(scan.get(k)-.5);i<scan.get(k+1)-.5;i++){
                int c=field.argb[(j+top)*field.width+i];
                double dr=((c>>>16)&255)-r,dg=((c>>>8)&255)-g,db=(c&255)-b;
                error+=Math.sqrt(dr*dr+dg*dg+db*db);
            }
        }
        for(int j=lo;j<hi;j++){
            List<Double> scan=hits.get(j-lo);
            for(int k=0;k<scan.size();k+=2)for(int i=(int)Math.ceil(scan.get(k)-.5);i<scan.get(k+1)-.5;i++)
                occupied[j*width+i-left]=true;
        }
        List<Integer> edgeIds=new ArrayList<>();
        for(Edge e:f.sides)edgeIds.add(e.id);
        return row("id",id,"nodeIds",f.corners,"edgeIds",edgeIds,"polygon",compact(f.polygon),
                "area",count,"meanRgbDistance",error/count,"meanRgb",Arrays.asList(r,g,b));
    }
    private Map<String,Object> run(){
        measure();bridge();gather(false);gather(true);classify();
        List<Map<String,Object>> nodeRows=new ArrayList<>(),edgeRows=new ArrayList<>(),quads=new ArrayList<>();
        for(Node n:nodes){
            List<List<Integer>> pairs=new ArrayList<>();
            for(Edge arm:n.arms){
                Integer next=n.straight.get(arm.id);
                if(next!=null)pairs.add(Arrays.asList(arm.id,next));
            }
            nodeRows.add(row("id",n.id,"x",x(n.v),"y",y(n.v),"kind",n.kind,"degree",n.arms.size(),"forward",pairs));
        }
        for(Edge e:edges){checkCancel();edgeRows.add(edgeRow(e));}
        if(!truncated){
            boolean[] occupied=new boolean[width*height];
            for(Face face:faces()){
                checkCancel();
                Map<String,Object> patch=region(face,occupied,quads.size());
                if(patch!=null)quads.add(patch);
            }
        }
        return row("nodes",nodeRows,"edges",edgeRows,"quads",quads,"flows",flows(),
                "diagnostics",row("roi",Arrays.asList(left,top,width,height),"measured",measured,"onePixelBridges",bridges,
                        "maxOverlapFraction",overlapLimit,"truncated",truncated,"maxEdges",MAX_EDGES));
    }
}
