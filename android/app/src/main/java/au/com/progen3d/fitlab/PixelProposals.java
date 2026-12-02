package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;

/** Bounded source-pixel exploration. Palette assignments propose masks; the original RGB scores them. */
public final class PixelProposals {
    private PixelProposals() {}

    private static Map<String,Object> row(Object... fields) {
        Map<String,Object> result = new LinkedHashMap<>();
        for (int i=0; i<fields.length; i+=2) result.put((String)fields[i], fields[i+1]);
        return result;
    }

    private static void check() {
        if (Thread.currentThread().isInterrupted()) throw new CancellationException();
    }

    private static int[] channels(int c) { return new int[]{c >> 16 & 255, c >> 8 & 255, c & 255}; }
    private static int distance(int a,int b) {
        int r=(a>>16&255)-(b>>16&255), g=(a>>8&255)-(b>>8&255), blue=(a&255)-(b&255);
        return r*r+g*g+blue*blue;
    }

    private static int closest(int[] palette,int color) {
        int best=0;
        for(int i=1;i<palette.length;i++) if(distance(palette[i],color)<distance(palette[best],color)) best=i;
        return best;
    }

    private static int[] centers(List<Integer> ranked,Map<Integer,Integer> counts,int k) {
        int[] palette=new int[Math.min(k,ranked.size())];
        for(int i=0;i<palette.length;i++) {
            int choice=ranked.get(0);
            double high=-1;
            if(i>0) for(int c:ranked) {
                int near=Integer.MAX_VALUE;
                for(int j=0;j<i;j++) near=Math.min(near,distance(c,palette[j]));
                double merit=near*Math.sqrt(counts.get(c));
                if(merit>high) {high=merit;choice=c;}
            }
            palette[i]=choice;
        }
        for(int pass=0;pass<4;pass++) {
            long[][] accum=new long[palette.length][4];
            for(int c:ranked) {
                long[] a=accum[closest(palette,c)];
                int n=counts.get(c);a[3]+=n;
                a[0]+=(long)n*(c>>16&255);a[1]+=(long)n*(c>>8&255);a[2]+=(long)n*(c&255);
            }
            for(int j=0;j<palette.length;j++) if(accum[j][3]>0) {
                int color=0;
                for(int ch=0;ch<3;ch++) color=(color<<8)|(int)Math.round((double)accum[j][ch]/accum[j][3]);
                palette[j]=color;
            }
        }
        return palette;
    }

    // Exact extrema over distinct observed colours. Per-bin bounds skip distant nearest
    // pairs and near farthest pairs; taking sqrt only at the end preserves RGB8 ordering.
    private static final class Bin {
        final List<Integer> colors=new ArrayList<>();
        final int[] low={255,255,255}, high={0,0,0};
        void add(int color) {
            colors.add(color);
            for(int i=0;i<3;i++) {
                int v=color>>(16-8*i)&255;
                low[i]=Math.min(low[i],v); high[i]=Math.max(high[i],v);
            }
        }
    }

    private static Map<String,Object>[] pairs(List<Integer> ranked) {
        Map<Integer,Bin> bins=new java.util.TreeMap<>();
        for(int c:ranked) {
            int key=(c>>20&15)*256+(c>>12&15)*16+(c>>4&15);
            bins.computeIfAbsent(key,k->new Bin()).add(c);
        }
        List<Bin> list=new ArrayList<>(bins.values());
        int near=Integer.MAX_VALUE, far=-1, a=0,b=0,c=0,d=0;
        for(int i=0;i<list.size();i++) {
            check(); Bin left=list.get(i);
            for(int j=i;j<list.size();j++) {
                Bin right=list.get(j);int lower=0,upper=0;
                for(int ch=0;ch<3;ch++) {
                    int l=Math.max(0,Math.max(left.low[ch]-right.high[ch],right.low[ch]-left.high[ch]));
                    int h=Math.max(left.high[ch]-right.low[ch],right.high[ch]-left.low[ch]);
                    lower+=l*l;upper+=h*h;
                }
                if((near==1||lower>=near)&&upper<=far) continue;
                for(int x:left.colors) for(int y:right.colors) {
                    if(x==y) continue;
                    int delta=distance(x,y);
                    if(delta<near) {near=delta;a=x;b=y;}
                    if(delta>far) {far=delta;c=x;d=y;}
                }
            }
        }
        @SuppressWarnings("unchecked") Map<String,Object>[] out=new Map[2];
        if(far>=0) {
            out[0]=row("a",channels(a),"b",channels(b),"distance",Math.sqrt(near));
            out[1]=row("a",channels(c),"b",channels(d),"distance",Math.sqrt(far));
        }
        return out;
    }

