package au.com.progen3d.fitlab;

import android.app.Instrumentation;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.Debug;
import android.os.SystemClock;
import android.util.Log;

import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;

import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.*;

/** First-run metrics on the original front photograph, separate from WebView startup. */
public final class PixelStudyDeviceTest {
    private static long now() { return SystemClock.elapsedRealtimeNanos(); }
    private static String ms(long ns) { return String.format(Locale.ROOT, "%.3f", ns / 1e6); }

    /** Process managed heap in use plus allocated native heap; excludes graphics/RSS and free heap. */
    private static final class MemorySampler extends Thread {
        final long baseline = allocated();
        long peak = baseline;
        int samples = 1;

        MemorySampler() { super("FitLab allocation sampler"); }

        private static long allocated() {
            Runtime runtime = Runtime.getRuntime();
            return runtime.totalMemory() - runtime.freeMemory() + Debug.getNativeHeapAllocatedSize();
        }

        synchronized void sample() {
            peak = Math.max(peak, allocated());
            samples++;
        }

        @Override public void run() {
            try {
                while (!isInterrupted()) { sample(); Thread.sleep(25); }
            } catch (InterruptedException finished) {
                interrupt();
            }
        }
    }

    /** Verify actual scan entry, interrupt the worker and join it before stopping the timer. */
    private static long cancellationTime(PixelField photo) throws InterruptedException {
        AtomicReference<Throwable> failure = new AtomicReference<>();
        AtomicBoolean observed = new AtomicBoolean(false);
        Thread worker = new Thread(() -> {
            try {
                while (true) ConnectedSquares.analyze(photo, 3, .10, 2);
            } catch (CancellationException expected) {
                observed.set(true);
            } catch (Throwable thrown) {
                failure.set(thrown);
            }
        }, "FitLab cancellation probe");
        worker.start();
        boolean inScan = false;
        long start;
        try {
            long deadline = now() + 30_000_000_000L;
            while (worker.isAlive() && now() < deadline && !inScan) {
                for (StackTraceElement e : worker.getStackTrace()) {
                    if (e.getClassName().startsWith(ConnectedSquares.class.getName()) && e.getMethodName().equals("run")) {
                        inScan = true;
                        break;
                    }
                }
                if (!inScan) Thread.sleep(1);
            }
        } finally {
            start = now();
            worker.interrupt();
            worker.join(30000);
        }
        long elapsed = now() - start;
        assertFalse("Interrupted grouping worker did not exit", worker.isAlive());
        if (failure.get() != null) throw new AssertionError("Grouping worker failed", failure.get());
        assertTrue("Could not observe an in-flight grouping scan", inScan);
        assertTrue("Grouping did not return through its cancellation path", observed.get());
        return elapsed;
    }

    @Test public void originalFrontGroupingMetricsAndWorkerCancellation() throws Exception {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Context context = instrumentation.getTargetContext();
        MemorySampler memory = new MemorySampler();
        PixelField field;
        OrientedPhoto source;
        ConnectedSquares.Result result;
        long decoded, prepared, grouped;
        memory.start();
        long start = now();
        try {
            source = new OrientedPhoto("front", context.getAssets(), context.getFilesDir());
            Bitmap original = source.region(new Rect(0, 0, source.width, source.height));
            int[] pixels = new int[source.width * source.height];
            try {
                original.getPixels(pixels, 0, source.width, 0, 0, source.width, source.height);
            } finally {
                original.recycle();
            }
            decoded = now();
            memory.sample();
            field = new PixelField(source.width, source.height, pixels, null, 12);
            prepared = now();
            memory.sample();
            result = ConnectedSquares.analyze(field, 3, .10, 2);
            grouped = now();
            memory.sample();
        } finally {
            memory.interrupt();
            memory.join(30000);
        }
        assertFalse("Allocation sampler did not exit", memory.isAlive());
        long cancel = cancellationTime(field);
        Bundle report = new Bundle();
        report.putString("device", Build.MANUFACTURER + " " + Build.MODEL + " (" + Build.DEVICE + ")");
        report.putString("api", String.valueOf(Build.VERSION.SDK_INT));
        report.putString("abis", Arrays.toString(Build.SUPPORTED_ABIS));
        report.putString("maxJavaHeapBytes", String.valueOf(Runtime.getRuntime().maxMemory()));
        report.putString("sourceSha256", source.digest);
        report.putString("sourceDimensions", source.width + "x" + source.height);
        report.putString("sourceReadDecodeAndExtractMs", ms(decoded - start));
        report.putString("fieldCreationMs", ms(prepared - decoded));
        report.putString("groupSquaresMs", ms(grouped - prepared));
        report.putString("samplePeriodMs", "25 plus stage boundaries");
        report.putString("allocationSamples", String.valueOf(memory.samples));
        report.putString("baselineJavaPlusNativeHeapBytes", String.valueOf(memory.baseline));
        report.putString("sampledPeakJavaPlusNativeHeapBytes", String.valueOf(memory.peak));
        report.putString("sampledPeakGrowthBytes", String.valueOf(memory.peak - memory.baseline));
        report.putString("cancelInterruptThroughWorkerExitMs", ms(cancel));
        report.putString("acceptedSquares", String.valueOf(result.acceptedTiles));
        report.putString("regions", String.valueOf(result.groupCount));
        report.putString("sidesJoinedOfTested", result.joinedSides + "/" + result.testedSides);
        instrumentation.sendStatus(2, report);
        Log.i("FitLabPixelMetrics", report.toString());
        assertEquals(988, source.width);
        assertEquals(1133, source.height);
        assertEquals(110950, result.acceptedTiles);
        assertEquals(226, result.groupCount);
        assertEquals(211327, result.joinedSides);
        assertEquals(211724, result.testedSides);
    }
}
