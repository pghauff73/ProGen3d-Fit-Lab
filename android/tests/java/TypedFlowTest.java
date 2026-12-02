package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Independent tests for timed RGB-connectivity and measured-boundary flow lanes. */
public final class TypedFlowTest {
    private static final int W = 39, H = 43;
    private static final double EPS = 1e-8;
    private static int checks;

    private static void check(boolean pass, String message) {
        checks++;
        if (!pass) throw new AssertionError(message);
    }

    private static void near(double actual, double expected, String message) {
        check(Double.isFinite(actual) && Math.abs(actual-expected) < EPS,
              message + " expected=" + expected + " actual=" + actual);
    }

    private static PixelField field(boolean gate) {
        int[] colors = new int[W*H];
        Arrays.fill(colors,0xff777777);
        boolean[] mask = new boolean[W*H];
        Arrays.fill(mask,true);
        if (gate) {
            // The only opening is ten pixels wide. A 7x7 square with pitch 3 has two lanes.
            for (int y=0; y<H; y++) mask[y*W+19] = y>=5 && y<15;
        }
        return new PixelField(W,H,colors,mask,12);
    }

    private static OutwardFlow.Clock clock(boolean gate, int[][] sources, int[][] targets, int... starts) {
        return OutwardFlow.clock(field(gate),sources,targets,starts,gate ? 7 : 1,
                                 gate ? 3 : 1,0,0,W-1,H-1);
    }

    private static OutwardFlow.Clock emptyClock() {
        return clock(false,new int[0][2],new int[0][2]);
    }

    private static void clear(OutwardFlow.Route r, String reason) {
        check(r.blockedBy < 0, reason + " unexpectedly identified peer " + r.blockedBy);
        check(!"type-blocked".equals(r.status),reason + " cross-type block");
    }

    private static void independentCrossing(double dx, double dy) {
        // Connected (1,1)->(2,1) and a measured unit segment meet at (1.5,1) halfway
        // through the tick. Type information comes from the input, independently of angle.
        OutwardFlow.Clock c = clock(false,new int[][]{{1,1}},new int[][]{{2,1}},0);
        c.withBoundary(new double[]{1.5-dx/2,1.5+dx/2},new double[]{1-dy/2,1+dy/2},0);
        OutwardFlow.Wave w = c.next();
        check(w.routes.size()==2 && w.done,"two fronts finish a unit step");
        OutwardFlow.Route connected = w.routes.get(0), boundary = w.routes.get(1);
        check(connected.type==OutwardFlow.Type.CONNECTED && boundary.type==OutwardFlow.Type.BOUNDARY,
              "persistent supplied flow types");
        for (OutwardFlow.Route r : w.routes) {
            clear(r,"mixed crossing");
            check(r.arrivalTick==1,"mixed crossing changed arrival");
        }
        near(connected.physicalX,2,"connected endpoint");
        near(boundary.physicalX,1.5+dx/2,"measured subpixel destination x");
        near(boundary.physicalY,1+dy/2,"measured subpixel destination y");
    }

    private static void sameTypeCrossings() {
        OutwardFlow.Clock c = clock(false,new int[][]{{1,2},{2,1}},new int[][]{{3,2},{2,3}},0,0);
        for (OutwardFlow.Route r : c.next().routes) {
            near(r.physicalX,2,"same-type connected crossing x");
            near(r.physicalY,2,"same-type connected crossing y");
            clear(r,"connected crossing");
        }
        for (OutwardFlow.Route r : c.next().routes) check(r.arrivalTick==2,"unchanged connected solo time");

        for (double a : new double[]{15,45,90,120}) {
            double dx=Math.cos(Math.toRadians(a)),dy=Math.sin(Math.toRadians(a));
            OutwardFlow.Clock measured=emptyClock();
            double cx=2.25,cy=2.25;
            measured.withBoundary(new double[]{cx-.5,cx+.5},new double[]{cy,cy},0);
            measured.withBoundary(new double[]{cx-.5*dx,cx+.5*dx},new double[]{cy-.5*dy,cy+.5*dy},0);
            for (OutwardFlow.Route r : measured.next().routes) {
                clear(r,"same-type boundary crossing at "+a+" degrees");
                check(r.type==OutwardFlow.Type.BOUNDARY && r.arrivalTick==1,"boundary crossing solo time");
            }
        }
    }

    private static void bentMotionAndRelease() {
        OutwardFlow.Clock c=clock(false,new int[][]{{1,1}},new int[][]{{2,1}},0);
        // The measured trace goes around a bend at (1.5,1); the polyline has length 2.
        c.withBoundary(new double[]{1.5,1.5,3},new double[]{.5,1,1},0);
        OutwardFlow.Wave w=c.next();
        check(w.routes.get(0).arrivalTick==1,"bend crossing leaves connected travel intact");
        near(w.routes.get(1).physicalX,2,"one arc-length unit around a bend");
        near(w.routes.get(1).physicalY,1,"bend y");
        near(w.routes.get(1).speed,1,"unimpeded constant boundary speed");
        check(c.next().routes.get(1).arrivalTick==2,"two units around a bend in two ticks");

        OutwardFlow.Clock stagger=emptyClock();
        stagger.withBoundary(new double[]{1,5},new double[]{1,1},0);
        stagger.withBoundary(new double[]{1,5},new double[]{1,1},5);
        OutwardFlow.Wave latest=null;
        for(int i=0;i<9;i++) {
            latest=stagger.next();
            for(OutwardFlow.Route r:latest.routes) clear(r,"staggered traces");
            if(i<5)check("waiting".equals(latest.routes.get(1).status),"future trace holds no lane");
        }
        check(latest.done && latest.routes.get(0).arrivalTick==4 && latest.routes.get(1).arrivalTick==9,
              "temporally separated traces both travel at solo speed");
    }

