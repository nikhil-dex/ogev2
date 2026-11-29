import {auth} from '../../../../auth.js';
import {getDatabase} from '../../../../lib/mongodb.js';
import {ownerMutationFilter} from '../../../../lib/active-owner-mutation.js';
import {validAuthorizationRequest,newAuthorizationCode,codeHash} from '../../../../lib/extension-authorization.js';
import {checkRateLimit,rateLimitResponse} from '../../../../lib/rate-limit.js';
export const runtime='nodejs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request){
 try{
  const session=await auth();
  if(!session?.user?.id)return json({error:'Sign in first.'},401);
  const input=await request.json();
  if(!validAuthorizationRequest(input))return json({error:'Invalid authorization request.'},400);
  const db=await getDatabase();
  const limit=await checkRateLimit(db,{scope:'extension-authorize',identifier:session.user.id,limit:10,windowMs:3600000});
  if(!limit.allowed)return rateLimitResponse(limit);
  const code=newAuthorizationCode();
  const result=await db.collection('users').updateOne(ownerMutationFilter(session.user.id,{sessionVersion:session.user.sessionVersion}),{$set:{extensionAuthorization:{codeHash:codeHash(code),challenge:input.challenge,redirect:input.redirect,expiresAt:new Date(Date.now()+120000)}}});
  if(result.matchedCount!==1)return json({error:'Session changed.'},401);
  return json({code});
 }catch{return json({error:'Could not authorize extension.'},500);}
}
