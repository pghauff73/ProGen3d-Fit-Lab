package au.com.progen3d.fitlab;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CancellationException;

/**
 * Offline fixed-camera leg experiment on the original front and oblique photographs.
 * Coordinates are original pixel centres, X right and Y down. The score band,
 * geometry grid, ID regions, lighting and gates are frozen to the reference study.
 * The two photographs supply both fit evidence and the common wood colour.
 */
public final class ChairLegPhotoFit {
    public static final int STATE_COUNT = 225;
    public static final int FIRST_Y = 770;
    public static final int FRONT_WIDTH = 988, FRONT_HEIGHT = 1133;
    public static final int OBLIQUE_WIDTH = 1144, OBLIQUE_HEIGHT = 1129;
    private static final String[] NAMES = {"front", "oblique"};
    private static final double[] X = {.08, .12, .16, .20, .24};
    private static final double[] Z = {.04, .11, .18, .25, .32};
    private static final double[] FOOT = {.025, .0325, .04};
    private static final double[] MOUNT = {.035, .045, .055};
    private static final double VIEW_COV=.75, VIEW_IOU=.65, LEG_COV=.40, LEG_IOU=.35;

    private ChairLegPhotoFit() {}

    /** Invoked on the calling thread, initially and after each completed state. */
    public interface Progress { boolean update(int completed, int total); }

    static double[] parameters(int t) {
        if (t<0 || t>=STATE_COUNT) throw new IllegalArgumentException("state outside 0..224");
        return new double[] {X[t/45], Z[t/9%5], FOOT[t/3%3], MOUNT[t%3]};
    }

    /**
     * Original photographed visibility labels. -1 means the pixel is excluded,
     * 0 known background, 1 FL, 2 FR, 3 RL and 4 RR.
     */
    static int targetId(boolean front,int x,int y,int r,int g,int b) {
        if (y<FIRST_Y) return -1;
        int id;
        if (front) {
            boolean left=x<500;
            if (y<=901) {
                double divider=left ? 273.-42.*(y-FIRST_Y)/131. : 724.+42.*(y-FIRST_Y)/131.;
                if (Math.abs(x-divider)<=4.) return -1;
                id=left ? (x>divider?3:1) : (x<divider?4:2);
            } else id=left?1:2;
        } else id=x<330?3 : x<565?1 : x<790?4 : 2;
        return Math.min(r,Math.min(g,b))<225 ? id : 0;
    }

    private static final class Input {
        final int width,height;
        final byte[] labels;
        final LegMatchScore.Target target;
        final LegFrameRenderer renderer;

        Input(byte[] rgb,int width,int height,boolean front,int[][] histogram) {
            if (width!=(front?FRONT_WIDTH:OBLIQUE_WIDTH) || height!=(front?FRONT_HEIGHT:OBLIQUE_HEIGHT)
                    || rgb==null || rgb.length!=3*width*height)
                throw new IllegalArgumentException("Expected packed RGB at original "
                        +(front?"front 988x1133":"oblique 1144x1129")+" size");
            this.width=width;
            this.height=height;
            int count=width*(height-FIRST_Y);
            labels=new byte[count];
            boolean[] valid=new boolean[count];
            byte[] band=Arrays.copyOfRange(rgb,3*width*FIRST_Y,rgb.length);
            for (int i=0;i<count;i++) {
                int p=3*i;
                int r=band[p]&255,g=band[p+1]&255,b=band[p+2]&255;
                int id=targetId(front,i%width,FIRST_Y+i/width,r,g,b);
                valid[i]=id>=0;
                if (id>0) {
                    labels[i]=(byte)id;
                    histogram[0][r]++; histogram[1][g]++; histogram[2][b]++;
                }
            }
            target=new LegMatchScore.Target(width,height-FIRST_Y,band,labels,valid);
            renderer=new LegFrameRenderer(front,width,height,FIRST_Y);
        }

        byte[] render(double[] p) {
            return renderer.render(p[0],p[1],p[2],p[3]);
        }

