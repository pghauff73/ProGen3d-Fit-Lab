"""Exercise the packaged Android WebView UI with recorded-shaped asynchronous bridge events.

Requires Playwright and its Chromium, or FITLAB_CHROMIUM pointing to a Chromium executable.
Native source-pixel arithmetic is covered separately by the JVM and device fixtures.
"""
import os
from pathlib import Path
from activation_fixture import activated_workspace

from playwright.sync_api import sync_playwright


ASSET = Path(__file__).resolve().parents[1] / "app/src/main/assets/workspace.html"
MOCK = """
window.flowSent=[];
window.FitLabAndroid={saveText(n,s){window.flowSaved={name:n,data:JSON.parse(s)};return true;}};
window.FitLabFlow={cancel(){},submit(text){
  const q=JSON.parse(text);flowSent.push(q);
  const c=document.createElement('canvas');c.width=c.height=12;
  const preview=c.toDataURL();
  const base={width:988,height:1133,orientation:1,sha256:'a'.repeat(64)};
  const types=q.settings.flowMode,circle=q.settings.flowPattern==='circular',step=q.action==='flowTick';
  if(q.action==='flow'||q.action==='negotiate')window.mockTick=0;
  if(step)window.mockTick=(window.mockTick||0)+1;
  const tick=window.mockTick||0;
  const connected={id:0,type:'connected',xs:[q.x,q.x+1],ys:[q.y,q.y],departureTick:0,arrivalTick:-1,
    demand:step?3:2,capacity:2,speed:step?0:.667,status:step?'blocked':'moving',blockReason:step?'connected capacity':''};
  const boundary={id:1,type:'boundary',pathX:[q.x+.25,q.x+.25],pathY:[q.y-1,q.y+1],physicalX:q.x+.25,physicalY:q.y-1+tick,
    demand:1,capacity:1,speed:1,departureTick:0,arrivalTick:tick>=2?2:-1,status:tick>=2?'arrived':'moving'};
  const eligible=types==='mixed'?[connected,boundary]:types==='boundary'?[boundary]:[connected];
  let routes=circle?(types==='connected'?[]:[{...boundary,circular:true,smooth:true,laps:Math.min(tick,2),
    motionMode:q.settings.motionMode,phase:tick===1?'return':'outgoing',signedSpeed:tick===1?-.875:.875,
    completedCycles:tick>=2?1:0,unwrappedPx:tick===1?4:0,lengthPx:8,progressPx:8*Math.min(tick,2),maxTurnDegrees:12}]):eligible;
  if(circle&&q.settings.opposedPair){
    routes=routes.flatMap((r,i)=>[false,true].map((reverse,j)=>({...r,id:2*i+j,negotiationTrack:i,
      reverseLaunch:reverse,pathX:reverse?r.pathX.slice().reverse():r.pathX,pathY:reverse?r.pathY.slice().reverse():r.pathY,
      opposingDemand:step?1:0,cancelledFraction:step?1:0,requestedSignedSpeed:1,signedTransfer:step?0:1,
      status:step?'opposed':'moving',phase:step?'opposed':'outgoing',signedSpeed:step?0:1,speed:step?0:1})));
  }
  if(circle&&window.overlapSample){
    const base={...boundary,circular:true,smooth:true,laps:0,completedCycles:0,opposingDemand:1,
      arrivalTick:-1,demand:2,capacity:2,maxTurnDegrees:12,unwrappedPx:4,progressPx:4,lengthPx:8};
    const opposed={...base,status:'opposed',phase:'opposed',speed:0,signedSpeed:0,signedTransfer:0,cancelledFraction:1};
    routes=[{...opposed,id:0,requestedSignedSpeed:1},{...opposed,id:1,requestedSignedSpeed:-1},
      {...base,id:2,phase:'outgoing',status:'slowed',speed:.75,signedSpeed:.75,requestedSignedSpeed:1,signedTransfer:.75,cancelledFraction:.25},
      {...opposed,id:3,requestedSignedSpeed:-.25},{...base,type:'connected',id:4,opposingDemand:0,cancelledFraction:0,
        status:'moving',phase:'turnaround',speed:0,signedSpeed:0,requestedSignedSpeed:0,signedTransfer:0}];
  }
  const typeSummary={};
  for(const type of ['connected','boundary']){
    const items=routes.filter(r=>r.type===type),moving=items.filter(r=>r.speed>0&&r.status!=='arrived');
    typeSummary[type]={count:items.length,completed:items.filter(r=>r.status==='arrived').length,waiting:0,
      moving:moving.length,stalled:items.filter(r=>r.status==='blocked'||r.status==='opposed').length,opposed:items.filter(r=>r.status==='opposed').length,
      partiallyOpposed:items.filter(r=>r.cancelledFraction>0&&r.cancelledFraction<1).length,peakDemand:Math.max(0,...items.map(r=>r.demand)),
      meanSpeed:moving.length?moving.reduce((a,r)=>a+r.speed,0)/moving.length:0};
  }
  const negotiation={iterations:8,converged:true,tracks:[
    {type:'boundary',points:[[318,319],[321,322],[318,319]],closed:true,circular:true,supported:true,
      energyBefore:2,energyAfter:1.25,turnRmsBefore:20,turnRms:12,overlapBefore:.5,overlapAfter:.25,rmsDisplacement:1.2,roundness:.87,reason:'Stable closed circuit'},
    {type:'connected',points:[[317,320],[318,321]],closed:false,circular:false,supported:true,
      energyBefore:1.1,energyAfter:.9,turnRmsBefore:26,turnRms:16,overlapBefore:.12,overlapAfter:.08,rmsDisplacement:.7,roundness:0,reason:'Open at source boundary'}]};
  const wave={tick,opposedPair:q.settings.opposedPair,measuredCircuitCount:new Set(routes.map(r=>r.negotiationTrack??r.id)).size,negotiation:circle?negotiation:null,done:tick>=2||!routes.length,flowMode:types,flowPattern:q.settings.flowPattern,typeSummary,
    measuredBoundaryLines:routes.filter(r=>r.type==='boundary').length,routes};
  const result=Object.assign(base,{
    open:{preview},reset:{x:q.x,y:q.y},step:{x:q.x+3,y:q.y,fromX:q.x,fromY:q.y,
      accepted:true,done:false,reason:'connected',area:70,tested:84,failed:2,weightedFraction:.0238},
    tiles:{acceptedTiles:110950,groupCount:226,joinedSides:211327,testedSides:211724,
      cols:329,rows:377,side:3,largest:{x:12,y:18,width:24,height:24},overlay:preview},
    inspect:{x:q.x,y:q.y,rgb:[191,182,167],valid:true,neighbors:[{direction:'Up',distance:1.73,linked:true}]},
    crop:{crop:{image:preview,...q.roi}},
    flow:wave,flowTick:wave,negotiate:wave,
    curves:{nodes:[[100,100],[200,100],[200,200],[100,200]].map(([x,y],id)=>({id,x,y,degree:2,kind:'corner',forward:[]})).concat([{id:4,x:494,y:566.5,degree:4,kind:'crossing',forward:[[2,3],[3,2],[4,5],[5,4]]}]),
      edges:[{id:1,from:0,to:1,points:[[100,100],[200,100]],support:100,bridged:0,kind:'line'},
      ...[[450,566.5],[538,566.5],[494,530],[494,605]].map(([x,y],i)=>({id:i+2,from:10+i,to:4,points:[[x,y],[494,566.5]],
      support:35,bridged:0,kind:'line'}))],
      quads:[{id:0,nodeIds:[0,1,2,3],edgeIds:[1],polygon:[[100,100],[200,100],[200,200],[100,200]],area:10000}],
      diagnostics:{tested:200}},
    guided:{accepted:false,reasons:['rival edge'],sides:[]},
    proposals:{palette:[{rgb:[204,185,164],count:42}],catalogue:[{rgb:[210,170,153],count:15}],catalogueTotal:1,
      closest:{a:[1,2,3],b:[2,3,4],distance:1.73},lines:[],rays:[]}
  }[q.action]);
  if(q.action==='guided' && window.forceGuidedPass){
    Object.assign(result,{accepted:true,nodes:q.nodes,polygon:q.nodes,
      sides:q.nodes.map((p,i)=>({accepted:true,reasons:[],coverage:1,controls:[p,p,q.nodes[(i+1)%4],q.nodes[(i+1)%4]],points:[p,q.nodes[(i+1)%4]]}))});
  }
  if(q.action==='curves'&&window.badPolygon) result.quads[0].polygon=window.badPolygon;
  setTimeout(()=>FitLabFlowEvent(q.id,'result',result),10);return true;
}};
"""


