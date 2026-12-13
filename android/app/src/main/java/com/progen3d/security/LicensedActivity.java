package com.progen3d.security;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.widget.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import org.json.JSONObject;

/** Keeps the approval exchange outside the application WebView. */
public abstract class LicensedActivity extends Activity {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private ProGenDevice device;
    private boolean opened, checking, resumed;
    private AlertDialog gate;
    private Bundle initial;
    protected abstract void openWorkspace(Bundle state);
    protected abstract String product();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        initial = state;
        device = new ProGenDevice(this, product());
    }
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (gate == null) check();
    }
    @Override protected void onPause() {
        resumed = false;
        ui.removeCallbacks(refresh);
        super.onPause();
    }
    @Override protected void onDestroy() {
        ui.removeCallbacks(refresh);
        worker.shutdownNow();
        if (gate != null) gate.dismiss();
        super.onDestroy();
    }
    private final Runnable refresh = this::check;
    private void check() {
        if (checking || !resumed || gate != null) return;
        checking = true;
        worker.execute(() -> {
            boolean valid = device.checkConnection();
            ui.post(() -> {
                checking = false;
                if (!resumed || isDestroyed() || isFinishing()) return;
                if (!valid) { pair(); return; }
                if (!opened) {
                    opened = true;
                    openWorkspace(initial);
                    initial = null;
                }
                ui.postDelayed(refresh, 60000);
            });
        });
    }
    private void browser(String path) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://progen3d.com/"+path))); }
        catch (ActivityNotFoundException e) { Toast.makeText(this,"Open progen3d.com/"+path,Toast.LENGTH_LONG).show(); }
    }
    private void pair() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(36,20,36,20);
        TextView info = new TextView(this);
        info.setText("Sign in and start a trial or obtain your product key. Then paste this device request into Security → Native apps. Check the fingerprint before approving.");
        box.addView(info);
        Button redeem = new Button(this), copy = new Button(this), submit = new Button(this), demo = new Button(this);
        redeem.setText("Activate product key");
        redeem.setOnClickListener(v -> browser("activation.html"));
        box.addView(redeem);
        copy.setEnabled(false);
        copy.setText("Preparing device request…");
        box.addView(copy);
        EditText input = new EditText(this);
        input.setHint("Paste five-minute approval");
        input.setInputType(129);
        input.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
        box.addView(input);
        submit.setText("Verify and open");
        box.addView(submit);
        demo.setText("Open free web viewer");
        demo.setOnClickListener(v -> browser("studio/workshop.html"));
        box.addView(demo);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        gate = new AlertDialog.Builder(this).setTitle("ProGen3D · "+product()).setView(scroll)
            .setCancelable(false).setNegativeButton("Close",(d,w)->finish()).show();
        submit.setEnabled(false);
        worker.execute(() -> {
            try {
                String request = device.begin();
                String key = new JSONObject(request).getString("publicKey");
                ui.post(() -> {
                    if (isDestroyed()) return;
                    copy.setText("Copy & pair · "+key.substring(key.length()-16));
                    copy.setEnabled(true);
                    submit.setEnabled(true);
                    copy.setOnClickListener(v -> {
                        getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Device request",request));
                        browser("security");
                    });
                });
            } catch(Exception e) { ui.post(() -> info.setText("Android Keystore unavailable. Restart to retry.")); }
        });
        submit.setOnClickListener(v -> {
            String response = input.getText().toString().trim();
            if (response.isEmpty()) return;
            input.setText("");
            submit.setEnabled(false);
            copy.setEnabled(false);
            worker.execute(() -> {
                try { device.exchange(response); }
                catch(Exception e) { ui.post(() -> Toast.makeText(this,"Approval failed. Pair again with the new request.",Toast.LENGTH_LONG).show()); }
                ui.post(() -> {
                    if (isDestroyed() || isFinishing()) return;
                    gate.dismiss();
                    gate = null;
                    check();
                });
            });
        });
    }
}
