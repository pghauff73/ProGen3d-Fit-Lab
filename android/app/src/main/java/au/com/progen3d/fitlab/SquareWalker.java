package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.TreeMap;

/** Seeded cardinal walk over oriented source pixels. Every attempted directed move is observable. */
public final class SquareWalker {
    public static final class Config {
        public int size=7, stride=3, minMarks=6;
        public long seed=1;
        public double minLength=.5, maxWidth=.25, minCoverage=.5, clusterWeight=2;
        public boolean barrier=true, weightedGate, medianGate, riseGate;
        public double medianLimit=.10, riseLimit=.020;

        private Config snapshot() {
            if (size<2 || size>51 || stride<1 || stride>size || minMarks<2 || minMarks>4096
                    || !(minLength>0 && minLength<=1 && maxWidth>0 && maxWidth<=1)
                    || !(minCoverage>=0 && minCoverage<=1 && clusterWeight>=0 && clusterWeight<=100)
                    || !(medianLimit>=0 && Double.isFinite(medianLimit) && riseLimit>=0 && Double.isFinite(riseLimit)))
                throw new IllegalArgumentException("Invalid square walker settings");
            Config c=new Config();
            c.size=size; c.stride=stride; c.seed=seed; c.minMarks=minMarks;
            c.minLength=minLength; c.maxWidth=maxWidth; c.minCoverage=minCoverage; c.clusterWeight=clusterWeight;
            c.barrier=barrier; c.weightedGate=weightedGate; c.medianGate=medianGate; c.riseGate=riseGate;
            c.medianLimit=medianLimit; c.riseLimit=riseLimit;
            return c;
        }
    }

    public static final class Step {
        public boolean accepted,done;
        public String reason="",source="";
        public int fromX,fromY,x,y,tested,failed,marks,area,barrierX,barrierY,newPixels;
        public double medianDistance,rise,rawChange,expectedRise,span,width,coverage,weightedFraction;
        public double[] referenceLinearRGB=new double[0];
        /** Real measured source positions on a doubled pixel-centre grid; gap bins have no entry. */
        public int[] supportX2=new int[0],supportY2=new int[0];
    }
    static final int[] DX={1,0,-1,0}, DY={0,1,0,-1};
    private static final double[] LINEAR=new double[256];
    static {
        for(int i=0;i<256;i++) {
            double s=i/255.0;
            LINEAR[i]=s<=.04045?s/12.92:Math.pow((s+.055)/1.055,2.4);
        }
    }

    private final PixelField f;
    private final Config cfg;
    private final int near,seedX,seedY;
    private final boolean[] claimed,visited;
    private final byte[] rejectedApproach;
    private final TreeMap<Long,ArrayList<Entry>> layers=new TreeMap<>();
    private final HashMap<Integer,Entry> pending=new HashMap<>();
    private final int[][] hist=new int[3][256];
    private final double[] median=new double[3], history=new double[3];
    private int area,historyCount,randomState;
    private Entry straight;
    private int straightDir;

    private static final class Entry {
        final int i,x,y,dir;
        final long distance;
        int slot;
        Entry(int i,int x,int y,int dir,long d,int slot) {
            this.i=i; this.x=x; this.y=y; this.dir=dir; distance=d; this.slot=slot;
        }
    }

    public SquareWalker(PixelField field, Config config, int x,int y) {
        f=field; cfg=config.snapshot(); near=(cfg.size-1)/2;
        seedX=x; seedY=y; randomState=(int)cfg.seed;
        if(!validSquare(x,y)) throw new IllegalArgumentException("Seed square crosses the image edge or exclusion mask");
        Step quality=new Step(); countEdges(x,y,quality);
        if(cfg.weightedGate && quality.weightedFraction>=.05)
            throw new IllegalArgumentException("Seed exceeds the failed-link budget");
        if(cfg.barrier && quality.failed>0) {
            for(int d=0;d<4;d++) if(blocks(x,y,d,quality))
                throw new IllegalArgumentException("Seed square intersects a supported blockade");
        }
        claimed=new boolean[f.argb.length]; visited=new boolean[f.argb.length];
        rejectedApproach=new byte[f.argb.length]; visited[y*f.width+x]=true;
        claim(x,y); expand(x,y,0);
    }

    public boolean owns(int x,int y) {
        return f.valid(x,y) && claimed[y*f.width+x];
    }

    private boolean validSquare(int x,int y) {
        int left=x-near,top=y-near;
        if(left<0 || top<0 || left>f.width-cfg.size || top>f.height-cfg.size) return false;
        for(int r=top;r<top+cfg.size;r++) for(int c=left;c<left+cfg.size;c++)
            if(!f.valid(c,r)) return false;
        return true;
    }

