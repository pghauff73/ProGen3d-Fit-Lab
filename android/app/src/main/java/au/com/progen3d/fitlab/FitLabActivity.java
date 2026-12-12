package au.com.progen3d.fitlab;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebChromeClient;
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

import org.json.JSONObject;
import org.json.JSONException;
import java.util.LinkedHashSet;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/** Bundled Fit Lab workspace with a local, user-directed Save document action. */
public final class FitLabActivity extends Activity {
    private static final String LOCAL_ORIGIN = "https://fitlab.invalid/";
    private static final int SAVE_DOCUMENT = 73;
    private static final int PICK_FIELDS = 75;
    private static final int PICK_HDR = 76;
    private static final int PICK_PATCH_PHOTOS = 74;
    private static final Pattern EXPORT_NAME =
            Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9._ -]*\\.(?:json|p3d|obj|mtl|png|zip|csv|exr)");
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private WebView web;
    private volatile LocalExports activeExports;
    private volatile NativeFits activeNativeFits;
    private OpenAIConnection ai;
    private FitVoice voice;
    private DeviceChecks checks;
    private static final int CAPTURE_PHOTO = 77;
    private static final int URI_GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private ChairLegStudyBridge legStudy;
    private PixelStudyBridge pixelStudy;
    private volatile PatchPhotos activePatchPhotos;
    private String pendingName;
    private File pendingFile;
    private boolean handlingBack;
    private final Handler activationHandler = new Handler(Looper.getMainLooper());
    private volatile Activation activation;
    private long licenseUntil = -1;

    /** The only bridge attached to a locked WebView. */
    public final class Activation {
        private final SharedPreferences prefs = getSharedPreferences("activation", MODE_PRIVATE);

        @JavascriptInterface public String current() {
            return activation == this ? prefs.getString("license", "") : "";
        }

        @JavascriptInterface public boolean store(String token) {
            if (activation != this || token == null) return false;
            if (!token.isEmpty() && licensedUntil(token) < 0) return false;
            SharedPreferences.Editor edit = prefs.edit();
            if (token.isEmpty()) edit.remove("license");
            else edit.putString("license", token);
            if (!edit.commit()) return false;
            // Never reuse a privileged WebView after a change of licence.
            activationHandler.post(() -> {
                if (activation == this) {
                    disposeWorkspace();
                    openWorkspace();
                }
            });
            return true;
        }
    }

    private static long licensedUntil(String token) {
        return LicenseVerifier.expiry(token, BuildConfig.ACTIVATION_SPKI, System.currentTimeMillis());
    }

    private final Runnable expiryCheck = this::checkExpiry;
    private void checkExpiry() {
        activationHandler.removeCallbacks(expiryCheck);
        if (web == null || licenseUntil <= 0) return;
        long remaining = licenseUntil - System.currentTimeMillis();
        if (remaining <= 0) {
            disposeWorkspace();
            openWorkspace();
        } else {
            activationHandler.postDelayed(expiryCheck, Math.min(remaining, 60000L));
        }
    }

    @Override protected void onResume() {
        super.onResume();
        checkExpiry();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (handlingBack) return;
        WebView current = web;
        if (current == null) {
            super.onBackPressed();
            return;
        }
        handlingBack = true;
        current.evaluateJavascript("Boolean(window.FitLabCloseAI?.() || window.FitLabCloseStudio?.() || window.FitLabCloseExample?.() || window.FitLabCloseCurves?.() || window.FitLabCloseField?.() || window.FitLabCloseFlow?.() || window.FitLabCloseLegStudy?.() || window.FitLabProjectBack?.())", value -> {
            handlingBack = false;
            if (!Boolean.parseBoolean(value)) FitLabActivity.super.onBackPressed();
        });
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int paper = Color.WHITE;
        getWindow().setBackgroundDrawable(new ColorDrawable(paper));
        getWindow().setStatusBarColor(paper);
        getWindow().setNavigationBarColor(paper);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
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
        if (state != null && state.getBoolean("awaitingWorkspaceRetry")) {
            showWorkspaceRecovery();
        } else {
            openWorkspace();
        }
    }

    private void showContent(View content) {
        setContentView(content);
        if (Build.VERSION.SDK_INT >= 35) {
            ViewGroup parent = findViewById(android.R.id.content);
            parent.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets.inset(bars.left, bars.top, bars.right, bars.bottom);
            });
            parent.requestApplyInsets();
        }
    }

    private void openWorkspace() {
        if (web != null || isFinishing() || isDestroyed()) return;
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        showContent(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        // Enable confirmation dialogs for discarding edits and replacing motion keys.
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                if (view == web) {
                    disposeWorkspace();
                    if (!isFinishing() && !isDestroyed()) showWorkspaceRecovery();
                }
                return true;
            }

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
        activation = new Activation();
        web.addJavascriptInterface(activation, "FitLabLicense");
        licenseUntil = licensedUntil(activation.current());
        if (licenseUntil >= 0) attachWorkspaceBridges();
        if (licenseUntil > 0) activationHandler.post(expiryCheck);
        // AssetInputStream.available reports the remaining asset length.
        // Allocate once to avoid two extra copies of the embedded offline model.
        try (java.io.DataInputStream source = new java.io.DataInputStream(getAssets().open("workspace.html"))) {
            byte[] bytes = new byte[source.available()];
            source.readFully(bytes);
            String page = new String(bytes, StandardCharsets.UTF_8);
            web.loadDataWithBaseURL(LOCAL_ORIGIN, page, "text/html", "UTF-8", null);
        } catch (IOException e) {
            Toast.makeText(this, "Could not open the bundled workspace.", Toast.LENGTH_LONG).show();
        }
    }

    private void attachWorkspaceBridges() {
        voice = new FitVoice(web);
        web.addJavascriptInterface(voice, "FitLabVoice");
        checks = new DeviceChecks(this, voice);
        web.addJavascriptInterface(checks, "FitLabDevice");
        ai = new OpenAIConnection(web);
        web.addJavascriptInterface(ai, "FitLabOpenAI");
        activeExports = new LocalExports();
        web.addJavascriptInterface(activeExports, "FitLabAndroid");
        activePatchPhotos = new PatchPhotos();
        web.addJavascriptInterface(activePatchPhotos, "FitLabPatchPhotos");
        legStudy = new ChairLegStudyBridge(getAssets(), web);
        web.addJavascriptInterface(legStudy, "FitLabLegStudy");
        pixelStudy = new PixelStudyBridge(getAssets(), new File(getFilesDir(), "photo-originals"), web);
        web.addJavascriptInterface(pixelStudy, "FitLabFlow");
        if (NativeScreenArray.isAvailable()) {
            activeNativeFits = new NativeFits();
            web.addJavascriptInterface(activeNativeFits, "FitLabNative");
        }
    }

    private void showWorkspaceRecovery() {
        View recovery = getLayoutInflater().inflate(R.layout.workspace_recovery,
                findViewById(android.R.id.content), false);
        recovery.findViewById(R.id.reopen_workspace).setOnClickListener(button -> openWorkspace());
        showContent(recovery);
    }

    private void disposeWorkspace() {
        activationHandler.removeCallbacks(expiryCheck);
        activation = null;
        licenseUntil = -1;
        WebView old = web;
        if (old == null) return;
        if (voice != null) { voice.close(); voice = null; }
        if (activePatchPhotos != null) activePatchPhotos.cleanupCapture();
        if (ai != null) { ai.close(); ai = null; }
        if (pixelStudy != null) {
            pixelStudy.close();
            pixelStudy = null;
        }
        if (legStudy != null) {
            legStudy.close();
            legStudy = null;
        }
        activeExports = null;
        activeNativeFits = null;
        activePatchPhotos = null;
        handlingBack = false;
        web = null;
        if (old.getParent() instanceof ViewGroup) ((ViewGroup) old.getParent()).removeView(old);
        old.destroy();
    }

    public final class PatchPhotos {
        private boolean picking;
        private boolean projectPhotos;
        private Uri capture;
        private final DeviceChecks monitor = checks;

        @JavascriptInterface public synchronized boolean camera() {
            if (picking || activePatchPhotos != this) return false;
            picking = true;
            projectPhotos = true;
            runOnUiThread(() -> {
                if (activePatchPhotos != this) return;
                try {
                    monitor.camera("opening");
                    capture = CaptureProvider.prepare(FitLabActivity.this);
                    Intent intent = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                            .putExtra(android.provider.MediaStore.EXTRA_OUTPUT, capture)
                            .addFlags(URI_GRANTS);
                    intent.setClipData(ClipData.newRawUri("Fit Lab photo", capture));
                    startActivityForResult(intent, CAPTURE_PHOTO);
                } catch (IOException | RuntimeException e) {
                    monitor.camera("unavailable");
                    finishImport("Camera unavailable. Choose an existing photo.", 1);
                }
            });
            return true;
        }

        void captured(int result) {
            if (capture == null) return;
            revokeUriPermission(capture, URI_GRANTS);
            if (result != RESULT_OK) finishImport("Camera cancelled.", 0);
            else picked(result, new Intent().setData(capture));
        }

        void cleanupCapture() {
            if (capture == null) return;
            revokeUriPermission(capture, URI_GRANTS);
            CaptureProvider.file(FitLabActivity.this, capture).delete();
            capture = null;
        }

        @JavascriptInterface
        public synchronized boolean pick() {
            return startPicker(false);
        }

        @JavascriptInterface
        public synchronized boolean pickProject() {
            return startPicker(true);
        }

        private boolean startPicker(boolean storeOriginals) {
            if (picking || activePatchPhotos != this) return false;
            picking = true;
            projectPhotos = storeOriginals;
            runOnUiThread(() -> {
                if (activePatchPhotos != this) return;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intent, PICK_PATCH_PHOTOS);
                } catch (ActivityNotFoundException unavailable) {
                    finishImport("Photo picker unavailable.", 0);
                }
            });
            return true;
        }

        void picked(int result, Intent data) {
            if (result != RESULT_OK || data == null) {
                finishImport("Photo selection cancelled.", 0);
                return;
            }
            LinkedHashSet<Uri> photos = new LinkedHashSet<>();
            if (data.getData() != null) photos.add(data.getData());
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount() && photos.size() <= PatchPhotoImport.MAX_VIEWS; i++) {
                    Uri uri = clip.getItemAt(i).getUri();
                    if (uri != null) photos.add(uri);
                }
            }
            writer.execute(() -> {
                int index = 0, failures = 0;
                for (Uri uri : photos) {
                    if (index == PatchPhotoImport.MAX_VIEWS || activePatchPhotos != this) break;
                    try {
                        index++;
                        JSONObject photo = projectPhotos
                                ? PatchPhotoImport.readProjectPhoto(getContentResolver(), uri, index,
                                    new File(getFilesDir(), "photo-originals"))
                                : PatchPhotoImport.read(getContentResolver(), uri, index);
                        String callback = projectPhotos ? "FitLabProjectPhoto" : "FitLabPatchPhoto";
                        runOnUiThread(() -> sendPatchEvent(callback, photo.toString()));
                    } catch (IOException | JSONException | RuntimeException problem) {
                        failures++;
                    }
                }
                int failed = failures + Math.max(0, photos.size() - PatchPhotoImport.MAX_VIEWS);
                runOnUiThread(() -> finishImport("", failed));
            });
        }

        private synchronized void finishImport(String message, int failed) {
            if (capture != null) {
                if (message.isEmpty()) monitor.camera(failed > 0 ? "decode failed" : "decoded");
                else if (failed == 0) monitor.camera("cancelled");
            }
            cleanupCapture();
            picking = false;
            sendPatchEvent(projectPhotos ? "FitLabProjectImportDone" : "FitLabPatchImportDone",
                    JSONObject.quote(message) + "," + failed);
        }

        private void sendPatchEvent(String function, String arguments) {
            if (activePatchPhotos == this && web != null) {
                web.evaluateJavascript("window." + function + "?.(" + arguments + ")", null);
            }
        }
    }

    public final class NativeFits {
        private boolean running;

        @JavascriptInterface
        public synchronized boolean queryCurves(int id, String request) {
            if (running || activeNativeFits != this || request == null || request.length() > 400000) return false;
            running = true;
            NativeScreenArray.queryCurves(request, result -> runOnUiThread(() -> deliverCurves(id,result)));
            return true;
        }

        private synchronized void deliverCurves(int id, JSONObject result) {
            running = false;
            if (activeNativeFits == this && web != null) {
                web.evaluateJavascript("window.FitLabCurveOwners?.(" + id + ",JSON.parse("
                        + JSONObject.quote(result.toString()) + "))", null);
            }
        }

        @JavascriptInterface
        public synchronized boolean runSample() {
            if (activeNativeFits != this || running) return false;
            running = true;
            NativeScreenArray.runSample(FitLabActivity.this, result -> runOnUiThread(() -> deliver(result)));
            return true;
        }

        @JavascriptInterface
        public synchronized boolean auditProject(String request) {
            if (running || activeNativeFits != this || request == null || request.length() > 6_000_000) return false;
            running = true;
            NativeScreenArray.auditProject(FitLabActivity.this, request,
                    result -> runOnUiThread(() -> deliverProject(result)));
            return true;
        }

        private synchronized void deliverProject(JSONObject result) {
            running = false;
            if (activeNativeFits != this || web == null) return;
            web.evaluateJavascript("window.FitLabProjectAudit?.(JSON.parse("
                    + JSONObject.quote(result.toString()) + "))", null);
        }

        private synchronized void deliver(JSONObject result) {
            running = false;
            if (activeNativeFits != this || web == null) return;
            web.evaluateJavascript("window.FitLabNativeResult?.(JSON.parse("
                    + JSONObject.quote(result.toString()) + "))", null);
        }
    }

    public final class LocalExports {
        @JavascriptInterface
        public void pickFields() {
            pickDocument("application/json", PICK_FIELDS);
        }

        @JavascriptInterface
        public void pickStudioHDR() {
            // Android content providers use several different MIME types for Radiance.
            pickDocument("*/*", PICK_HDR);
        }

        private void pickDocument(String mime, int request) {
            runOnUiThread(() -> {
                if (this != activeExports || isFinishing()) return;
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                open.addCategory(Intent.CATEGORY_OPENABLE);
                open.setType(mime);
                try { startActivityForResult(open, request); }
                catch (ActivityNotFoundException ex) {
                    Toast.makeText(FitLabActivity.this, "File picker unavailable", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public boolean saveText(String name, String text) {
            if (text == null || text.length() > 8_000_000) return false;
            if (name == null || !(name.endsWith(".json") || name.endsWith(".obj")
                    || name.endsWith(".csv") || name.endsWith(".mtl") || name.endsWith(".p3d"))) return false;
            return stage(name, text.getBytes(StandardCharsets.UTF_8));
        }

        @JavascriptInterface
        public boolean saveBinary(String name, String data) {
            if (data == null || data.length() > 24_000_000 || name == null
                    || !(name.endsWith(".png") || name.endsWith(".zip") || name.endsWith(".exr"))) return false;
            try {
                return stage(name, Base64.decode(data, Base64.NO_WRAP));
            } catch (IllegalArgumentException invalid) {
                return false;
            }
        }

        private boolean stage(String name, byte[] bytes) {
            if (!EXPORT_NAME.matcher(name).matches()) return false;
            synchronized (FitLabActivity.this) {
                if (activeExports != this || pendingFile != null || isFinishing() || isDestroyed()) return false;
                try {
                    pendingFile = File.createTempFile("fitlab-export-", ".utf8", getCacheDir());
                    pendingName = name;
                    try (FileOutputStream stream = new FileOutputStream(pendingFile)) {
                        stream.write(bytes);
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
        state.putBoolean("awaitingWorkspaceRetry", web == null);
        if (pendingFile != null) {
            state.putString("pendingFile", pendingFile.getName());
            state.putString("pendingName", pendingName);
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == CAPTURE_PHOTO && activePatchPhotos != null) {
            activePatchPhotos.captured(result);
            return;
        }
        if (request == PICK_PATCH_PHOTOS && activePatchPhotos != null) {
            activePatchPhotos.picked(result, data);
            return;
        }
        if ((request == PICK_FIELDS || request == PICK_HDR) && result == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            WebView target = web;
            writer.execute(() -> {
                try (InputStream in = getContentResolver().openInputStream(uri);
                     ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                    if (in == null) throw new IOException();
                    byte[] block = new byte[16384];
                    for (int n; (n = in.read(block)) != -1;) {
                        if (out.size() + n > 8_000_000) throw new IOException();
                        out.write(block, 0, n);
                    }
                    boolean hdr = request == PICK_HDR;
                    String callback = hdr ? "window.FitLabStudioHDR" : "window.FitLabRestoreFields";
                    String quoted = JSONObject.quote(hdr
                            ? Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP) : out.toString("UTF-8"));
                    runOnUiThread(() -> {
                        if (target != null && target == web)
                            target.evaluateJavascript(callback + "?.(" + quoted + ")", null);
                    });
                } catch (IOException | SecurityException ex) {
                    runOnUiThread(() -> Toast.makeText(this, request == PICK_HDR
                            ? "Choose a readable HDR panorama up to 8 MB" : "Choose readable JSON up to 8 MB", Toast.LENGTH_LONG).show());
                }
            });
            return;
        }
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
            new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(app, notice, Toast.LENGTH_SHORT).show());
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
        disposeWorkspace();
        super.onDestroy();
    }
}
