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
import org.junit.Rule;
import org.junit.rules.TestName;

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

    @Rule public final TestName method = new TestName();

    @Before public void launchWorkspace() throws Exception {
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
        awaitCondition("!!(document.querySelector('#flActivation[open]') || window.FitLabStore)",
                "No activation screen or workspace loaded");
        if (!method.getMethodName().equals("activationControlsNativeAccess")) {
            assumeTrue("Activate the installed APK before running the unlocked workspace tests.",
                    Boolean.TRUE.equals(evaluate("!!window.FitLabStore")));
        }
    }

    @Test public void activationControlsNativeAccess() throws Exception {
        String token = activity.getSharedPreferences("activation", Activity.MODE_PRIVATE)
                .getString("license", "");
        if (LicenseVerifier.expiry(token, BuildConfig.ACTIVATION_SPKI, System.currentTimeMillis()) < 0) {
            assertEquals(Boolean.TRUE, evaluate("!!document.querySelector('#flActivation[open]')"
                    + " && !document.getElementById('projectApp') && !window.FitLabStore"
                    + " && !window.FitLabFlow && !window.FitLabNative && !window.FitLabPatchPhotos"
                    + " && !window.FitLabLegStudy && !window.FitLabAndroid && !window.FitLabOpenAI && !window.FitLabVoice && !window.FitLabDevice"
                    + " && !FitLabLicense.store('invalid')"));
        } else {
            assertEquals(Boolean.TRUE, evaluate("!!window.FitLabStore && !!window.FitLabAndroid"
                    + " && !!window.FitLabFlow && !!window.FitLabOpenAI && !!window.FitLabVoice && typeof FitLabPatchPhotos.camera === 'function' && !document.querySelector('#flActivation[open]')"));
        }
    }

    @Test public void telemetryExposesOnlyLocalChecks() throws Exception {
        assertEquals(Boolean.TRUE, evaluate("(()=>{const r=JSON.parse(FitLabDevice.sample());"
                + "return r.heapBytes>0 && r.maxHeapBytes>=r.heapBytes && r.availableBytes>0 "
                + "&& r.camera==='untested' && r.capturesDecoded===0 && 'thermal' in r})()"));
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

    @Test public void autoFitOpensGrammarAndMotion() throws Exception {
        awaitCondition("!!window.FitLabGrammar && !!window.FitLabStudio", "Production tools missing");
        evaluate("document.getElementById('projectSample').click();"
                + "document.getElementById('produceChair').click();true");
        awaitCondition("FitLabFieldProject.current()?.candidate?.attempts?.length===5",
                "Search did not complete");
        assertEquals(Boolean.TRUE, evaluate("(()=>{const r=FitLabFieldProject.current().candidate;"
                + "return r.loss===Math.min(...r.attempts.map(a=>a.loss))})()"));
        evaluate("document.getElementById('stepGrammar').click();true");
        assertEquals(Boolean.TRUE, evaluate("document.getElementById('grammarDialog').open && "
                + "FitLabGrammar.parse(document.getElementById('grammarText').value).mesh.vertices.length===160"));
        evaluate("document.getElementById('grammarAnimate').click();true");
        awaitCondition("!!document.getElementById('stKey1') && !document.getElementById('stPNG').disabled",
                "Motion preview unavailable");
        evaluate("document.getElementById('stKey1').click();true");
        assertEquals(120, evaluate("document.getElementById('stNumberturn').valueAsNumber"));
    }

    @Test public void noisePanelChecksTheOriginalChairPixels() throws Exception {
        awaitCondition("!!window.FitLabCloseField", "Pixel Field unavailable");
        evaluate("document.getElementById('fieldHome').click(); true");
        String frame="document.querySelector('#fieldContent iframe')?.contentDocument";
        awaitCondition(frame+"?.getElementById('noise-status')?.textContent.includes('361 test pixels')",
                "Calibration and test pixels unavailable");
        assertEquals(Boolean.TRUE, evaluate(frame+".getElementById('noise-stats').textContent.includes('2.48')"));
        assertEquals(Boolean.TRUE, evaluate(frame+".getElementById('mat-name').options.length>=8"));
        assertEquals(Boolean.TRUE, evaluate("FitLabCloseField()"));
    }

    @Test public void studioLoadsWithPanoramaPickerAndCameraSettings() throws Exception {
        awaitCondition("!!window.FitLabStudio && !!window.FitLabAndroid", "Studio did not load");
        assertEquals(Boolean.TRUE, evaluate("typeof FitLabAndroid.pickStudioHDR==='function'"));
        assumeTrue(Boolean.TRUE.equals(evaluate("!!document.createElement('canvas').getContext('webgl2')")));
        evaluate("document.getElementById('studioHome').click(); true");
        awaitCondition("!document.getElementById('stPNG').disabled", "Studio could not render");
        evaluate("document.getElementById('stTablens').click(); true");
        assertEquals(Boolean.TRUE, evaluate("document.getElementById('stNumberfov').valueAsNumber>0"));
        evaluate("document.getElementById('stTabtrace').click(); true");
        evaluate("document.getElementById('stTraceSamples').value='1'; "
                + "document.getElementById('stTraceSamples').dispatchEvent(new Event('change')); "
                + "document.getElementById('stTraceStart').click(); true");
        awaitCondition("document.getElementById('stTraceInfo').textContent.includes('1 / 1 spp')",
                "The CPU reference did not finish");
        assertEquals(Boolean.TRUE, evaluate("FitLabCloseStudio()"));
    }

    @Test public void curveFitUsesNativeDepthAndPersistsSeparateRevision() throws Exception {
        assumeTrue(BuildConfig.NATIVE_SCREEN_ARRAY);
        assertTrue(NativeScreenArray.isAvailable());
        awaitCondition("!!window.FitLabFieldProject && !!window.FitLabNative", "Fit Lab did not start");
        evaluate("document.getElementById('projectSample').click(); true");
        awaitCondition("document.querySelectorAll('#projectGallery article').length===5", "Sample missing");
        evaluate("document.getElementById('curveProject').click(); true");
        awaitCondition("document.getElementById('curveNote').textContent.includes('Native screen-array')",
                "Native visibility was unavailable");
        evaluate("document.getElementById('curveKeep').click(); true");
        awaitCondition("!!FitLabFieldProject.current().curveAccepted", "Curve candidate was not saved");
        assertEquals(Boolean.TRUE,evaluate("FitLabFieldProject.current().curveAccepted.result.after.includes('SweepDisk')"));
        assertEquals(Boolean.TRUE,evaluate("!FitLabFieldProject.current().accepted"));
    }

    @Test public void originalPixelsRunThroughThePackagedJavaBridge() throws Exception {
        awaitCondition("document.readyState==='complete' && typeof FitLabFlow?.submit==='function'",
                "Source pixel bridge is absent");
        evaluate("window.flowDevice={};window.FitLabFlowEvent=(id,kind,data)=>flowDevice[id]={kind,data};true");
        String base="source:'front',x:469,y:303,settings:{threshold:12,tileSide:3,minDensity:.1,minContacts:2}";
        for (String action:new String[]{"open","tiles","inspect","reset","step","flow","curves","crop","proposals"}) {
            String request="{id:'"+action+"',action:'"+action+"',"+base;
            if (action.equals("curves")||action.equals("crop"))
                request+=",roi:{x:454,y:288,width:31,height:31}";
            assertEquals(Boolean.TRUE,evaluate("FitLabFlow.submit(JSON.stringify("+request+"}))"));
            awaitCondition("Boolean(flowDevice['"+action+"'])",action+" did not return");
            assertEquals(action+" returned "+evaluate("flowDevice['"+action+"'].kind"),
                    "result",evaluate("flowDevice['"+action+"'].kind"));
        }
        assertEquals(Boolean.TRUE,evaluate("flowDevice.open.data.width===988 && flowDevice.open.data.height===1133 && "+
                "flowDevice.open.data.sha256==='6e050c44ca3ebd57dc1612848029f15081e0f08657b1849129570101e8760903'"));
        assertEquals(Boolean.TRUE,evaluate("flowDevice.tiles.data.acceptedTiles>0 && flowDevice.tiles.data.groupCount>0 && "+
                "flowDevice.tiles.data.overlay.startsWith('data:image/png;base64,')"));
        assertEquals(Boolean.TRUE,evaluate("flowDevice.inspect.data.neighbors.length===4 && flowDevice.inspect.data.x===469"));
        assertEquals(Boolean.TRUE,evaluate("flowDevice.crop.data.crop.image.startsWith('data:image/png;base64,') && "+
                "flowDevice.crop.data.crop.x===454 && flowDevice.crop.data.crop.width===31"));
        assertEquals(Boolean.TRUE,evaluate("Array.isArray(flowDevice.curves.data.nodes) && "+
                "Array.isArray(flowDevice.flow.data.routes) && flowDevice.proposals.data.testedPixels>0"));
    }

    @Test public void chairFlowUsesIndependentSourceBackedClocksAndNegotiatedRoutes() throws Exception {
        awaitCondition("document.readyState==='complete' && typeof FitLabFlow?.submit==='function'",
                "Source pixel bridge is absent");
        evaluate("window.flowDevice={};window.FitLabFlowEvent=(id,kind,data)=>flowDevice[id]={kind,data};true");
        String[][] jobs={{"mixed","flow","mixed","outward"},{"next","flowTick","mixed","outward"},
                {"onlyConnected","flowTick","connected","outward"},{"onlyBoundary","flow","boundary","outward"},
                {"fit","negotiate","mixed","circular"},{"ebb","flowTick","mixed","circular"},{"pair","negotiate","mixed","circular"}};
        for(String[] job:jobs) {
            String request="{id:'"+job[0]+"',action:'"+job[1]+"',source:'front',x:440,y:230,settings:"+
                    "{threshold:12,size:7,radius:36,pitch:3,flowMode:'"+job[2]+"',flowPattern:'"+job[3]+
                    "',motionMode:'"+(job[0].equals("pair")?"calm":"oscillate")+"',opposedPair:"+job[0].equals("pair")+",periodTicks:12,laps:2}}";
            assertEquals(Boolean.TRUE,evaluate("FitLabFlow.submit(JSON.stringify("+request+"))"));
            awaitCondition("Boolean(flowDevice."+job[0]+")",job[0]+" did not return");
            assertEquals(String.valueOf(evaluate("flowDevice."+job[0]+".data.message")),
                    "result",evaluate("flowDevice."+job[0]+".kind"));
        }
        assertEquals(Boolean.TRUE,evaluate("""
                (() => {
                  const a=flowDevice.mixed.data,b=flowDevice.next.data,q=flowDevice.fit.data;
                  if(!a.typeSummary.connected.count || !a.typeSummary.boundary.count || a.tick!==1 || b.tick!==2) return false;
                  for (const [type,pure] of [['connected',flowDevice.onlyConnected.data],['boundary',flowDevice.onlyBoundary.data]]) {
                    const group=a.routes.filter(r=>r.type===type);
                    if(group.length!==pure.routes.length) return false;
                    if(!group.every((r,i)=>['physicalX','physicalY','progressPx','speed','demand','capacity','status']
                        .every(key=>r[key]===pure.routes[i][key]))) return false;
                  }
                  return q.flowPattern==='circular' && q.motionMode==='oscillate' && q.periodTicks===12 &&
                    q.negotiation.tracks.length>0 && q.negotiation.tracks.every(r=>!r.active || r.closed && r.supported) &&
                    q.measuredCircuitCount===q.routes.length &&
                    flowDevice.pair.data.routes.length===2*flowDevice.pair.data.measuredCircuitCount &&
                    flowDevice.pair.data.routes.some(r=>r.status==='opposed' && r.opposingDemand>0 && r.signedTransfer===0) &&
                    flowDevice.pair.data.typeSummary.connected.cancelledFraction===1 &&
                    flowDevice.ebb.data.measuredCircuitCount===q.measuredCircuitCount;
                })()
                """));
    }

    @Test public void pixelWorkspaceDisplaysRealFlowNegotiationAndMotion() throws Exception {
        awaitCondition("document.readyState==='complete' && typeof window.FitLabFlowEvent==='function'",
                "Pixel workspace did not initialise");
        evaluate("""
                (() => {
                  const receive=window.FitLabFlowEvent;
                  window.FitLabFlowEvent=(id,kind,data)=>{
                    if(kind==='result' && Array.isArray(data.routes)) window.flowUiPacket=data;
                    return receive(id,kind,data);
                  };
                  document.getElementById('flowHome').click();
                  return true;
                })()
                """);
        awaitCondition("!document.getElementById('flowWave').disabled","Original front photograph did not open");
        evaluate("""
                (() => {
                  for(const [id,value] of [['flowMode','mixed'],['flowPattern','outward']]){
                    const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('change'));
                  }
                  document.getElementById('flowWave').click();
                  return true;
                })()
                """);
        awaitCondition("!!document.getElementById('flowTypeSummary') && window.flowUiPacket?.flowPattern==='outward'",
                "Actual route telemetry did not reach the report");
        assertEquals(Boolean.TRUE,evaluate("""
                (() => {
                  const q=window.flowUiPacket,rows=Array.from(document.querySelectorAll('#flowTypeSummary tbody tr'));
                  return ['connected','boundary'].every(type=>{
                    const t=q.typeSummary[type];if(!t.count)return true;
                    const row=rows.find(r=>r.cells[0].textContent===(type==='connected'?'Connected pixels':'Failed boundary'));
                    return !!row && Number(row.cells[1].textContent)===t.moving && Number(row.cells[4].textContent)===t.stalled;
                  });
                })()
                """));
        evaluate("""
                (() => {
                  document.getElementById('flowMotion').value='oscillate';
                  document.getElementById('flowOpposedPair').checked=true;
                  document.getElementById('flowPeriod').value=12;
                  document.getElementById('flowNegotiate').click();
                  return true;
                })()
                """);
        awaitCondition("!!document.getElementById('flowNegotiation') && window.flowUiPacket?.flowPattern==='circular'",
                "Negotiation results did not reach the installed interface");
        assertEquals(Boolean.TRUE,evaluate("""
                (() => {
                  const q=window.flowUiPacket,section=document.getElementById('flowNegotiation');
                  return q.motionMode==='oscillate' && q.periodTicks===12 && q.opposedPair===true &&
                    q.routes.length===2*q.measuredCircuitCount &&
                    q.routes.filter(r=>r.reverseLaunch).length===q.measuredCircuitCount &&
                    (!q.routes.length || document.getElementById('flowRoutes').textContent.includes('Reverse')) &&
                    section.querySelector('summary').textContent.includes(q.negotiation.iterations+' iterations') &&
                    section.querySelectorAll('tbody tr').length===q.negotiation.tracks.length &&
                    (q.routes.length?document.getElementById('flowReport').textContent.includes('Signed speed'):
                     document.getElementById('flowReport').textContent.includes(q.circuitDiagnostic));
                })()
                """));
        if(Boolean.TRUE.equals(evaluate("window.flowUiPacket.routes.length>0 && !window.flowUiPacket.done"))) {
            evaluate("window.flowUiTick=window.flowUiPacket.tick;document.getElementById('flowTick').click();true");
            awaitCondition("window.flowUiPacket.tick>window.flowUiTick && !document.getElementById('flowNegotiate').disabled",
                    "Advance flow time did not render the next actual frame");
            assertEquals(Boolean.TRUE,evaluate("""
                    (() => {
                      const q=window.flowUiPacket,table=Array.from(document.querySelectorAll('#flowReport table')).find(t=>
                        Array.from(t.querySelectorAll('th')).some(h=>h.textContent==='Signed speed'));
                      if(!table || table.tBodies[0].rows.length!==q.routes.length)return false;
                      const h=Array.from(table.tHead.rows[0].cells).map(c=>c.textContent);
                      return q.routes.every((r,i)=>{
                        const cells=table.tBodies[0].rows[i].cells;
                        return cells[h.indexOf('Phase')].textContent.includes(r.phase) &&
                          cells[h.indexOf('Signed speed')].textContent===r.signedSpeed.toLocaleString(undefined,{maximumFractionDigits:3});
                      });
                    })()
                    """));
        }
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
