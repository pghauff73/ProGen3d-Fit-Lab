package au.com.progen3d.fitlab;

import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

/** Activated workspace only. No WebView internet access or configurable destination. */
final class OpenAIConnection {
    private final WebView web;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private volatile String running;
    private volatile HttpsURLConnection active;
    private String key;

    OpenAIConnection(WebView web) { this.web = web; }

    @JavascriptInterface public synchronized boolean configure(String value) {
        if (closed || value == null || running != null) return false;
        if (!value.isEmpty() && !value.matches("sk-[A-Za-z0-9_-]{9,509}")) return false;
        key = value.isEmpty() ? null : value;
        return true;
    }

    @JavascriptInterface public synchronized boolean send(String id, String mode, String body) {
        if (closed || key == null || running != null || id == null || !id.matches("[a-z0-9-]{1,64}")
                || body == null || body.length() > 6000000) return false;
        String path;
        if ("assistant".equals(mode)) path = "responses";
        else if ("image".equals(mode)) path = "images/generations";
        else return false;
        running = id;
        String credential = key;
        executor.execute(() -> exchange(id, path, body, credential));
        return true;
    }

    private void exchange(String id, String path, String body, String credential) {
        HttpsURLConnection connection = null;
        int status = 0;
        String payload = "";
        try {
            connection = (HttpsURLConnection) new URL("https://api.openai.com/v1/" + path).openConnection();
            active = connection;
            if (closed || !id.equals(running)) return;
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setUseCaches(false);
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(180000);
            connection.setRequestProperty("Authorization", "Bearer " + credential);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            status = connection.getResponseCode();
            if (status == 200) {
                try (InputStream in = connection.getInputStream();
                     ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                    byte[] block = new byte[16384];
                    int count;
                    while ((count = in.read(block)) != -1) {
                        if (closed || !id.equals(running)) return;
                        if (buffer.size() + count > 18000000) throw new IOException();
                        buffer.write(block, 0, count);
                    }
                    payload = Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP);
                }
            }
        } catch (IOException | RuntimeException ignored) {
            // Never echo provider bodies, request headers or secrets to the WebView or logcat.
            status = 0;
        } finally {
            if (connection != null) connection.disconnect();
            active = null;
            synchronized (this) {
                if (id.equals(running)) running = null;
                else status = -1;
            }
        }
        if (status < 0 || closed) return;
        // Bound each script, including large PNG responses. All interpolated strings
        // are either validated request IDs or base64, never provider text.
        for (int start = 0; start < payload.length(); start += 98304) {
            emit(id, status, payload.substring(start, Math.min(payload.length(), start + 98304)), false);
        }
        emit(id, status, "", true);
    }

    private void emit(String id, int status, String chunk, boolean end) {
        web.post(() -> {
            if (!closed) web.evaluateJavascript("window.FitLabAIReply?.('" + id + "',"
                    + status + ",'" + chunk + "'," + end + ")", null);
        });
    }

    @JavascriptInterface public synchronized void cancel(String id) {
        if (running == null || !running.equals(id)) return;
        running = null;
        HttpsURLConnection connection = active;
        if (connection != null) new Thread(connection::disconnect, "fitlab-cancel").start();
    }

    synchronized void close() {
        closed = true;
        key = null;
        cancel(running);
        executor.shutdownNow();
    }
}
