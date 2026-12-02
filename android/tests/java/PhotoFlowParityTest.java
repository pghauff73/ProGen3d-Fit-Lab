package au.com.progen3d.fitlab;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Runs the original chair through exactly the outward mixed-mode selection used by the bridge. */
public final class PhotoFlowParityTest {
    private static final int W=988,H=1133,SIZE=7,PITCH=3;
    private static final double EPS=1e-8;
    private static void require(boolean yes,String reason){if(!yes)throw new AssertionError(reason);}
    private static void close(double a,double b,String reason){require(Math.abs(a-b)<EPS,reason+" "+a+" / "+b);}
    private static int measuredPath(PixelField f,MeasuredFlowPaths.Path p) {
        int count=0;
        for(int j=1;j<p.xs.length;j++) {
            double dx=p.xs[j]-p.xs[j-1],dy=p.ys[j]-p.ys[j-1];
            require(dx==0 || dy==0,"interpolated trace left measured dual grid");
            int pieces=Math.max(1,(int)Math.ceil(Math.hypot(dx,dy)*4));
            for(int i=0;i<pieces;i++){
                double t=(i+.5)/pieces,x=p.xs[j-1]+t*dx,y=p.ys[j-1]+t*dy;
                int col=(int)Math.floor(x+.5), row=(int)Math.floor(y+.5);
                boolean failed;
                if(dx==0) {
                    int left=(int)Math.floor(x);
                    failed=!f.linked(left,row,left+1,row);
                    close(x,left+.5,"vertical trace on measured interface");
                }else {
                    int top=(int)Math.floor(y);
                    failed=!f.linked(col,top,col,top+1);
                    close(y,top+.5,"horizontal trace on measured interface");
                }
                require(failed,"bridged or unsupported trace in actual mixed flow");
                count++;
            }
        }
        return count;
    }
    private static void checkState(OutwardFlow.Route r,OutwardFlow.Route solo,boolean pastSolo) {
        require(r.type==solo.type && r.status.equals(solo.status),"class/status parity");
        require(r.arrivalTick==solo.arrivalTick,"arrival parity");
        close(r.physicalX,solo.physicalX,"physical x");close(r.physicalY,solo.physicalY,"physical y");
        close(r.progressPx,solo.progressPx,"measured arc");
        double expected=pastSolo && solo.arrivalTick>=0?0:solo.speed;
        close(r.speed,expected,"actual speed");
    }
    @SuppressWarnings("unchecked")
    private static void run(PixelField f,int x,int y,int radius,int size) {
        int l=x-radius,t=y-radius,side=radius*2+1;
        Map<String,Object> network=BoundaryNetwork.analyze(f,l,t,side,side,.25);
        int marks=((Number)((Map<String,Object>)network.get("diagnostics")).get("measured")).intValue();
        int independent=0;
        for(int row=t;row<t+side;row++)for(int col=l;col<l+side;col++){
            if(col+1<l+side && !f.linked(col,row,col+1,row))independent++;
            if(row+1<t+side && !f.linked(col,row,col,row+1))independent++;
        }
        require(marks>0 && marks==independent,"raw failed adjacency count");
        List<MeasuredFlowPaths.Path> selected=MeasuredFlowPaths.select(network,x,y,W,H,false);
        require(!selected.isEmpty(),"source must actually contain a selected failed-link run");
        OutwardFlow.Clock connected=OutwardFlow.clock(f,x,y,size,radius,PITCH,0);
        OutwardFlow.Clock mixed=OutwardFlow.clock(f,x,y,size,radius,PITCH,0);
        OutwardFlow.Clock boundary=OutwardFlow.clock(f,new int[0][2],new int[0][2],new int[0],size,PITCH,l,t,l+side-1,t+side-1);
        int evidence=0;
        for(MeasuredFlowPaths.Path path:selected) {
            evidence+=measuredPath(f,path);
            mixed.withBoundary(path.xs,path.ys,0);boundary.withBoundary(path.xs,path.ys,0);
        }
        int near=0,compared=0,slowed=0,blocked=0;
        double nearest=Double.POSITIVE_INFINITY;
        OutwardFlow.Wave m,c,b;
        do {
            m=mixed.next();c=connected.next();b=boundary.next();int nc=c.routes.size();
            require(m.tick<=512 && nc==8 && m.routes.size()==nc+selected.size(),"actual bounded outward workload");
            for(int i=0;i<m.routes.size();i++) {
                OutwardFlow.Wave solo=i<nc?c:b;
                OutwardFlow.Route route=m.routes.get(i);
                checkState(route,solo.routes.get(i<nc?i:i-nc),m.tick>solo.tick);
                compared++;if("slowed".equals(route.status))slowed++;if("blocked".equals(route.status))blocked++;
            }
            for(int i=0;i<nc;i++)for(int j=nc;j<m.routes.size();j++){
                OutwardFlow.Route u=m.routes.get(i),v=m.routes.get(j);
                if(u.speed==0 || v.speed==0)continue;
                double d=Math.hypot(u.physicalX-v.physicalX,u.physicalY-v.physicalY);
                nearest=Math.min(nearest,d);if(d<=1)near++;
            }
        }while(!m.done);
        if(size==2 && x==400 && y==395)require(near>0,"expected simultaneous observed mixed pair within one source pixel");
        int ca=0,ba=0;
        for(OutwardFlow.Route route:m.routes)if(route.arrivalTick>=0){if(route.type==OutwardFlow.Type.CONNECTED)ca++;else ba++;}
        System.out.printf(Locale.ROOT,
            "front (%d,%d) r=%d N=%d, failed adjacencies=%d, selected boundary paths=%d, sampled source confirmations=%d, "+
            "arrivals connected=%d/8 boundary=%d/%d, ticks=%d, compared route-ticks=%d, slowed=%d blocked=%d, "+
            "mixed moving pairs within 1px=%d, nearest=%.3fpx, max cross-type effect <= %.0e px/tick%n",
            x,y,radius,size,marks,selected.size(),evidence,ca,ba,selected.size(),m.tick,compared,slowed,blocked,near,nearest,EPS);
    }
    public static void main(String[] args)throws Exception {
        byte[] rgb=Files.readAllBytes(Paths.get(args[0]));require(rgb.length==W*H*3,"original photo dimensions");
        int[] colors=new int[W*H];
        for(int i=0,p=0;i<colors.length;i++)
            colors[i]=0xff000000|(rgb[p++]&255)<<16|(rgb[p++]&255)<<8|rgb[p++]&255;
        PixelField f=new PixelField(W,H,colors,null,12);
        if(args.length>=3)run(f,Integer.parseInt(args[1]),Integer.parseInt(args[2]),32,args.length>3?Integer.parseInt(args[3]):SIZE);
        else {
            run(f,397,320,32,SIZE);
            run(f,589,396,32,SIZE);
            run(f,400,395,32,2);
        }
    }
}
