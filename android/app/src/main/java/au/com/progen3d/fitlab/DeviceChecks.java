package au.com.progen3d.fitlab;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import android.os.PowerManager;
import android.webkit.JavascriptInterface;
import org.json.JSONException;
import org.json.JSONObject;

/** Current workspace only. No images, speech contents, identifiers or network access. */
final class DeviceChecks {
    private final ActivityManager memory;
    private final PowerManager power;
    private final FitVoice voice;
    private volatile String camera = "untested";
    private volatile int imports;

    DeviceChecks(Context context, FitVoice voice) {
        memory = context.getSystemService(ActivityManager.class);
        power = context.getSystemService(PowerManager.class);
        this.voice = voice;
    }

    void camera(String state) {
        if ("decoded".equals(state)) imports++;
        camera = state;
    }

    @JavascriptInterface public String sample() {
        try {
            ActivityManager.MemoryInfo mem = new ActivityManager.MemoryInfo();
            memory.getMemoryInfo(mem);
            Runtime rt = Runtime.getRuntime();
            JSONObject result = new JSONObject();
            result.put("api", Build.VERSION.SDK_INT);
            result.put("heapBytes", rt.totalMemory() - rt.freeMemory());
            result.put("maxHeapBytes", rt.maxMemory());
            result.put("availableBytes", mem.availMem);
            result.put("lowMemory", mem.lowMemory);
            result.put("thermal", JSONObject.NULL);
            if (Build.VERSION.SDK_INT >= 29 && power != null) {
                try { result.put("thermal", power.getCurrentThermalStatus()); }
                catch (RuntimeException ignored) { /* The vendor service may be unavailable. */ }
            }
            result.put("camera", camera);
            result.put("capturesDecoded", imports);
            result.put("speech", voice.state());
            return result.toString();
        } catch (JSONException | RuntimeException unavailable) {
            return "{}";
        }
    }
}