        LegMatchScore.View measure(double[] p,double[] albedo) {
            byte[] owner=render(p);
            LegMatchScore.Accumulator scoring=target.accumulator();
            for (int i=0;i<owner.length;i++) {
                int id=owner[i]&255;
                if (id==0) continue;
                double f=renderer.lightFactor[i];
                scoring.add(i,id,(float)(f*albedo[0]),(float)(f*albedo[1]),(float)(f*albedo[2]));
            }
            return scoring.finish();
        }

        byte[] full(byte[] band) {
            byte[] all=new byte[width*height];
            if(band!=null) System.arraycopy(band,0,all,FIRST_Y*width,band.length);
            return all;
        }
    }

    private static double[] pooledAlbedo(int[][] histogram) {
        double[] rgb=new double[3];
        int n=0;
        for (int frequency:histogram[0]) n+=frequency;
        if (n==0) return rgb; // no coloured observation; selection must reject this case.
        for (int c=0;c<3;c++) {
            int sum=0, left=-1, right=-1;
            for (int k=0;k<256;k++) {
                sum+=histogram[c][k];
                if (left<0 && sum>(n-1)/2) left=k;
                if (sum>n/2) { right=k; break; }
            }
            float median=((float)LegMatchScore.linear(left)+(float)LegMatchScore.linear(right))*.5f;
            rgb[c]=Math.min(1f,median/.9f);
        }
        return rgb;
    }

    private static void progress(Progress callback,int n) {
        if (Thread.currentThread().isInterrupted() || callback!=null && !callback.update(n,STATE_COUNT))
            throw new CancellationException("Leg fit cancelled");
    }

    /** Fits native-resolution inputs. Progress/cancellation and rendering use the caller's thread. */
    public static Result fit(byte[] frontRGB,int frontWidth,int frontHeight,
                             byte[] obliqueRGB,int obliqueWidth,int obliqueHeight,Progress callback) {
        progress(callback,0);
        int[][] histogram=new int[3][256];
        Input[] input={new Input(frontRGB,frontWidth,frontHeight,true,histogram),
                       new Input(obliqueRGB,obliqueWidth,obliqueHeight,false,histogram)};
        double[] albedo=pooledAlbedo(histogram);
        LegMatchScore.Selector selector=new LegMatchScore.Selector(
                new LegMatchScore.Gates(VIEW_COV,VIEW_IOU,LEG_COV,LEG_IOU,0));
        Row[] rows=new Row[STATE_COUNT];
        for(int t=0;t<STATE_COUNT;t++) {
            double[] p=parameters(t);
            LegMatchScore.View[] views={input[0].measure(p,albedo),input[1].measure(p,albedo)};
            rows[t]=new Row(t,views,selector.consider(t,views));
            progress(callback,t+1);
        }
        return new Result(input,albedo,rows,selector.result());
    }

    private static String numbers(double[] values) {
        StringBuilder out=new StringBuilder();
        for (double value:values) {
            if(out.length()>0) out.append(' ');
            out.append(BigDecimal.valueOf(value).setScale(10,RoundingMode.HALF_EVEN)
                    .stripTrailingZeros().toPlainString());
        }
        return out.toString();
    }

