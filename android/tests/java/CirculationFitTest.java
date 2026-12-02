package au.com.progen3d.fitlab;
import java.util.*;
public final class CirculationFitTest {
    static final int W=83,H=83;
    static PixelField field(int[] rgb,boolean[] good){return new PixelField(W,H,rgb,good,12);}
    static int[] blank(){int[] rgb=new int[W*H];Arrays.fill(rgb,0xff555555);return rgb;}
    static void check(boolean v,String s){if(!v)throw new AssertionError(s);}
    static CirculationFit.Seed dent(boolean reverse){
        int n=18;double[] xs=new double[n+1],ys=new double[n+1];
        for(int i=0;i<n;i++){
            int j=reverse?n-i:i;
            double a=2*Math.PI*j/n,r=18+(j%5==2?-4.5:0)+1.6*Math.cos(3*a+.7);
            xs[i]=40+r*Math.cos(a);ys[i]=40+r*Math.sin(a);
        }
        xs[n]=xs[0];ys[n]=ys[0];return new CirculationFit.Seed(false,xs,ys);
    }
    static CirculationFit.Track fit(PixelField f,CirculationFit.Seed seed){
        return CirculationFit.negotiate(f,Collections.singletonList(seed),160,2).tracks.get(0);
    }
    static void describe(String label,CirculationFit.Track t){
        System.out.printf(Locale.ROOT,"%s: supported=%b closed=%b circular=%b compactness %.4f→%.4f, turn RMS %.3f→%.3f°, overlap %.3f→%.3f, RMS displacement %.3f px%n",
                label,t.supported,t.closed,t.circular,t.roundnessBefore,t.roundness,t.turnRmsBefore,t.turnRms,t.overlapBefore,t.overlapAfter,t.rmsDisplacement);
    }
    public static void main(String[] a){
        PixelField free=field(blank(),null);
        boolean[] annulus=new boolean[W*H];
        for(int y=0;y<H;y++)for(int x=0;x<W;x++){double d=Math.hypot(x-40,y-40);annulus[y*W+x]=d>=10&&d<=26;}
        PixelField ring=field(blank(),annulus);
        for(boolean reverse:new boolean[]{false,true}){
            CirculationFit.Result result=CirculationFit.negotiate(ring,Collections.singletonList(dent(reverse)),160,2);
            CirculationFit.Track t=result.tracks.get(0);describe("dented annulus",t);
            System.out.println("sweeps "+result.iterations+" fixed point "+result.converged);
            check(result.converged&&t.supported&&t.circular&&t.closed&&t.rmsDisplacement>1,"circular evolution");
            check(t.turnRms<t.turnRmsBefore*.8&&t.roundness>t.roundnessBefore+.03&&t.energyAfter<t.energyBefore,"bending improvement");
        }
        List<CirculationFit.Seed> auto=CirculationFit.connectedSeeds(free,40,40,5,20);
        check(auto.size()==1,"connected seed");
        CirculationFit.Track autoTrack=fit(free,auto.get(0));describe("measured radial outline",autoTrack);
        check(autoTrack.circular&&autoTrack.roundnessBefore<.85,"rough automatic seed becomes round");
        int[] split=blank();
        for(int y=0;y<H;y++)for(int x=35;x<W;x++)split[y*W+x]=0xffdddddd;
        PixelField seam=field(split,null);
        double[] x={34.5,34.5,34.5,34.5}, y={14.5,25.5,40.5,60.5};
        CirculationFit.Track open=fit(seam,new CirculationFit.Seed(true,x,y));
        check(open.supported&&!open.closed&&!open.circular&&open.ys[0]==14.5&&open.ys[open.ys.length-1]==60.5,"open held endpoints");
        check(!fit(free,new CirculationFit.Seed(true,x,y)).supported,"blank is no seam evidence");
        check(!fit(seam,dent(false)).supported,"cannot pass failed RGB links");
        check(!CirculationFit.connectedSeeds(seam,34,40,1,16).isEmpty(),"off-centre connected-component seed");
        int[] rect=blank();
        for(int j=25;j<=50;j++)for(int i=15;i<=65;i++)rect[j*W+i]=0xffdddddd;
        double[] rx={14.5,65.5,65.5,14.5,14.5},ry={24.5,24.5,50.5,50.5,24.5};
        CirculationFit.Track rectangle=fit(field(rect,null),new CirculationFit.Seed(true,rx,ry));
        describe("measured rectangle",rectangle);
        check(rectangle.closed && !rectangle.circular && rectangle.roundness<.85,"hard evidence retains straight rectangle");
        double[] ax=new double[33],ay=new double[33];
        for(int i=0;i<ax.length;i++){double ang=2*Math.PI*i/32;ax[i]=40+18*Math.cos(ang);ay[i]=40+18*Math.sin(ang);}
        double vx=ax[ax.length-2]-ax[0],vy=ay[ay.length-2]-ay[0],norm=Math.hypot(vx,vy);
        ax[ax.length-1]=ax[0]+vx/norm;ay[ay.length-1]=ay[0]+vy/norm;
        CirculationFit.Track joined=fit(free,new CirculationFit.Seed(false,ax,ay));
        check(!joined.initiallyClosed&&joined.closed,"near open tips close when forward evidence supports the missing segment");
        ax[ax.length-1]=ax[0]+3*vx/norm;ay[ay.length-1]=ay[0]+3*vy/norm;
        check(!fit(free,new CirculationFit.Seed(false,ax,ay)).closed,"wide opening remains open");
        boolean[] mask=new boolean[W*H];Arrays.fill(mask,true);mask[40*W+40]=false;
        check(!fit(field(blank(),mask),new CirculationFit.Seed(false,new double[]{30,50},new double[]{40,40})).supported,"mask blocks intermediate");
        List<CirculationFit.Seed> group=new ArrayList<>();
        double[] gx={12,25,40,55,68}, gy={30,30,30,30,30};
        group.add(new CirculationFit.Seed(false,gx,gy));group.add(new CirculationFit.Seed(false,gx,gy));
        CirculationFit.Result shared=CirculationFit.negotiate(free,group,90,2);
        for(CirculationFit.Track t:shared.tracks)describe("shared longitudinal route",t);
        check(shared.tracks.get(0).overlapAfter<shared.tracks.get(0).overlapBefore*.65,"same-type separation");
        CirculationFit.Seed nearCross=new CirculationFit.Seed(false,gx,new double[]{27.2,28.5,30,31.5,32.8});
        check(CirculationFit.negotiate(free,Arrays.asList(group.get(0),nearCross),8,2).tracks.get(0).overlapBefore==0,"shallow crossing transparent");
        double[] bx={12,25,40,55,68};
        CirculationFit.Seed curvedA=new CirculationFit.Seed(false,bx,new double[]{30,32,33,32,30});
        CirculationFit.Seed curvedB=new CirculationFit.Seed(false,bx,new double[]{27.2,30.5,33,33.5,32.8});
        check(CirculationFit.negotiate(free,Arrays.asList(curvedA,curvedB),1,2).tracks.get(0).overlapBefore<1e-6,"shallow curved crossing transparent");
        CirculationFit.Seed near=new CirculationFit.Seed(false,new double[]{33.5,33.5},new double[]{14.5,60.5});
        CirculationFit.Result mixed=CirculationFit.negotiate(seam,Arrays.asList(new CirculationFit.Seed(true,x,y),near),12,3);
        check(mixed.tracks.get(0).overlapAfter==0&&mixed.tracks.get(1).overlapAfter==0,"distinct type budgets");
        System.out.println("Negotiated circulation host checks passed.");
    }
}
