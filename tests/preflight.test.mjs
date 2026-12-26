import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {preflight} from '../scripts/preflight.mjs';
const fixture={SELLERFLOW_RUNTIME_ENABLED:'true',SELLERFLOW_ADMIN_PASSWORD:'dummy-admin',SELLERFLOW_SESSION_SECRET:'dummy-session',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_dummy',COUPANG_VENDOR_ID:'fake-vendor',COUPANG_ACCESS_KEY:'dummy-access',COUPANG_SECRET_KEY:'dummy-secret'};
test('형식만 통과하며 실연동을 주장하지 않음',()=>{
 const r=preflight(fixture);assert.deepEqual(r.issues,[]);assert.equal(r.liveVerified,false);
});
for(const k of Object.keys(fixture))test('설정 누락 '+k,()=>assert.ok(preflight({...fixture,[k]:''}).issues.length));
for(const k of ['LIVE_AUTOMATION','LEGACY_DISPATCH','NAVER_REGISTER','MARKET_READ','INVENTORY_READ','SCHEDULE_ENABLED'])
 test('스위치 확인 '+k,()=>assert.ok(preflight({...fixture,['SELLERFLOW_'+k]:'true'}).issues.length));
for(const url of ['http://fixture.supabase.co','https://fixture.supabase.co.invalid','https://fixture.supabase.co/?token=secret'])
 test('기본 주소 외 보류 '+url,()=>assert.ok(preflight({...fixture,SUPABASE_URL:url}).issues.length));
test('공개용 DB 키와 중복 비밀값 경고',()=>{
 assert.equal(preflight({...fixture,SUPABASE_SECRET_KEY:'sb_publishable_dummy',SELLERFLOW_SESSION_SECRET:fixture.SELLERFLOW_ADMIN_PASSWORD}).issues.length,2);
});
test('CLI 출력에 키·사용자 정의 이름 노출 없음',()=>{
 const env={...fixture,VITE_UNRELATED:fixture.COUPANG_SECRET_KEY,SELLERFLOW_AI_KEY:'fake-model'};
 const r=spawnSync(process.execPath,['scripts/preflight.mjs'],{env,encoding:'utf8'});
 assert.equal(r.status,1);assert.equal(r.stderr,'');assert.equal(JSON.parse(r.stdout).issues.length,2);
 for(const value of [...Object.values(env),'VITE_UNRELATED'])assert.equal(r.stdout.includes(value),false);
});
