package au.com.progen3d.fitlab;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;

/** Replays the v11 original-photo trace and exact opening fixtures from the Fit Lab flow plan. */
public final class WalkerFlowTest {
    private static int checks;
    private static void check(boolean ok,String reason) {
        if(!ok)throw new AssertionError(reason);
        checks++;
    }
    private static PixelField flat(int w,int h,boolean[] valid) {
        int[] argb=new int[w*h];Arrays.fill(argb,0xff909090);return new PixelField(w,h,argb,valid,12);
    }
    private static int[] orient(int x,int y,boolean rotate) {return rotate?new int[]{42-y,x}:new int[]{x,y};}

    private static void door(int gap,int demand,boolean bypass,boolean rotate,int[] lengths,double speed,String expected) {
        int w=rotate?43:39,h=rotate?39:43;
        boolean[] mask=new boolean[w*h];Arrays.fill(mask,true);
        for(int y=0;y<43;y++) {
            int lower=10-gap/2;
            boolean open=(y>=lower && y<lower+gap)||(bypass && y>=21 && y<37);
            int[] p=orient(19,y,rotate);mask[p[1]*w+p[0]]=open;
        }
        int[] ys={10,9,11};
        int[][] sources=new int[demand][],targets=new int[demand][];
        for(int i=0;i<demand;i++) {sources[i]=orient(7,ys[i],rotate);targets[i]=orient(31,10,rotate);}
        OutwardFlow.Wave wave=OutwardFlow.route(flat(w,h,mask),sources,targets,7,3,0,0,w-1,h-1);
        for(int i=0;i<demand;i++) {
            OutwardFlow.Route r=wave.routes.get(i);
            String desc="gap="+gap+" demand="+demand+" rotate="+rotate+" bypass="+bypass;
            check(r.status.equals(expected),desc+" status "+r.status);
            check(r.xs.length-1==lengths[i],desc+" shortest distance "+(r.xs.length-1));
            check(Math.abs(r.speed-speed)<1e-12,desc+" speed "+r.speed);
        }
    }

    private static void flowChecks() {
        for(boolean rotate:new boolean[]{false,true}) {
            door(10,1,true,rotate,new int[]{24},1,"open");
            door(10,2,true,rotate,new int[]{24,25},2./3,"open");
            door(10,3,true,rotate,new int[]{52,53,51},2./3,"diverted");
            door(10,3,false,rotate,new int[]{-1,-1,-1},0,"overloaded");
            door(6,1,false,rotate,new int[]{-1},0,"no open path");
            door(7,1,false,rotate,new int[]{24},1,"open");
        }
        PixelField f=flat(33,33,null);
        int[][] a={{2,16},{16,2}},b={{30,16},{16,30}};
        OutwardFlow.Wave cross=OutwardFlow.route(f,a,b,3,3,0,0,32,32);
        for(OutwardFlow.Route r:cross.routes) {
            check(r.xs.length==29 && r.speed==1,"Unimpeded cardinal crossing");
            check(r.xs[14]==16 && r.ys[14]==16,"Two routes visit exact crossing");
        }
        check(OutwardFlow.walk(f,16,16,7,9,3).routes.size()==8,"perimeter fronts");
    }

