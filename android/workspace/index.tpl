<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#111719"><meta name="color-scheme" content="dark"><title>ProGen3D Fit Lab · Live workspace</title>
<style>/* @include studio.css */</style><style>/* @include field.css */</style><style>/* @include base.css */</style><style>/* @include panels.css */</style><style>/* @include paper.css */</style><style>/* @include patch.css */</style><style>/* @include project.css */</style><style>/* @include flow.css */</style><style>/* @include production.css */</style></head><body>
<noscript>Enable JavaScript to activate ProGen3D Fit Lab.</noscript>
<template id="licensedContent" data-product="Fit Lab">
<header class="brandbar"><div class="brandmark" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="m16 2 12 7v14l-12 7-12-7V9zM4 9l12 7 12-7M16 16v14M10 5.5l12 7"/></svg></div><h1>ProGen3D <strong>Fit Lab</strong></h1><span class="headerfile">Chair.p3d</span><span class="status" id="status"><i></i><span>Ready</span></span></header>
<button id="projectReturn" hidden aria-label="Return to Fit Lab projects">Projects</button>
<main id="workspace" aria-label="Floating panel workspace"></main>
<footer class="workbar"><div class="toolnav" id="toolnav" aria-label="Show panels"></div><div class="runactions"><button class="chip" id="patchOpen">Patches</button><button class="iconbutton" id="step" title="Step one calculation batch" aria-label="Step one calculation batch"></button><button class="runbutton" id="play"><span id="play-icon"></span><span id="play-label">Run fit</span></button></div></footer>
<div id="brief" class="brief" role="status"></div>
<template id="tpl-viewport"><div class="viewportcontent"><div class="vtoolbar"><select id="viewSel" aria-label="Camera view"></select><select id="layerSel" aria-label="Screen array layer"><option value="overlay">Contour overlay</option><option value="reference">Reference</option><option value="render">Grammar render</option><option value="residual">Residual</option><option value="patch">Leg patch</option><option value="gain">Light gain</option><option value="threshold">Threshold</option><option value="depth">Depth</option><option value="coverage">Coverage</option></select></div><div id="stage" class="stage"><canvas id="viewportCanvas" aria-label="Chair rendering, tap to inspect a sample" tabindex="0"></canvas><span class="stagebadge" id="stageBadge">Front left</span><div id="reticle" class="reticle"></div></div><div class="legendbar"><span class="legend"><i class="observed"></i>Observed</span><span class="legend"><i class="projected"></i>Projected</span><span class="stagehint">Tap to sample</span></div><div class="fitprogress"><i id="runprogress"></i></div></div></template>
<template id="tpl-monitor"><div class="monitorcontent"><div class="monhead"><span class="livepoint"></span><strong id="phaseText">Ready</strong><span class="count" id="eventCount">0 events</span></div><div class="filters"><select id="eventFilter" aria-label="Event filter"><option value="calc">Calculations</option><option value="all">All events</option><option value="ui">Interface</option></select><button id="freezeLog" class="chip">Freeze list</button><button id="exportEvents" class="chip" title="Save the retained event log as JSON">Save log</button></div><canvas id="eventRibbon" height="29" role="img" aria-label="Timeline of emitted computation and interaction events"></canvas><div class="log" id="eventLog" aria-label="Event log"></div></div></template>
<template id="tpl-views"><div class="sheet"><div class="panelintro"><strong>Six views · one grammar</strong><span>Generated reference set</span></div><div id="viewList" class="viewlist"></div><div class="keyvalues"><div><span>Silhouette overlap</span><strong id="meanIou">—</strong></div><div><span>RGB error</span><strong id="meanRgb">—</strong></div></div><p class="helper">Scores update after each projected view. The same two grammar parameters apply to all six.</p></div></template>
<template id="tpl-grammar"><div class="sheet"><div class="panelintro"><strong>Chair.p3d</strong><span id="revText">Shared parameters</span></div><div class="fieldgrid"><label>Front-left leg X<input id="paramX" type="text" inputmode="none" autocomplete="off" spellcheck="false" aria-label="Front-left leg X"></label><label>Foot / top width<input id="paramT" type="text" inputmode="none" autocomplete="off" spellcheck="false" aria-label="Foot to top width ratio"></label></div><div class="btngroup"><button id="apply" class="primarysmall">Apply parameters</button><button id="keyboardOpen" class="chip">Keyboard</button></div><div id="revisionDiff" class="revisiondiff"></div><pre id="sourceCode" class="source"></pre><button id="exportFit" class="chip">Export fit JSON</button><p class="helper">Applying a manual edit recalculates the views. Open the sample inspector to examine an individual pixel.</p></div></template>
<template id="tpl-details"><div class="sheet inspect"><div class="panelintro"><strong id="detailTitle">Sample inspector</strong><span id="detailTag">Live</span></div><p id="detailDesc" class="helper">Tap the viewport for a sample or select a calculation in the monitor.</p><div id="detailData" class="detaildata"></div><div class="tracebar"><label><input type="checkbox" id="fullTrace"> Capture detailed raster traces</label><button id="saveTrace" class="chip" disabled>Save latest trace</button></div><div class="btngroup"><button id="followLatest" class="chip">Follow latest event</button></div></div></template>
<template id="tpl-controls"><div class="sheet"><div class="panelintro"><strong>Calculation playback</strong><span>Screen-array study</span></div><div class="btngroup"><button id="ctrlStart" class="primarysmall">Run fit</button><button id="ctrlStep" class="chip">Step</button><button id="ctrlStop" class="chip">Stop</button><button id="ctrlReset" class="chip">Reset</button></div><div class="btngroup auxbuttons"><button class="chip" data-open="camera">Camera model</button><button class="chip" data-open="lighting">Light model</button></div><div id="pipeline" class="pipeline"></div><section id="deviceNativeFit" hidden><div class="btngroup"><button id="runNativeSample" class="primarysmall">Run native fit sample</button><button id="saveNativeReport" class="chip" hidden>Export native report</button><button id="saveNativeGrammar" class="chip" hidden>Export selected grammar</button></div><p id="deviceNativeStatus" class="helper" role="status"></p><pre id="deviceNativeScores" class="source" hidden></pre></section><p class="helper">Drag a panel by its title. Its menu contains docking, position and transparency controls. Drag a corner to resize it.</p><p class="helper">This local demonstration fits one chair to six generated reference views. Calculation events come from the running perspective renderer and fitting loop.</p></div></template>
<template id="tpl-camera"><div class="sheet"><div class="panelintro"><strong>Perspective camera</strong><span id="cameraName"></span></div><canvas id="cameraMap" width="480" height="148" aria-label="Top down camera positions"></canvas><pre id="cameraData" class="source"></pre><p class="helper">The illuminated camera marks the view being calculated.</p></div></template>
<template id="tpl-lighting"><div class="sheet"><div class="panelintro"><strong>ScreenKey</strong><span>Shared point light</span></div><canvas id="gainPreview" width="230" height="132" aria-label="Live calculated lighting gain"></canvas><pre id="lightData" class="source"></pre></div></template>
<template id="tpl-native"><div class="sheet"><div class="panelintro"><strong>Native screen-array</strong><span id="nativeStatus">Connecting</span></div><p class="helper">Frame statistics received from the renderer's JSON output.</p><pre class="source" id="nativeData">Awaiting a frame…</pre></div></template>
<dialog id="patchWorkspace" class="patch-workspace" aria-labelledby="patchTitle"><div class="patch-body">
<header class="patch-header"><h2 id="patchTitle">Patch matching</h2><button id="patchClose">Close</button></header>
<div class="patch-actions"><button class="patch-primary" id="patchImport">Add photos</button><button id="patchSample">Load sample</button><input id="patchFiles" type="file" accept="image/*" multiple hidden></div>
<p class="patch-help">Use photos of the same face of a chair part. Choose a reference. Mark the same four points around the patch in order, starting at the same corner in each photo.</p>
<div id="patchFilmstrip" class="patch-filmstrip" aria-label="Patch photos"></div>
<section id="patchEditor" hidden>
<div class="patch-actions"><label>View role <select id="patchRole"><option value="fit">Fit</option><option value="holdout">Holdout</option></select></label><button id="patchReference">Use as reference</button><button id="patchRemove">Remove photo</button></div>
<div class="patch-tools" aria-label="Annotation tool"><button data-patch-tool="anchors">Landmarks</button><button data-patch-tool="outline">Outline</button><button data-patch-tool="occlusion">Occlusion</button><button id="patchUndo">Undo point</button></div>
<p id="patchInstruction" class="patch-help"></p>
<canvas id="patchPhoto" class="patch-photo" tabindex="0" aria-label="Photo annotation. Use arrow keys to move the cursor and Enter to add a point."></canvas>
<div class="patch-actions"><button class="patch-primary" id="patchCalculate">Compare patches</button><button id="patchExport" hidden>Export patch JSON</button></div>
</section>
<p id="patchStatus" class="patch-status" role="status"></p>
<section id="patchResults" class="patch-results" hidden>
<h3>Registered comparison</h3>
<div class="patch-grid">
<figure><canvas id="patchRefImage" width="48" height="48" aria-label="Registered reference patch"></canvas><figcaption>Reference</figcaption></figure>
<figure><canvas id="patchViewImage" width="48" height="48" aria-label="Registered selected patch"></canvas><figcaption>Selected view</figcaption></figure>
<figure><canvas id="patchResidual" width="48" height="48" aria-label="Linear RGB residual map"></canvas><figcaption>RGB residual</figcaption></figure>
</div>
<p class="patch-help">Amber shows RGB difference between photo previews. Hatched cells have no comparison. Patch evidence is separate from the native whole-chair audit.</p>
<div id="patchSummary"></div><div id="patchRows"></div>
</section>
</div></dialog>
<noscript>This workspace needs JavaScript to calculate and display the fit.</noscript>
<script>/* @include engine.js */</script><script>/* @include panels.js */</script><script>/* @include electro.js */</script><script>/* @include app.js */</script><script>/* @include patch-fit.js */</script><script>/* @include patch-ui.js */</script><section id="projectApp" aria-label="Fit Lab projects">
 <header class="project-header">
  <button id="projectHome" class="project-plain" aria-label="Back to projects" hidden>←</button>
  <div class="project-logo" aria-hidden="true"><span></span></div>
  <div class="project-brand"><strong>ProGen3D Fit Lab</strong><span id="projectTitle">Projects</span></div>
  <button id="projectStudies" class="project-plain">Studies</button>
 </header>
 <dialog id="flowDialog" aria-labelledby="flowTitle">
  <header class="project-section-head"><div><h2 id="flowTitle">Connected pixels</h2><p id="flowSourceDetails"></p></div><button id="flowClose" autofocus>Close</button></header>
  <div class="flow-bar"><label>Photograph <select id="flowSource"></select></label><label>Analyse <select id="flowScope"><option value="whole">Whole image</option><option value="local">Local square</option><option value="patch">Project patch</option></select></label><label>Local side (px) <input id="flowRoi" type="number" min="24" max="512" value="192"></label></div>
  <canvas id="flowCanvas" tabindex="0" aria-label="Source photograph. Tap to set the seed, drag to pan, magnify to inspect a pixel."></canvas>
  <div class="flow-bar"><button id="flowOut" aria-label="Zoom out">−</button><output id="flowZoom">100%</output><button id="flowIn" aria-label="Zoom in">+</button><button id="flowFit">Fit image</button><label>Line width <input id="flowLineWidth" type="range" min="1" max="9" value="2"></label><span id="flowPosition"></span></div>
  <div class="flow-bar flow-actions"><button id="flowInspect">Inspect pixel</button><button id="flowTiles">Group squares</button><button id="flowStep" class="project-primary">Step walker</button><button id="flowReset">Reset walk</button><label>Flow sources <select id="flowMode"><option value="mixed">Connected pixels + failed boundaries</option><option value="connected">Connected pixels only</option><option value="boundary">Failed boundaries only</option></select></label><label>Path <select id="flowPattern"><option value="outward">Outward</option><option value="circular">Negotiated circulation</option></select></label><label id="flowMotionLabel" hidden>Motion <select id="flowMotion"><option value="oscillate">Ebb and flow</option><option value="calm">Calm</option></select></label><label id="flowOpposedLabel" hidden title="Launch two flows around each supported circuit in opposite directions"><input id="flowOpposedPair" type="checkbox">Launch opposed pair</label><label id="flowPeriodLabel" hidden>Period (ticks) <input id="flowPeriod" type="number" min="4" max="240" step="1" value="32"></label><label id="flowLapsLabel" hidden><span id="flowCyclesLabel">Cycles</span> <input id="flowLaps" type="number" min="1" max="20" step="1" value="2"></label><button id="flowNegotiate">Negotiate circulation</button><button id="flowWave">Route flow</button><button id="flowTick">Advance flow time</button><button id="flowPlay" aria-pressed="false">Play flow</button><button id="flowCurves">Find boundaries</button><button id="flowProposals">Colour and lines</button><button id="flowCancel" hidden>Cancel</button></div>
  <p id="flowStatus" role="status" aria-live="polite"></p>
  <div id="flowReport"></div><div id="flowDensityBar" class="flow-bar" hidden><label>Density overlay <select id="flowDensity"></select></label></div>
  <details><summary>Walk and boundary settings</summary><div id="flowSettings" class="flow-settings"></div><div class="flow-bar"><button id="flowSaveSettings">Save settings and seed</button></div></details>
  <details open><summary>Review surfaces</summary>
   <div class="flow-bar"><label>Surface <select id="flowOwner"><option value="6">Backrest</option><option value="5">Seat or base</option><option value="7">Left arm</option><option value="8">Right arm</option><option value="1">Front left leg</option><option value="2">Front right leg</option><option value="3">Rear left leg</option><option value="4">Rear right leg</option><option value="0">Known background</option></select></label><label>Candidate <select id="flowQuad"></select></label></div>
   <div class="flow-bar"><button id="flowManual">Mark four corners</button><button id="flowTuft">Use supplied tuft corners</button><button id="flowGuided">Fit sides to corners</button><button id="flowRotate">Change first corner</button><button id="flowReverse">Reverse order</button><button id="flowSave" class="project-primary">Accept surface</button><button id="flowApply">Use as project patch</button></div>
   <p id="flowReviewHint"></p><div class="flow-bar"><label>Accepted surfaces <select id="flowRecords"></select></label><button id="flowRecall">Review</button><button id="flowExport">Export annotations</button></div>
  </details>
  <details><summary>Calculation events</summary><ol id="flowLog"></ol></details>
 </dialog>
 <dialog id="legStudyDialog" aria-labelledby="legStudyTitle">
  <header class="project-section-head"><h2 id="legStudyTitle">Bundled chair leg match</h2><button id="legStudyClose" autofocus>Close</button></header>
  <p>Fit four tapered legs to the front and oblique chair photos. Each candidate is rendered and scored on this device.</p>
  <p id="legStudyStatus" role="status"></p>
  <div id="legStudyProgressLine" hidden><progress id="legStudyProgress" aria-label="Candidates evaluated"></progress> <span id="legStudyCount"></span></div>
  <div id="legStudyReport"></div>
  <div class="project-actions"><button id="legStudyRun" class="project-primary">Run again</button><button id="legStudyCancel" hidden>Cancel fit</button></div>
 </dialog>
 <main id="projectContent" class="project-content">
  <section id="projectListScreen" class="project-page">
   <section class="production-hero">
    <div><small>PHOTO TO 3D  /  CHAIR</small>
     <h1>Fit a chair from photos</h1>
     <p>Start with two or more angles. Keep the whole chair in view against a plain background.</p>
     <button id="quickPhotos">＋ Add photos</button>
    </div>
    <svg viewBox="0 0 170 195" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-width="1.6">
     <g stroke="#71bfb7" opacity=".45"><path d="M5 142l88-30 72 32-87 38zM17 154l100-37M48 170l100-42M27 132l80 38M62 120l78 36"/></g>
     <g stroke="#b5faf0" fill="#1b6266"><path d="M20 92v49l5 2 3-48m56 18-1 54-5-1-3-55m68-22-3 52-5 2-3-48M81 82v48l-5 2-3-50"/>
     <path d="M20 85l60-17 66 18v9l-68 25-58-26z"/><path fill="#3c8887" d="M20 85l61-18 65 19-68 24z"/>
     <path d="M81 70L70 12l8-2 68 12 9 6-9 58z"/><path fill="#36928c" d="M81 70L70 12l74 16 2 58z"/>
     <path d="M144 28l11 0M78 110v10M48 97l65-21m-62-1 61 23m-5-78 6 56M76 41l69 17" fill="none" stroke-opacity=".6"/></g>
     <g fill="#ffcc83"><circle cx="20" cy="85" r="3"/><circle cx="78" cy="110" r="3"/><circle cx="146" cy="86" r="3"/><circle cx="70" cy="12" r="3"/><circle cx="144" cy="28" r="3"/></g>
    </svg>
   </section>
   <div class="project-actions">
    <button id="projectNew">Blank project</button>
    <button id="grammarHome">Grammar editor</button>
    <button id="projectSample">Open sample</button>
    <button id="manageActivation">Activation</button>
    <button id="flowHome" hidden>Inspect connected pixels</button>
    <button id="legStudyHome" hidden>Match bundled chair legs</button>
   </div>
   <h2>On this device</h2>
   <div id="projectCards" class="project-cards"></div>
   <section class="examples" aria-labelledby="examplesLabel">
    <h2 id="examplesLabel">Offline examples</h2>
    <div class="example-choices">
      <button id="studioHome"><b>Rendering studio</b><span>HDR calibration · path tracing</span></button>
      <button id="curveHome"><b>Dining chair</b><span>Auto fit 3D curves · 10 views</span></button>
      <button id="fieldHome"><b>Pixel Field</b><span>Measure seams · predict noise</span></button>
      <button id="clockHome"><b>Orange clock</b><span>Set the time · play the recorded tick</span></button>
      <button id="tableHome"><b>Pedestal table</b><span>Match 18 views · adjust the model</span></button>
    </div>
   </section>
  </section>
  <section id="projectEditorScreen" class="project-editor" hidden>
   <div class="production-path">
    <nav id="productionTrack" aria-label="Project workflow">
     <button data-page="photos">Photos</button><button data-page="review">Fit</button>
     <button data-page="result">Result</button><button id="stepGrammar">Grammar</button>
     <button id="stepMotion">Motion</button><i aria-hidden="true">➜</i>
    </nav>
    <div class="production-info">
     <details id="productionReport"><summary id="productionState"></summary><div id="productionLog"></div></details>
     <button data-page="patch">Patches</button>
    </div>
   </div>
    <aside id="projectJob" class="project-panel project-job" role="status" hidden>
      <strong id="projectJobText">Fitting chair</strong><progress id="projectProgress"></progress><button id="projectCancel">Cancel</button>
    </aside>
   <div id="projectPhotos" class="project-page">
    <div class="project-section-head">
     <div><h2>Project photos</h2><p>Include front, side and rear angles. Keep the seat, back and feet visible.</p></div>
     <button id="projectAdd" class="project-primary">Add photos</button>
     <input type="file" id="projectFiles" accept="image/*" multiple hidden>
    </div>
    <label class="project-field">Project name <input id="projectName" type="text" maxlength="70"></label>
    <div class="project-actions"><button id="produceChair" class="project-primary">Generate grammar →</button><span id="productionCount" class="project-micro"></span></div>
    <div id="projectGallery" class="project-gallery"></div>
    <div class="project-actions"><button id="curveProject">Auto fit curves</button><button id="fieldGallery">Pixel Field</button><button id="projectReview" class="project-primary">Review views</button></div>
   </div>
   <div id="projectWork" class="project-page project-work" hidden>
    <div class="project-tools" id="projectViewTools">
     <div class="project-segments" role="group" aria-label="Display mode">
      <button data-view-mode="photo">Photo</button><button data-view-mode="mesh">Mesh</button><button data-view-mode="overlay">Overlay</button>
     </div>
     <div class="project-segments" id="projectMeshTools" role="group" aria-label="Mesh controls">
      <label class="project-inline">Quality <select id="projectQuality"><option value="auto">Auto</option><option value="max">Maximum</option></select></label>
      <button id="studioProject">Studio</button>
      <button id="projectWire" aria-pressed="false">Wireframe</button>
      <button id="projectResetView">Reset view</button>
      <button id="projectZoomIn" aria-label="Zoom in">+</button><button id="projectZoomOut" aria-label="Zoom out">−</button>
     </div>
    </div>
    <div id="projectCanvasGroup" class="project-viewport-grid">
     <div id="projectStage" class="project-stage">
      <div id="projectFrame" class="project-frame">
       <img id="projectImage" alt=""><canvas id="projectGL" aria-label="Interactive chair mesh"></canvas>
       <canvas id="projectMarks" tabindex="0" aria-label="Photo annotation. Arrow keys move, Enter marks a point."></canvas>
      </div>
      <p id="projectStageNote" class="project-stage-note" hidden></p>
     </div>
     <div id="projectAsidePhoto" class="project-stage project-side-photo" hidden><img id="projectSideImage" alt="Photo at the same camera angle"></div>
    </div>
    <div id="projectFilmstrip" class="project-strip" aria-label="Photo views"></div>
    <div id="projectEvent" class="project-event" role="status" aria-live="polite"></div>
    <section id="projectReviewTools" class="project-panel">
     <div class="project-section-head">
      <div><h2>Review view</h2><p id="projectReviewHint"></p></div>
      <label class="project-inline">Role <select id="projectRole"><option value="fit">Fit</option><option value="holdout">Holdout</option></select></label>
     </div>
     <div id="projectPhotoTools" class="project-segments">
      <button data-mark="outline">Outline</button><button data-mark="landmarks">Landmarks</button>
      <button data-mark="occlusion">Occlusion</button><button id="projectUndoPoint">Undo point</button>
     </div>
     <div class="project-fields" id="projectLandmarkManual" hidden>
      <label>Landmark <select id="projectLandmark"></select></label>
     </div>
     <details><summary>Camera and scale</summary>
      <div class="project-fields">
       <label>View preset <select id="projectPreset"></select></label>
       <label>Yaw (°) <input id="projectYaw" type="number" min="-180" max="180" step="1"></label>
       <label>Elevation (°) <input id="projectPitch" type="number" min="-15" max="80" step="1"></label>
       <label>Distance (relative) <input id="projectDistance" type="number" min=".65" max="6" step=".05"></label>
       <label>Camera target height <input id="projectTarget" type="number" min=".1" max="1.3" step=".01"></label>
       <label>Shared vertical FOV (°) <input id="projectFov" type="number" min="20" max="75" step=".5"></label>
       <label>Measured seat width (mm) <input id="projectScale" type="number" min="200" max="1600" step="1" placeholder="Optional"></label>
      </div>
      <label class="project-check"><input type="checkbox" id="projectRefine"> Refine Fit cameras near their supplied settings</label>
     </details>
     <details><summary>Chair dimensions</summary><div id="projectChairFields" class="project-fields"></div></details>
     <div class="project-actions"><button id="produceReview" class="project-primary">Auto fit</button><button id="projectFit">Fit chair</button><button id="fieldReview">Pixel Field</button><button id="legStudyReview" hidden>Match bundled chair legs</button></div>
    </section>
    <section id="projectResultTools" class="project-panel" hidden>
     <div class="project-section-head">
      <div><h2 id="projectResultTitle">Accepted result</h2><p id="projectResultText"></p></div>
      <div class="project-actions"><button id="curveResult">Auto fit curves</button><button id="projectAccept" class="project-primary" hidden>Accept fit</button><button id="projectExportOpen" class="project-primary">Export</button></div>
     </div>
     <div class="project-actions"><button id="editGrammar" class="project-primary">Edit grammar</button><button id="editMotion">Motion preview</button><button id="fieldResult">Pixel Field</button></div>
     <label class="project-check" id="followCurveLabel" hidden><input type="checkbox" id="followCurves"> Fit Bézier edges after acceptance</label>
     <div class="project-actions" id="projectOverlayControls" hidden>
      <label class="project-inline">Opacity <input type="range" id="projectOpacity" min="10" max="100" value="65"></label>
      <label class="project-check"><input type="checkbox" id="projectResidual"> Silhouette mismatch</label>
      <label class="project-check"><input type="checkbox" id="projectSplit"> Side by side</label>
     </div>
     <p class="project-micro" id="projectMaskLegend" hidden><span class="project-dot missing"></span> Missing <span class="project-dot extra"></span> Extra <span class="project-dot excluded"></span> Excluded</p>
     <details id="projectEvidence"><summary>Fit details <span id="projectWarningCount"></span></summary>
      <div class="project-segments" id="projectEvidenceTabs">
       <button data-evidence="warnings">Warnings</button><button data-evidence="views">Views</button>
       <button data-evidence="candidates">Candidates</button><button data-evidence="camera">Camera Model</button>
       <button data-evidence="light">Light Model</button><button data-evidence="raw">Raw report</button>
      </div>
      <div id="projectEvidenceContent"></div>
     </details>
     <div class="project-actions"><button id="projectAudit">Run screen-array audit</button><button id="projectRefit">Review and refit</button></div>
    </section>
    <section id="projectPatchTools" class="project-panel" hidden>
     <div class="project-section-head"><div><h2>Link a patch across photos</h2><p id="projectPatchHint"></p></div>
      <button id="projectPatchReference">Use as reference</button></div>
     <label class="project-inline">Surface <select id="projectFace"><option value="back-front">Backrest front</option><option value="seat-top">Seat top</option></select></label>
     <label class="project-check"><input type="checkbox" id="projectPatchInclude"> This photo shows the selected face</label>
     <div class="project-segments">
      <button data-mark="anchors">Patch landmarks</button><button data-mark="patchOutline">Patch outline</button>
      <button data-mark="patchOcclusion">Patch exclusion</button><button id="projectPatchUndo">Undo point</button>
     </div>
     <div class="project-actions"><button id="fieldPatch">Pixel Field</button><button id="flowPatch" hidden>Inspect original pixels</button><button id="projectPatchCompare" class="project-primary">Compare patches</button><button id="projectTextureOpen">Texture</button></div>
     <div id="projectPatchEvidence" hidden>
      <div class="project-patch-crops">
       <figure><canvas id="projectPatchReferenceImage" width="48" height="48"></canvas><figcaption>Reference</figcaption></figure>
       <figure><canvas id="projectPatchCurrentImage" width="48" height="48"></canvas><figcaption>Selected photo</figcaption></figure>
       <figure><canvas id="projectPatchResidual" width="48" height="48"></canvas><figcaption>Photo RGB residual</figcaption></figure>
      </div>
      <div class="project-neighbor-map">
       <div class="project-section-head"><div><h3>Adjacent pixel visual distance</h3><p>Connect left, right, up, down and diagonal neighbors when their linear RGB distance is below the threshold.</p></div>
        <label class="project-field">RGB threshold <input id="projectNeighborThreshold" type="number" min="0" max="1.732" step="0.001" value="0.005"></label></div>
       <canvas id="projectNeighborCanvas" width="384" height="384" aria-label="Eight-neighbor pixel connections; tap a region to inspect it"></canvas>
       <p class="project-micro">Cyan links have closer colors; amber links approach the threshold. Each connected region shares a dot color.</p>
       <p id="projectNeighborSummary" role="status"></p>
       <p id="projectNeighborInspect" class="project-micro">Tap a pixel to inspect its connected region.</p>
      </div>
      <div id="projectPatchRows"></div>
     </div>
    </section>
   </div>
  </section>
 </main>
 <dialog id="grammarDialog" aria-labelledby="grammarTitle">
   <div class="grammar-sheet">
    <div class="project-section-head"><div><small>➜ 04 / 05</small><h2 id="grammarTitle">Grammar editor</h2></div><button id="grammarClose">Close</button></div>
    <p id="grammarSource"></p>
    <details id="grammarDimensions"><summary>Chair dimensions</summary><div class="project-fields" id="grammarFields"></div><button id="grammarBuild">Generate from dimensions</button></details>
    <textarea id="grammarText" aria-label="P3D chair source" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" maxlength="120000"></textarea>
    <div role="status" id="grammarStatus"></div>
    <div class="project-actions"><button class="project-primary" id="grammarRender">View in 3D</button><button id="grammarAnimate">Animate →</button><button id="grammarSave">Save draft</button><button id="grammarDownload">P3D</button><button id="grammarOBJ">OBJ</button><button id="grammarReset">Reset</button></div>
   </div>
 </dialog>
 <dialog id="projectTextureDialog" class="project-dialog" aria-labelledby="projectTextureTitle">
  <div class="project-dialog-content">
   <div class="project-section-head"><div><h2 id="projectTextureTitle">Patch texture</h2><p id="projectTextureState"></p></div><button data-close="projectTextureDialog">Close</button></div>
   <div class="project-segments" id="projectTextureTabs">
    <button data-texture="sources">Source photos</button><button data-texture="map">Extracted texture</button><button data-texture="validation">Validation</button>
   </div>
   <section id="projectTextureSources">
    <div id="projectTextureSourceList"></div>
    <div class="project-actions"><button id="projectExtract" class="project-primary">Extract texture</button><button id="projectTextureImport">Import texture</button></div>
   </section>
   <section id="projectTextureMap" hidden>
    <div class="project-map"><canvas id="projectTextureCanvas" width="256" height="256" aria-label="Mapped patch texture with local axes"></canvas></div>
    <div class="project-actions"><label class="project-check"><input type="checkbox" id="projectTextureCoverage"> Coverage map</label><span id="projectTextureOrigin"></span></div>
    <div class="project-fields" id="projectTextureTransforms">
     <label>Offset U <input id="projectTextureU" type="number" min="-4" max="4" step=".01"></label>
     <label>Offset V <input id="projectTextureV" type="number" min="-4" max="4" step=".01"></label>
     <label>Width <input id="projectTextureWidth" type="number" min=".03" max="8" step=".01"></label>
     <label>Height <input id="projectTextureHeight" type="number" min=".03" max="8" step=".01"></label>
     <label>Rotation (°) <input id="projectTextureAngle" type="number" step="1"></label>
     <label>Edge mode <select id="projectTextureEdge"><option value="single">Single placement</option><option value="repeat">Repeat</option></select></label>
    </div>
    <div class="project-actions">
     <label class="project-check"><input type="checkbox" id="projectAspect"> Lock aspect ratio</label>
     <button id="projectTextureUndo">Undo</button><button id="projectTextureReset">Reset</button>
     <button id="projectTextureAccept" class="project-primary">Accept texture</button>
     <button id="projectTextureUnlock" hidden>Unlock texture</button>
    </div>
   </section>
   <section id="projectTextureValidation" hidden>
    <p>Fixed albedo and texture use the same covered patch pixels. Reserve a Holdout showing this face.</p>
    <div id="projectValidationRows"></div>
    <label class="project-check"><input type="checkbox" id="projectScoreTexture"> Use texture for scoring if holdout error improves</label>
    <button id="projectValidateTexture" class="project-primary">Validate in screen-array</button>
   </section>
   <p id="projectTextureStatus" role="status"></p>
  </div>
 </dialog>
 <dialog id="projectExportDialog" class="project-dialog" aria-labelledby="projectExportTitle">
  <div class="project-dialog-content"><div class="project-section-head"><h2 id="projectExportTitle">Export accepted revision</h2><button data-close="projectExportDialog">Close</button></div>
   <p id="projectExportSummary"></p>
   <div id="projectExportItems" class="project-export-items"></div>
  </div>
 </dialog>
 <p id="projectStatus" class="project-status" role="status" hidden></p>