    private static List<OutwardFlow.Wave> history(int connectedCount,int boundaryCount,boolean reverse,boolean boundaryReverse) {
        int[][] sources=new int[connectedCount][2],targets=new int[connectedCount][2];
        int left=reverse ? 31 : 7, right=reverse ? 7 : 31;
        for(int i=0;i<connectedCount;i++) {
            sources[i]=new int[]{left,10}; targets[i]=new int[]{right,10};
        }
        OutwardFlow.Clock c=clock(true,sources,targets,new int[connectedCount]);
        for(int i=0;i<boundaryCount;i++) c.withBoundary(new double[]{boundaryReverse ? 31 : 7,boundaryReverse ? 7 : 31},
                                                        new double[]{10,10},0);
        List<OutwardFlow.Wave> frames=new ArrayList<>();
        do {
            check(frames.size()<150,"flow timeline terminates");
            frames.add(c.next());
        } while(!frames.get(frames.size()-1).done);
        return frames;
    }

    private static OutwardFlow.Route at(List<OutwardFlow.Wave> frames,int frame,int route) {
        return frames.get(Math.min(frame,frames.size()-1)).routes.get(route);
    }

    private static void sameState(OutwardFlow.Route mixed,OutwardFlow.Route alone,boolean afterArrival,String label) {
        check(mixed.type==alone.type && mixed.status.equals(alone.status),
              label+" status mixed="+mixed.status+" alone="+alone.status);
        check(mixed.arrivalTick==alone.arrivalTick,label+" arrival");
        // A solo clock ends on the movement that reached its goal. At later mixed
        // ticks that participant is stationary and has already released its load.
        if (afterArrival) {
            near(mixed.speed,0,label+" released front");
        } else {
            check(mixed.demand==alone.demand && mixed.capacity==alone.capacity,label+" per-type load/capacity");
            near(mixed.speed,alone.speed,label+" speed");
        }
        near(mixed.physicalX,alone.physicalX,label+" physical x");
        near(mixed.physicalY,alone.physicalY,label+" physical y");
    }

    private static void cohortMatrix(int nc,int nb,boolean reverse,boolean boundaryReverse) {
        List<OutwardFlow.Wave> mixed=history(nc,nb,reverse,boundaryReverse);
        List<OutwardFlow.Wave> c=history(nc,0,reverse,boundaryReverse), b=history(0,nb,reverse,boundaryReverse);
        boolean connectedSlowed=false,boundarySlowed=false;
        for(int t=0;t<mixed.size();t++) {
            for(int i=0;i<nc;i++) {
                OutwardFlow.Route r=at(mixed,t,i);
                sameState(r,at(c,t,i),t>=c.size() && r.arrivalTick>=0,"connected["+i+"] tick "+(t+1));
                if(r.speed>0&&r.speed<1)connectedSlowed=true;
            }
            for(int i=0;i<nb;i++) {
                OutwardFlow.Route r=at(mixed,t,nc+i);
                sameState(r,at(b,t,i),t>=b.size() && r.arrivalTick>=0,"boundary["+i+"] tick "+(t+1));
                if(r.speed>0&&r.speed<1)boundarySlowed=true;
            }
        }
        OutwardFlow.Wave end=mixed.get(mixed.size()-1);
        for(int i=0;i<nc;i++)check((end.routes.get(i).arrivalTick>=0)==(nc<=2),"connected aperture admission");
        for(int i=0;i<nb;i++)check((end.routes.get(nc+i).arrivalTick>=0)==(nb<=2),"measured shared-run admission");
        if(nc==2)check(connectedSlowed,"two region lanes slow in the two-lane opening");
        if(nb==2)check(boundarySlowed,"two same-class measured lanes slow along shared support");
    }

    public static void main(String[] args) {
        for(double a:new double[]{.05,15,25,45,90,119,165,180}) {
            independentCrossing(Math.cos(Math.toRadians(a)),Math.sin(Math.toRadians(a)));
        }
        sameTypeCrossings();
        bentMotionAndRelease();
        for(boolean reverse:new boolean[]{false,true}) {
            cohortMatrix(2,1,reverse,reverse);
            cohortMatrix(1,2,reverse,reverse);
            cohortMatrix(3,1,reverse,reverse);
            cohortMatrix(1,3,reverse,reverse);
            cohortMatrix(3,3,reverse,reverse);
            cohortMatrix(3,1,reverse,!reverse);
            cohortMatrix(1,3,reverse,!reverse);
        }
        System.out.println(checks+" typed-flow checks passed");
    }
}
