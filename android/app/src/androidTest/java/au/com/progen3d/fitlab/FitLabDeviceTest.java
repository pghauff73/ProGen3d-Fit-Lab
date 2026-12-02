package au.com.progen3d.fitlab;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONTokener;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.*;

/** Runs against the workspace actually installed in the target APK. */
public final class FitLabDeviceTest {
    private Instrumentation instrumentation;
    private Activity activity;
    private WebView web;

    @Before public void launchWorkspace() {
        instrumentation = InstrumentationRegistry.getInstrumentation();
        Intent intent = new Intent(instrumentation.getTargetContext(), FitLabActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        activity = instrumentation.startActivitySync(intent);
        instrumentation.runOnMainSync(() -> {
            ViewGroup root = activity.findViewById(android.R.id.content);
            web = (WebView) root.getChildAt(0);
        });
    }

    @After public void closeWorkspace() {
        if (activity != null) instrumentation.runOnMainSync(activity::finish);
    }

    private Object evaluate(String script) throws Exception {
        AtomicReference<String> value = new AtomicReference<>();
        CountDownLatch callback = new CountDownLatch(1);
        instrumentation.runOnMainSync(() -> web.evaluateJavascript(script, raw -> {
            value.set(raw);
            callback.countDown();
        }));
        assertTrue("WebView JavaScript callback timed out", callback.await(10, TimeUnit.SECONDS));
        return new JSONTokener(value.get()).nextValue();
    }

    private void awaitCondition(String expression, String message) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 120_000;
        do {
            if (Boolean.TRUE.equals(evaluate(expression))) return;
            SystemClock.sleep(200);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail(message);
    }

    @Test public void installedWorkspaceFitsEditsAndExportsSharedGrammar() throws Exception {
        awaitCondition("window.FitLabWorkspace?.state.status === 'complete'",
                "Bundled workspace did not complete its automatic six-view fit");
        assertEquals(144, ((Number) evaluate("FitLabWorkspace.state.counts.frames")).intValue());
        assertEquals(6, ((Number) evaluate("FitLabWorkspace.state.viewScores.length")).intValue());
        assertEquals(-0.28, ((Number) evaluate("FitLabWorkspace.state.params.legX")).doubleValue(), 1e-9);
        assertEquals(0.60, ((Number) evaluate("FitLabWorkspace.state.params.taper")).doubleValue(), 1e-9);
        assertEquals(1.0, ((Number) evaluate("FitLabWorkspace.state.score.iou")).doubleValue(), 1e-9);

        evaluate("FitLabWorkspace.openPanel('grammar');"
                + "document.getElementById('paramX').value = '-0.27';"
                + "document.getElementById('apply').click(); true");
        awaitCondition("FitLabWorkspace.state.params.legX === -0.27"
                + " && FitLabWorkspace.state.counts.frames === 6"
                + " && document.getElementById('sourceCode').textContent === FitLabWorkspace.engine.grammar()",
                "A manual edit did not recalculate the six views and update visible source");
        String grammar = (String) evaluate("FitLabWorkspace.engine.grammar()");
        assertTrue(grammar.contains("Start -> Chair(-0.27 0.6)"));

        // Return a controlled local destination through the actual startActivityForResult contract.
        // Real picker UI and document providers are exercised separately on a physical phone.
        IntentFilter filter = new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);
        filter.addCategory(Intent.CATEGORY_OPENABLE);
        filter.addDataType("text/plain");
        File saved = File.createTempFile("fitlab-device-test-", ".p3d", activity.getCacheDir());
        Instrumentation.ActivityResult result = new Instrumentation.ActivityResult(
                Activity.RESULT_OK, new Intent().setData(Uri.fromFile(saved)));
        Instrumentation.ActivityMonitor picker = instrumentation.addMonitor(filter, result, true);
        try {
            evaluate("document.getElementById('exportGrammar').click(); true");
            byte[] expected = grammar.getBytes(StandardCharsets.UTF_8);
            long end = SystemClock.elapsedRealtime() + 10_000;
            while (saved.length() != expected.length && SystemClock.elapsedRealtime() < end) {
                SystemClock.sleep(40);
            }
            assertEquals("Expected one Save document request", 1, picker.getHits());
            assertArrayEquals(expected, Files.readAllBytes(saved.toPath()));
        } finally {
            instrumentation.removeMonitor(picker);
            Files.deleteIfExists(saved.toPath());
        }
    }
}
