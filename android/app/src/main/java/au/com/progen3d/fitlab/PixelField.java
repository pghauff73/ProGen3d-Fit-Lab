package au.com.progen3d.fitlab;

import java.util.concurrent.CancellationException;

/** Source-pixel RGB8 measurements. Coordinates are pixel indices in the oriented image. */
public final class PixelField {
    public final int width, height;
    /** Owned by this field. Callers must treat the supplied ARGB and mask arrays as read-only. */
    public final int[] argb;
    public final double threshold;
    private final boolean[] mask;
    private final int cutoff;
    private final int[] right, down;

    public PixelField(int width, int height, int[] argb, boolean[] valid, double threshold) {
        long count = (long) width * height;
        if (width < 1 || height < 1 || count > Integer.MAX_VALUE || argb == null ||
            argb.length != count || (valid != null && valid.length != count))
            throw new IllegalArgumentException("Invalid source raster or mask dimensions.");
        if (!Double.isFinite(threshold) || threshold < 0)
            throw new IllegalArgumentException("RGB distance threshold must be finite and nonnegative.");
        this.width = width;
        this.height = height;
        this.argb = argb;
        this.mask = valid;
        this.threshold = threshold;
        // Squaring a rounded sqrt(n) can round up, admitting an exact-threshold tie.
        int lo = -1, hi = 3 * 255 * 255;
        while (lo < hi) {
            int mid = (lo + hi + 1) / 2;
            if (Math.sqrt(mid) < threshold) lo = mid;
            else hi = mid - 1;
        }
        cutoff = lo;
        right = new int[(int) count];
        down = new int[(int) count];
        for (int y = 0; y < height; y++) {
            checkCancelled();
            for (int x = 0, i = y * width; x < width; x++, i++) {
                boolean observed = available(i);
                right[i] = observed && x + 1 < width && available(i + 1) ? rgbDistance(i, i + 1) : -1;
                down[i] = observed && y + 1 < height && available(i + width) ? rgbDistance(i, i + width) : -1;
            }
        }
    }

    static void checkCancelled() {
        if (Thread.currentThread().isInterrupted()) throw new CancellationException("Pixel analysis interrupted");
    }

    private boolean available(int i) {
        return (argb[i] >>> 24) != 0 && (mask == null || mask[i]);
    }

    private int rgbDistance(int a, int b) {
        int p = argb[a], q = argb[b];
        int r = ((p >>> 16) & 255) - ((q >>> 16) & 255);
        int g = ((p >>> 8) & 255) - ((q >>> 8) & 255);
        int blue = (p & 255) - (q & 255);
        return r * r + g * g + blue * blue;
    }

    public boolean valid(int x, int y) {
        return x >= 0 && y >= 0 && x < width && y < height && available(y * width + x);
    }

    /** Squared RGB8 distance, or -1 for unknown / non-cardinal comparisons. */
    public int distance2(int x, int y, int x2, int y2) {
        if (x < 0 || x >= width || x2 < 0 || x2 >= width ||
            y < 0 || y >= height || y2 < 0 || y2 >= height) return -1;
        int i = y * width + x;
        if (y == y2) {
            if (x2 == x + 1) return right[i];
            if (x2 == x - 1) return right[i - 1];
        } else if (x == x2) {
            if (y2 == y + 1) return down[i];
            if (y2 == y - 1) return down[i - width];
        }
        return -1;
    }

    public boolean linked(int x, int y, int x2, int y2) {
        int value = distance2(x, y, x2, y2);
        return value >= 0 && value <= cutoff;
    }
}
