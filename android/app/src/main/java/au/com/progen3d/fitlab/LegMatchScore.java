package au.com.progen3d.fitlab;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.Collections;
import java.util.List;

/**
 * Fixed-support visual distance for four physical chair legs. IDs 1..4 are
 * FL, FR, RL, RR; zero and other positive IDs represent known non-leg surfaces.
 * An excluded photo pixel supplies neither positive nor negative evidence.
 */
public final class LegMatchScore {
    private static final int LEGS = 4;
    private static final double DEFAULT_COST = Math.sqrt(3);
    private static final double[] SRGB = new double[256];

    static {
        for (int i = 0; i < SRGB.length; i++) {
            double s = i / 255.0;
            SRGB[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        }
    }

    private LegMatchScore() {}

    /** Convert one unsigned, 8-bit, gamma-encoded sRGB channel to linear RGB. */
    public static double linear(int channel) {
        if (channel < 0 || channel > 255) throw new IllegalArgumentException("Invalid sRGB channel");
        return SRGB[channel];
    }

    private static double unit(double x, String name) {
        if (!(x >= 0 && x <= 1)) throw new IllegalArgumentException(name + " must be in [0,1]");
        return x;
    }

    private static double cost(double x) {
        if (!Double.isFinite(x) || x < 0) throw new IllegalArgumentException("Invalid penalty");
        return x;
    }

    private static double ratio(long numerator, long denominator) {
        return denominator == 0 ? Double.NaN : (double) numerator / denominator;
    }

    /** Immutable copied source raster. Reuse its identity for every grammar state in this view. */
    public static final class Target {
        public final int width, height, size;
        public final long validPixels;
        private final byte[] colours, labels;
        private final long[] counts = new long[LEGS + 1];

        public Target(int width, int height, byte[] srgb, byte[] ids, boolean[] valid) {
            if (width <= 0 || height <= 0 || srgb == null || ids == null
                    || (long) width * height > Integer.MAX_VALUE / 3)
                throw new IllegalArgumentException("Invalid target dimensions or data");
            this.width = width;
            this.height = height;
            size = width * height;
            if (srgb.length != size * 3 || ids.length != size || (valid != null && valid.length != size))
                throw new IllegalArgumentException("Target raster dimensions differ");
            colours = srgb.clone();
            labels = new byte[size];
            long usable = 0;
            for (int i = 0; i < size; i++) {
                if (valid != null && !valid[i]) {
                    labels[i] = -1;
                    continue;
                }
                int id = ids[i] & 255;
                labels[i] = (byte) (id <= LEGS ? id : 0);
                counts[labels[i]]++;
                usable++;
            }
            validPixels = usable;
        }

        public Accumulator accumulator() { return accumulator(DEFAULT_COST, DEFAULT_COST); }

        public Accumulator accumulator(double missingCost, double spillCost) {
            return new Accumulator(this, cost(missingCost), cost(spillCost));
        }
    }

    /** Raw same-owner distance plus counts on the current fixed support. Undefined ratios are NaN. */
    public static class Counts {
        public final long target, visible, matched, missing, spill, union;
        public final double rawSum, penalized, coverage, iou;
        private Counts(long target, long visible, long matched, double raw, double missingCost, double spillCost) {
            this.target = target;
            this.visible = visible;
            this.matched = matched;
            missing = target - matched;
            spill = visible - matched;
            union = matched + missing + spill;
            rawSum = raw;
            penalized = raw + missing * missingCost + spill * spillCost;
            coverage = ratio(matched, target);
            iou = ratio(matched, union);
        }
    }

    public static final class View extends Counts {
        public final Counts[] perId;
        public final long validPixels, excludedPixels, identitySwaps;
        public final double spatialIou;
        private final Counts[] parts;
        private final Target source;
        private final double missingCost, spillCost;

        private View(Accumulator a, Counts[] parts, long nt, long nv, long nm, double raw) {
            super(nt, nv, nm, raw, a.missingCost, a.spillCost);
            source = a.source;
            validPixels = source.validPixels;
            excludedPixels = source.size - validPixels;
            identitySwaps = a.swaps;
            long spatialOverlap = nm + identitySwaps;
            spatialIou = ratio(spatialOverlap, nt + nv - spatialOverlap);
            this.parts = parts;
            perId = parts.clone();  // Index zero is unused.
            missingCost = a.missingCost;
            spillCost = a.spillCost;
        }
    }

    /**
     * Submit each final depth-tested rendered leg pixel once. Other pixels can be
     * omitted. Missing area follows from the Target's precomputed counts. Do not
     * submit intermediate ray hits or geometry occluded by a seat or another leg.
     */
    public static final class Accumulator {
        private final Target source;
        private final double missingCost, spillCost;
        private final long[] visible = new long[5], matched = new long[5];
        private final double[] sums = new double[5], compensation = new double[5];
        private final BitSet seen;
        private long swaps;
        private View finished;

        private Accumulator(Target source, double missingCost, double spillCost) {
            this.source = source;
            this.missingCost = missingCost;
            this.spillCost = spillCost;
            this.seen = new BitSet(source.size);
        }

        public void add(int pixelIndex, int owner, double red, double green, double blue) {
            if (finished != null) throw new IllegalStateException("Accumulator already finished");
            if (pixelIndex < 0 || pixelIndex >= source.size || owner < 0)
                throw new IllegalArgumentException("Invalid final rendered pixel");
            int actual = source.labels[pixelIndex];
            if (actual < 0) return;
            if (seen.get(pixelIndex)) throw new IllegalArgumentException("Duplicate final rendered pixel");
            if (owner >= 1 && owner <= LEGS) {
                unit(red, "red"); unit(green, "green"); unit(blue, "blue");
            }
            seen.set(pixelIndex);
            if (owner == 0 || owner > LEGS) return;
            visible[owner]++;
            if (actual != owner) {
                if (actual > 0) swaps++;
                return;
            }
            matched[owner]++;
            int j = 3 * pixelIndex;
            double dr = SRGB[source.colours[j] & 255] - red;
            double dg = SRGB[source.colours[j + 1] & 255] - green;
            double db = SRGB[source.colours[j + 2] & 255] - blue;
            double corrected = Math.sqrt(dr * dr + dg * dg + db * db) - compensation[owner];
            double next = sums[owner] + corrected;
            compensation[owner] = (next - sums[owner]) - corrected;
            sums[owner] = next;
        }

        public View finish() {
            if (finished != null) return finished;
            Counts[] parts = new Counts[LEGS + 1];
            long nt = 0, nv = 0, nm = 0;
            double raw = 0;
            for (int id = 1; id <= LEGS; id++) {
                parts[id] = new Counts(source.counts[id], visible[id], matched[id],
                        sums[id], missingCost, spillCost);
                nt += parts[id].target;
                nv += visible[id];
                nm += matched[id];
                raw += sums[id];
            }
            finished = new View(this, parts, nt, nv, nm, raw);
            return finished;
        }
    }

    /** Fixed eligibility policy. The four-element array overload is ordered FL, FR, RL, RR. */
    public static final class Gates {
        private final double coverage, iou;
        private final double[] legCoverage, legIou;
        private final int[] absentSpill;

        public Gates(double coverage, double iou, double legCoverage, double legIou, int absentSpill) {
            this(coverage, iou,
                    new double[]{legCoverage, legCoverage, legCoverage, legCoverage},
                    new double[]{legIou, legIou, legIou, legIou},
                    new int[]{absentSpill, absentSpill, absentSpill, absentSpill});
        }

        public Gates(double coverage, double iou, double[] legCoverage, double[] legIou, int[] absentSpill) {
            this.coverage = unit(coverage, "view coverage");
            this.iou = unit(iou, "view IoU");
            if (legCoverage == null || legIou == null || absentSpill == null
                    || legCoverage.length != LEGS || legIou.length != LEGS || absentSpill.length != LEGS)
                throw new IllegalArgumentException("A gate is required for each physical leg");
            this.legCoverage = legCoverage.clone();
            this.legIou = legIou.clone();
            this.absentSpill = absentSpill.clone();
            for (int i = 0; i < LEGS; i++) {
                unit(this.legCoverage[i], "leg coverage");
                unit(this.legIou[i], "leg IoU");
                if (this.absentSpill[i] < 0) throw new IllegalArgumentException("Invalid absent spill allowance");
            }
        }

        private void apply(View v, int viewIndex, List<String> failures) {
            String label = "view " + viewIndex;
            if (v.target > 0) {
                if (v.matched == 0) failures.add(label + ": no RGB overlap");
                if (v.coverage < coverage) failures.add(label + ": coverage");
                if (v.iou < iou) failures.add(label + ": IoU");
            }
            for (int id = 1; id <= LEGS; id++) {
                Counts p = v.parts[id];
                String leg = label + " leg " + id;
                if (p.target > 0) {
                    if (p.matched == 0) failures.add(leg + ": no overlap");
                    if (p.coverage < legCoverage[id - 1]) failures.add(leg + ": coverage");
                    if (p.iou < legIou[id - 1]) failures.add(leg + ": IoU");
                } else if (p.spill > absentSpill[id - 1]) {
                    failures.add(leg + ": absent spill");
                }
            }
        }
    }

    public static final class Decision {
        public final boolean eligible;
        public final int t;
        public final double rawSum, penalized, weightedRawSum, weightedPenalized;
        public final List<String> reasons;
        private Decision(int t, double raw, double penalty, double wr, double wp, List<String> reasons) {
            this.t = t;
            rawSum = raw;
            penalized = penalty;
            weightedRawSum = wr;
            weightedPenalized = wp;
            this.reasons = Collections.unmodifiableList(reasons);
            eligible = reasons.isEmpty();
        }
    }

    public static final class Selection {
        /** -1 represents no corresponding state. Costs are NaN in the absence of that state. */
        public final int selectedT, diagnosticT, eligibleCount, evaluatedCount;
        public final double rawSum, penalized, diagnosticPenalized, weightedRawSum;
        public final List<Integer> tiedT;
        private Selection(Selector s) {
            selectedT = s.best == null ? -1 : s.best.t;
            rawSum = s.best == null ? Double.NaN : s.best.rawSum;
            penalized = s.best == null ? Double.NaN : s.best.penalized;
            weightedRawSum = s.best == null ? Double.NaN : s.best.weightedRawSum;
            diagnosticT = s.diagnostic == null ? -1 : s.diagnostic.t;
            diagnosticPenalized = s.diagnostic == null ? Double.NaN : s.diagnostic.penalized;
            eligibleCount = s.eligible;
            evaluatedCount = s.evaluations;
            tiedT = Collections.unmodifiableList(new ArrayList<>(s.ties));
        }
    }

    /** One selector per fixed fit-view set and image resolution; minimum raw RGB after gating. */
    public static final class Selector {
        private final Gates[] gates;
        private final double[] weights;
        private final boolean broadcast;
        private View[] reference;
        private int evaluations, eligible;
        private final List<Integer> ties = new ArrayList<>();
        private Decision best, diagnostic;

        public Selector(Gates commonPolicy) {
            if (commonPolicy == null) throw new IllegalArgumentException("Missing view policy");
            gates = new Gates[]{commonPolicy};
            weights = new double[]{1};
            broadcast = true;
        }

        public Selector(Gates[] policies, double[] viewWeights) {
            if (policies == null || policies.length == 0 || Arrays.asList(policies).contains(null)
                    || viewWeights == null || viewWeights.length != policies.length)
                throw new IllegalArgumentException("Supply one policy and weight per fit view");
            gates = policies.clone();
            weights = viewWeights.clone();
            for (double w : weights) if (!Double.isFinite(w) || w <= 0)
                throw new IllegalArgumentException("Weights must be positive and finite");
            broadcast = false;
        }

        public Decision consider(int t, View... views) {
            if (t < 0 || views == null || views.length == 0 || (!broadcast && views.length != gates.length)
                    || (reference != null && views.length != reference.length))
                throw new IllegalArgumentException("Invalid candidate or changed fit-view count");
            double raw = 0, penalty = 0, wr = 0, wp = 0;
            long n = 0;
            List<String> reasons = new ArrayList<>();
            for (int i = 0; i < views.length; i++) {
                View v = views[i];
                if (v == null) throw new IllegalArgumentException("Missing fit view");
                if (reference != null && (v.source != reference[i].source
                        || v.missingCost != reference[i].missingCost || v.spillCost != reference[i].spillCost))
                    throw new IllegalArgumentException("Changed target or penalty settings for fit view " + i);
                int policy = broadcast ? 0 : i;
                gates[policy].apply(v, i, reasons);
                n += v.matched;
                raw += v.rawSum;
                penalty += v.penalized;
                wr += weights[policy] * v.rawSum;
                wp += weights[policy] * v.penalized;
            }
            if (n == 0) reasons.add("no RGB evidence in any fit view");
            if (reference == null) reference = views.clone();
            Decision d = new Decision(t, raw, penalty, wr, wp, reasons);
            evaluations++;
            if (diagnostic == null || wp < diagnostic.weightedPenalized) diagnostic = d;
            if (d.eligible) {
                eligible++;
                if (best == null || wr < best.weightedRawSum) {
                    best = d;
                    ties.clear();
                }
                if (wr == best.weightedRawSum) ties.add(t);
            }
            return d;
        }

        public Selection result() { return new Selection(this); }
    }
}
