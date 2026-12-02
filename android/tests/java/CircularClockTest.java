package au.com.progen3d.fitlab;

import java.io.BufferedWriter;
import java.io.IOException;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.Locale;

/** Replays measured source-coordinate rings on the production tick clock. */
public final class CircularClockTest {
    private static final int W=61, H=53;
    private static final double X=30.25, Y=26.25, R=12.5, EPS=1e-7;
    private static int checks;

    private static void check(boolean value,String message) {
        checks++;
        if(!value)throw new AssertionError(message);
    }
    private static void near(double actual,double want,String message) {
        check(Double.isFinite(actual) && Math.abs(actual-want)<EPS,message+" expected "+want+" got "+actual);
    }
    private static OutwardFlow.Clock clock(int[][] starts,int[][] ends) {
        int[] rgb=new int[W*H];Arrays.fill(rgb,0xff777777);
        return OutwardFlow.clock(new PixelField(W,H,rgb,null,12),starts,ends,new int[starts.length],1,1,0,0,W-1,H-1);
    }
    private static OutwardFlow.Clock clock(){return clock(new int[0][2],new int[0][2]);}
    private static double[][] ring(boolean reverse) {
        int sides=128;
        double[][] xy=new double[2][sides+1];
        for(int i=0;i<sides;i++) {
            double angle=2*Math.PI*i/sides*(reverse?-1:1);
            xy[0][i]=X+R*Math.cos(angle);xy[1][i]=Y+R*Math.sin(angle);
        }
        xy[0][sides]=xy[0][0];xy[1][sides]=xy[1][0];
        return xy;
    }
    private static void record(Writer writer,String scenario,OutwardFlow.Wave wave) throws IOException {
        if(writer==null)return;
        for(int id=0;id<wave.routes.size();id++) {
            OutwardFlow.Route r=wave.routes.get(id);
            writer.write(String.format(Locale.ROOT,
                "%s,%d,%s,%d,%.8f,%.8f,%d,%.8f,%s,%s,%.8f,%.8f,%d,%d,%d,%d%n",
                scenario,wave.tick,r.type,id,r.physicalX,r.physicalY,r.laps,r.speed,r.status,r.phase,
                r.signedSpeed,r.unwrappedPx,r.completedCycles,r.periodTicks,r.demand,r.capacity));
        }
    }
    private static void shapeControls() {
        boolean rejected=false;
        try {clock().withCircle(new double[]{9,15,15,9},new double[]{9,9,15,15},0,2);}
        catch(IllegalArgumentException expected){rejected=true;}
        check(rejected,"an open trace cannot be replayed as an observed loop");
        OutwardFlow.Clock square=clock().withCircle(new double[]{8,32,32,8,8},new double[]{8,8,32,32,8},0,2);
        OutwardFlow.Wave w;
        do {
            w=square.next();
            check(!w.routes.get(0).smooth,"90-degree corners cannot be reported as smooth");
            check(w.tick<=192,"square trace terminates");
        }while(!w.done);
        check(w.routes.get(0).laps==2,"square completes two circuits");
    }
    private static void calm(Writer writer,String scenario,int nb,int nc,boolean reverse) throws IOException {
        double[][] xy=ring(reverse);
        OutwardFlow.Clock c=clock();
        for(int k=0;k<nb+nc;k++)
            c.withCircle(k<nb?OutwardFlow.Type.BOUNDARY:OutwardFlow.Type.CONNECTED,xy[0],xy[1],0,2);
        OutwardFlow.Wave w;
        do {
            w=c.next();
            record(writer,scenario,w);
            check(w.tick<=240,"calm replay terminates");
            for(int id=0;id<w.routes.size();id++) {
                OutwardFlow.Route r=w.routes.get(id);
                int count=id<nb?nb:nc;
                check(r.type==(id<nb?OutwardFlow.Type.BOUNDARY:OutwardFlow.Type.CONNECTED),"typed source is preserved");
                if(count>2) {
                    check("blocked".equals(r.status),"excess local load stops its own type");
                    near(r.speed,0,"saturated speed");
                    near(r.physicalX,xy[0][0],"saturated location x");near(r.physicalY,xy[1][0],"saturated location y");
                } else if(r.arrivalTick<0) {
                    near(r.speed,count==1?1:2.0/3,"class-specific arc speed");
                    check(Math.abs(Math.hypot(r.physicalX-X,r.physicalY-Y)-R)<.006,"motion stays on measured polygon");
                    if(r.laps>=1)check(r.smooth,"one full source-supported smooth orbit");
                }
            }
        }while(!w.done);
        for(int id=0;id<w.routes.size();id++) {
            OutwardFlow.Route r=w.routes.get(id);
            int count=id<nb?nb:nc;
            int want=(int)Math.ceil(2*r.lapLengthPx*(count==1?1:1.5));
            check(count>2?r.arrivalTick<0:r.arrivalTick==want,scenario+" finite arrival or stalled");
            check(r.laps==(count>2?0:2),"traversed lap count");
            near(r.physicalX,xy[0][0],"closed seam x");near(r.physicalY,xy[1][0],"closed seam y");
        }
    }
    private static void ebb(Writer writer,String scenario,int period,int count,boolean reverse,OutwardFlow.Type type) throws IOException {
        double[][] xy=ring(reverse);OutwardFlow.Clock c=clock();
        for(int k=0;k<count;k++)c.withCircle(type,xy[0],xy[1],0,3,period);
        OutwardFlow.Wave w;
        double previous=0, previousX=xy[0][0],previousY=xy[1][0],maxExcursion=0;
        boolean positive=false,negative=false;
        double factor=count==1?1:2.0/3;
        int wallPeriod=(int)Math.round(period/factor);
        do {
            w=c.next();record(writer,scenario,w);OutwardFlow.Route r=w.routes.get(0);
            check(w.tick<=3*wallPeriod,"ebb terminates after requested complete periods");
            check(r.periodTicks==period,"period is measured in ticks");
            double delta=r.unwrappedPx-previous;
            double phaseTime=Math.min(w.tick*factor,3.0*period);
            double omega=2*Math.PI/period;
            near(r.unwrappedPx,(1-Math.cos(omega*phaseTime))/omega,"exact integrated signed arc");
            near(r.signedSpeed,factor*Math.sin(omega*phaseTime),"instantaneous signed velocity");
            check(Math.abs(delta)<=factor+EPS,"one tick cannot exceed congestion-adjusted peak rate");
            check(Math.hypot(r.physicalX-previousX,r.physicalY-previousY)<=Math.abs(delta)+EPS,
                  "chord cannot exceed actual travelled arc");
            positive|=delta>EPS;negative|=delta< -EPS;maxExcursion=Math.max(maxExcursion,Math.abs(r.unwrappedPx));
            if(w.tick%wallPeriod==0) {
                near(r.unwrappedPx,0,"zero net arc per complete cycle");
                near(r.physicalX,xy[0][0],"cycle returns to origin x");near(r.physicalY,xy[1][0],"cycle returns to origin y");
                check(r.completedCycles==w.tick/wallPeriod,"true elapsed cycle count");
            }
            for(OutwardFlow.Route other:w.routes) {
                near(other.unwrappedPx,r.unwrappedPx,"coherent movement of identical sources");
                near(other.signedSpeed,r.signedSpeed,"identical per-type pressure and pace");
            }
            previous=r.unwrappedPx;previousX=r.physicalX;previousY=r.physicalY;
        }while(!w.done);
        check(positive && negative && maxExcursion>.1,"ebb actually moves away and returns");
        check(w.tick==3*wallPeriod && w.routes.get(0).arrivalTick==w.tick,"finite cycle request complete");
    }
    /** Each returning sample must visit the same source point it occupied while advancing. */
    private static void retraceBothWindings(OutwardFlow.Type type,int sameTypeCount) {
        int period=32, wallPeriod=sameTypeCount==1?period:48;
        double[][] forward=ring(false),reverse=ring(true);
        OutwardFlow.Clock ccw=clock(),cw=clock();
        for(int i=0;i<sameTypeCount;i++) {
            ccw.withCircle(type,forward[0],forward[1],0,2,period);
            cw.withCircle(type,reverse[0],reverse[1],0,2,period);
        }
        double[][][] points=new double[2][wallPeriod+1][2];
        for(int direction=0;direction<2;direction++) {
            points[direction][0][0]=forward[0][0];points[direction][0][1]=forward[1][0];
        }
        for(int tick=1;tick<=2*wallPeriod;tick++) {
            OutwardFlow.Route q=ccw.next().routes.get(0),r=cw.next().routes.get(0);
            near(q.physicalX,r.physicalX,"reversed trajectory mirror x");
            near(q.physicalY+r.physicalY,2*Y,"reversed trajectory mirror y");
            int phase=tick%wallPeriod;
            for(int direction=0;direction<2;direction++) {
                OutwardFlow.Route route=direction==0?q:r;
                if(tick<=wallPeriod && phase>0) {
                    points[direction][phase][0]=route.physicalX;points[direction][phase][1]=route.physicalY;
                }
                int reference=phase>wallPeriod/2?wallPeriod-phase:phase;
                if(phase>wallPeriod/2 || tick>=wallPeriod) {
                    near(route.physicalX,points[direction][reference][0],"revisit same outward x during return or next cycle");
                    near(route.physicalY,points[direction][reference][1],"revisit same outward y during return or next cycle");
                }
            }
        }
    }
    private static void openCounterflow() {
        OutwardFlow.Clock c=clock(new int[][]{{9,9}},new int[][]{{29,9}});
        c.withBoundary(new double[]{29,9},new double[]{9,9},0);
        OutwardFlow.Wave w;
        do {
            w=c.next();
            near(w.routes.get(0).physicalX,9+w.tick,"connected flow goes east");
            near(w.routes.get(1).physicalX,29-w.tick,"opposite boundary flow goes west");
        }while(!w.done);
        check(w.tick==20,"opposite classes pass through each other without delay");
    }
    private static void run(Writer w) throws IOException {
        if(w!=null)w.write("scenario,tick,type,id,x,y,lap,speed,status,phase,signedSpeed,unwrappedPx,completedCycles,periodTicks,demand,capacity\n");
        shapeControls();openCounterflow();
        for(OutwardFlow.Type type:OutwardFlow.Type.values()) {
            retraceBothWindings(type,1);retraceBothWindings(type,2);
        }
        calm(w,"calm",0,1,false);calm(w,"calm_reverse",1,0,true);
        calm(w,"same_saturation",3,0,false);calm(w,"mixed_minority",3,1,false);
        calm(w,"mixed_reverse",1,3,true);calm(w,"coherent_pair",2,1,true);
        ebb(w,"ebb",48,1,false,OutwardFlow.Type.CONNECTED);ebb(w,"ebb_pair",48,2,true,OutwardFlow.Type.BOUNDARY);
        ebb(null,"short_period",4,1,true,OutwardFlow.Type.BOUNDARY);ebb(null,"odd_period",17,1,false,OutwardFlow.Type.CONNECTED);
        System.out.println(checks+" circular clock replay checks passed");
    }
    public static void main(String[] args) throws IOException {
        if(args.length==0)run(null);
        else try(BufferedWriter writer=Files.newBufferedWriter(Paths.get(args[0]),StandardCharsets.UTF_8)){run(writer);}
    }
}