    /** Native P3D geometry; numeric controls come from the same cap samples as the renderer. */
    static String grammarForState(int t,double[] albedo) {
        double[] p=parameters(t);
        double[][] samples=LegFrameRenderer.sweepSamples(p[0],p[1],p[2],p[3]);
        String[] names={"LegFL","LegFR","LegRL","LegRR"};
        StringBuilder s=new StringBuilder(1800);
        s.append("# Original front and oblique photo fit; t=").append(t).append(" is a finite table index.\n")
         .append("# Front foot spacing = one relative unit. Original-resolution selected state.\n")
         .append("# Fixed leg albedo in linear RGB: ").append(numbers(albedo)).append('\n')
         .append("# Reference lighting: ambient 0.8, light direction (-0.45, 0.75, 0.55).\n")
         .append("# World Y up, +Z front. Mesh positions are in the reference scene units.\n")
         .append("# Full scene includes the seat so it can occlude a leg.\n")
         .append("Start -> [ Object(id(Chair) name(Chair) class(ChairAssembly) taxonomy(Furniture Chair))\n")
         .append("    [ [ SeatSupport ] [ LegFL ] [ LegFR ] [ LegRL ] [ LegRR ] ] ]\n\n")
         .append("SeatSupport -> [ Object(id(SeatSupport) name(SeatSupport) class(ChairBase) taxonomy(Furniture Chair Base))\n")
         .append("    [ T(").append(numbers(LegFrameRenderer.seatBaseCentre())).append(") S(")
         .append(numbers(LegFrameRenderer.seatDimensions()))
         .append(") !I(Cube material(oatmealbeigeroughcloth) 1 1) ] ]\n");
        for(int i=0;i<names.length;i++) {
            String name=names[i];
            s.append('\n').append(name).append(" -> [ Object(id(").append(name)
             .append(") name(").append(name).append(") class(ChairLeg) taxonomy(Furniture Chair Leg))\n")
             .append("    [ !I(TaperedSweep(samples(").append(numbers(samples[i]))
             .append(") up(0 0 1) segments(32) cap(all)) material(amberwarmwood) 1 1) ] ]\n");
        }
        return s.toString();
    }

    private static final class Row {
        final int t;
        final LegMatchScore.View[] views;
        final LegMatchScore.Decision decision;
        Row(int t,LegMatchScore.View[] views,LegMatchScore.Decision decision) {
            this.t=t; this.views=views; this.decision=decision;
        }
    }

    public static final class Result {
        public final int selectedT, diagnosticT, penaltyT, eligibleCount, evaluatedCount;
        /** Raw overlap score of match, NaN when no eligible state exists. */
        public final double rawSum;
        private final Row[] rows;
        private final List<Integer> ties;
        private final double[] albedo;
        private final byte[][] observed,rendered;
        private Result(Input[] input,double[] albedo,Row[] rows,LegMatchScore.Selection selection) {
            this.rows=rows;
            this.albedo=albedo;
            selectedT=selection.selectedT;
            diagnosticT=selection.diagnosticT;
            penaltyT=diagnosticT;
            eligibleCount=selection.eligibleCount;
            evaluatedCount=selection.evaluatedCount;
            ties=selection.tiedT;
            rawSum=selectedT<0?Double.NaN:rows[selectedT].decision.rawSum;
            observed=new byte[2][]; rendered=new byte[2][];
            for (int v=0;v<2;v++) {
                observed[v]=input[v].full(input[v].labels);
                byte[] band=null;
                if (selectedT>=0) {
                    band=input[v].render(parameters(selectedT));
                    // Rendered contours use the same front-divider exclusions as scoring.
                    if(v==0) {
                        for(int y=FIRST_Y;y<=901;y++) {
                            for(int x=0;x<input[v].width;x++) {
                                if(targetId(true,x,y,255,255,255)<0)
                                    band[(y-FIRST_Y)*input[v].width+x]=0;
                            }
                        }
                    }
                }
                rendered[v]=input[v].full(band);
            }
        }

        /** Copies of full source-size owner rasters. 0 outside the valid band. */
        public byte[] observedOwners(int view) { return observed[view].clone(); }
        public byte[] renderedOwners(int view) { return rendered[view].clone(); }

        /** Shared two-camera P3D geometry, exported only for an unambiguous eligible winner. */
        public String selectedGrammar() {
            return selectedT<0 || ties.size()!=1 ? null : grammarForState(selectedT,albedo);
        }

        /** Full per-ID and per-view measurements for any evaluated state. */
        public String stateJson(int t) {
            if (t<0 || t>=rows.length) throw new IllegalArgumentException("state outside 0..224");
            StringBuilder s=new StringBuilder(2600);
            rowJson(s,rows[t],true);
            return s.toString();
        }

