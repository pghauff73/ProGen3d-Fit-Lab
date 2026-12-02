package au.com.progen3d.fitlab;

import java.util.Arrays;

/** Plain-JVM regression checks for the Android four-leg scorer and state selector. */
public final class LegMatchScoreTest {
    private static int checks;
    private static final double ROOT3 = Math.sqrt(3);
    private static final LegMatchScore.Gates COMPLETE = new LegMatchScore.Gates(1, 1, 1, 1, 0);
    private static final LegMatchScore.Gates LOOSE = new LegMatchScore.Gates(0, 0, 0, 0, 0);

    private static void check(boolean value) {
        checks++;
        if (!value) throw new AssertionError("Check " + checks + " failed");
    }

    private static void near(double x, double y) { check(Math.abs(x - y) <= 1e-11); }

    private static void rejects(Runnable action) {
        boolean failed = false;
        try { action.run(); }
        catch (IllegalArgumentException | IllegalStateException expected) { failed = true; }
        check(failed);
    }

    private static LegMatchScore.Target target(byte... labels) {
        return new LegMatchScore.Target(labels.length, 1, new byte[labels.length * 3], labels, null);
    }

    private static LegMatchScore.View uniform(LegMatchScore.Target target, int count, double red) {
        LegMatchScore.Accumulator a = target.accumulator();
        for (int i = 0; i < count; i++) a.add(i, 1, red, 0, 0);
        return a.finish();
    }

    private static void colourAndIdentity() {
        near(LegMatchScore.linear(0), 0);
        near(LegMatchScore.linear(255), 1);
        near(LegMatchScore.linear(128), 0.21586050011389926);
        near(LegMatchScore.linear(10), 10.0 / (255 * 12.92));
        byte[] rgb = {(byte)128, (byte)255, 0, 0, 0, 0, 0, 0, 0,
                0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0};
        byte[] ids = {1, 1, 2, 0, 3, 4, 5};
        boolean[] mask = {true, true, true, true, false, true, true};
        LegMatchScore.Target t = new LegMatchScore.Target(7, 1, rgb, ids, mask);
        // The original arrays are free to be reused after target construction.
        Arrays.fill(rgb, (byte) 0); Arrays.fill(ids, (byte) 0); Arrays.fill(mask, false);
        LegMatchScore.Accumulator a = t.accumulator(1.5, 0.5);
        a.add(0, 1, 0, 0, 0);
        a.add(2, 1, .3, .6, 1); // target ID 2, rendered ID 1
        a.add(3, 4, 1, 1, 1);  // known background
        a.add(4, 3, Double.NaN, 0, 0); // excluded from counts and colour
        a.add(5, 5, 0, 0, 0);  // frontmost seat occludes visible target leg 4
        LegMatchScore.View v = a.finish();
        check(v == a.finish());
        check(v.target == 4 && v.visible == 3 && v.matched == 1);
        check(v.missing == 3 && v.spill == 2 && v.union == 6);
        check(v.validPixels == 6 && v.excludedPixels == 1 && v.identitySwaps == 1);
        near(v.coverage, .25); near(v.iou, 1./6); near(v.spatialIou, 2./5);
        check(v.perId[1].target == 2 && v.perId[1].visible == 2 && v.perId[1].matched == 1);
        check(v.perId[2].missing == 1 && v.perId[4].missing == 1 && v.perId[4].spill == 1);
        check(Double.isNaN(v.perId[3].coverage) && Double.isNaN(v.perId[3].iou));
        near(v.rawSum, Math.hypot(.21586050011389926, 1));
        near(v.penalized, v.rawSum + 3 * 1.5 + 2 * .5);
        rejects(() -> a.add(0, 1, 0, 0, 0));
    }

    private static void gatesAndTies() {
        LegMatchScore.Target t = target((byte)1, (byte)1, (byte)1, (byte)1);
        LegMatchScore.View small = uniform(t, 1, 0), fit = uniform(t, 4, .2);
        LegMatchScore.Selector s = new LegMatchScore.Selector(COMPLETE);
        check(!s.consider(0, small).eligible);
        check(s.result().selectedT == -1 && s.result().diagnosticT == 0);
        check(s.consider(9, fit).eligible);
        check(s.consider(3, fit).eligible);
        check(s.result().selectedT == 9 && s.result().tiedT.equals(Arrays.asList(9,3)));
        near(s.result().rawSum, .8);
        check(s.result().evaluatedCount == 3 && s.result().eligibleCount == 2);
        LegMatchScore.Selection snapshot = s.result();
        s.consider(12, uniform(t, 4, .1));
        check(snapshot.selectedT == 9 && snapshot.tiedT.size() == 2);
        check(s.result().tiedT.equals(Arrays.asList(12)));

        // Raw and penalized criteria genuinely disagree although both states pass.
        s = new LegMatchScore.Selector(new LegMatchScore.Gates(.75, .75, .75, .75, 0));
        s.consider(10, uniform(t,3,0)); s.consider(11,uniform(t,4,.2));
        check(s.result().selectedT == 10 && s.result().diagnosticT == 11);
        near(s.result().rawSum, 0); near(s.result().penalized, ROOT3);
        near(s.result().diagnosticPenalized, .8);

        LegMatchScore.Target pair = target((byte)1,(byte)1,(byte)1,(byte)2);
        LegMatchScore.View lost = uniform(pair, 3, 0);
        LegMatchScore.Decision d = new LegMatchScore.Selector(LOOSE).consider(0, lost);
        check(!d.eligible && d.reasons.contains("view 0 leg 2: no overlap"));
        // Any non-observed leg carries an explicit spill allowance, including mixed and empty views.
        LegMatchScore.Target empty = target((byte)0);
        LegMatchScore.Accumulator falseLeg = empty.accumulator();
        falseLeg.add(0, 1, 0, 0, 0);
        LegMatchScore.Selector narrow = new LegMatchScore.Selector(LOOSE);
        check(!narrow.consider(0, fit, falseLeg.finish()).eligible);
        check(narrow.consider(1, fit, empty.accumulator().finish()).eligible);
        LegMatchScore.Gates allowOne = new LegMatchScore.Gates(0, 0, 0, 0, 1);
        LegMatchScore.Selector tolerant = new LegMatchScore.Selector(new LegMatchScore.Gates[]{COMPLETE,allowOne},new double[]{1,1});
        check(tolerant.consider(0, fit, falseLeg.finish()).eligible);
        LegMatchScore.Selector allEmpty = new LegMatchScore.Selector(allowOne);
        check(!allEmpty.consider(0, empty.accumulator().finish()).eligible);
        check(allEmpty.result().selectedT == -1 && Double.isNaN(allEmpty.result().rawSum));
        check(new LegMatchScore.Selector(LOOSE).result().diagnosticT == -1);
    }

