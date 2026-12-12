// The final two patches in each region are held out. No overlapping stencils.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {studyNoise} from './noise.js';
import {fitMaterial,observeMaterial,materialPatch} from './material.js';

const sites={
  upholstery:[[135,88],[328,122],[523,160],[693,275],[328,294],[524,460],[824,376],[121,512],[357,726],[530,714],[312,459],[497,310]],
  timber:[[182,980],[160,1049],[227,801],[193,939],[751,826],[783,909],[822,1013],[814,975],[210,874],[837,1050]],
  piping:[[255,679],[316,679],[384,677],[438,677],[508,677],[571,678],[669,679],[768,679],[614,680],[732,683]]
};
const photo=fileURLToPath(new URL('winthrop.webp',import.meta.url));
const data=execFileSync('python3',['-c','from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert("RGBA").tobytes())',photo],{maxBuffer:6000000});
const im={width:988,height:1133,data,id:'Winthrop chair'};
const profiles={},rows=['material,split,x,y,channel,signal,variance,observed_sigma,expected_sigma,outside_range,a,b'];
for(const [kind,points] of Object.entries(sites)){
  const all=points.map(([x,y])=>observeMaterial(materialPatch(studyNoise(im,x,y),im,{x,y})));
  const training=all.slice(0,-2),model=fitMaterial(training,process.argv.includes("--robust"));
  profiles[kind]=model;
  for(const r of all)r.stats.forEach((p,i)=>{
    const {a,b,min,max}=model.channels[i],s=p.signal;
    rows.push([kind,training.includes(r)?'fit':'check',r.x,r.y,'RGB'[i],s,p.variance,
      Math.sqrt(p.variance),Math.sqrt(a*s+b),s<min||s>max,a,b].join(','));
  });
}
if(process.argv.includes('--module'))console.log('export const chairProfiles='+JSON.stringify(profiles,null,2)+';');
else console.log(rows.join('\n'));
