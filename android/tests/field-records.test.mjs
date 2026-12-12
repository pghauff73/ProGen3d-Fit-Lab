import assert from 'node:assert/strict';
import '../workspace/field-records.js';
const F=globalThis.FitLabFields;
const view={id:'front',originalHash:'a'.repeat(64),sourceWidth:4000,sourceHeight:3000,orientation:6,untouched:14};
const project={views:[view]};
assert.deepEqual(F.pack(project).views,[]);
const grid={x:2000.5,y:3188.5,size:9,angle:15.2,settings:['signed_x_mean',true,false,true,'-10',false,'2','1','-1','1','10','20','30']};
view.pixelField={version:F.version,source:F.source(view),grid,revision:1,active:0,
  trace:[{...grid,tx:1,ty:0,rms:.12,support:8,z:1,dz:2,parent:-1}]};
const saved=F.pack(project),[copy]=F.restore(project,JSON.stringify(saved));
assert.equal(copy.untouched,14);assert.equal(copy.pixelField.revision,2);
assert.equal(copy.pixelField.source.width,3000);
for(const mutate of [r=>r.source.hash='x',r=>r.trace[0].parent=0,r=>r.grid.size=12,r=>r.grid.x=3000,r=>r.grid.y=null,r=>r.grid.settings[4]='NaN',r=>r.version='future']){
 const bad=structuredClone(saved);mutate(bad.views[0]);
 assert.throws(()=>F.restore(project,JSON.stringify(bad)));
}
assert.deepEqual(F.pack(project),saved);
console.log('Pixel Field v1 • legacy, upright EXIF, round trip, source identity and invalid inputs passed.');
