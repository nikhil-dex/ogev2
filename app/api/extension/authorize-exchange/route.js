import {getDatabase} from '../../../../lib/mongodb.js';
import {createExtensionToken,hashExtensionToken} from '../../../../lib/extension-token.js';
import {validProof,validAuthorizationRequest,codeHash,verifierChallenge} from '../../../../lib/extension-authorization.js';
import {checkRateLimit,rateLimitResponse} from '../../../../lib/rate-limit.js';
export const runtime='nodejs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request){
 try{
  const {code,verifier,redirect}=await request.json();
  if(!validProof(code)||!validProof(verifier)||!validAuthorizationRequest({state:code,challenge:verifier,redirect}))return json({error:'Invalid exchange.'},400);
  const db=await getDatabase();
  const hash=codeHash(code);
  const limit=await checkRateLimit(db,{scope:'extension-authorize-exchange',identifier:hash,limit:10,windowMs:120000});
  if(!limit.allowed)return rateLimitResponse(limit);
  const token=createExtensionToken(),now=new Date();
  const account=await db.collection('users').findOneAndUpdate({
   'extensionAuthorization.codeHash':hash,'extensionAuthorization.challenge':verifierChallenge(verifier),
   'extensionAuthorization.redirect':redirect,'extensionAuthorization.expiresAt':{$gt:now}
  },{$unset:{extensionAuthorization:''},$set:{extensionTokenHash:hashExtensionToken(token),extensionTokenCreatedAt:now,extensionTokenExpiresAt:new Date(now.getTime()+90*86400000)}},{returnDocument:'after',projection:{name:1,username:1,notesStorage:1}});
  if(!account)return json({error:'Authorization expired or already used. Sign in again.'},401);
  return json({token,account:{name:account.username||account.name||'Oge account',storage:account.notesStorage==='github'?'GitHub':account.notesStorage==='mongodb'?'MongoDB':'Storage not selected'}});
 }catch{return json({error:'Could not connect extension.'},500);}
}
