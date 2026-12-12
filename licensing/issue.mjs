// Run only on the issuer's computer. No dependency other than Node.js.
import { generateKeyPairSync, createPrivateKey, createPublicKey, randomBytes, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [op,folder,until,...extra]=process.argv.slice(2);
if(!folder||extra.length||!['init','issue'].includes(op)||op==='init'&&until){
  throw Error('Use node licensing/issue.mjs init PRIVATE_DIR or issue PRIVATE_DIR [YYYY-MM-DD]');
}
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const file=join(resolve(folder),'signing-key.pem');
if(file.startsWith(root+sep))throw Error('Choose an existing private folder outside the checkout.');
if(op==='init'){
  const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  writeFileSync(file,pair.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});
  // The public half is the only part copied into the clients.
  console.log(pair.publicKey.export({type:'spki',format:'der'}).toString('base64'));
}else{
  const key=createPrivateKey(readFileSync(file));
  const pub=createPublicKey(key).export({type:'spki',format:'der'}).toString('base64');
  const verifier=readFileSync(join(root,'pixel-field','activation.js'),'utf8');
  if(!verifier.includes("const publicKey = '"+pub+"'"))throw Error('This signing key does not match the build.');
  let expiry=0;
  if(until!==undefined){
    const day=new Date(until+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(until)||!Number.isFinite(+day)||day.toISOString().slice(0,10)!==until)
      throw Error('Use a real calendar date YYYY-MM-DD.');
    expiry=+day/1000+86400;
    if(expiry<=Date.now()/1000||expiry>253402300799)throw Error('Invalid or expired date.');
  }
  const id=randomBytes(8).toString('hex');
  const data='P3D1.'+id+'.'+expiry;
  const sig=sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
  const name='Fit-Lab-'+id+'.txt';
  writeFileSync(join(folder,name),data+'.'+sig+'\n',{mode:0o600,flag:'wx'});
  console.log('Issued '+name);
}
