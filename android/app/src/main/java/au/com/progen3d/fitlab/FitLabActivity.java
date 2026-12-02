package au.com.progen3d.fitlab;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/** Bundled Fit Lab workspace with a local, user-directed Save document action. */
public final class FitLabActivity extends Activity {
    private static final String LOCAL_ORIGIN = "https://fitlab.invalid/";
    private static final int SAVE_DOCUMENT = 73;
    private static final Pattern EXPORT_NAME =
            Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9._ -]*\\.(?:json|p3d)");
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private WebView web;
    private String pendingName;
    private File pendingFile;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        int paper = Color.rgb(238, 245, 249);
        web.setBackgroundColor(paper);
        getWindow().setStatusBarColor(paper);
        getWindow().setNavigationBarColor(paper);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 35) {
            web.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
        }
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                if ("data".equals(scheme) || "blob".equals(scheme)) return null;
                return new WebResourceResponse("text/plain", "UTF-8",
                        new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new LocalExports(), "FitLabAndroid");
        if (state != null) {
            String remembered = state.getString("pendingFile");
            if (remembered != null && remembered.matches("fitlab-export-[a-zA-Z0-9_-]+\\.utf8")) {
                File file = new File(getCacheDir(), remembered);
                if (file.isFile()) {
                    pendingFile = file;
                    pendingName = state.getString("pendingName");
                }
            }
        }
        try (InputStream source = getAssets().open("workspace.html");
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            copy(source, bytes);
            String page = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
            web.loadDataWithBaseURL(LOCAL_ORIGIN, page, "text/html", "UTF-8", null);
        } catch (IOException e) {
            Toast.makeText(this, "Could not open the bundled workspace.", Toast.LENGTH_LONG).show();
        }
    }

    public final class LocalExports {
        @JavascriptInterface
        public boolean saveText(String name, String text) {
            if (name == null || text == null || !EXPORT_NAME.matcher(name).matches()) return false;
            synchronized (FitLabActivity.this) {
                if (pendingFile != null || isFinishing() || isDestroyed()) return false;
                try {
                    pendingFile = File.createTempFile("fitlab-export-", ".utf8", getCacheDir());
                    pendingName = name;
                    try (FileOutputStream stream = new FileOutputStream(pendingFile)) {
                        stream.write(text.getBytes(StandardCharsets.UTF_8));
                    }
                } catch (IOException failure) {
                    clearPending();
                    return false;
                }
            }
            runOnUiThread(() -> chooseDestination(name));
            return true;
        }
    }

    private void chooseDestination(String name) {
        if (isFinishing() || isDestroyed()) return;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // A generic type preserves the custom .p3d extension in the system document picker.
        intent.setType(name.endsWith(".json") ? "application/json" : "application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(intent, SAVE_DOCUMENT);
        } catch (ActivityNotFoundException e) {
            clearPending();
            Toast.makeText(this, "Android could not open a document picker.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected synchronized void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (pendingFile != null) {
            state.putString("pendingFile", pendingFile.getName());
            state.putString("pendingName", pendingName);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != SAVE_DOCUMENT) return;
        Uri destination = data == null ? null : data.getData();
        if (result != RESULT_OK || destination == null) {
            clearPending();
            return;
        }
        final File file;
        final String name;
        synchronized (this) {
            file = pendingFile;
            name = pendingName;
            pendingFile = null;
            pendingName = null;
        }
        if (file == null) return;
        Context app = getApplicationContext();
        writer.execute(() -> {
            String message;
            try (InputStream source = new FileInputStream(file);
                 OutputStream target = app.getContentResolver().openOutputStream(destination, "wt")) {
                if (target == null) throw new IOException("No writable document stream");
                copy(source, target);
                message = "Saved " + name;
            } catch (IOException | SecurityException e) {
                message = "Could not save " + name;
            } finally {
                file.delete();
            }
            final String notice = message;
            runOnUiThread(() -> Toast.makeText(app, notice, Toast.LENGTH_SHORT).show());
        });
    }

    private synchronized void clearPending() {
        if (pendingFile != null) pendingFile.delete();
        pendingName = null;
        pendingFile = null;
    }

    private static void copy(InputStream input, OutputStream output) throws IOException {
        byte[] buffer = new byte[16384];
        int n;
        while ((n = input.read(buffer)) != -1) output.write(buffer, 0, n);
    }

    @Override
    protected void onDestroy() {
        writer.shutdown();
        if (isFinishing()) clearPending();
        if (web != null) {
            web.removeJavascriptInterface("FitLabAndroid");
            web.destroy();
        }
        super.onDestroy();
    }
}
