package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** One simultaneous outward wave through measured source-pixel apertures. */
public final class OutwardFlow {
    private OutwardFlow() {}
    private static final double CONTACT_EPS=1e-7;
    public enum Type { CONNECTED, BOUNDARY }

    /** Ordered measured source points and their true cumulative arclength. */
    private static final class Boundary {
        final double[] xs,ys,arc;
        final double length,maxTurn;
        final int departure,requestedLaps,period;
        final boolean circular;
        final Type type;
        int arrival=-1,steadyTicks;
        double progress,phaseTime,distanceMoved,previousSpeed=-1;

        Boundary(Type type,double[] xs,double[] ys,int departure,int laps,int period) {
            this.period=period;
            this.type=type;
            this.xs=xs;this.ys=ys;this.departure=departure;requestedLaps=laps;
            circular=laps>0;arc=new double[xs.length];
            for(int i=1;i<xs.length;i++)arc[i]=arc[i-1]+Math.hypot(xs[i]-xs[i-1],ys[i]-ys[i-1]);
            length=arc[arc.length-1];
            if(circular && (xs.length<4 || length<=3 || Math.hypot(xs[0]-xs[xs.length-1],ys[0]-ys[ys.length-1])>CONTACT_EPS))
                throw new IllegalArgumentException("Circular flow needs an observed closed path");
            maxTurn=circular?measureTurn():0;
        }
        double goal(){return period==0?length*Math.max(1,requestedLaps):requestedLaps*(2.*period/Math.PI);}
        double travelled(){return period==0?progress:distanceMoved;}
        double arcAtTime(double phase) {
            double omega=2*Math.PI/period;
            return 2*Math.pow(Math.sin(.5*omega*(phase%period)),2)/omega;
        }
        double cumulativeAtTime(double phase) {
            double half=period*.5,omega=2*Math.PI/period;
            int halves=(int)Math.floor(phase/half);
            return (2.*halves+1-Math.cos(omega*(phase-halves*half)))/omega;
        }
        int cycles() {return period==0?0:(int)Math.floor((phaseTime+CONTACT_EPS)/period);}
        boolean finished(){return period==0?progress>=goal():cycles()>=requestedLaps;}
        double signedVelocity(double rate) {
            if(period==0)return rate;
            double v=rate*Math.sin(2*Math.PI*(phaseTime%period)/period);
            return Math.abs(v)<1e-10?0:v;
        }
        double proposed(double rate) {
            if(period==0)return Math.max(0,Math.min(rate,goal()-progress));
            double next=Math.min((double)requestedLaps*period,phaseTime+rate);
            return arcAtTime(next)-arcAtTime(phaseTime);
        }
        double advance(double rate,double fraction) {
            double transfer=proposed(rate)*fraction;
            progress+=transfer;
            if(period==0) {
                if(goal()-progress<=CONTACT_EPS)progress=goal();
            } else {
                double next=Math.min((double)requestedLaps*period,phaseTime+rate);
                distanceMoved+=fraction*(cumulativeAtTime(next)-cumulativeAtTime(phaseTime));
                phaseTime=next;
                if(Math.abs(progress)<1e-12)progress=0;
            }
            return transfer;
        }
        double[] point(double distance) {
            if(length==0)return new double[]{xs[0],ys[0]};
            if(circular)distance=(distance%length+length)%length;
            else distance=Math.max(0,Math.min(length,distance));
            int index=Arrays.binarySearch(arc,distance);
            if(index>=0)return new double[]{xs[index],ys[index]};
            int hi=Math.min(arc.length-1,-index-1),lo=Math.max(0,hi-1);
            double fraction=(distance-arc[lo])/(arc[hi]-arc[lo]);
            return new double[]{xs[lo]+(xs[hi]-xs[lo])*fraction,ys[lo]+(ys[hi]-ys[lo])*fraction};
        }
        double heading(double s) {
            double[] a=point(s-.5),b=point(s+.5);
            return Math.atan2(b[1]-a[1],b[0]-a[0]);
        }
        double measureTurn() {
            // Two-pixel chords measure the turn on either side of each sampled position, including the seam.
            double worst=0;
            for(double s=0;s<length;s+=1) {
                double[] a=point(s-2),b=point(s),c=point(s+2);
                double left=Math.atan2(b[1]-a[1],b[0]-a[0]),right=Math.atan2(c[1]-b[1],c[0]-b[0]);
                worst=Math.max(worst,Math.toDegrees(Math.abs(Math.atan2(Math.sin(right-left),Math.cos(right-left)))));
            }
            return worst;
        }
        boolean active(int tick){return tick>=departure && arrival<0 && !finished();}
        boolean incompleteExcursion(){return period>0 && arrival>=0 && distanceMoved+CONTACT_EPS<goal();}
        double side(double sa,Boundary b,double sb) {
            double h=heading(sa);double[] p=point(sa),q=b.point(sb);
            return -(q[0]-p[0])*Math.sin(h)+(q[1]-p[1])*Math.cos(h);
        }
        /** Closest point on this local run, including vertices and the cyclic seam. */
        double nearestStation(double px,double py,double around,double reach) {
            double start=around-reach,end=around+reach;
            if(!circular){start=Math.max(0,start);end=Math.min(length,end);}
            double best=start,error=Double.POSITIVE_INFINITY;
            for(double s=start;s<end-1e-10;) {
                double base=circular?Math.floor(s/length)*length:0,u=s-base;
                int at=Arrays.binarySearch(arc,u+1e-10);
                int next=at>=0?at+1:-at-1;
                double stop=Math.min(end,next<arc.length?base+arc[next]:circular?base+length+arc[1]:end);
                if(stop<=s)break;
                double[] a=point(s),b=point(stop);double dx=b[0]-a[0],dy=b[1]-a[1];
                double len2=dx*dx+dy*dy;
                double t=len2>0?Math.max(0,Math.min(1,((px-a[0])*dx+(py-a[1])*dy)/len2)):0;
                double distance=Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy);
                if(distance<error){error=distance;best=s+t*(stop-s);}
                s=stop;
            }
            return best;
        }
        boolean shares(Boundary b) {return shares(b,1.001);}
        boolean shares(Boundary b,double reach) {
            double[] p=point(progress),q=b.point(b.progress);
            double heading=heading(progress),alignment=Math.cos(heading-b.heading(b.progress));
            if(Math.hypot(q[0]-p[0],q[1]-p[1])>reach || Math.abs(alignment)<Math.cos(Math.toRadians(25)))return false;
            int dir=alignment<0?-1:1;
            double station=b.nearestStation(p[0],p[1],b.progress,reach+.01);
            if(side(progress-2,b,station-2*dir)*side(progress+2,b,station+2*dir)<-CONTACT_EPS)return false;
            int common=0,coincident=0;double minSide=Double.POSITIVE_INFINITY,maxSide=Double.NEGATIVE_INFINITY;
            for(int k=-3;k<=4;k++){
                double sa=progress+k,sb=station+k*dir;
                if((!circular&&(sa<0||sa>length)) || (!b.circular&&(sb<0||sb>b.length)))continue;
                double[] a1=point(sa),b1=b.point(sb);
                double distance=Math.hypot(a1[0]-b1[0],a1[1]-b1[1]);
                if(distance>=.08)continue;
                common++;
                if(distance<1e-6)coincident++;
                double side=-(b1[0]-a1[0])*Math.sin(heading)+(b1[1]-a1[1])*Math.cos(heading);
                minSide=Math.min(minSide,side);maxSide=Math.max(maxSide,side);
            }
            int required=Math.min(3,Math.min(xs.length,b.xs.length));
            // A grazing crossing can stay within the 0.08 px tube for many ticks.
            // True shared lanes coincide over a run or preserve their signed separation.
            return coincident>=required || (common>=required && maxSide-minSide<1e-7);
        }
    }

    public static final class Route {
        public Type type=Type.CONNECTED;
        public boolean circular,closedLoop,smooth;
        public int laps,completedCycles,periodTicks;
        public String motionMode="calm",phase="calm";
        public double signedSpeed,unwrappedPx,requestedSignedSpeed,signedTransfer,cancelledFraction;
        public int opposingDemand;
        public double lengthPx,progressPx,lapLengthPx,maxTurnDegrees;
        public double physicalX,physicalY,conflictX=Double.NaN,conflictY=Double.NaN;
        public double[] pathX=new double[0],pathY=new double[0];
        public int blockedBy=-1;
        public String blockReason="";
        public int[] xs=new int[0],ys=new int[0];
        public int demand,capacity;
        public double speed;
        public String status;
        public int sourceX,sourceY,targetX,targetY,currentX,currentY,arrivalTick=-1,departureTick;
    }
    public static final class Wave {
        public final List<Route> routes;
        public final int closedPassages;
        public int tick;
        public boolean done;
        Wave(List<Route> routes,int closedPassages) {
            this.routes=Collections.unmodifiableList(routes); this.closedPassages=closedPassages;
        }
    }

    /** Seed eight independent fronts. All coordinates and settings are source pixels. */
    private static Clock radial(PixelField f,int cx,int cy,int size,int radius,int pitch,int departureSpacing) {
        if(departureSpacing<0 || departureSpacing>1000)throw new IllegalArgumentException("Invalid departure spacing");
        if(radius<1 || radius>192 || !f.valid(cx,cy)) throw new IllegalArgumentException("Invalid flow centre or radius (1–192 px)");
        validateSize(size,pitch);
        int near=(size-1)/2,far=size-1-near;
        int minX=Math.max(0,cx-radius-near),minY=Math.max(0,cy-radius-near);
        int maxX=Math.min(f.width-1,cx+radius+far),maxY=Math.min(f.height-1,cy+radius+far);
        int[][] sources=new int[8][2],targets=new int[8][2];
        int[][] directions={{1,0},{1,1},{0,1},{-1,1},{-1,0},{-1,-1},{0,-1},{1,-1}};
        for(int k=0;k<sources.length;k++) {
            int dx=directions[k][0],dy=directions[k][1];
            sources[k]=new int[]{cx+(dx>0?far:dx<0?-near:0), cy+(dy>0?far:dy<0?-near:0)};
            targets[k]=new int[]{Math.max(minX+near,Math.min(maxX-far,cx+dx*radius)),
                                 Math.max(minY+near,Math.min(maxY-far,cy+dy*radius))};
        }
        int[] departures=new int[8];
        for(int i=1;i<departures.length;i++)departures[i]=i*departureSpacing;
        return clock(f,sources,targets,departures,size,pitch,minX,minY,maxX,maxY);
    }

    public static Wave walk(PixelField f,int cx,int cy,int size,int radius,int pitch) {
        Clock clock=radial(f,cx,cy,size,radius,pitch,0);
        return projected(clock.graph,clock.origins,clock.outlets);
    }

    public static Clock clock(PixelField f,int cx,int cy,int size,int radius,int pitch) {
        return radial(f,cx,cy,size,radius,pitch,0);
    }

    public static Clock clock(PixelField f,int cx,int cy,int size,int radius,int pitch,int departureSpacing) {
        return radial(f,cx,cy,size,radius,pitch,departureSpacing);
    }

    private static void validateSize(int size,int pitch) {
        if(size<1 || size>51 || pitch<1 || pitch>512) throw new IllegalArgumentException("Invalid flow square size or lane spacing");
    }
    static int capacity(int opening,int size,int pitch) { return opening<size?0:1+(opening-size)/pitch; }

    /** Paired sources and outlets in an inclusive source-pixel ROI. Uses exact unit-step lengths. */
    public static Wave route(PixelField field,int[][] origins,int[][] outlets,int size,int pitch,
                             int minX,int minY,int maxX,int maxY) {
        validateSize(size,pitch);
        if(origins==null || outlets==null || origins.length!=outlets.length || origins.length>64)
            throw new IllegalArgumentException("Flow needs up to 64 paired origins and outlets");
        if(minX<0 || minY<0 || maxX>=field.width || maxY>=field.height || maxX<minX || maxY<minY
                || (long)(maxX-minX+1)*(maxY-minY+1)>260_000)
            throw new IllegalArgumentException("Invalid flow analysis window");
        Graph graph=new Graph(field,size,pitch,minX,minY,maxX,maxY);
        return projected(graph,origins,outlets);
    }

    private static Wave projected(Graph graph,int[][] origins,int[][] outlets) {
        int size=graph.size;
        List<Set<Integer>> bans=new ArrayList<>();
        for(int i=0;i<origins.length;i++) bans.add(new HashSet<>());
        Set<Integer> closed=new HashSet<>();
        boolean[] diverted=new boolean[origins.length];
        int[] blockedDemand=new int[origins.length],blockedCapacity=new int[origins.length];
        while(true) {
            PixelField.checkCancelled();
            List<Route> routes=new ArrayList<>();
            Map<Integer,List<Visit>> uses=new HashMap<>();
            for(int i=0;i<origins.length;i++) {
                int[] o=origins[i],t=outlets[i];
                if(o==null || t==null || o.length!=2 || t.length!=2) throw new IllegalArgumentException("Expected x,y flow coordinates");
                Route r=graph.shortest(o,t,bans.get(i),Collections.emptyMap());
                Map<Integer,Integer> reservations=new HashMap<>();
                for(int j=1;j<r.xs.length;j++) {
                    int gate=graph.portal(r.xs[j-1],r.ys[j-1],r.xs[j],r.ys[j]);
                    if(!uses.containsKey(gate))continue;
                    Visit a=new Visit(i,j,r);int load=0;
                    for(Visit b:uses.get(gate)) if(shared(graph.gates.get(gate-1),a,b,size))load++;
                    if(load>0)reservations.put(gate,load);
                }
                if(!reservations.isEmpty())r=graph.shortest(o,t,bans.get(i),reservations);
                if(r.xs.length==0 && diverted[i]) {r.status="overloaded";r.demand=blockedDemand[i];r.capacity=blockedCapacity[i];}
                if(r.xs.length>0 && diverted[i]) r.status="diverted";
                routes.add(r);
                Set<Integer> used=new HashSet<>();
                for(int j=1;j<r.xs.length;j++) {
                    int key=graph.portal(r.xs[j-1],r.ys[j-1],r.xs[j],r.ys[j]);
                    if(key>0 && used.add(key)) {
                        uses.computeIfAbsent(key,k->new ArrayList<>()).add(new Visit(i,j,r));
                    }
                }
            }
            Set<Integer> overload=new HashSet<>();
            for(Map.Entry<Integer,List<Visit>> group:uses.entrySet()) {
                Gate gate=graph.gates.get(group.getKey()-1);
                List<Visit> visits=group.getValue();
                for(Visit a:visits) {
                    int q=0;
                    for(Visit b:visits) if(shared(gate,a,b,size)) q++;
                    Route r=a.route;
                    if(q>gate.capacity) {
                        overload.add(group.getKey());
                        for(Visit b:visits) if(shared(gate,a,b,size)) {
                            bans.get(b.id).add(group.getKey());
                            blockedDemand[b.id]=q;blockedCapacity[b.id]=gate.capacity;
                            diverted[b.id]=true;
                        }
                    }
                    double speed=1/(1+(q-1)/(double)gate.capacity);
                    if(speed<r.speed || r.capacity==0) {r.speed=speed; r.capacity=gate.capacity; r.demand=q;}
                }
            }
            if(overload.isEmpty()) return new Wave(routes,closed.size());
            closed.addAll(overload);
        }
    }

    public static Clock clock(PixelField field,int[][] sources,int[][] targets,int[] departureTicks,
                              int size,int pitch,int minX,int minY,int maxX,int maxY) {
        validateSize(size,pitch);
        if(sources==null || targets==null || departureTicks==null || sources.length!=targets.length
                || sources.length!=departureTicks.length || sources.length>64 ||
                minX<0 || minY<0 || maxX>=field.width || maxY>=field.height || maxX<minX || maxY<minY ||
                (long)(maxX-minX+1)*(maxY-minY+1)>260_000)
            throw new IllegalArgumentException("Invalid flow timeline or window");
        for(int i=0;i<sources.length;i++)
            if(sources[i]==null || targets[i]==null || sources[i].length!=2 || targets[i].length!=2 || departureTicks[i]<0)
                throw new IllegalArgumentException("Expected source, target and nonnegative departure tick");
        return new Clock(new Graph(field,size,pitch,minX,minY,maxX,maxY),sources,targets,departureTicks);
    }

    private static final class Track {
        Route path;
        int index,arrival=-1;
        Route measureSource;
        Boundary measure;
        Boundary asMeasured() {
            if(path!=measureSource) {
                double[] x=new double[path.xs.length],y=new double[path.ys.length];
                for(int j=0;j<x.length;j++){x[j]=path.xs[j];y[j]=path.ys[j];}
                measure=new Boundary(Type.CONNECTED,x,y,0,0,0);measureSource=path;
            }
            measure.progress=index+progress;measure.arrival=arrival;
            return measure;
        }
        double progress;
        final Set<Integer> diversionGates=new HashSet<>();
        Track(Route path){this.path=path;}
    }

    /** Cancel equal and opposite requested displacement on genuine shared runs before testing capacity. */
    private static final class Counterflow {
        final double[] requested,retained;
        final int[] opposite;
        Counterflow(Boundary[] lanes) {
            int n=lanes.length;
            requested=new double[n];retained=new double[n];opposite=new int[n];
            double[] remaining=new double[n],orientation=new double[n];
            boolean[][] conflict=new boolean[n][n];
            for(int i=0;i<n;i++)if(lanes[i]!=null) {
                requested[i]=lanes[i].proposed(1);
                remaining[i]=Math.abs(requested[i]);
                orientation[i]=lanes[i].heading(lanes[i].progress)+(requested[i]<0?Math.PI:0);
            }
            for(int i=0;i<n;i++)for(int j=0;j<i;j++) {
                Boundary a=lanes[i],b=lanes[j];
                if(a==null || b==null || a.type!=b.type || remaining[i]<1e-10 || remaining[j]<1e-10
                        || Math.cos(orientation[i]-orientation[j])>-Math.cos(Math.toRadians(25)))continue;
                double[] pa=a.point(a.progress),pb=b.point(b.progress);
                double dx=pb[0]-pa[0],dy=pb[1]-pa[1];
                double closing=dx*(Math.cos(orientation[i])*remaining[i]-Math.cos(orientation[j])*remaining[j])
                        +dy*(Math.sin(orientation[i])*remaining[i]-Math.sin(orientation[j])*remaining[j]);
                // Include a contact within this tick when two approaching fronts would exchange order.
                double reach=closing>0?Math.max(1.001,remaining[i]+remaining[j]+CONTACT_EPS):1.001;
                if(!a.shares(b,reach))continue;
                conflict[i][j]=conflict[j][i]=true;opposite[i]++;opposite[j]++;
            }
            // Each member distributes its remaining flux among overlapping opposite requests.
            // Reciprocal offers conserve demand even when adjacent neighbourhoods are unequal.
            for(int round=0;round<n;round++) {
                double[] total=new double[n],debited=new double[n];
                for(int i=0;i<n;i++)for(int j=0;j<i;j++)if(conflict[i][j]) {
                    total[i]+=remaining[j];total[j]+=remaining[i];
                }
                double change=0;
                for(int i=0;i<n;i++)for(int j=0;j<i;j++)if(conflict[i][j] && remaining[i]>1e-10 && remaining[j]>1e-10) {
                    double match=remaining[i]*remaining[j]/Math.max(total[i],total[j]);
                    debited[i]+=match;debited[j]+=match;change+=match;
                }
                if(change<1e-10)break;
                for(int i=0;i<n;i++)remaining[i]=Math.max(0,remaining[i]-debited[i]);
            }
            for(int i=0;i<n;i++)retained[i]=opposite[i]==0?1:Math.min(1,remaining[i]/Math.abs(requested[i]));
        }
        int demand(double equivalent) {return (int)Math.ceil(Math.max(0,equivalent-1e-9));}
        void describe(Route route,int i) {
            route.opposingDemand=opposite[i];route.requestedSignedSpeed=requested[i];route.cancelledFraction=1-retained[i];
        }
    }

    /** Fractional progress retains occupancy on the current directed edge until a line clears it. */
    public static final class Clock {
        final Graph graph;
        final int[][] origins,outlets;
        private final int[] departures;
        private final Track[] tracks;
        private final List<Boundary> boundaries=new ArrayList<>();
        private int tick;
        private Wave last;

        private Clock(Graph graph,int[][] sources,int[][] targets,int[] starts) {
            this.graph=graph; departures=starts.clone(); tracks=new Track[sources.length];
            origins=new int[sources.length][];outlets=new int[sources.length][];
            for(int i=0;i<sources.length;i++) {
                origins[i]=sources[i].clone();outlets[i]=targets[i].clone();
            }
        }

        /** Attach an ordered boundary in source centre-index coordinates before first tick. */
        public Clock withBoundary(double[] xs,double[] ys,int departureTick) {
            return attach(Type.BOUNDARY,xs,ys,departureTick,0,0);
        }
        public Clock withCircle(double[] xs,double[] ys,int departureTick,int laps) {
            return withCircle(Type.BOUNDARY,xs,ys,departureTick,laps);
        }
        public Clock withCircle(Type type,double[] xs,double[] ys,int departureTick,int laps) {
            return withCircle(type,xs,ys,departureTick,laps,0);
        }
        /** With ebb enabled, count is the number of complete out-and-return cycles. */
        public Clock withCircle(Type type,double[] xs,double[] ys,int departureTick,int count,int periodTicks) {
            if(type==null || count<1 || count>20 || (periodTicks!=0 && (periodTicks<4 || periodTicks>240)))
                throw new IllegalArgumentException("Circular flow needs a type, 1–20 laps/cycles and a valid period");
            return attach(type,xs,ys,departureTick,count,periodTicks);
        }
        private Clock attach(Type type,double[] xs,double[] ys,int departureTick,int laps,int period) {
            if(last!=null || xs==null || ys==null || xs.length!=ys.length || xs.length==0 || xs.length>100_000
                    || boundaries.size()>=128 || departureTick<0) throw new IllegalArgumentException("Invalid boundary or clock already running");
            double[] x=new double[xs.length],y=new double[ys.length];int count=0;
            for(int i=0;i<xs.length;i++) {
                if(!Double.isFinite(xs[i]) || !Double.isFinite(ys[i]) || xs[i]<graph.ox-.5 || ys[i]<graph.oy-.5 ||
                        xs[i]>graph.ox+graph.w-.5 || ys[i]>graph.oy+graph.h-.5)
                    throw new IllegalArgumentException("Measured boundary outside flow window");
                if(count>0 && x[count-1]==xs[i] && y[count-1]==ys[i])continue;
                x[count]=xs[i];y[count++]=ys[i];
            }
            boundaries.add(new Boundary(type,Arrays.copyOf(x,count),Arrays.copyOf(y,count),departureTick,laps,period));
            return this;
        }

        private double rate(int count,int cap){return cap==0?1:1/(1+(count-1)/(double)cap);}

        private void planDepartures() {
            Map<Integer,List<Visit>> scheduled=new HashMap<>();
            for(int i=0;i<origins.length;i++) {
                Route direct=graph.shortest(origins[i],outlets[i],Collections.emptySet(),Collections.emptyMap());
                Map<Integer,Integer> penalties=new HashMap<>();
                for(int j=1;j<direct.xs.length;j++) {
                    int key=graph.portal(direct.xs[j-1],direct.ys[j-1],direct.xs[j],direct.ys[j]);
                    if(!scheduled.containsKey(key))continue;
                    Visit proposed=new Visit(i,j,direct);
                    for(Visit peer:scheduled.get(key)) {
                        if((long)departures[peer.id]+peer.step==(long)departures[i]+j &&
                                shared(graph.gates.get(key-1),proposed,peer,graph.size))
                            penalties.merge(key,1,Integer::sum);
                    }
                }
                // Only break a shortest-path tie for a forecast simultaneous shared run.
                if(!penalties.isEmpty())direct=graph.shortest(origins[i],outlets[i],Collections.emptySet(),penalties);
                tracks[i]=new Track(direct);
                for(int j=1;j<direct.xs.length;j++) {
                    int key=graph.portal(direct.xs[j-1],direct.ys[j-1],direct.xs[j],direct.ys[j]);
                    if(key>0)scheduled.computeIfAbsent(key,k->new ArrayList<>()).add(new Visit(i,j,direct));
                }
            }
        }

        private int nextGate(Track a) {
            int j=a.index+1;Route r=a.path;
            return j>=r.xs.length?0:graph.portal(r.xs[j-1],r.ys[j-1],r.xs[j],r.ys[j]);
        }

        private void replaceSuffix(Track a,Route tail) {
            int n=a.index+tail.xs.length;
            tail.xs=joinPrefix(a.path.xs,tail.xs,a.index,n);
            tail.ys=joinPrefix(a.path.ys,tail.ys,a.index,n);
            a.path=tail;
        }
        private int[] joinPrefix(int[] prefix,int[] suffix,int split,int n) {
            int[] joined=Arrays.copyOf(prefix,n);
            System.arraycopy(suffix,0,joined,split,suffix.length);
            return joined;
        }

        private Route suffix(int id,Set<Integer> banned,Map<Integer,Integer> pressure) {
            Track a=tracks[id];
            int[] here={a.path.xs[a.index],a.path.ys[a.index]};
            return graph.shortest(here,outlets[id],banned,pressure);
        }

        private boolean active(int i) {
            Track t=tracks[i];
            return tick>=departures[i] && t.arrival<0 && t.path.xs.length>t.index+1;
        }

        private Counterflow counterflow() {
            Boundary[] lanes=new Boundary[tracks.length+boundaries.size()];
            for(int i=0;i<tracks.length;i++)if(active(i))lanes[i]=tracks[i].asMeasured();
            for(int j=0;j<boundaries.size();j++)if(boundaries.get(j).active(tick))lanes[tracks.length+j]=boundaries.get(j);
            return new Counterflow(lanes);
        }

        /** Advance one tick. All arrivals on the same tick are proposed before updating positions. */
        public Wave next() {
            if(last!=null && last.done)return last;
            if(last==null)planDepartures();
            int n=tracks.length;
            boolean[] blocked=new boolean[n],diverted=new boolean[n],balanced=new boolean[n];
            int[] demand=new int[n],caps=new int[n],boundaryDemand=new int[boundaries.size()],boundaryCap=new int[boundaries.size()];
            List<Set<Integer>> bans=new ArrayList<>();
            for(int i=0;i<n;i++)bans.add(new HashSet<>(tracks[i].diversionGates));
            Set<Integer> closures=new HashSet<>();
            Counterflow flux=counterflow();
            while(true) {
                PixelField.checkCancelled();
                Map<Integer,List<Visit>> groups=new HashMap<>();
                // Among equal shortest routes only a co-travelling reservation can alter tie-breaking.
                for(int i=0;i<n;i++) {
                    if(!active(i) || blocked[i])continue;
                    Track a=tracks[i];
                    int key=nextGate(a);
                    if(key==0)continue;
                    Visit visit=new Visit(i,a.index+1,a.path);
                    if(a.progress==0 && !balanced[i] && groups.containsKey(key)) {
                        int peers=0;
                        for(Visit b:groups.get(key)) if(shared(graph.gates.get(key-1),visit,b,graph.size)) peers++;
                        if(peers>0) {
                            Route alt=suffix(i,bans.get(i),Collections.singletonMap(key,peers));
                            // A wave can change choices among equally long routes, but never reverse a partial edge here.
                            if(alt.xs.length==a.path.xs.length-a.index && alt.xs.length>1 &&
                                    graph.portal(alt.xs[0],alt.ys[0],alt.xs[1],alt.ys[1])!=key) {
                                replaceSuffix(a,alt); key=nextGate(a);visit=new Visit(i,a.index+1,a.path);
                            }
                            balanced[i]=true;
                        }
                    }
                    if(key>0)groups.computeIfAbsent(key,k->new ArrayList<>()).add(visit);
                }
                boolean anyClosure=false;
                for(Map.Entry<Integer,List<Visit>> row:groups.entrySet()) {
                    int key=row.getKey();Gate gate=graph.gates.get(key-1);
                    for(Visit a:row.getValue()) {
                        double equivalent=0;
                        for(Visit b:row.getValue())if(shared(gate,a,b,graph.size))equivalent+=flux.retained[b.id];
                        int q=flux.demand(equivalent);
                        demand[a.id]=q;caps[a.id]=gate.capacity;
                        if(q<=gate.capacity)continue;
                        closures.add(key);anyClosure=true;
                        for(Visit b:row.getValue())if(shared(gate,a,b,graph.size))bans.get(b.id).add(key);
                    }
                }
                if(!anyClosure)break;
                for(int i=0;i<n;i++) {
                    if(!active(i) || blocked[i] || !bans.get(i).contains(nextGate(tracks[i])))continue;
                    Track a=tracks[i];
                    // A partial edge remains reserved; suspending this tick retains its previous progress.
                    if(a.progress>0) {blocked[i]=true;continue;}
                    Route alt=suffix(i,bans.get(i),Collections.emptyMap());
                    if(alt.xs.length==0) {blocked[i]=true;continue;}
                    a.diversionGates.addAll(bans.get(i));
                    replaceSuffix(a,alt);diverted[i]=true;demand[i]=caps[i]=0;
                }
            }

            // Scheduled traced runs retain their connect type. Every local reservation
            // draws only from that type's pool, including co-travel with an outward CONNECTED route.
            flux=counterflow();
            Arrays.fill(boundaryCap,2);
            for(int j=0;j<boundaries.size();j++) {
                Boundary centre=boundaries.get(j);if(!centre.active(tick))continue;
                List<Integer> sameCurve=new ArrayList<>(),sameOutward=new ArrayList<>();sameCurve.add(j);
                for(int k=0;k<boundaries.size();k++)if(k!=j) {
                    Boundary other=boundaries.get(k);
                    if(centre.type==other.type && other.active(tick) && centre.shares(other))sameCurve.add(k);
                }
                int capacity=2; // default capacity of a measured shared trace
                if(centre.type==Type.CONNECTED) for(int i=0;i<n;i++)if(active(i) && centre.shares(tracks[i].asMeasured())) {
                    sameOutward.add(i);
                    if(caps[i]>0)capacity=Math.min(capacity,caps[i]);
                }
                double equivalent=0;
                for(int k:sameCurve)equivalent+=flux.retained[n+k];
                for(int i:sameOutward)equivalent+=flux.retained[i];
                int count=flux.demand(equivalent);
                for(int k:sameCurve) {
                    boundaryDemand[k]=Math.max(boundaryDemand[k],count);
                    boundaryCap[k]=Math.min(boundaryCap[k],capacity);
                }
                for(int i:sameOutward) {
                    caps[i]=caps[i]==0?capacity:Math.min(capacity,caps[i]);
                    demand[i]=Math.max(demand[i],count);
                    if(demand[i]>caps[i])blocked[i]=true;
                }
            }

            boolean outstanding=false,futureOrMoving=false;
            List<Route> frame=new ArrayList<>();
            for(int i=0;i<n;i++) {
                Track a=tracks[i];Route path=a.path;Route r=new Route();
                r.sourceX=origins[i][0];r.sourceY=origins[i][1];r.targetX=outlets[i][0];r.targetY=outlets[i][1];
                r.departureTick=departures[i];r.xs=path.xs;r.ys=path.ys;
                r.demand=demand[i];r.capacity=caps[i];
                flux.describe(r,i);double priorProgress=a.index+a.progress;
                if(tick<departures[i]) {r.status="waiting";futureOrMoving=true;}
                else if(path.xs.length==0) r.status="no open path";
                else if(a.arrival>=0 || a.index+1==path.xs.length) {
                    if(a.arrival<0)a.arrival=tick;
                    r.status="arrived";
                } else if(flux.retained[i]<1e-9){r.status="opposed";r.phase="opposed";}
                else if(blocked[i]) {r.status="blocked";r.blockReason="connected capacity";}
                else {
                    r.speed=flux.retained[i]*(caps[i]==0?1:rate(Math.max(1,demand[i]),caps[i]));
                    if(r.demand==0)r.demand=1;
                    r.status=diverted[i]?"diverted":r.speed<1?"slowed":"moving";
                    futureOrMoving=true;
                    a.progress+=r.speed;
                    if(a.progress>=1-1e-12) {
                        a.index++;a.progress=0; // fractional remainder belongs to the edge just traversed
                        if(a.index+1==path.xs.length) {a.arrival=tick+1;r.status="arrived";}
                    }
                }
                r.currentX=path.xs.length>0?path.xs[a.index]:r.sourceX;
                r.currentY=path.ys.length>0?path.ys[a.index]:r.sourceY;
                r.arrivalTick=a.arrival;
                r.lengthPx=Math.max(0,path.xs.length-1);r.progressPx=a.index+a.progress;
                r.unwrappedPx=r.progressPx;r.signedSpeed=r.speed;r.signedTransfer=r.progressPx-priorProgress;
                if(path.xs.length>0) {
                    int next=Math.min(a.index+1,path.xs.length-1);
                    r.physicalX=r.currentX+(path.xs[next]-r.currentX)*a.progress;
                    r.physicalY=r.currentY+(path.ys[next]-r.currentY)*a.progress;
                } else {r.physicalX=r.sourceX;r.physicalY=r.sourceY;}
                if(a.arrival<0 && path.xs.length>0)outstanding=true;
                frame.add(r);
            }
            for(int j=0;j<boundaries.size();j++) {
                Boundary b=boundaries.get(j);Route r=new Route();r.type=b.type;
                r.pathX=b.xs;r.pathY=b.ys;r.departureTick=b.departure;
                int k=n+j;flux.describe(r,k);
                r.sourceX=(int)Math.round(b.xs[0]);r.sourceY=(int)Math.round(b.ys[0]);
                r.targetX=(int)Math.round(b.xs[b.xs.length-1]);r.targetY=(int)Math.round(b.ys[b.ys.length-1]);
                if(tick<b.departure){r.status="waiting";futureOrMoving=true;}
                else if(b.arrival>=0)r.status="arrived";
                else if(b.finished()) {r.status="arrived";b.arrival=tick;}
                else {
                    int q=boundaryDemand[j];
                    r.capacity=boundaryCap[j];r.demand=q;
                    double factor=q>r.capacity?0:rate(Math.max(1,q),r.capacity);
                    if(factor==0) {
                        r.status="blocked";r.blockReason=b.type==Type.BOUNDARY?"boundary capacity":"connected capacity";
                    } else {
                        double retained=flux.retained[k];
                        r.status=retained<1e-9?"opposed":factor*retained<1?"slowed":"moving";
                        r.signedTransfer=b.advance(factor,retained);
                        // The ebb driver keeps time under opposition, and can subsequently reverse and unlock.
                        if(retained>1e-9 || b.period>0)futureOrMoving=true;
                        r.signedSpeed=b.signedVelocity(factor)*retained;r.speed=Math.abs(r.signedSpeed);
                        if(b.finished()){r.status="arrived";b.arrival=tick+1;}
                    }
                    // Smooth ebb intentionally varies signed speed. Check steady capacity instead.
                    double throughput=factor*flux.retained[k];
                    if(throughput>0 && Math.abs(throughput-b.previousSpeed)<1e-8)b.steadyTicks++;
                    else b.steadyTicks=throughput>0?1:0;
                    b.previousSpeed=throughput;
                }
                double[] position=b.point(b.progress);r.physicalX=position[0];r.physicalY=position[1];
                r.currentX=(int)Math.round(r.physicalX);r.currentY=(int)Math.round(r.physicalY);
                r.circular=b.circular;r.closedLoop=b.circular;r.maxTurnDegrees=b.maxTurn;r.lengthPx=b.goal();r.progressPx=b.travelled();
                r.unwrappedPx=b.progress;r.periodTicks=b.period;r.completedCycles=b.cycles();
                if(b.period>0) {
                    r.motionMode="oscillate";
                    r.phase=b.arrival>=0?"complete":r.status.equals("waiting")?"waiting":r.status.equals("blocked")?"blocked":
                        r.signedSpeed>0?"outgoing":r.signedSpeed<0?"returning":"turnaround";
                }
                if(b.incompleteExcursion())r.status="drive complete";
                if("opposed".equals(r.status))r.phase="opposed";
                r.lapLengthPx=b.circular?b.length:0;
                r.laps=b.circular?(int)Math.floor((Math.abs(b.progress)+CONTACT_EPS)/b.length):0;
                r.smooth=b.circular && (b.period>0?r.completedCycles>=1:r.laps>=1) && b.steadyTicks>=8 && b.maxTurn<=25;
                r.arrivalTick=b.incompleteExcursion()?-1:b.arrival;if(b.arrival<0)outstanding=true;
                frame.add(r);
            }
            // An arrival changes the competing set, so past detour gates may be reconsidered.
            for(Track a:tracks) if(a.arrival==tick+1) {
                for(Track b:tracks)b.diversionGates.clear();
                break;
            }
            last=new Wave(frame,closures.size());
            last.tick=++tick;last.done=!outstanding || !futureOrMoving;
            return last;
        }
    }

    private static final class Visit {
        final int id,step; final Route route;
        Visit(int id,int step,Route r) {this.id=id;this.step=step;route=r;}
    }
    /** Relative order swapping across a gate identifies a crossing. No occupancy is transferred between the two lines. */
    private static boolean shared(Gate gate,Visit a,Visit b,int size) {
        if(a.id==b.id) return true;
        int[] ap=gate.across(a.route),bp=gate.across(b.route);
        if(Math.abs(ap[a.step]-bp[b.step])>=size) return false;
        int da=gate.forward(a.route,a.step),db=gate.forward(b.route,b.step);
        int sample=Math.max(3,2*size);
        int a0=ap[clamp(a.step-da*sample,ap.length)],a1=ap[clamp(a.step+da*sample,ap.length)];
        int b0=bp[clamp(b.step-db*sample,bp.length)],b1=bp[clamp(b.step+db*sample,bp.length)];
        return (long)(a0-b0)*(a1-b1)>=0;
    }
    private static int clamp(int index,int n) {return Math.max(0,Math.min(n-1,index));}
    private static final class Gate {
        final boolean horizontalTravel;final int capacity;
        Gate(boolean horizontalTravel,int capacity) {this.horizontalTravel=horizontalTravel;this.capacity=capacity;}
        int[] across(Route r){return horizontalTravel?r.ys:r.xs;}
        int forward(Route r,int j){int[] along=horizontalTravel?r.xs:r.ys;return Integer.compare(along[j],along[j-1]);}
    }

    private static final class Graph {
        final PixelField f;
        final int size,pitch,near,far,ox,oy,w,h;
        final int[] gateRight,gateDown;
        final BitSet clear;
        final List<Gate> gates=new ArrayList<>();
        Graph(PixelField f,int size,int pitch,int minX,int minY,int maxX,int maxY) {
            this.f=f;this.size=size;this.pitch=pitch;near=(size-1)/2;far=size-near-1;
            ox=minX;oy=minY;w=maxX-minX+1;h=maxY-minY+1;
            gateRight=new int[w*h];gateDown=new int[w*h];
            boolean[] wallsRight=new boolean[w*h],wallsDown=new boolean[w*h];
            for(int x=0;x<w-1;x++) buildSlice(x,true,wallsRight);
            for(int y=0;y<h-1;y++) buildSlice(y,false,wallsDown);
            // A centre is legal if every footprint pixel is valid and it straddles no supported wall.
            // Integral planes make clearance independent of square area.
            int[] missing=prefix((x,y)->!f.valid(ox+x,oy+y));
            int[] right=prefix((x,y)->wallsRight[y*w+x]);
            int[] down=prefix((x,y)->wallsDown[y*w+x]);
            clear=new BitSet(w*h);
            for(int y=near;y<h-far;y++) for(int x=near;x<w-far;x++) {
                int l=x-near,t=y-near;
                if(sum(missing,l,t,size,size)==0 && sum(right,l,t,size-1,size)==0 && sum(down,l,t,size,size-1)==0) clear.set(y*w+x);
            }
        }

        interface Cell {boolean get(int x,int y);}
        int[] prefix(Cell c) {
            int[] p=new int[(w+1)*(h+1)];
            for(int y=0;y<h;y++) {
                int row=0;
                for(int x=0;x<w;x++) {if(c.get(x,y))row++;p[(y+1)*(w+1)+x+1]=p[y*(w+1)+x+1]+row;}
            }
            return p;
        }
        int sum(int[] p,int x,int y,int width,int height) {
            int step=w+1,i=y*step+x,j=i+height*step;
            return p[j+width]-p[j]-p[i+width]+p[i];
        }
        int offset(boolean horizontal,int fixed,int slot){return horizontal?slot*w+fixed:fixed*w+slot;}
        void buildSlice(int fixed,boolean horizontal,boolean[] walls) {
            PixelField.checkCancelled();
            int n=horizontal?h:w;
            boolean[] pass=new boolean[n];
            for(int i=0;i<n;i++) {
                int x=ox+(horizontal?fixed:i),y=oy+(horizontal?i:fixed);
                int nx=x+(horizontal?1:0),ny=y+(horizontal?0:1);
                pass[i]=f.linked(x,y,nx,ny);
                // Explicit mask holes have physical extent even without enough RGB evidence for a seam.
                if(!f.valid(x,y) || !f.valid(nx,ny)) walls[offset(horizontal,fixed,i)]=true;
            }
            int support=Math.min(6,Math.max(2,size));
            for(int i=0;i<n;) {
                int end=i+1;while(end<n && pass[end]==pass[i])end++;
                if(!pass[i] && end-i>=support)
                    for(int j=i;j<end;j++)walls[offset(horizontal,fixed,j)]=true;
                i=end;
            }
            for(int i=0;i<n;) {
                int end=i+1;while(end<n && pass[end]==pass[i])end++;
                if(pass[i] && i>0 && end<n && walls[offset(horizontal,fixed,i-1)] && walls[offset(horizontal,fixed,end)]) {
                    int cap=capacity(end-i,size,pitch);
                    if(cap>0) {
                        gates.add(new Gate(horizontal,cap));
                        int[] tags=horizontal?gateRight:gateDown;
                        for(int j=i;j<end;j++)tags[offset(horizontal,fixed,j)]=gates.size();
                    } else for(int j=i;j<end;j++)walls[offset(horizontal,fixed,j)]=true;
                }
                i=end;
            }
        }
        int portal(int x,int y,int nx,int ny) {
            return x!=nx?gateRight[(y-oy)*w+Math.min(x,nx)-ox]:gateDown[(Math.min(y,ny)-oy)*w+x-ox];
        }
        int idx(int x,int y) {
            if(x<ox || y<oy || x>=ox+w || y>=oy+h)return -1;
            return (y-oy)*w+x-ox;
        }

        Route shortest(int[] origin,int[] target,Set<Integer> closed,Map<Integer,Integer> reservations) {
            Route r=new Route(); r.sourceX=origin[0];r.sourceY=origin[1];r.targetX=target[0];r.targetY=target[1];
            int start=idx(origin[0],origin[1]),goal=idx(target[0],target[1]);
            r.status="no open path";
            if(start<0||goal<0||!clear.get(start)||!clear.get(goal)) return r;
            int[] pred=new int[w*h],queue=new int[w*h],cost=new int[w*h],depth=new int[w*h];Arrays.fill(pred,-1);
            long[] straight=new long[w*h];
            long directionX=target[0]-origin[0],directionY=target[1]-origin[1];
            int head=0,tail=1;queue[0]=start;pred[start]=start;
            while(head<tail) {
                if((head&1023)==0) PixelField.checkCancelled();
                int i=queue[head++],x=ox+i%w,y=oy+i/w;
                if(i==goal) break;
                for(int d=0;d<4;d++) {
                    int nx=x+SquareWalker.DX[d],ny=y+SquareWalker.DY[d],j=idx(nx,ny);
                    if(j<0 || !clear.get(j) || !f.linked(x,y,nx,ny)) continue;
                    int gate=portal(x,y,nx,ny);
                    if(closed.contains(gate))continue;
                    int nc=cost[i]+(gate==0?0:reservations.getOrDefault(gate,0));
                    long ns=straight[i]+Math.abs((nx-origin[0])*directionY-(ny-origin[1])*directionX);
                    if(pred[j]!=-1) {
                        if(depth[j]==depth[i]+1 && (nc<cost[j] || (nc==cost[j] && ns<straight[j]))) {
                            pred[j]=i;cost[j]=nc;straight[j]=ns;
                        }
                        continue;
                    }
                    pred[j]=i;depth[j]=depth[i]+1;cost[j]=nc;straight[j]=ns;queue[tail++]=j;
                }
            }
            if(pred[goal]<0) return r;
            r.xs=new int[depth[goal]+1];r.ys=new int[r.xs.length];
            for(int j=r.xs.length-1,i=goal;j>=0;j--,i=pred[i]) {r.xs[j]=ox+i%w;r.ys[j]=oy+i/w;}
            r.status="open";r.speed=1;r.demand=1;return r;
        }
    }
}