</section>

<dialog class="lab-window" id="studioDialog" aria-labelledby="studioTitle">
 <div class="st-head">
  <strong id="studioTitle">Rendering studio</strong>
  <span id="stModel"></span>
  <button id="stSave">Save look</button><button id="stPNG">Export PNG</button>
  <button id="stClose" aria-label="Close rendering studio">Close</button>
 </div>
 <div class="st-body">
  <section class="st-space">
   <div class="st-tools">
    <select id="stView" aria-label="Camera view"></select>
    <select id="stMode" aria-label="Rendering mode">
     <option value="beauty">PBR render</option><option value="normals">Normals</option><option value="depth">Depth</option><option value="wire">Wireframe</option>
    </select>
    <button id="stReset">Reset view</button>
   </div>
   <div class="st-stage" id="stStage">
    <div id="stCrop"><canvas id="stCanvas" aria-label="3D chair. Drag to orbit, right drag to pan and scroll or pinch to zoom."></canvas>
    <img alt="" id="stPhoto" hidden><div id="stGuides" hidden></div></div>
    <div id="stGPU"></div><div id="stTraceBadge" hidden></div>
   </div>
   <div class="st-foot">
    <span id="stHint">Drag to orbit · Right drag to pan · Pinch or scroll to zoom</span>
    <label id="stMixBox" hidden>Reference <input type="range" min="0" max="100" id="stMix" value="0"><output id="stPercent">0%</output></label>
    <label><input type="checkbox" id="stThirds"> Thirds</label>
   </div>
  </section>
  <section class="st-panel">
   <nav id="stTabs" aria-label="Studio settings"></nav>
   <div id="stSettings"></div>
   <div class="st-actions"><button id="stRestore">Recall look</button><button id="stClear">Defaults</button><button id="stJSON">Settings JSON</button><button id="stEXR" hidden>Export EXR</button></div>
   <div id="stMessage" role="status"></div>
  </section>
 </div>
