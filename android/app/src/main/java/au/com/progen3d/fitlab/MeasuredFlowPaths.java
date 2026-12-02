package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/** Source-supported boundary trajectories for the time-stepped photo study. */
final class MeasuredFlowPaths {
    static final int MAX_TRACES=8;
    static final class Path {
        final int traceId;
        final double[] xs,ys;
        final double distance,length;
        Path(int traceId,List<double[]> chain,double distance,double length) {
            this.traceId=traceId; this.distance=distance; this.length=length;
            xs=new double[chain.size()]; ys=new double[chain.size()];
            for(int i=0;i<chain.size();i++) {
                xs[i]=chain.get(i)[0]; ys[i]=chain.get(i)[1];
            }
        }
    }

    @SuppressWarnings("unchecked")
    static List<Path> select(Map<String,Object> network,int cx,int cy,int width,int height,boolean circuits) {
        List<Map<String,Object>> edges=(List<Map<String,Object>>)network.get("edges");
        List<Map<String,Object>> traces=(List<Map<String,Object>>)network.get("flows");
        List<Path> candidates=new ArrayList<>();
        for (Map<String,Object> trace:traces) {
            PixelField.checkCancelled();
            List<Number> ids=(List<Number>)trace.get("edgeIds");
            int id=((Number)trace.get("id")).intValue();
            List<double[]> chain=new ArrayList<>();
            for(int i=0;i<ids.size();i++) {
                Map<String,Object> edge=edges.get(ids.get(i).intValue());
                if (((Number)edge.get("bridged")).intValue()>0) {
                    // Inferred intervals have no measured motion evidence.
                    finish(candidates,id,chain,cx,cy,circuits); chain.clear();
                    continue;
                }
                List<List<Number>> marks=(List<List<Number>>)edge.get("points");
                int from=((Number)edge.get("from")).intValue(),to=((Number)edge.get("to")).intValue();
                boolean reverse=false;
                if (!chain.isEmpty()) {
                    double[] previous=chain.get(chain.size()-1);
                    double[] first=centre(marks.get(0)),last=centre(marks.get(marks.size()-1));
                    if (!same(previous,first)) {
                        if (same(previous,last)) reverse=true;
                        else { finish(candidates,id,chain,cx,cy,circuits); chain.clear(); }
                    }
                }
                if (chain.isEmpty() && i+1<ids.size()) {
                    Map<String,Object> next=edges.get(ids.get(i+1).intValue());
                    int nextA=((Number)next.get("from")).intValue(),nextB=((Number)next.get("to")).intValue();
                    if (to!=nextA && to!=nextB && (from==nextA || from==nextB)) reverse=true;
                }
                for(int j=0;j<marks.size();j++) {
                    double[] point=centre(marks.get(reverse?marks.size()-1-j:j));
                    if(point[0]<0 || point[0]>width-1 || point[1]<0 || point[1]>height-1) {
                        finish(candidates,id,chain,cx,cy,circuits); chain.clear();
                    } else if(chain.isEmpty() || !same(point,chain.get(chain.size()-1))) chain.add(point);
                }
            }
            finish(candidates,id,chain,cx,cy,circuits);
        }
        if(circuits) {
            List<Map<String,Object>> quads=(List<Map<String,Object>>)network.get("quads");
            for(Map<String,Object> quad:quads) {
                List<Number> ids=(List<Number>)quad.get("edgeIds");
                boolean measured=true;
                for(Number i:ids) if(((Number)edges.get(i.intValue()).get("bridged")).intValue()!=0) measured=false;
                if(!measured) continue;
                List<List<Number>> poly=(List<List<Number>>)quad.get("polygon");
                List<double[]> loop=new ArrayList<>();
                for(List<Number> vertex:poly) {
                    double[] point=centre(vertex);
                    if(point[0]<0 || point[0]>width-1 || point[1]<0 || point[1]>height-1) { loop.clear(); break; }
                    loop.add(point);
                }
                // Closed measured faces store their implicit final unit edge without repeating the first vertex.
                if(loop.size()<4) continue;
                loop.add(loop.get(0));
                int quadId=((Number)quad.get("id")).intValue();
                finish(candidates,-1-quadId,loop,cx,cy,true);
            }
        }
        candidates.sort(Comparator.comparingDouble((Path p)->p.distance)
                .thenComparingDouble(p->-p.length).thenComparingInt(p->p.traceId));
        return new ArrayList<>(candidates.subList(0,Math.min(MAX_TRACES,candidates.size())));
    }

    private static double[] centre(List<Number> edge) {
        // Boundary vertices are coordinates of pixel edges; the clock uses centre indices.
        return new double[]{edge.get(0).doubleValue()-.5,edge.get(1).doubleValue()-.5};
    }
    private static boolean same(double[] a,double[] b) { return a[0]==b[0] && a[1]==b[1]; }
    private static void finish(List<Path> out,int id,List<double[]> chain,double x,double y,boolean circuit) {
        if(chain.size()<2 || (circuit && (!same(chain.get(0),chain.get(chain.size()-1)) || chain.size()<4))) return;
        int split=0;
        double best=Double.POSITIVE_INFINITY;
        double[] projection=null;
        for(int i=1;i<chain.size();i++) {
            double[] a=chain.get(i-1),b=chain.get(i);
            double vx=b[0]-a[0],vy=b[1]-a[1];
            double t=Math.max(0,Math.min(1,((x-a[0])*vx+(y-a[1])*vy)/(vx*vx+vy*vy)));
            double px=a[0]+t*vx,py=a[1]+t*vy,dist=Math.hypot(px-x,py-y);
            if(dist<best) { best=dist; split=i; projection=new double[]{px,py}; }
        }
        if(circuit) {
            List<double[]> loop=new ArrayList<>(chain.subList(split,chain.size()));
            loop.addAll(chain.subList(1,split));
            if(!same(loop.get(loop.size()-1),projection)) loop.add(projection);
            // Two different segmentations of the same face can describe the same route.
            double length=0,twiceArea=0;
            for(int i=0;i<chain.size()-1;i++) {
                double[] a=chain.get(i),b=chain.get(i+1);
                length+=Math.hypot(b[0]-a[0],b[1]-a[1]); twiceArea+=a[0]*b[1]-b[0]*a[1];
            }
            if(length<6 || Math.abs(twiceArea)<8) return;
            for(Path p:out)
                if(Math.abs(p.length-length)<1e-6 && Math.abs(best-p.distance)<1e-6
                        && p.xs[0]==projection[0] && p.ys[0]==projection[1]) return;
            add(out,id,projection,loop,best);
            return;
        }
        List<double[]> backward=new ArrayList<>(chain.subList(0,split));
        Collections.reverse(backward);
        List<double[]> forward=new ArrayList<>(chain.subList(split,chain.size()));
        add(out,id,projection,backward,best); add(out,id,projection,forward,best);
    }
    private static void add(List<Path> out,int id,double[] start,List<double[]> arm,double dist) {
        if(arm.isEmpty()) return;
        if(!same(start,arm.get(0))) arm.add(0,start);
        double length=0;
        for(int i=1;i<arm.size();i++) length+=Math.hypot(arm.get(i)[0]-arm.get(i-1)[0],arm.get(i)[1]-arm.get(i-1)[1]);
        if(length>=6) out.add(new Path(id,arm,dist,length));
    }
}