    private void countEdges(int x,int y,Step out) {
        int left=x-near,top=y-near,n=cfg.size;
        out.tested=2*n*(n-1);
        out.failed=0;
        for(int row=top;row<top+n;row++) for(int col=left;col<left+n;col++) {
            if(col+1<left+n && !f.linked(col,row,col+1,row)) out.failed++;
            if(row+1<top+n && !f.linked(col,row,col,row+1)) out.failed++;
        }
        out.weightedFraction=(double)out.failed/out.tested;
    }

    private boolean fails(int x,int y,int dx,int dy) {
        return f.valid(x,y) && f.valid(x+dx,y+dy) && !f.linked(x,y,x+dx,y+dy);
    }
    private boolean speck(int x,int y) {
        for(int d=0;d<4;d++) if(!fails(x,y,DX[d],DY[d])) return false;
        return true;
    }

    /** Measured midpoints in a local band. Four failed edges around a speck supply a single vote. */
    private ArrayList<double[]> evidence(int x,int y,int margin) {
        ArrayList<double[]> marks=new ArrayList<>();
        int left=x-near-margin,top=y-near-margin;
        int size=cfg.size+2*margin;
        for(int r=top;r<top+size;r++) for(int c=left;c<left+size;c++) {
            if(!f.valid(c,r)) continue;
            if(speck(c,r)) {marks.add(new double[]{c,r}); continue;}
            if(c+1<left+size && fails(c,r,1,0) && !speck(c+1,r)) marks.add(new double[]{c+.5,r});
            if(r+1<top+size && fails(c,r,0,1) && !speck(c,r+1)) marks.add(new double[]{c,r+.5});
        }
        return marks;
    }

    /** N-slot face windows may include measured wall shoulders immediately outside the footprint. */
    private boolean faceBlocked(int x,int y,int dx,int dy,Step event) {
        int n=cfg.size,far=n-1-near;
        if(n<cfg.minMarks)return false;
        int faceX=x+(dx>0?far:dx<0?-near:0),faceY=y+(dy>0?far:dy<0?-near:0);
        int startX=faceX-(dx==0?near:0),startY=faceY-(dy==0?near:0);
        int minSlot=1-n,maxSlot=2*n-2;
        boolean[] hits=new boolean[maxSlot-minSlot+1];
        for(int sign:new int[]{-1,1}) {
            int begin=sign<0?-1:0,end=sign<0?minSlot:maxSlot;
            for(int j=begin;sign<0?j>=end:j<=end;j+=sign) {
                int cx=startX+(dx==0?j:0),cy=startY+(dy==0?j:0);
                if(!f.valid(cx,cy)||!f.valid(cx-dx,cy-dy))break;
                hits[j-minSlot]=fails(cx-dx,cy-dy,dx,dy);
            }
        }
        for(int left=minSlot;left<n;left++) {
            int count=0,first=0,last=0;boolean faceHit=false;
            for(int j=left;j<left+n;j++) if(hits[j-minSlot]) {
                if(count==0)first=j;
                last=j;count++;
                if(j>=0 && j<n)faceHit=true;
            }
            int length=last-first+1;
            if(faceHit && count>=cfg.minMarks && length>=n*cfg.minLength && count>=length*cfg.minCoverage) {
                event.span=length;event.width=1;event.coverage=count/(double)length;event.marks=count;
                event.barrierX=x;event.barrierY=y;
                event.supportX2=new int[count];event.supportY2=new int[count];
                for(int j=left,k=0;j<left+n;j++) if(hits[j-minSlot]) {
                    event.supportX2[k]=2*(startX+(dx==0?j:0))-dx;
                    event.supportY2[k++]=2*(startY+(dy==0?j:0))-dy;
                }
                return true;
            }
        }
        return false;
    }

