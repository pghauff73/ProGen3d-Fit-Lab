package au.com.progen3d.fitlab;

import java.util.Arrays;
import java.util.Locale;

/** Controlled calm-versus-ebb comparison using the same path and production time-stepper. */
public final class OscillationExperiment {
    private static final int SIZE = 41, SAMPLES = 160, TICKS = 128;
    private static final double RADIUS = 12.0;
    private static final double[] X = new double[SAMPLES + 1], Y = new double[SAMPLES + 1];

    private static void run(String scenario, int period, int[] starts, OutwardFlow.Type... types) {
        run(scenario,period,starts,new boolean[types.length],types);
    }

    private static void run(String scenario, int period, int[] starts, boolean[] reverse,
                            OutwardFlow.Type... types) {
        int[] colors = new int[SIZE * SIZE];
        Arrays.fill(colors, 0xff808080);
        PixelField field = new PixelField(SIZE, SIZE, colors, null, 12);
        OutwardFlow.Clock clock = OutwardFlow.clock(field, new int[0][2], new int[0][2], new int[0],
                1, 1, 0, 0, SIZE - 1, SIZE - 1);
        for (int i = 0; i < types.length; i++) {
            double[] x = X.clone(), y = Y.clone();
            if (reverse[i]) {
                for (int k = 0; k <= SAMPLES; k++) {
                    x[k] = X[SAMPLES-k];
                    y[k] = Y[SAMPLES-k];
                }
            }
            clock.withCircle(types[i], x, y, starts[i], 20, period);
        }
        for (int tick = 1; tick <= TICKS; tick++) {
            OutwardFlow.Wave wave = clock.next();
            for (int i = 0; i < wave.routes.size(); i++) {
                OutwardFlow.Route r = wave.routes.get(i);
                System.out.printf(Locale.ROOT, "%s,%d,%d,%d,%s,%d,%d,%d,%.9f,%.9f,%.9f,%.9f,%.9f,%.9f%n",
                        scenario, period, tick, i, r.type, starts[i], r.demand, r.capacity, r.lapLengthPx,
                        r.unwrappedPx, r.progressPx, r.signedSpeed, r.physicalX, r.physicalY);
            }
        }
    }

    public static void main(String[] args) {
        for (int i = 0; i < SAMPLES; i++) {
            double angle = i * (2 * Math.PI / SAMPLES);
            X[i] = 20 + RADIUS * Math.cos(angle);
            Y[i] = 20 + RADIUS * Math.sin(angle);
        }
        X[SAMPLES] = X[0];
        Y[SAMPLES] = Y[0];
        System.out.println("scenario,period,tick,line,type,departure,demand,capacity,path_px,signed_position_px,travel_px,signed_speed,x,y");
        OutwardFlow.Type c = OutwardFlow.Type.CONNECTED, b = OutwardFlow.Type.BOUNDARY;
        for (int p : new int[]{0,16,32,64,128}) run("solo",p,new int[]{0},c);
        for (int p : new int[]{0,32}) {
            run("same_pair",p,new int[]{0,0},c,c);
            run("same_opposed",p,new int[]{0,0},new boolean[]{false,true},c,c);
            run("mixed_opposed",p,new int[]{0,0},new boolean[]{false,true},c,b);
            run("mixed_pair",p,new int[]{0,0},c,b);
            run("connected_overload",p,new int[]{0,0,0,0},c,c,c,b);
            run("boundary_overload",p,new int[]{0,0,0,0},b,b,b,c);
            run("staggered_pair",p,new int[]{0,8},c,c);
        }
    }
}