    private static void fixedSupportAndWeights() {
        LegMatchScore.Target first = target((byte)1), second = target((byte)1);
        LegMatchScore.Selector s = new LegMatchScore.Selector(
                new LegMatchScore.Gates[]{COMPLETE, COMPLETE}, new double[]{1, 3});
        s.consider(1, uniform(first,1,.5), uniform(second,1,0));
        s.consider(2, uniform(first,1,0), uniform(second,1,.2));
        check(s.result().selectedT == 1);
        near(s.result().rawSum,.5); near(s.result().weightedRawSum,.5);
        rejects(() -> s.consider(3,uniform(second,1,0),uniform(first,1,0)));
        rejects(() -> s.consider(3,uniform(first,1,0)));
        rejects(() -> s.consider(3,first.accumulator(3,4).finish(),uniform(second,1,0)));
        check(s.result().evaluatedCount == 2);
        LegMatchScore.Accumulator a = first.accumulator();
        rejects(() -> a.add(0,1,Double.NaN,0,0));
        a.add(0,1,0,0,0);
        rejects(() -> a.add(0,2,0,0,0));
        rejects(() -> a.add(-1,1,0,0,0));
        rejects(() -> new LegMatchScore.Gates(1.1,0,0,0,0));
        rejects(() -> new LegMatchScore.Gates(1,0,0,0,-1));

        LegMatchScore.Target two = target((byte)1,(byte)1,(byte)2,(byte)2);
        LegMatchScore.Accumulator b = two.accumulator();
        b.add(0,1,0,0,0); b.add(1,1,0,0,0); b.add(2,2,0,0,0);
        double[] lc={.5,.75,0,0}, li={.5,.75,0,0};
        LegMatchScore.Gates perLeg=new LegMatchScore.Gates(.75,.75,lc,li,new int[4]);
        Arrays.fill(lc,0); Arrays.fill(li,0);
        check(!new LegMatchScore.Selector(perLeg).consider(0,b.finish()).eligible);
    }

    /** The expected values come from leg_match/score.py on these same 8x8 arrays. */
    private static void pythonGolden() {
        byte[] rgb = new byte[64 * 3], ids = new byte[64];
        boolean[] valid = new boolean[64];
        for (int i = 0; i < 64; i++) {
            rgb[i*3] = (byte)(i*41+19);
            rgb[i*3+1] = (byte)(i*9+87);
            rgb[i*3+2] = (byte)(i*113+6);
            ids[i] = (byte)((i%7)%6);
            valid[i] = i%6 != 1;
        }
        LegMatchScore.Accumulator a = new LegMatchScore.Target(8,8,rgb,ids,valid).accumulator();
        for (int i=0; i<64; i++) {
            int owner = i%4 == 1 ? (ids[i]+1)%6 : ids[i];
            if (owner >= 1 && owner <= 4)
                a.add(i, owner, ((i*11+3)%17)/16.0, ((i*5+8)%9)/8.0, ((i*73+3)%65)/64.0);
        }
        LegMatchScore.View v = a.finish();
        check(v.validPixels == 53 && v.target == 31 && v.visible == 32 && v.matched == 25 && v.identitySwaps == 5);
        near(v.rawSum, 17.957226882038192); near(v.penalized, 40.473887380433595); near(v.spatialIou, 0.9090909090909091);
        double[] raw = {3.422168542358203, 4.7254036251287435, 4.124248011835332, 5.685406702715912};
        for (int id=1; id<=4; id++) near(v.perId[id].rawSum,raw[id-1]);
    }

    public static void main(String[] args) {
        pythonGolden();
        colourAndIdentity();
        gatesAndTies();
        fixedSupportAndWeights();
        System.out.println("LegMatchScore checks passed: "+checks);
    }
}
