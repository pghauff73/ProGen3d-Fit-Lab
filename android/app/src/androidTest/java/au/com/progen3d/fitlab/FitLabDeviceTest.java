package au.com.progen3d.fitlab;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Insets;
import android.graphics.Rect;
import android.net.Uri;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.webkit.WebViewRenderProcess;
import android.widget.Button;

import androidx.test.filters.SdkSuppress;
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
import static org.junit.Assume.assumeTrue;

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
        // A cold WebView renderer on a CPU-emulated Android image can take a minute to start.
        assertTrue("WebView JavaScript callback timed out", callback.await(2, TimeUnit.MINUTES));
        return new JSONTokener(value.get()).nextValue();
    }

    private void awaitCondition(String expression, String message) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + TimeUnit.MINUTES.toMillis(5);
        do {
            if (Boolean.TRUE.equals(evaluate(expression))) return;
            SystemClock.sleep(200);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail(message);
    }

    @Test
    public void bundledLegFitOpensFromProjectsAndReportsBothViews() throws Exception {
        awaitCondition("document.readyState==='complete' && typeof window.FitLabLegStudyEvent==='function'",
                "The Java chair-leg study was not connected");
        evaluate("document.getElementById('legStudyHome').click()");
        awaitCondition("document.getElementById('legStudyDialog').open",
                "The bundled leg study did not open");
        awaitCondition("document.getElementById('legStudyReport').querySelectorAll('table').length===3",
                "Per-view and per-leg scores never reached the workspace");
        assertEquals(Boolean.TRUE,evaluate("document.getElementById('legStudyReport').textContent.includes('225 candidates eligible')"));
        assertEquals(Boolean.TRUE,evaluate("document.getElementById('legStudyStatus').textContent.startsWith('Selected candidate t = ')"));
        assertEquals(Boolean.TRUE,evaluate("document.getElementById('legStudyReport').querySelectorAll('img').length===2"));
        IntentFilter saveFilter = new IntentFilter(Intent.ACTION_CREATE_DOCUMENT);
        saveFilter.addCategory(Intent.CATEGORY_OPENABLE);
        saveFilter.addDataType("application/octet-stream");
        File dest = File.createTempFile("fitlab-legs-", ".p3d", activity.getCacheDir());
        Instrumentation.ActivityResult response = new Instrumentation.ActivityResult(
                Activity.RESULT_OK, new Intent().setData(Uri.fromFile(dest)));
        Instrumentation.ActivityMonitor monitor = instrumentation.addMonitor(saveFilter,response,true);
        try {
            assertEquals(Boolean.TRUE,evaluate("Boolean(document.getElementById('legStudyExport'))"));
            evaluate("document.getElementById('legStudyExport').click()");
            long end = SystemClock.elapsedRealtime()+15_000;
            String grammar = "";
            while (SystemClock.elapsedRealtime()<end) {
                grammar = new String(Files.readAllBytes(dest.toPath()),StandardCharsets.UTF_8);
                if (grammar.contains("id(LegRR)") && grammar.contains("cap(all)")) break;
                SystemClock.sleep(50);
            }
            assertTrue(grammar,grammar.contains("id(Chair)") && grammar.contains("id(LegFL)")
                    && grammar.contains("id(LegFR)") && grammar.contains("id(LegRL)") && grammar.contains("id(LegRR)"));
        } finally {
            instrumentation.removeMonitor(monitor);
            Files.deleteIfExists(dest.toPath());
        }
        assertEquals(Boolean.TRUE,evaluate("window.FitLabCloseLegStudy() && !document.getElementById('legStudyDialog').open"));
    }

    @Test
    @SdkSuppress(minSdkVersion = 35)
    @android.annotation.TargetApi(35)
    public void workspaceBoundsExcludeSystemBarsAndCutouts() throws Exception {
        awaitCondition("document.readyState === 'complete' && !!document.getElementById('workspace')",
                "The installed workspace did not load");
        instrumentation.runOnMainSync(() -> {
            View decor = activity.getWindow().getDecorView();
            WindowInsets insets = decor.getRootWindowInsets();
            assertNotNull("The window did not receive its system insets", insets);
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Rect available = new Rect(0, 0, decor.getWidth(), decor.getHeight());
            available.inset(bars);

            int[] origin = new int[2];
            web.getLocationInWindow(origin);
            Rect workspace = new Rect(origin[0], origin[1], origin[0] + web.getWidth(), origin[1] + web.getHeight());
            assertFalse("Workspace must have visible bounds", workspace.isEmpty());
            assertEquals("Workspace must fill the window between the system bars", available, workspace);
        });
    }

    @Test
    @SdkSuppress(minSdkVersion = 29)
    @android.annotation.TargetApi(29)
    public void rendererTerminationWaitsForUserToReopenWorkspace() throws Exception {
        awaitCondition("!!window.FitLabWorkspace", "The initial workspace did not load");
        WebView old = web;
        AtomicReference<WebViewRenderProcess> renderer = new AtomicReference<>();
        instrumentation.runOnMainSync(() -> renderer.set(old.getWebViewRenderProcess()));
        org.junit.Assume.assumeNotNull(renderer.get());
        instrumentation.runOnMainSync(() -> assertTrue("Renderer did not terminate", renderer.get().terminate()));

        AtomicReference<Button> retry = new AtomicReference<>();
        long end = SystemClock.elapsedRealtime() + TimeUnit.MINUTES.toMillis(1);
        while (retry.get() == null && SystemClock.elapsedRealtime() < end) {
            instrumentation.runOnMainSync(() -> retry.set(activity.findViewById(R.id.reopen_workspace)));
            if (retry.get() == null) SystemClock.sleep(100);
        }
        assertNotNull("The activity did not offer to reopen the workspace", retry.get());
        instrumentation.runOnMainSync(() -> {
            assertFalse(activity.isFinishing());
            assertNull("The unusable WebView must be detached", old.getParent());
            assertTrue(retry.get().isShown());
            retry.get().performClick();
            ViewGroup root = activity.findViewById(android.R.id.content);
            assertTrue(root.getChildAt(0) instanceof WebView);
            web = (WebView) root.getChildAt(0);
            assertNotSame("Retry must use a fresh WebView", old, web);
        });
        awaitCondition("!!window.FitLabWorkspace && document.getElementById('viewportCanvas') !== null",
                "The fresh WebView did not reopen the workspace");
    }

    @Test public void workspaceControlsStepInspectDockAndType() throws Exception {
        awaitCondition("!!window.FitLabWorkspace && document.getElementById('viewportCanvas').width > 1",
                "Workspace controls did not initialize");

        // Pause in the same browser turn as start so slow and fast devices exercise the same path.
        int pausedFrames = ((Number) evaluate("""
                (() => {
                  const play = document.getElementById('play');
                  if (FitLabWorkspace.state.status !== 'running') play.click();
                  play.click();
                  return FitLabWorkspace.state.counts.frames;
                })()
                """)).intValue();
        awaitCondition("FitLabWorkspace.state.status === 'paused' && document.getElementById('play-label').textContent === 'Resume'",
                "Pausing did not update the fit and its control");
        evaluate("document.getElementById('step').click(); true");
        awaitCondition("FitLabWorkspace.state.status === 'paused' && FitLabWorkspace.state.counts.frames === " + (pausedFrames + 1),
                "Single-step did not advance exactly one view evaluation");

        evaluate("""
                (() => {
                  document.getElementById('nav-viewport').click();
                  const canvas = document.getElementById('viewportCanvas');
                  const r = canvas.getBoundingClientRect();
                  return canvas.dispatchEvent(new MouseEvent('click', {
                    bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
                  }));
                })()
                """);
        awaitCondition("""
                (() => {
                  const sample = FitLabWorkspace.events().filter(e => e.type === 'sample.inspect').at(-1)?.data;
                  if (!sample || !document.getElementById('detailTitle').textContent.includes('pixel ' + sample.x + ', ' + sample.y)) return false;
                  const shown = JSON.parse(document.getElementById('detailData').textContent);
                  return document.getElementById('detailTag').textContent === sample.viewName
                    && !document.querySelector('section[data-panel=details]').hidden
                    && Number.isFinite(sample.depth) && Math.abs(shown.depth - sample.depth) < 0.00001
                    && shown.rgb.length === 3 && shown.referenceRGB.length === 3;
                })()
                """, "Inspector did not show the sampled chair surface, depth and RGB");

        evaluate("""
                (() => {
                  const panel = document.querySelector('section[data-panel=details]');
                  panel.querySelector('button[aria-label="Calculation inspector panel options"]').click();
                  const slider = panel.querySelector('input[type=range]');
                  slider.value = '55';
                  slider.dispatchEvent(new Event('input', {bubbles: true}));
                  panel.querySelector('button[aria-label=Right]').click();
                  return true;
                })()
                """);
        assertEquals(Boolean.TRUE, evaluate("""
                (() => {
                  const panel = document.querySelector('section[data-panel=details]');
                  const events = FitLabWorkspace.events().filter(e => e.group === 'ui' && e.data.panel === 'details');
                  return panel.dataset.dock === 'right'
                    && panel.querySelector('button[aria-label=Right]').getAttribute('aria-pressed') === 'true'
                    && Number(getComputedStyle(panel).getPropertyValue('--fp-alpha')) === 0.55
                    && events.some(e => e.type === 'panel.opacity' && e.data.opacity === 0.55)
                    && events.some(e => e.type === 'panel.dock' && e.data.side === 'right');
                })()
                """));
        assertEquals(pausedFrames + 1, ((Number) evaluate("FitLabWorkspace.state.counts.frames")).intValue());

        evaluate("""
                (() => {
                  document.getElementById('nav-grammar').click();
                  document.getElementById('keyboardOpen').click();
                  document.getElementById('paramX').select();
                  return true;
                })()
                """);
        assertEquals(Boolean.TRUE, evaluate("!document.querySelector('section[data-panel=fit-keyboard]').hidden"));
        evaluate("""
                (() => {
                  const board = document.querySelector('section[data-panel=fit-keyboard]');
                  for (const key of ['numbers', '-', '0', '.', '2', '7', 'enter']) {
                    board.querySelector('button[data-key="' + key + '"]').click();
                  }
                  return true;
                })()
                """);
        awaitCondition("""
                FitLabWorkspace.state.params.legX === -0.27 && FitLabWorkspace.state.counts.frames === 6
                  && document.getElementById('sourceCode').textContent.includes('Start -> Chair(-0.27 ')
                  && document.querySelector('section[data-panel=fit-keyboard]').hidden
                  && FitLabWorkspace.events().some(e => e.type === 'keyboard.key' && e.data.key === 'Enter')
                """, "Floating keyboard entry did not update the shared grammar and recalculate six views");
    }

    @Test public void patchWorkspaceComparesThreeViewsAndInvalidatesAfterEdit() throws Exception {
        awaitCondition("typeof window.FitLabPatchFit === 'object'", "Patch workspace did not load");
        evaluate("document.getElementById('patchOpen').click(); document.getElementById('patchSample').click()");
        awaitCondition("document.getElementById('patchFilmstrip').children.length === 3 "
                + "&& !document.getElementById('patchSample').disabled", "Patch sample did not load");
        evaluate("document.getElementById('patchCalculate').click()");
        assertEquals(Boolean.FALSE, evaluate("document.getElementById('patchResults').hidden"));
        assertTrue((Boolean) evaluate("document.getElementById('patchRows').textContent.includes('Holdout')"));
        assertTrue((Boolean) evaluate("document.getElementById('patchSummary').textContent.includes('Fit outline IoU')"));
        assertEquals(Boolean.FALSE, evaluate("document.getElementById('patchExport').hidden"));
        evaluate("document.getElementById('patchUndo').click()");
        assertEquals(Boolean.TRUE, evaluate("document.getElementById('patchResults').hidden"));
    }

    @Test public void nativeMultiImageFitRecoversSharedPerspective() throws Exception {
        assumeTrue("This test requires the arm64 native build", BuildConfig.NATIVE_SCREEN_ARRAY);
        assertTrue("Native renderer library failed to load", NativeScreenArray.isAvailable());
        awaitCondition("typeof window.FitLabNativeResult === 'function'",
                "Native screen-array controls did not load");
        evaluate("FitLabWorkspace.openPanel('controls'); document.getElementById('runNativeSample').click()");
        awaitCondition("document.getElementById('deviceNativeStatus').textContent.includes('34.0°')",
                "Native screen-array did not recover the 34 degree reference perspective");
        String scores = (String) evaluate("document.getElementById('deviceNativeScores').textContent");
        assertTrue(scores, scores.contains("Front (fit): IoU 1.000"));
        assertTrue(scores, scores.contains("High (fit): IoU 1.000"));
        assertTrue(scores, scores.contains("Side (holdout): IoU 1.000"));
        assertEquals(Boolean.FALSE, evaluate("document.getElementById('saveNativeReport').hidden"));
        assertEquals(Boolean.FALSE, evaluate("document.getElementById('saveNativeGrammar').hidden"));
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
        filter.addDataType("application/octet-stream");
        File saved = File.createTempFile("fitlab-device-test-", ".p3d", activity.getCacheDir());
        Instrumentation.ActivityResult result = new Instrumentation.ActivityResult(
                Activity.RESULT_OK, new Intent().setData(Uri.fromFile(saved)));
        Instrumentation.ActivityMonitor picker = instrumentation.addMonitor(filter, result, true);
        try {
            evaluate("document.getElementById('exportGrammar').click(); true");
            byte[] expected = grammar.getBytes(StandardCharsets.UTF_8);
            long end = SystemClock.elapsedRealtime() + TimeUnit.MINUTES.toMillis(1);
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
    @Test public void projectFitsAndValidatesTextureOnNativeRenderer() throws Exception {
        assumeTrue("This test requires the arm64 native build", BuildConfig.NATIVE_SCREEN_ARRAY);
        assertTrue("Native renderer library failed to load", NativeScreenArray.isAvailable());
        awaitCondition("!!window.FitLabChair && !!window.FitLabTexture && !!window.FitLabStore",
                "The 0.4 chair project did not load");
        evaluate("document.getElementById('projectSample').click(); true");
        awaitCondition("document.querySelectorAll('#projectGallery article').length === 5",
                "The five-view sample did not open");
        evaluate("document.getElementById('projectReview').click(); document.getElementById('projectFit').click(); true");
        awaitCondition("!document.getElementById('projectAccept').hidden", "No chair candidate was produced");
        evaluate("document.getElementById('projectAccept').click(); true");
        awaitCondition("document.getElementById('projectResultTitle').textContent.includes('Accepted revision 1')",
                "The fitted chair was not accepted");
        evaluate("document.getElementById('projectAudit').click(); true");
        awaitCondition("document.getElementById('projectWarningCount').textContent.includes('warnings')",
                "Native screen-array did not audit the accepted chair");

        evaluate("document.querySelector('[data-page=patch]').click(); document.getElementById('projectPatchCompare').click(); true");
        awaitCondition("!document.getElementById('projectPatchEvidence').hidden",
                "Registered patch comparison did not finish");
        assertTrue((Boolean) evaluate("document.getElementById('projectPatchRows').textContent.includes('Front right holdout')"));
        assertTrue((Boolean) evaluate("document.getElementById('projectNeighborSummary').textContent.includes('neighbor connections')"));
        evaluate("document.getElementById('projectNeighborThreshold').value='0';"
                + "document.getElementById('projectNeighborThreshold').dispatchEvent(new Event('change')); true");
        assertTrue((Boolean) evaluate("document.getElementById('projectNeighborSummary').textContent.includes('0 neighbor connections')"));
        evaluate("document.getElementById('projectTextureOpen').click(); document.getElementById('projectExtract').click(); true");
        awaitCondition("!document.getElementById('projectTextureMap').hidden",
                "Two fit photos did not produce a supported texture");
        evaluate("document.getElementById('projectTextureU').value = '0.02';"
                + "document.getElementById('projectTextureU').dispatchEvent(new Event('change'));"
                + "document.getElementById('projectTextureAccept').click(); true");
        awaitCondition("document.getElementById('projectTextureState').textContent.includes('locked')",
                "Texture placement was not accepted");
        evaluate("document.querySelector('[data-texture=validation]').click();"
                + "document.getElementById('projectScoreTexture').checked = true;"
                + "document.getElementById('projectValidateTexture').click(); true");
        awaitCondition("document.getElementById('projectValidationRows').textContent.includes('Common samples')",
                "Native paired texture comparison did not finish");
        assertTrue((Boolean) evaluate("document.getElementById('projectResultTitle').textContent.includes('Accepted revision 2')"));
    }

    @Test public void AndroidBackReturnsFromProjectToSavedProjects() throws Exception {
        awaitCondition("!!window.FitLabStore && !!document.getElementById('projectSample')",
                "Project list did not load");
        evaluate("document.getElementById('projectSample').click(); true");
        awaitCondition("document.querySelectorAll('#projectGallery article').length === 5",
                "Sample project did not open");
        instrumentation.runOnMainSync(activity::onBackPressed);
        awaitCondition("!document.getElementById('projectListScreen').hidden",
                "Android Back did not return to the saved projects list");
        assertFalse(activity.isFinishing());
    }
}