    private static final class Timing {
        int[] arrivals;
        boolean slowed,diverted,stalled,waiting,heldPartial;
        double minimumSpeed=1;
    }
    private static Timing timeline(int[][] sources,int[][] targets,int[] delays,int[] openingCentres,int gap) {
        int w=39,h=43;boolean[] valid=new boolean[w*h];Arrays.fill(valid,true);
        for(int y=0;y<h;y++) {
            boolean open=false;
            for(int cy:openingCentres) if(y>=cy-gap/2 && y<cy-gap/2+gap) open=true;
            valid[y*w+19]=open;
        }
        OutwardFlow.Clock clock=OutwardFlow.clock(flat(w,h,valid),sources,targets,delays,7,3,0,0,w-1,h-1);
        Timing t=new Timing();
        int[] lastX=new int[sources.length],lastY=new int[sources.length];
        Arrays.fill(lastX,-1);
        for(int k=1;k<=150;k++) {
            OutwardFlow.Wave wave=clock.next();
            check(wave.tick==k,"clock advances exactly one tick");
            for(int i=0;i<wave.routes.size();i++) {
                OutwardFlow.Route r=wave.routes.get(i);
                if(r.status.equals("waiting"))t.waiting=true;
                if(r.status.equals("diverted"))t.diverted=true;
                if(r.status.equals("blocked"))t.stalled=true;
                if(r.speed>0 && r.speed<1) {
                    t.slowed=true;t.minimumSpeed=Math.min(t.minimumSpeed,r.speed);
                    t.heldPartial|=r.currentX==lastX[i] && r.currentY==lastY[i];
                }
                lastX[i]=r.currentX;lastY[i]=r.currentY;
                if(r.arrivalTick>=0) check(r.currentX==r.targetX && r.currentY==r.targetY,"arrival at actual outlet");
            }
            if(wave.done) {
                t.arrivals=new int[sources.length];
                for(int i=0;i<sources.length;i++) t.arrivals[i]=wave.routes.get(i).arrivalTick;
                check(clock.next()==wave,"completed clock stable");
                return t;
            }
        }
        throw new AssertionError("clock did not finish");
    }
    private static void timedChecks() {
        int[][] same={{7,10},{7,10}},exits={{31,10},{31,10}};
        Timing both=timeline(same,exits,new int[]{0,0},new int[]{10},10);
        check(both.slowed && both.heldPartial && Math.abs(both.minimumSpeed-2./3)<1e-12,"overlap retains fractional occupancy");
        check(Arrays.equals(both.arrivals,new int[]{26,26}),"co-travel delays arrivals");
        Timing consecutive=timeline(same,exits,new int[]{0,35},new int[]{10},10);
        check(consecutive.waiting && !consecutive.slowed && Arrays.equals(consecutive.arrivals,new int[]{24,59}),
                "released passage admits later departure at full speed");

        int[][] crossing={{7,8},{7,12}},crossOut={{31,12},{31,8}};
        Timing shallow=timeline(crossing,crossOut,new int[]{0,0},new int[]{10},10);
        check(!shallow.slowed && Arrays.equals(shallow.arrivals,new int[]{28,28}),"shallow opposing-lateral-order crossing costs zero");
        Timing single=timeline(new int[][]{crossing[0]},new int[][]{crossOut[0]},new int[]{0},new int[]{10},10);
        check(shallow.arrivals[0]==single.arrivals[0],"arrival identical after removing crossing peer");

        int[][] central={{7,20},{7,20}},out={{31,20},{31,20}};
        Timing balance=timeline(central,out,new int[]{0,0},new int[]{10,30},7);
        check(balance.arrivals[0]>0 && balance.arrivals[1]>0,"equal-length alternatives prevent mutual blockage");
        int[][] triple={{7,10},{7,10},{7,10}},ends={{31,10},{31,10},{31,10}};
        Timing stopped=timeline(triple,ends,new int[]{0,0,0},new int[]{10},10);
        check(stopped.stalled && Arrays.equals(stopped.arrivals,new int[]{-1,-1,-1}),"time-resolved overload stop");
    }
    private static void walkChecks() {
        int w=35,h=31;
        int[] rgb=new int[w*h];Arrays.fill(rgb,0xff888888);
        boolean[] mask=new boolean[w*h];Arrays.fill(mask,true);mask[15*w+17]=false;
        SquareWalker.Config plain=new SquareWalker.Config();
        plain.barrier=false;
        SquareWalker f=new SquareWalker(new PixelField(w,h,rgb,mask,12),plain,10,15);
        check(f.next().accepted,"first uniform stride");
        SquareWalker.Step excluded=f.next();check(!excluded.accepted && excluded.area==70,"exclusion leaves ownership untouched");
        for(int i=0;i<rgb.length;i++) if(i%w>=17) rgb[i]=0xffdddddd;
        plain.medianGate=true;plain.medianLimit=.06;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        check(f.next().accepted,"uniform median");
        SquareWalker.Step abrupt=f.next();check(!abrupt.accepted && abrupt.medianDistance>.06,"median cutoff");
        plain.medianGate=false;plain.riseGate=true;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        f.next();abrupt=f.next();check(!abrupt.accepted && abrupt.rise>.02,"unexpected visual jump");
        plain.riseGate=false;plain.barrier=true;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        check(f.next().accepted,"approach continuous seam");
        SquareWalker.Step seam=f.next();check(!seam.accepted && seam.marks>=6 && seam.barrierX<seam.x,"swept leading face before landing");
        Arrays.fill(rgb,0xff888888);
        rgb[15*w+17]=0xff111111;rgb[15*w+18]=0xff111111;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        check(f.next().accepted && f.next().accepted,"tiny disconnected fragment can pass");
        for(int count:new int[]{3,6}) {
            Arrays.fill(rgb,0xff888888);
            for(int j=0;j<count;j++)rgb[(10+2*j)*w+17]=0xff111111;
            f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
            f.next();SquareWalker.Step sparse=f.next();
            check(sparse.accepted==(count==3),"three-vote fragment vs six-vote sparse seam");
            if(count==6) {
                check(sparse.span==11 && sparse.marks==6 && Math.abs(sparse.coverage-6./11)<1e-12,"only six observed samples count");
                check(sparse.supportX2.length==6 && sparse.supportY2.length==6,"actual sparse evidence visible");
            }
        }
        Arrays.fill(rgb,0xff888888);
        for(int row=15;row<=16;row++)for(int col=17;col<=18;col++)rgb[row*w+col]=0xff111111;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        check(f.next().accepted && f.next().accepted,"compact 2×2 speck allows passage");
        for(int i=0;i<rgb.length;i++)rgb[i]=i%w+i/w>=37?0xff111111:0xff888888;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        f.next();check(!f.next().accepted,"stair-stepped diagonal seam blocks crossing");
        for(int i=0;i<rgb.length;i++)rgb[i]=i/w>19?0xff111111:0xff888888;
        f=new SquareWalker(new PixelField(w,h,rgb,null,12),plain,10,15);
        check(f.next().accepted && f.next().accepted && f.next().accepted,"motion parallel to seam is free");
    }

