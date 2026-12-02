package au.com.progen3d.fitlab;

import java.util.Arrays;

/** Measures transferred arclength, independently from instantaneous velocity and route status. */
public final class CounterflowTest {
    private static final int N=51;
    private static final double EPS=1e-8;
    private static int checks;
    private static void require(boolean yes,String why){checks++;if(!yes)throw new AssertionError(why);}
    private static void near(double a,double b,String why){require(Math.abs(a-b)<EPS,why+" expected "+b+" got "+a);}
    private static OutwardFlow.Clock clock(int[][] starts,int[][] ends){
        int[] rgb=new int[N*N];Arrays.fill(rgb,0xff888888);
        return OutwardFlow.clock(new PixelField(N,N,rgb,null,12),starts,ends,new int[starts.length],1,1,0,0,N-1,N-1);
    }
    private static OutwardFlow.Clock clock(){return clock(new int[0][2],new int[0][2]);}
    private static double[][] ring(boolean reversed){
        double[][] xy=new double[2][97];
        for(int i=0;i<96;i++) {
            double a=2*Math.PI*i/96*(reversed?-1:1);
            xy[0][i]=25+12*Math.cos(a);xy[1][i]=25+12*Math.sin(a);
        }
        xy[0][96]=xy[0][0];xy[1][96]=xy[1][0];return xy;
    }
    private static void attach(OutwardFlow.Clock c,OutwardFlow.Type t,boolean reverse,int period){
        double[][] xy=ring(reverse);c.withCircle(t,xy[0],xy[1],0,2,period);
    }
    private static void pureAndResidual(OutwardFlow.Type type,boolean reverse){
        for(int majority:new int[]{1,2}) {
            OutwardFlow.Clock c=clock();
            for(int i=0;i<majority;i++)attach(c,type,reverse,0);
            attach(c,type,!reverse,0);
            // A comparison flow on the other channel must continue through the same physical source.
            attach(c,type==OutwardFlow.Type.CONNECTED?OutwardFlow.Type.BOUNDARY:OutwardFlow.Type.CONNECTED,reverse,0);
            OutwardFlow.Wave w=c.next();double orientedSum=0;
            for(int i=0;i<=majority;i++){
                OutwardFlow.Route r=w.routes.get(i);
                double expected=i==majority?0:(majority-1)/(double)majority;
                double cancel=1-expected;
                require(r.opposingDemand==(i==majority?majority:1),"identified source count");
                near(r.cancelledFraction,cancel,"proportional counterflow");
                near(r.requestedSignedSpeed,1,"raw demand before local cancellation");
                near(r.signedTransfer,expected,"residual actual displacement");
                near(r.unwrappedPx,expected,"source arclength moved by residual");
                if(expected==0)require(r.status.equals("opposed") && r.phase.equals("opposed"),"fully opposed state");
                orientedSum+=(i==majority?-1:1)*r.signedTransfer;
            }
            near(orientedSum,majority-1,"signed transfer conserved");
            OutwardFlow.Route independent=w.routes.get(majority+1);
            require(independent.opposingDemand==0,"other class ignores opposition");
            near(independent.signedTransfer,1,"other class proceeds independently");
        }
    }
    private static void meeting(boolean graphRoutes){
        int[][] starts={{10,18},{31,18}},ends={{31,18},{10,18}};
        OutwardFlow.Clock c=graphRoutes?clock(starts,ends):clock();
        if(!graphRoutes)for(int i=0;i<2;i++)c.withBoundary(new double[]{starts[i][0],ends[i][0]},new double[]{18,18},0);
        OutwardFlow.Wave w;
        do {
            w=c.next();OutwardFlow.Route a=w.routes.get(0),b=w.routes.get(1);
            require(a.physicalX<=b.physicalX,"head-on fronts cannot swap positions");
            if(!w.done){near(a.signedTransfer,1,"unopposed eastward approach");near(b.signedTransfer,1,"unopposed westward approach");}
            require(w.tick<=12,"settled head-on front terminates pulse stepping");
        }while(!w.done);
        for(OutwardFlow.Route r:w.routes){
            near(r.signedTransfer,0,"equal approaching front cancelled");require(r.opposingDemand==1,"one opposing front");
            require(r.arrivalTick<0 && r.status.equals("opposed"),"unresolved steady collision");
        }
    }
    private static void clearCrossing(){
        for(double theta:new double[]{.1,25,90,155,179.9}){
            double a=Math.toRadians(theta),dx=6*Math.cos(a),dy=6*Math.sin(a);
            OutwardFlow.Clock c=clock();
            c.withBoundary(new double[]{19,31},new double[]{25,25},0);
            c.withBoundary(new double[]{25-dx,25+dx},new double[]{25-dy,25+dy},0);
            OutwardFlow.Wave w;
            do {
                w=c.next();for(OutwardFlow.Route r:w.routes){
                    require(r.opposingDemand==0,"a crossing angle of "+theta+" does not share a span");
                    near(r.signedTransfer,1,"same-class geometric crossing unit transfer at "+theta+" tick="+w.tick);
                }
            }while(!w.done);
            require(w.tick==12,"separate crossing finishes without a speed penalty");
        }
    }
    private static void unequalOppositeDrives(OutwardFlow.Type t,boolean reverse) {
        OutwardFlow.Clock c=clock();
        attach(c,t,reverse,0);attach(c,t,!reverse,32);
        OutwardFlow.Wave w=c.next();OutwardFlow.Route steady=w.routes.get(0),osc=w.routes.get(1);
        double firstSegment=(1-Math.cos(Math.PI/16))/(Math.PI/16);
        near(osc.requestedSignedSpeed,firstSegment,"integrated first drive request");
        near(steady.signedTransfer,1-firstSegment,"only differential transfers");
        near(osc.signedTransfer,0,"weaker opposite request cancels");
        near(steady.cancelledFraction,firstSegment,"fraction removed from stronger source");
    }
    private static void symmetricOscillation(OutwardFlow.Type t) {
        OutwardFlow.Clock equal=clock();
        attach(equal,t,false,32);attach(equal,t,true,32);
        OutwardFlow.Wave w;
        do {
            w=equal.next();for(OutwardFlow.Route r:w.routes) {
                near(r.unwrappedPx,0,"opposed oscillators hold their common source");
                near(r.signedTransfer,0,"all equal opposite drives cancel");
                require(r.cancelledFraction>1-EPS,"cancelled fraction measured from nonzero drive");
            }
            require(w.tick<=64,"opposed oscillating cycles terminate");
        }while(!w.done);
        require(w.tick==64,"two elapsed cycles remain observable under cancellation");
        for(OutwardFlow.Route r:w.routes) {
            require(r.completedCycles==2 && r.status.equals("drive complete") && r.arrivalTick<0,
                    "completed drivers with zero displacement report no physical arrival");
            near(r.progressPx,0,"zero actual distance travelled");
        }
        OutwardFlow.Clock free=clock();attach(free,t,false,32);
        int negative=0;double signedSum=0;
        for(int tick=1;tick<=32;tick++){
            OutwardFlow.Route r=free.next().routes.get(0);
            if(tick==16 || tick==32)near(r.signedSpeed,0,"zero instantaneous speed at reversal");
            if(tick==8)near(r.signedSpeed,1,"full forward drive");
            if(tick==24)near(r.signedSpeed,-1,"full reverse drive");
            if(r.signedTransfer<0)negative++;
            signedSum+=r.signedTransfer;
        }
        require(negative==16,"16 integrated negative transfers after turnaround");near(signedSum,0,"full return unopposed");
    }
    public static void main(String[] args){
        for(OutwardFlow.Type t:OutwardFlow.Type.values()){
            for(boolean reverse:new boolean[]{false,true}){pureAndResidual(t,reverse);unequalOppositeDrives(t,reverse);}
            symmetricOscillation(t);
        }
        meeting(false);meeting(true);clearCrossing();System.out.println(checks+" signed counterflow checks passed");
    }
}