    private static final class Line {
        int x1,y1,x2,y2,width,color,area;
        double fraction,mean,rank;
        Map<String,Object> data() {
            return row("x1",x1,"y1",y1,"x2",x2,"y2",y2,"width",width,"colorIndex",color,
                    "support",fraction,"meanRgbDistance",mean,"rgbSum",mean*area,"pixels",area);
        }
    }

    private static Line line(PixelField f,int x1,int y1,int x2,int y2,int width,int ci,int[] palette,
                             Map<Integer,Integer> assigned,int l,int t,int r,int b) {
        int dx=x2-x1,dy=y2-y1;double length=Math.hypot(dx,dy);
        if(length<2*width) return null;
        double ux=dx/length,uy=dy/length,half=width*.5;
        int pad=width+2, matches=0,n=0,flanks=0,other=0;double sum=0;
        for(int y=Math.max(t,Math.min(y1,y2)-pad);y<=Math.min(b,Math.max(y1,y2)+pad);y++)
            for(int x=Math.max(l,Math.min(x1,x2)-pad);x<=Math.min(r,Math.max(x1,x2)+pad);x++) {
                double along=(x-x1)*ux+(y-y1)*uy, across=Math.abs((y-y1)*ux-(x-x1)*uy);
                if(along<0||along>length||across>half+2||!f.valid(x,y)) continue;
                int rgb=f.argb[y*f.width+x]&0xffffff;
                boolean hit=assigned.get(rgb)==ci;
                if(across<=half) {
                    n++; if(hit) matches++;
                    sum+=Math.sqrt(distance(rgb,palette[ci]));
                } else {
                    flanks++; if(!hit) other++;
                }
            }
        if(n==0||flanks==0) return null;
        double fit=(double)matches/n,contrast=(double)other/flanks;
        if(fit<.68||contrast<.35) return null;
        Line candidate=new Line();
        candidate.x1=x1;candidate.y1=y1;candidate.x2=x2;candidate.y2=y2;candidate.width=width;
        candidate.color=ci;candidate.area=n;candidate.mean=sum/n;candidate.fraction=fit;
        candidate.rank=length*fit*contrast/(1+candidate.mean/25.);
        return candidate;
    }

    private static List<Map<String,Object>> lines(PixelField f,int l,int t,int r,int b,int side,int cols,
                       int rows,int[] valid,int[][] cells,int[] palette,Map<Integer,Integer> assigned) {
        List<Map<String,Object>> out=new ArrayList<>();
        for(int ci=0;ci<palette.length;ci++) {
            check();
            // Spread representative dense nodes over each colour by farthest-point sampling.
            List<Integer> peaks=new ArrayList<>();
            for(int p=0;p<12;p++) {
                int best=-1;double high=0;
                for(int j=0;j<rows*cols;j++) {
                    if(valid[j]==0||cells[ci][j]<valid[j]*.5||peaks.contains(j)) continue;
                    double separation=64;
                    for(int prev:peaks) {
                        int dx=j%cols-prev%cols,dy=j/cols-prev/cols;
                        separation=Math.min(separation,dx*dx+dy*dy);
                    }
                    double score=(double)cells[ci][j]/valid[j]*Math.sqrt(separation);
                    if(score>high) {best=j;high=score;}
                }
                if(best<0) break;
                peaks.add(best);
            }
            Line best=null;
            for(int a=0;a<peaks.size();a++) for(int z=a+1;z<peaks.size();z++) {
                int one=peaks.get(a),two=peaks.get(z);
                int x1=Math.min(r,l+one%cols*side+side/2),y1=Math.min(b,t+one/cols*side+side/2);
                int x2=Math.min(r,l+two%cols*side+side/2),y2=Math.min(b,t+two/cols*side+side/2);
                for(int width:new int[]{1,Math.max(2,side/2),side,side+2}) {
                    Line v=line(f,x1,y1,x2,y2,width,ci,palette,assigned,l,t,r,b);
                    if(v!=null && (best==null||v.rank>best.rank)) best=v;
                }
            }
            if(best!=null) out.add(best.data());
        }
        return out;
    }