</dialog>
<dialog class="lab-window" id="exampleDialog" aria-labelledby="exampleTitle">
  <div class="lab-bar"><strong id="exampleTitle"></strong><span id="exampleStatus" role="status"></span><button id="exampleClose">Close</button></div>
  <div id="exampleContent"></div>
</dialog>
<dialog class="lab-window" id="curveDialog" aria-labelledby="curveTitle">
  <div class="lab-bar"><strong id="curveTitle">Auto fit · 3D Bézier curves</strong><button id="curveClose">Close</button></div>
  <div class="curve-body">
    <section>
      <div class="lab-line">
        <select id="curvePick" aria-label="Camera view"></select><button id="studioCurves" disabled>Studio</button><button id="curveOrbit">Orbit 3D</button>
        <button id="curveOut" aria-label="Zoom out">−</button><button id="curveIn" aria-label="Zoom in">+</button>
      </div>
      <canvas id="curveCanvas" width="800" height="740" aria-label="Chair and measured edges. Drag in orbit mode to rotate."></canvas>
      <div class="lab-line">
        <label><input id="curveOverlay" type="checkbox" checked> Original</label>
        <label><input id="curveDots" type="checkbox" checked> Samples</label>
        <label><input id="curveHandles" type="checkbox"> 3D handles</label>
      </div>
      <div class="lab-line" id="curveAngles" hidden>
        <label><input id="curveSolid" type="checkbox" checked> Chair surface</label>
        <label>Yaw ° <input type="number" id="curveYaw" value="-35" step="5"></label>
        <label>Tilt ° <input type="number" id="curvePitch" value="20" step="5" min="-90" max="90"></label>
      </div>
      <p class="curve-key"><b>Original</b> · <b>Fitted</b> · navy fit points · orange check points · purple linked traces</p>
    </section>
    <section class="curve-panel">
      <div id="curveMessage" role="status"></div><h3 id="curveSummary"></h3>
      <div class="lab-line"><button class="lab-primary" id="curveRun">Auto fit</button><button id="curveStop">Stop</button><button id="curveCompare">Show original</button></div>
      <table><thead><tr><th>Current view</th><th>Original</th><th>Fitted</th></tr></thead><tbody id="curveScores"></tbody></table>
      <p id="curveInfo"></p>
      <details><summary>Lock curves before fitting</summary><div id="curveLocks"></div></details>
      <div class="lab-line"><button id="curveKeep" class="lab-primary">Save candidate</button><button id="curveUndo">Undo save</button></div>
      <div class="lab-line"><button id="curveDownload">Export P3D</button><button id="curveWire">Wire P3D</button><button id="curveControls">Controls JSON</button></div>
      <p id="curveNote"></p>
    </section>
  </div>
