// Run with Node 24 and Python 3 + Pillow. Sources are local, hash-checked and decoded without scaling.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {studyNoise,seamNoise} from './noise.js';
import {sampleNeighborhood} from './distance.js';

const root=new URL('../screen-array/',import.meta.url);
const atlas=new URL('examples/contour-traverses/',root);
const {photos}=JSON.parse(readFileSync(new URL('inputs/data/sources.json',atlas),'utf8'));
function python(code,...args){
  const p=spawnSync('python3',['-c',code,...args],{maxBuffer:20_000_000});
  if(p.error||p.status!==0)throw p.error||Error(String(p.stderr));
  return p.stdout;
}
const sites=JSON.parse(python('import csv,json,sys;print(json.dumps(list(csv.DictReader(open(sys.argv[1])))))',
  fileURLToPath(new URL('../docs/pixel-field/noise-sites.csv',import.meta.url))));
const clear=n=>Number.isFinite(n)?Number(n.toFixed(6)):'';
const rows=[];
function measure(im,view,site,kind,x,y,angle){
  const a=studyNoise(im,x,y,'luma',5,.9,process.argv.includes('--adaptive'));
  const grid=sampleNeighborhood(im,x,y,9,'signed_x_median',angle,'pixel_area');
  const b=seamNoise(grid);
  const c=a.center,s=a.summary;
  rows.push({view,site,kind,x,y,angle,train:a.train,calibration:a.calibration,test:s.n,
    mean:s.mean,sd:s.sd,median:s.median,mad:s.mad,abs_p95:s.p95,lag_x:s.lagX,lag_y:s.lagY,
    mean_filter_rms:a.baseline,predictor_rms:s.rms,coverage_90:a.hitRate,
    predicted_over_5:a.predictedRisk,observed_over_5:a.observedRisk,brier:a.brier,
    center_observed:c?.value,center_prediction:c?.prediction,center_low:c?.low,center_high:c?.high,
    center_tail:c?.tail,grid_n:b.summary.n,grid_y_rms:b.summary.rms});
}
for(const {photo,sha256,width,height,view} of photos){
  const path=fileURLToPath(new URL('leg-matcher/inputs/'+photo,root));
  if(createHash('sha256').update(readFileSync(path)).digest('hex')!==sha256)throw Error('Check '+photo);
  const data=python('from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert("RGBA").tobytes())',path);
  if(data.length!==4*width*height)throw Error('Unexpected image dimensions');
  for(const p of sites.filter(p=>p.view===view)){
    measure({data,width,height},view,p.seed,p.selection,+p.seed_x,+p.seed_y,+p.hint_deg);
  }
}
if(rows.length!==149)throw Error('Expected the complete contour atlas');
let seed=623;
const u=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)+.5)/4294967296;
for(const site of ['uniform','impulse','gaussian','clean-step']){
  const data=new Uint8ClampedArray(81*81*4);
  for(let i=0;i<81*81;i++){
    const v=site==='gaussian'?128+5*Math.sqrt(-2*Math.log(u()))*Math.cos(2*Math.PI*u()):
      site==='impulse'&&i===3280?220:site==='clean-step'&&i>=40*81?205:128;
    data.set([v,v,v,255],4*i);
  }
  measure({width:81,height:81,data},'control',site,'simulated',40,40,0);
}
console.log(Object.keys(rows[0]).join(','));
for(const row of rows)console.log(Object.values(row).map(v=>typeof v==='string'?v:clear(v)).join(','));