    private static final double[] LINEAR=new double[256];
    static {
        for(int i=0;i<256;i++) {double v=i/255.; LINEAR[i]=v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);}
    }

    private static List<Map<String,Object>> rays(PixelField f,int cx,int cy,int l,int t,int r,int b,int side) {
        List<Map<String,Object>> result=new ArrayList<>();
        int w=r-l+1,start=-side/2,end=start+side;
        int[] visits=new int[w*(b-t+1)];
        for(int angle=0;angle<360;angle+=15) {
            check();int stamp=1+angle/15,total=0,lastX=cx,lastY=cy;
            double cos=Math.cos(Math.toRadians(angle)),sin=Math.sin(Math.toRadians(angle));
            int[][] hist=new int[3][256];
            for(int step=0;;step+=3) {
                int x=cx+(int)Math.round(step*cos),y=cy+(int)Math.round(step*sin);
                if(x+start<l||y+start<t||x+end-1>r||y+end-1>b) break;
                double[] median=new double[3];
                for(int ch=0;ch<3 && total>0;ch++) {
                    int lo=0,hi=0,cum=0;
                    for(int v=0;v<256;v++) {int next=cum+hist[ch][v];
                        if(cum<=(total-1)/2 && next>(total-1)/2) lo=v;
                        if(next>total/2) {hi=v;break;}cum=next;}
                    median[ch]=(LINEAR[lo]+LINEAR[hi])*.5;
                }
                boolean valid=true;double difference=0;
                for(int dy=start;dy<end;dy++) for(int dx=start;dx<end;dx++) {
                    if(!f.valid(x+dx,y+dy)) {valid=false;continue;}
                    int rgb=f.argb[(y+dy)*f.width+x+dx];
                    if(total>0) {
                        double red=LINEAR[rgb>>16&255]-median[0],green=LINEAR[rgb>>8&255]-median[1],blue=LINEAR[rgb&255]-median[2];
                        difference+=Math.sqrt(red*red+green*green+blue*blue);
                    }
                }
                if(!valid||difference/(side*side)>.10) break;
                for(int dy=start;dy<end;dy++) for(int dx=start;dx<end;dx++) {
                    int i=(y+dy-t)*w+x+dx-l;
                    if(visits[i]==stamp) continue;
                    visits[i]=stamp;total++;int rgb=f.argb[(y+dy)*f.width+x+dx];
                    hist[0][rgb>>16&255]++;hist[1][rgb>>8&255]++;hist[2][rgb&255]++;
                }
                lastX=x;lastY=y;
            }
            if(total>0) result.add(row("degrees",angle,"x1",cx,"y1",cy,"x2",lastX,"y2",lastY,"acceptedPixels",total));
        }
        return result;
    }

    public static Map<String,Object> analyze(PixelField f,int cx,int cy,int radius,int side,int paletteSize) {
        if(cx<0||cy<0||cx>=f.width||cy>=f.height||radius<1||radius>128||side<2||side>51||paletteSize<1||paletteSize>8)
            throw new IllegalArgumentException("Seed, radius, square size or palette size outside range");
        int l=Math.max(0,cx-radius),r=Math.min(f.width-1,cx+radius),t=Math.max(0,cy-radius),b=Math.min(f.height-1,cy+radius);
        Map<Integer,Integer> counts=new HashMap<>();int n=0;
        for(int y=t;y<=b;y++) for(int x=l;x<=r;x++) if(f.valid(x,y)) {
            int c=f.argb[y*f.width+x]&0xffffff;counts.put(c,counts.getOrDefault(c,0)+1);n++;
        }
        List<Integer> ranked=new ArrayList<>(counts.keySet());
        ranked.sort(Comparator.<Integer>comparingInt(counts::get).reversed().thenComparingInt(c->c));
        int[] colors=centers(ranked,counts,paletteSize);
        int cols=(r-l+side)/side,rows=(b-t+side)/side;
        int[][] cells=new int[colors.length][cols*rows];int[] valid=new int[cols*rows],total=new int[colors.length];
        Map<Integer,Integer> assigned=new HashMap<>();
        List<Map<String,Object>> frequencies=new ArrayList<>(),palette=new ArrayList<>();
        for(int c:ranked) {assigned.put(c,closest(colors,c));frequencies.add(row("rgb",channels(c),"count",counts.get(c)));}
        for(int y=t;y<=b;y++) for(int x=l;x<=r;x++) if(f.valid(x,y)) {
            int id=assigned.get(f.argb[y*f.width+x]&0xffffff), cell=(y-t)/side*cols+(x-l)/side;
            cells[id][cell]++;valid[cell]++;total[id]++;
        }
        for(int i=0;i<colors.length;i++) palette.add(row("rgb",channels(colors[i]),"count",total[i]));
        Map<String,Object>[] extremes=pairs(ranked);
        return row("roi",row("left",l,"top",t,"width",r-l+1,"height",b-t+1),"testedPixels",n,
                "distinctColors",counts.size(),"catalogue",frequencies,"palette",palette,
                "closest",extremes[0],"farthest",extremes[1],
                "density",row("left",l,"top",t,"cellSize",side,"cols",cols,"rows",rows,"valid",valid,"counts",cells),
                "lines",lines(f,l,t,r,b,side,cols,rows,valid,cells,colors,assigned),"rays",rays(f,cx,cy,l,t,r,b,side));
    }
}