</dialog>
<dialog class="lab-window" id="fieldDialog" aria-labelledby="fieldTitle">
  <div class="lab-bar"><strong id="fieldTitle">Pixel Field</strong><button id="fieldClose">Close</button></div>
  <div class="lab-line" id="fieldActions">
    <select id="fieldPick" aria-label="Source photo"></select>
    <button id="fieldSave" class="lab-primary">Save trace</button>
    <button id="fieldExport">Export JSON</button>
    <button id="fieldImport">Restore JSON</button>
    <input type="file" accept=".json" id="fieldFile" hidden>
  </div>
  <div id="fieldStatus" role="status"></div><div id="fieldContent"></div>
</dialog>
<script>/* @include lab-assets.js */</script>
<script id="projectWorkerSource" type="text/plain">/* @include chair-model.js */
self.onmessage = ({data}) => {
  try {
    const result = self.FitLabChair[data.automatic?'search':'fit'](data, (done,total,label,viewId,best) => postMessage({done,total,label,viewId,best}));
    postMessage({result});
  } catch (error) {
    postMessage({error:error.message});
  }
};
</script>
<script>/* @include chair-model.js */</script>
<script>/* @include field-records.js */</script>
<script>/* @include project-store.js */</script>
<script>/* @include project-texture.js */</script>
<script>/* @include pixel-neighbors.js */</script>
<script>/* @include viewer-bundle.js */</script>
<script>/* @include auto-mask.js */</script>
<script>/* @include grammar-editor.js */</script>
<script>/* @include motion.js */</script>
<script>/* @include project-ui.js */</script>
<script>/* @include leg-study.js */</script>
<script>/* @include flow-ui.js */</script>
<script>/* @include field-ui.js */</script>
<script>/* @include curve-ui.js */</script>
<script>/* @include examples.js */</script>
<script id="referenceWorker" type="text/plain">/* @include reference-worker.js */</script>
<script>/* @include studio-ui.js */</script>
</template>
<script>/* @include activation.js */</script>
</body></html>
