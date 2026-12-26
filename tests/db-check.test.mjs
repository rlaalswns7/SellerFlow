import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import login from '../api/auth-login.js';
import {createAutomationHandler} from '../api/automation.js';
import {createStore} from '../server/store.js';

const env={SELLERFLOW_RUNTIME_ENABLED:'true', SUPABASE_URL:'https://db.invalid',SUPABASE_SECRET_KEY:'sb_secret_fixture'};
const data={version:7,orders:[{id:'demo-001'}],suppliers:[],products:[],settings:{systemMode:'테스트',serverAutomationEnabled:false}};
const makeStore=fetchImpl=>createStore({env,fetchImpl});
test('관리자 로그인 → 가상 주문 저장 → DB 재시작 → 복원 및 충돌 차단',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'sf36-'));
  let db;
  t.after(async()=>{await db?.close();await rm(dir,{recursive:true,force:true})});
  db=new PGlite(dir);
  await db.exec('create role anon;create role authenticated;create role service_role;');
  await db.exec(await readFile(new URL('../db/001-runtime.sql',import.meta.url),'utf8'));
  const store=makeStore(async(url,options)=>{
    assert.equal(url,env.SUPABASE_URL+'/rest/v1/rpc/sf_runtime_rpc');
    assert.equal(options.headers.apikey,env.SUPABASE_SECRET_KEY);
    const b=JSON.parse(options.body);
    const row=await db.query('select sf_runtime_rpc($1,$2,$3,$4::jsonb,$5::jsonb) as v',
      [b.p_action,b.p_owner,b.p_revision,b.p_data===null?null:JSON.stringify(b.p_data),null]);
    return Response.json(row.rows[0].v);
  });
  // This test runs in its own Node test process.
  process.env.SELLERFLOW_ADMIN_PASSWORD='test-only';
  process.env.SELLERFLOW_SESSION_SECRET='session-fixture';
  const handler=createAutomationHandler({env,store,wing:{},sender:{}});
  const call=async(fn,method,body,cookie='',origin='https://local.invalid')=>{
    const res={headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(v){this.body=v}};
    await fn({method,body,query:{action:'state'},headers:{cookie,host:'local.invalid',origin}},res);
    return res;
  };
  assert.equal((await call(handler,'GET')).code,401);
  assert.equal((await call(login,'POST',{password:'wrong'})).code,401);
  const user=await call(login,'POST',{password:'test-only'});
  assert.equal(user.code,200);
  const cookie=user.headers['Set-Cookie'].split(';')[0];
  const payload={data,revision:0};
  assert.equal((await call(handler,'PUT',payload,cookie,'https://other.invalid')).code,403);
  assert.equal((await call(handler,'GET',null,cookie)).body.exists,false);
  assert.equal((await call(handler,'PUT',payload,cookie)).body.revision,1);
  await db.close();db=undefined;db=new PGlite(dir);
  assert.equal((await call(handler,'PUT',{data:{...data,orders:[]},revision:0},cookie)).code,409);
  const restored=await call(handler,'GET',null,cookie);
  assert.equal(restored.body.revision,1);
  assert.deepEqual(restored.body.state,data);
});
test('DB 설정이 없으면 요청하지 않음',async()=>{
  let calls=0;
  await assert.rejects(createStore({env:{},fetchImpl:()=>calls++}).load(),{code:'DB_NOT_CONFIGURED'});
  assert.equal(calls,0);
});
test('불완전한 응답은 빈 DB로 간주하지 않음',async()=>{
  for(const body of [{},{exists:false,state:data,revision:1},{exists:true,state:data,revision:-1},{exists:true,state:null,revision:1}]){
    await assert.rejects(makeStore(async()=>Response.json({ok:true,...body})).load(),{code:'DB_BAD_RESPONSE'});
  }
});
test('저장 응답 버전 누락·정체·건너뜀 차단',async()=>{
  for(const revision of [undefined,1,3])await assert.rejects(makeStore(async()=>Response.json({ok:true,revision})).save(data,1),{code:'DB_BAD_RESPONSE'});
});
test('저장 응답 유실 후 재조회로 반영 확인, 재전송 없음',async()=>{
  let latest=null,writes=0;
  const store=makeStore(async(_,options)=>{
    const payload=JSON.parse(options.body);
    if(payload.p_action==='save'){
      writes++;
      latest=payload.p_data;
      return Response.json({ok:true});
    }
    return Response.json({ok:true,exists:true,state:latest,revision:1});
  });
  await assert.rejects(store.save(data,0),{code:'DB_BAD_RESPONSE'});
  const snapshot=await store.load();
  assert.deepEqual(snapshot.state,data);
  assert.equal(writes,1);
});
