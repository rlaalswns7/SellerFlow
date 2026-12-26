import test from 'node:test';
import assert from 'node:assert/strict';
import {checkDb} from '../scripts/db-readiness.mjs';
import {blockHosted} from '../server/release-lock.js';
const env={VERCEL:'1',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_dummy'};
test('production HEAD only, zero rows, no redirects',async()=>{
 const calls=[];
 assert.deepEqual(await checkDb(env,async(url,o)=>{calls.push([url,o.method,o.redirect]);return {status:200}}),['OK','OK']);
 assert.deepEqual(calls,['sellerflow_runtime','sellerflow_jobs'].map(t=>[env.SUPABASE_URL+'/rest/v1/'+t+'?select=id&limit=0','HEAD','error']));
});
test('DB failure sanitized and wrong origin denied',async()=>{
 assert.deepEqual(await checkDb(env,async()=>{throw Error('sensitive')}),['UNREACHABLE','UNREACHABLE']);
 assert.deepEqual(await checkDb({...env,SUPABASE_URL:'https://fixture.supabase.co.invalid'}),['CONFIG_MISSING']);
});
test('hosted routes block writes and external actions even with live flag',async()=>{
 process.env.VERCEL='1'; process.env.SELLERFLOW_LIVE_AUTOMATION='true';
 for(const route of ['automation','coupang-orders','purchase-dispatch','test-dispatch-receiver','state']){
 const handler=(await import('../api/'+route+'.js')).default;
 for(const method of ['POST','PUT','DELETE']){
 let code;
 await handler({method,query:{action:'run'}},{status(n){assert.equal(n,403);return this},json(o){code=o.code}});
 assert.equal(code,'VERIFICATION_ONLY');
 }}
 assert.equal(blockHosted({method:'GET',query:{action:'health'}},{},'automation',env),false);
});
