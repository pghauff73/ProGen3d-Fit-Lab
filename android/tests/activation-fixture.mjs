// A new issuer for each test run. Never valid for the distributed apps.
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export function fixture(now = Math.floor(Date.now()/1000)){
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  function issue(until){
    const data='P3D1.'+randomBytes(8).toString('hex')+'.'+until;
    return data+'.'+sign('sha256',Buffer.from(data),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
  }
  return {pub:publicKey.export({type:'spki',format:'der'}).toString('base64'),
    valid:issue(0),future:issue(now+3600),expired:issue(now-5)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(fixture()));
}