    /** Vote on thin bands touching the incoming face or centre; no failure can arise from a projected point alone. */
    private boolean blocks(int x,int y,int d,Step event) {
        int dx=DX[d],dy=DY[d],n=cfg.size,far=n-1-near;
        int faceX=x+(dx>0?far:dx<0?-near:0), faceY=y+(dy>0?far:dy<0?-near:0);
        ArrayList<double[]> witnesses=new ArrayList<>();
        for(int k=-near;k<=far;k++) {
            int cx=faceX+(dx==0?k:0),cy=faceY+(dy==0?k:0);
            if(fails(cx-dx,cy-dy,dx,dy)) witnesses.add(new double[]{cx-.5*dx,cy-.5*dy});
        }
        if(fails(x-dx,y-dy,dx,dy)) witnesses.add(new double[]{x-.5*dx,y-.5*dy});
        if(witnesses.isEmpty()) return false;
        if(faceBlocked(x,y,dx,dy,event)) return true;
        ArrayList<double[]> marks=evidence(x,y,Math.min(n,4));
        if(marks.size()<cfg.minMarks) return false;
        final int radius=n+4;
        int[] bins=new int[2*radius+1];
        double[][] samples=new double[bins.length][];
        int stamp=0;
        double minimumSpan=n*cfg.minLength, allowedWidth=n*cfg.maxWidth;
        for(double[] anchor:witnesses) {
            for(int angle=0;angle<180;angle+=15) {
                double tx=Math.cos(Math.toRadians(angle)),ty=Math.sin(Math.toRadians(angle));
                if(Math.abs(dx*ty-dy*tx)<.3) continue;
                // Exclude parallel backsides. For a measured face witness its normal points into the square.
                double normal=-ty*(x-dx-anchor[0])+tx*(y-dy-anchor[1]);
                if(normal*(-ty*dx+tx*dy)>=-1e-8) continue;
                stamp++;
                double minNormal=0,maxNormal=0;
                for(double[] m:marks) {
                    double px=m[0]-anchor[0],py=m[1]-anchor[1], across=-ty*px+tx*py;
                    if(Math.abs(across)>(Math.min(allowedWidth,2.1)-.65)*.5+1e-8) continue;
                    int bin=(int)Math.round(tx*px+ty*py);
                    if(Math.abs(bin)>radius) continue;
                    bins[radius+bin]=stamp;samples[radius+bin]=m;
                    minNormal=Math.min(minNormal,across); maxNormal=Math.max(maxNormal,across);
                }
                if(bins[radius]!=stamp) continue;
                int lo=radius,hi=radius;
                // One empty longitudinal bin may be bridged; inferred samples never add votes.
                while(lo>0) {
                    if(bins[lo-1]==stamp) lo--;
                    else if(lo>=2 && bins[lo-2]==stamp) lo-=2;
                    else break;
                }
                while(hi+1<bins.length) {
                    if(bins[hi+1]==stamp) hi++;
                    else if(hi+2<bins.length && bins[hi+2]==stamp) hi+=2;
                    else break;
                }
                int span=hi-lo+1,count=0;
                for(int i=lo;i<=hi;i++) if(bins[i]==stamp) count++;
                double coverage=(double)count/span,width=maxNormal-minNormal+.65;
                if(count<cfg.minMarks || span<minimumSpan || coverage<cfg.minCoverage || width>allowedWidth+1e-8) continue;
                event.span=span; event.width=width; event.coverage=coverage; event.marks=count;
                event.barrierX=x; event.barrierY=y;
                event.supportX2=new int[count];event.supportY2=new int[count];
                for(int i=lo,k=0;i<=hi;i++) if(bins[i]==stamp) {
                    event.supportX2[k]=(int)Math.round(2*samples[i][0]);
                    event.supportY2[k++]=(int)Math.round(2*samples[i][1]);
                }
                return true;
            }
        }
        return false;
    }

    private void claim(int x,int y) {
        for(int r=y-near;r<y-near+cfg.size;r++) for(int c=x-near;c<x-near+cfg.size;c++) {
            int i=r*f.width+c;
            if(claimed[i]) continue;
            claimed[i]=true; area++;
            int p=f.argb[i];
            for(int channel=0;channel<3;channel++) hist[channel][(p>>>(16-8*channel))&255]++;
        }
        for(int channel=0;channel<3;channel++) {
            int low=(area-1)/2,high=area/2,total=0,a=-1,b=0;
            for(int k=0;k<256;k++) {
                total+=hist[channel][k];
                if(a<0 && total>low) a=k;
                if(total>high) {b=k;break;}
            }
            median[channel]=(LINEAR[a]+LINEAR[b])*.5;
        }
    }

    private double visual(int x,int y) {
        double sum=0;
        for(int r=y-near;r<y-near+cfg.size;r++) for(int c=x-near;c<x-near+cfg.size;c++) {
            int p=f.argb[r*f.width+c];
            double a=LINEAR[(p>>>16)&255]-median[0], b=LINEAR[(p>>>8)&255]-median[1], k=LINEAR[p&255]-median[2];
            sum+=Math.sqrt(a*a+b*b+k*k);
        }
        return sum/(cfg.size*cfg.size);
    }