    private static void replay(String rgbPath,String oracle) throws Exception {
        byte[] rgb=Files.readAllBytes(Path.of(rgbPath));
        check(rgb.length==988*1133*3,"original front dimensions");
        int[] argb=new int[rgb.length/3];
        for(int i=0;i<argb.length;i++) argb[i]=0xff000000|((rgb[i*3]&255)<<16)|((rgb[i*3+1]&255)<<8)|(rgb[i*3+2]&255);
        PixelField field=new PixelField(988,1133,argb,null,12);
        SquareWalker.Config c=new SquareWalker.Config();c.seed=73;
        SquareWalker walk=new SquareWalker(field,c,320,320);
        List<String> lines=Files.readAllLines(Path.of(oracle));int events=0;
        for(String line:lines) {
            if(line.isBlank() || line.startsWith("#"))continue;
            int[] v=Arrays.stream(line.split(" ")).mapToInt(Integer::parseInt).toArray();
            SquareWalker.Step step=walk.next();events++;
            check(step.x==v[1] && step.y==v[2] && step.accepted==(v[3]==1) && step.area==v[4]
                    && step.failed==v[5] && step.newPixels==v[6],"v11 trace diverged at step "+v[0]);
        }
        check(events==99,"all 99 post-seed events");
        OutwardFlow.Wave wave=OutwardFlow.walk(field,320,320,7,48,3);
        int reached=0;
        for(OutwardFlow.Route r:wave.routes) if(r.xs.length>0)reached++;
        check(reached>0,"actual front photo has outward flow");
        System.out.println("Front chair v11 replay: 99/99 post-seed steps match, "+reached+"/8 flow outlets reached");
    }

    public static void main(String[] args) throws Exception {
        flowChecks();timedChecks();walkChecks();replay(args[0],args[1]);System.out.println(checks+" walker/flow checks passed");
    }
}