        public String toJson() {
            StringBuilder out=new StringBuilder(48000);
            out.append("{\"selected_t\":").append(selectedT<0?"null":String.valueOf(selectedT))
                .append(",\"eligible_count\":").append(eligibleCount)
                .append(",\"evaluated_count\":").append(evaluatedCount)
                .append(",\"diagnostic_t\":").append(diagnosticT)
                .append(",\"raw_sum\":").append(num(rawSum))
                .append(",\"tied_t\":").append(ties)
                .append(",\"linear_albedo\":").append(Arrays.toString(albedo))
                .append(",\"gates\":{\"view_coverage\":0.75,\"view_iou\":0.65,\"per_visible_id_coverage\":0.4,")
                .append("\"per_visible_id_iou\":0.35,\"max_absent_spill\":0,\"require_observed_overlap\":true}")
                .append(",\"mask\":{\"first_y\":770,\"srgb_min_below\":225,\"front_ignore_divider_halfwidth_px\":4}")
                .append(",\"fit_views\":[\"front\",\"oblique\"],\"criteria\":")
                .append("\"Minimum sum of same-ID linear-RGB Euclidean distances after all coverage/IoU/absence gates. ")
                .append("Wrong IDs count as both a miss and a spill. Each miss or spill adds sqrt(3) only to the diagnostic. ")
                .append("An observed leg requires at least one matched pixel. Exact raw ties choose lowest t.\"")
                .append(",\"selected\":");
            if (selectedT<0) out.append("null"); else rowJson(out,rows[selectedT],true);
            out.append(",\"baseline\":"); rowJson(out,rows[0],true);
            out.append(",\"min_penalty\":"); rowJson(out,rows[diagnosticT],true);
            out.append(",\"states\":[");
            for(int i=0;i<rows.length;i++) {
                if(i>0) out.append(',');
                rowJson(out,rows[i],false);
            }
            return out.append("]}").toString();
        }

        private static void rowJson(StringBuilder s,Row row,boolean detailed) {
            s.append("{\"t\":").append(row.t).append(",\"eligible\":").append(row.decision.eligible)
             .append(",\"overlap_rgb_sum\":").append(num(row.decision.rawSum))
             .append(",\"penalized_sum\":").append(num(row.decision.penalized));
            if (detailed) {
                double[] p=parameters(row.t);
                s.append(",\"parameters\":{\"splay_x\":").append(p[0]).append(",\"splay_z\":").append(p[1])
                 .append(",\"foot_radius\":").append(p[2]).append(",\"mount_radius\":").append(p[3]).append("}")
                 .append(",\"views\":{");
                for (int v=0;v<2;v++) {
                    if (v>0) s.append(',');
                    s.append('"').append(NAMES[v]).append("\":{");
                    counts(s,row.views[v]);
                    s.append(",\"per_id\":{");
                    for (int id=1;id<=4;id++) {
                        if(id>1) s.append(',');
                        s.append('"').append(id).append("\":{");
                        counts(s,row.views[v].perId[id]); s.append('}');
                    }
                    s.append("}}");
                }
                s.append("},\"reasons\":[");
                boolean comma=false;
                for (String failure : row.decision.reasons) {
                    if (comma) s.append(',');
                    // The scorer generates these messages entirely from gate names and numbers.
                    String named=failure.replace("view 0","front").replace("view 1","oblique");
                    s.append('"').append(named).append('"');
                    comma=true;
                }
                s.append(']');
            }
            s.append('}');
        }

        private static void counts(StringBuilder s,LegMatchScore.Counts a) {
            s.append("\"target_pixels\":").append(a.target).append(",\"visible_pixels\":").append(a.visible)
             .append(",\"matched_pixels\":").append(a.matched).append(",\"missing_pixels\":").append(a.missing)
             .append(",\"spill_pixels\":").append(a.spill).append(",\"coverage\":").append(num(a.coverage))
             .append(",\"iou\":").append(num(a.iou)).append(",\"overlap_rgb_sum\":").append(num(a.rawSum))
             .append(",\"total\":").append(num(a.penalized));
        }

        private static String num(double x) { return Double.isFinite(x)?Double.toString(x):"null"; }
    }
}