    private int choose(int n) {
        if(n==1) return 0;
        long limit=0x100000000L-(0x100000000L%n),v;
        do {
            randomState+=0x6d2b79f5;
            int t=(randomState^(randomState>>>15))*(randomState|1);
            t^=t+(t^(t>>>7))*(t|61);
            v=Integer.toUnsignedLong(t^(t>>>14));
        } while(v>=limit);
        return (int)(v%n);
    }

    private Entry add(int x,int y,int d) {
        if(x<0 || y<0 || x>=f.width || y>=f.height) return null;
        int i=y*f.width+x;
        if(visited[i] || (rejectedApproach[i]&(1<<d))!=0) return null;
        Entry e=pending.get(i);
        if(e!=null) return e;
        long dx=x-(long)seedX,dy=y-(long)seedY,distance=dx*dx+dy*dy;
        ArrayList<Entry> layer=layers.computeIfAbsent(distance,k->new ArrayList<>());
        e=new Entry(i,x,y,d,distance,layer.size()); layer.add(e); pending.put(i,e); return e;
    }

    private void expand(int x,int y,int heading) {
        straight=null;
        for(int d=0;d<4;d++) {
            Entry e=add(x+cfg.stride*DX[d],y+cfg.stride*DY[d],d);
            if(d==heading && e!=null) {straight=e; straightDir=d;}
        }
    }

    public Step next() {
        Step s=new Step(); s.area=area;
        if(pending.isEmpty()) {s.done=true; s.reason="done"; return s;}
        Entry e=straight; straight=null;
        if(e==null) {
            ArrayList<Entry> nearest=layers.firstEntry().getValue();
            e=nearest.get(choose(nearest.size())); historyCount=0; s.source="frontier";
        } else s.source="continue";
        ArrayList<Entry> layer=layers.get(e.distance);
        Entry last=layer.remove(layer.size()-1);
        if(e!=last) {layer.set(e.slot,last);last.slot=e.slot;}
        if(layer.isEmpty()) layers.remove(e.distance);
        pending.remove(e.i);
        int d=s.source.equals("continue")?straightDir:e.dir;
        s.x=e.x;s.y=e.y;s.fromX=e.x-cfg.stride*DX[d];s.fromY=e.y-cfg.stride*DY[d];
        if(!validSquare(s.x,s.y)) {visited[e.i]=true;s.reason="outside or excluded";return s;}
        countEdges(s.x,s.y,s);
        s.medianDistance=visual(s.x,s.y);
        double increase=s.medianDistance-visual(s.fromX,s.fromY);
        double[] sorted=Arrays.copyOf(history,historyCount); Arrays.sort(sorted);
        double expected=historyCount==0?0:Math.max(0,(sorted[(historyCount-1)/2]+sorted[historyCount/2])*.5);
        s.referenceLinearRGB=median.clone();s.rawChange=increase;s.expectedRise=expected;
        s.rise=Math.max(0,increase-expected);
        boolean hard=false;
        if(cfg.barrier || cfg.weightedGate) for(int k=1;k<=cfg.stride;k++) {
            int cx=s.fromX+k*DX[d],cy=s.fromY+k*DY[d];
            if(blocks(cx,cy,d,s)) {
                countEdges(cx,cy,s);
                s.weightedFraction=(s.failed+cfg.clusterWeight*(s.span-1))/s.tested;
                hard=cfg.barrier;break;
            }
        }
        if(hard || (cfg.weightedGate && s.weightedFraction>=.05)) {
            s.reason=hard?"directional blockade":"failed-link budget";
            rejectedApproach[e.i]|=1<<d;
            for(int alt=0;alt<4;alt++) {
                int px=e.x-cfg.stride*DX[alt],py=e.y-cfg.stride*DY[alt];
                if(px>=0 && py>=0 && px<f.width && py<f.height && acceptedCentre(px,py))
                    if(add(e.x,e.y,alt)!=null) break;
            }
            return s;
        }
        if((cfg.medianGate && s.medianDistance>cfg.medianLimit+1e-12) || (cfg.riseGate && s.rise>cfg.riseLimit+1e-12)) {
            visited[e.i]=true; s.reason=cfg.medianGate && s.medianDistance>cfg.medianLimit?"median distance":"abrupt rise";
            return s;
        }
        visited[e.i]=true; accepted.set(e.i); s.accepted=true; s.reason="accepted";
        if(historyCount==3) {history[0]=history[1];history[1]=history[2];} else historyCount++;
        history[historyCount-1]=increase;
        claim(e.x,e.y); s.newPixels=area-s.area;s.area=area; expand(e.x,e.y,d);
        return s;
    }

    private final java.util.BitSet accepted=new java.util.BitSet();
    private boolean acceptedCentre(int x,int y) {return (x==seedX && y==seedY) || accepted.get(y*f.width+x);}
}