def run(browser):
    url = "http://localhost/workspace"
    page = browser.new_page(viewport={"width": 393, "height": 810})
    response=activated_workspace(page,ASSET)
    page.route(url,lambda route:route.fulfill(content_type="text/html",body=response))
    page.goto(url)
    page.wait_for_selector("#projectSample")
    assert page.locator("#flowHome").is_hidden()
    page.close()
    page = browser.new_page(viewport={"width": 393, "height": 810})
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.add_init_script(MOCK)
    response=activated_workspace(page,ASSET)
    page.route(url,lambda route:route.fulfill(content_type="text/html",body=response))
    page.goto(url)
    by_id = lambda key: page.locator("#" + key)
    by_id("flowHome").click()
    by_id("flowStep").click()
    page.wait_for_function("flowSent.some(q=>q.action==='step') && document.getElementById('flowStatus').textContent.includes('Accepted')")
    assert page.evaluate("flowSent[1].action==='reset' && flowSent[1].x===320")
    by_id("flowTiles").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('226 regions')")
    by_id("flowIn").click()
    assert by_id("flowZoom").inner_text() == "160%"
    by_id("flowInspect").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('detail loaded')")
    assert "Linked" in by_id("flowReport").inner_text()
    assert by_id("flowMode").input_value() == "mixed"
    by_id("flowWave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('outward routes')")
    assert "0.667" in by_id("flowReport").inner_text()
    assert "Point crossings pass freely" in by_id("flowRouteKey").inner_text()
    assert by_id("flowPattern").input_value() == "outward"
    assert by_id("flowLaps").is_hidden() and by_id("flowOpposedPair").is_hidden()
    by_id("flowTick").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('tick 1')")
    assert "1 held by own capacity" in by_id("flowStatus").inner_text()
    assert "Own capacity exceeded" in by_id("flowReport").inner_text()
    assert "Steady" in by_id("flowReport").inner_text() and "Decreasing" in by_id("flowReport").inner_text()
    rows = by_id("flowTypeSummary").locator("tbody tr")
    assert rows.nth(0).locator("td").all_text_contents() == ["Connected pixels","0","0","0","1","3","0"]
    assert rows.nth(1).locator("td").all_text_contents() == ["Failed boundary","1","0","0","0","1","1"]
    page.locator("details").filter(has=by_id("flowLog")).locator("summary").click()
    assert "Connected pixels demand 3 exceeds capacity 2" in by_id("flowLog").inner_text()
    assert by_id("flowTick").is_enabled()
    by_id("flowPlay").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('tick 2')")
    assert by_id("flowTick").is_disabled() and by_id("flowPlay").is_disabled()
    by_id("flowMode").select_option("connected")
    by_id("flowWave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('0 boundary')")
    assert page.evaluate("flowSent.at(-1).settings.flowMode") == "connected"
    by_id("flowNegotiate").click()
    assert by_id("flowLaps").is_visible() and not by_id("flowOpposedPair").is_checked()
    page.wait_for_function("document.getElementById('flowReport').textContent.includes('No supported closed path')")
    assert "8 iterations" in by_id("flowNegotiation").inner_text()
    assert "20 → 12" in by_id("flowNegotiation").inner_text()
    assert "50% → 25%" in by_id("flowNegotiation").inner_text()
    assert "Open at source boundary" in by_id("flowNegotiation").inner_text()
    by_id("flowTrack").select_option("1")
    by_id("flowMode").select_option("boundary")
    by_id("flowMotion").select_option("calm")
    assert by_id("flowPeriod").is_hidden() and by_id("flowCyclesLabel").inner_text() == "Laps"
    by_id("flowWave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('1 circular route')")
    assert "Lap count" in by_id("flowReport").inner_text() and page.evaluate("flowSent.at(-1).settings.motionMode") == "calm"
    by_id("flowMotion").select_option("oscillate")
    assert by_id("flowCyclesLabel").inner_text() == "Cycles"
    by_id("flowPeriod").fill("16")
    by_id("flowWave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('tick 0')")
    assert page.evaluate("flowSent.at(-1).settings.periodTicks") == 16
    by_id("flowTick").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('tick 1')")
    assert "Return" in by_id("flowReport").inner_text() and "-0.875" in by_id("flowReport").inner_text()
    by_id("flowPlay").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('tick 2')")
    assert "1 circular route" in by_id("flowStatus").inner_text()
    assert "Completed cycles" in by_id("flowReport").inner_text() and by_id("flowTick").is_disabled()
    assert page.evaluate("flowSent.at(-1).settings.flowPattern") == "circular"
    assert page.evaluate("flowSent.at(-1).settings.flowMode") == "boundary"
    by_id("flowOpposedPair").check()
    by_id("flowNegotiate").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('2 circular routes on 1 circuit')")
    assert page.evaluate("flowSent.at(-1).settings.opposedPair")
    assert "Reverse" in by_id("flowRoutes").inner_text() and "Forward" in by_id("flowRoutes").inner_text()
    by_id("flowTick").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('2 cancelled head-on')")
    assert by_id("flowRoutes").locator("tbody tr").count()==2
    assert "100%" in by_id("flowRoutes").inner_text()
    by_id("flowOpposedPair").uncheck()
    # Two equal head-on carriers stop. Imbalanced partners leave a signed residual; a turning carrier rests independently.
    page.evaluate("window.overlapSample=true")
    by_id("flowMode").select_option("mixed")
    by_id("flowWave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('3 cancelled head-on')")
    assert "1 partly cancelled" in by_id("flowStatus").inner_text() and "0 held by own capacity" in by_id("flowStatus").inner_text()
    def report_row(index):
        return by_id("flowRoutes").evaluate("(t,i)=>Object.fromEntries(Array.from(t.tHead.rows[0].cells,(c,j)=>[c.textContent,t.tBodies[0].rows[i].cells[j].textContent]))", index)
    full, residual, rest = report_row(0), report_row(2), report_row(4)
    assert (full["Status"],full["Opposing flows"],full["Cancelled"],full["Signed transfer (px/tick)"]) == ("Head-on cancellation","1","100%","0")
    assert (residual["Status"],residual["Cancelled"],residual["Requested signed speed"],residual["Signed transfer (px/tick)"]) == (
        "Partial head-on cancellation","25%","1","0.75")
    assert rest["Status"]=="Turnaround at rest" and rest["Opposing flows"]=="0"
    assert "transfer 0.75 px" in by_id("flowLog").inner_text()
    page.evaluate("window.overlapSample=false")
    by_id("flowProposals").click()
    page.wait_for_function("document.getElementById('flowReport').textContent.includes('Source colour frequencies')")
    by_id("flowDensity").select_option("0")
    by_id("flowCurves").click()
    by_id("flowQuad").select_option("0")
    by_id("flowFit").click()
    box = by_id("flowCanvas").bounding_box()
    by_id("flowCanvas").click(position={"x":box["width"]/2-1, "y":box["height"]/2-1})
    assert "zero impedance" in by_id("flowReport").inner_text()
    by_id("flowJunctionEntry").select_option("4")
    assert "Edge 5" in by_id("flowReport").inner_text()
    by_id("flowSave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('revision 1')")
    by_id("flowExport").click()
    saved = page.evaluate("flowSaved.data")
    assert saved["polygons"][0]["owner"] == 6 and saved["outside"] == "unknown"
    by_id("flowTuft").click()
    by_id("flowGuided").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('rival edge')")
    assert by_id("flowSave").is_disabled()
    assert page.evaluate("flowSent.filter(q=>q.action==='guided').at(-1).nodes[0]") == [415.865,211.084]
    page.evaluate("window.forceGuidedPass=true")
    by_id("flowGuided").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('Four sides passed')")
    by_id("flowSave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('revision 1')")
    by_id("flowExport").click()
    guided = page.evaluate("flowSaved.data.polygons.find(r=>r.geometrySource==='guided-measured')")
    assert guided["points"][0] == [416.365,211.584]
    by_id("flowFit").click()
    by_id("flowCanvas").scroll_into_view_if_needed()
    box = by_id("flowCanvas").bounding_box()
    scale=min(box["width"]/988,box["height"]/1133)
    cx=box["x"]+(box["width"]-988*scale)/2+416.365*scale
    cy=box["y"]+(box["height"]-1133*scale)/2+211.584*scale
    page.mouse.move(cx,cy); page.mouse.down(); page.mouse.move(cx+9,cy+8,steps=4); page.mouse.up()
    by_id("flowSave").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('revision 2')")
    by_id("flowExport").click()
    reviewed=page.evaluate("(id)=>flowSaved.data.polygons.find(r=>r.id===id)",guided["id"])
    assert reviewed["geometrySource"]=="manual" and reviewed["label"]=="Manual correction"
    # Nonconsecutive contact with a previous edge; catches a self-touch with nonzero total area.
    page.evaluate("window.badPolygon=[[20,20],[80,20],[80,80],[50,20],[20,80]]")
    by_id("flowCurves").click()
    by_id("flowQuad").select_option("0");by_id("flowSave").click()
    assert "simple patch" in by_id("flowStatus").inner_text()
    by_id("flowClose").click()
    page.reload()
    by_id("flowHome").click()
    by_id("flowRecords").select_option(index=1)
    by_id("flowRecall").click()
    assert "revision 1" in by_id("flowStatus").inner_text()
    by_id("flowClose").click()
    # Run through an actual saved project's Patches entry and apply its accepted pixels.
    page.evaluate("""async()=>{const u=document.createElement('canvas').toDataURL();
      const v={id:'testPhoto',name:'Front original',originalHash:'a'.repeat(64),url:u,role:'fit',
      orbit:{yaw:0,pitch:10,distance:2,target:.5},outline:[],occlusion:[],landmarks:[]};
      await FitLabStore.put({id:'flow-test',schema:1,name:'Flow test',updated:1,inputRevision:0,fov:40,
      params:FitLabChair.parameters(),views:[v],accepted:null,patch:{id:'patch',face:'back-front',views:{},referenceId:null,
      fit:null,texture:null,locked:false,transform:{u:0,v:0,width:1,height:1,angle:0,repeat:false}}});}""")
    page.reload()
    page.get_by_role("button", name="Open", exact=True).click()
    page.locator("[data-page=patch]").click()
    by_id("flowPatch").click()
    by_id("flowCurves").click()
    by_id("flowQuad").select_option("0")
    by_id("flowSave").click()
    by_id("flowApply").click()
    page.wait_for_function("document.getElementById('flowStatus').textContent.includes('outline updated')")
    project = page.evaluate("async()=>(await FitLabStore.list()).find(p=>p.id==='flow-test')")
    mask = project["patch"]["views"]["testPhoto"]
    assert len(mask["anchors"]) == 4 and len(mask["outline"]) == 4 and mask["included"]
    assert mask["outline"][0] == {"x":100/988,"y":100/1133}
    assert project["views"][0]["flowEvidence"]["records"][0]["sourceSha256"] == "a"*64
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("FITLAB_CHROMIUM") or None,
                                             headless=True, args=["--no-sandbox"])
        try:
            run(browser)
        finally:
            browser.close()
    print("Connected-pixel UI passed source selection, readout, walk, wave, palette, guarded curves, "
          "independent type capacity, circulation negotiation, ebb-and-flow playback, opposed-pair launch and residual transfer, patch acceptance, export, persistence and project mask integration.")
