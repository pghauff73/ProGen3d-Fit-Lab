package au.com.progen3d.fitlab;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ColorSpace;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Per-WebView bridge for the offline bundled-photo Java study. */
public final class ChairLegStudyBridge implements AutoCloseable {
    private static final String FRONT = "chair-leg-study/Screenshot_20261129_082631_Chrome~2.webp";
    private static final String OBLIQUE = "chair-leg-study/Screenshot_20261129_082610_Chrome.webp";
    private final AssetManager assets;
    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private volatile boolean cancelling;
    private boolean running;

    ChairLegStudyBridge(AssetManager assets, WebView web) {
        this.assets = assets;
        this.web = web;
    }

    @JavascriptInterface
    public synchronized boolean start() {
        if (closed || running) return false;
        running = true;
        cancelling = false;
        worker.execute(this::fit);
        return true;
    }

    @JavascriptInterface
    public synchronized boolean cancel() {
        if (closed || !running) return false;
        cancelling = true;
        return true;
    }

    private void checkCancelled() {
        if (closed || cancelling || Thread.currentThread().isInterrupted()) throw new CancellationException();
    }

    private byte[] loadRgb(String name, int w, int h) throws IOException {
        checkCancelled();
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inScaled = false;
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        options.inPreferredColorSpace = ColorSpace.get(ColorSpace.Named.SRGB);
        Bitmap image;
        try (InputStream bytes = assets.open(name)) {
            image = BitmapFactory.decodeStream(bytes, null, options);
        }
        if (image == null) throw new IOException("Could not decode the bundled chair photo.");
        try {
            if (image.getWidth() != w || image.getHeight() != h)
                throw new IOException("Bundled chair photo dimensions differ from the fit inputs.");
            byte[] rgb = new byte[3*w*h];
            int[] row = new int[w];
            int i = 0;
            for (int y=0; y<h; y++) {
                if (y%64 == 0) checkCancelled();
                image.getPixels(row, 0, w, 0, y, w, 1);
                for (int pixel : row) {
                    rgb[i++] = (byte)(pixel >>> 16);
                    rgb[i++] = (byte)(pixel >>> 8);
                    rgb[i++] = (byte)pixel;
                }
            }
            return rgb;
        } finally {
            image.recycle();
        }
    }

    private void fit() {
        try {
            byte[] front = loadRgb(FRONT,988,1133);
            byte[] oblique = loadRgb(OBLIQUE,1144,1129);
            long[] last = {0};
            ChairLegPhotoFit.Result result = ChairLegPhotoFit.fit(front,988,1133,oblique,1144,1129,(done,total) -> {
                if (closed || cancelling || Thread.currentThread().isInterrupted()) return false;
                long now = SystemClock.elapsedRealtime();
                if (done == total || now-last[0] >= 120) {
                    last[0] = now;
                    main.post(() -> {
                        if (!closed && !cancelling) emit("progress", "["+done+","+total+"]");
                    });
                }
                return true;
            });
            checkCancelled();
            JSONObject report = new JSONObject(result.toJson());
            String grammar = result.selectedGrammar();
            if (grammar != null) report.put("selected_grammar",grammar);
            if (result.selectedT >= 0) {
                JSONArray previews = new JSONArray();
                previews.put(preview(front,988,1133,result.observedOwners(0),result.renderedOwners(0)));
                previews.put(preview(oblique,1144,1129,result.observedOwners(1),result.renderedOwners(1)));
                report.put("previews",previews);
            }
            finish("result",report.toString());
        } catch (CancellationException e) {
            finish("cancelled", "null");
        } catch (IOException | JSONException | RuntimeException e) {
            finish("error", JSONObject.quote(e.getMessage() == null ? "Chair leg fit failed." : e.getMessage()));
        } catch (OutOfMemoryError e) {
            finish("error", JSONObject.quote("There was insufficient memory for the full-resolution photos."));
        }
    }

    /** Sample the scored leg band for display after the full-resolution fit. */
    private String preview(byte[] rgb,int w,int h,byte[] observed,byte[] rendered) throws IOException {
        final int first = ChairLegPhotoFit.FIRST_Y;
        final int width = 440;
        final int height = Math.max(1,Math.round(width*(h-first)/(float)w));
        int[] pixels = new int[width*height];
        for (int y=0; y<height; y++) {
            checkCancelled();
            int srcY=first+(int)((y+.5)*(h-first)/height);
            for (int x=0; x<width; x++) {
                int i=srcY*w+(int)((x+.5)*w/width);
                int r=rgb[3*i]&255, g=rgb[3*i+1]&255, b=rgb[3*i+2]&255;
                int label=observed[i]&255, owner=rendered[i]&255;
                // IDs other than 1..4 are unscored. Keep their source colours.
                if (label<=4 && owner<=4 && (label!=0 || owner!=0)) {
                    int dye = label==owner ? 0x008469 : label==0 ? 0x9443a5 : owner==0 ? 0xd6670b : 0xb90038;
                    r=(r+3*((dye>>16)&255))/4;
                    g=(g+3*((dye>>8)&255))/4;
                    b=(b+3*(dye&255))/4;
                }
                pixels[y*width+x]=0xff000000|(r<<16)|(g<<8)|b;
            }
        }
        Bitmap small=Bitmap.createBitmap(pixels,width,height,Bitmap.Config.ARGB_8888);
        try (ByteArrayOutputStream out=new ByteArrayOutputStream()) {
            if (!small.compress(Bitmap.CompressFormat.PNG,100,out)) throw new IOException("Could not encode the fit overlay.");
            return "data:image/png;base64,"+Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP);
        } finally {
            small.recycle();
        }
    }

    private void finish(String type,String json) {
        main.post(() -> {
            synchronized (this) {
                running = false;
                if (closed) return;
                if (cancelling) {
                    emit("cancelled","null");
                    return;
                }
            }
            emit(type,json);
        });
    }

    private void emit(String type, String json) {
        web.evaluateJavascript("window.FitLabLegStudyEvent?.("+JSONObject.quote(type)+",JSON.parse("
                +JSONObject.quote(json)+"))", null);
    }

    @Override public synchronized void close() {
        closed = true;
        cancelling = true;
        worker.shutdownNow();
        main.removeCallbacksAndMessages(null);
    }
}
