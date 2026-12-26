import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import dispatch from '../api/purchase-dispatch.js';
import stateApi from '../api/state.js';
import ordersApi from '../api/coupang-orders.js';
import {createSessionValue,verifySession} from '../api/_auth.js';
import {fetchCoupangOrders,getCoupangHealth} from '../src/coupang-client.js';
const originalFetch=globalThis.fetch;
const oldEnv={...process.env};
after(()=>{globalThis.fetch=originalFetch;process.env=oldEnv;});
Object.assign(process.env,{SELLERFLOW_LEGACY_DISPATCH:'true',SELLERFLOW_RUNTIME_ENABLED:'false',SELLERFLOW_ADMIN_PASSWORD:'fixture-only-password',SELLERFLOW_SESSION_SECRET:'fixture-only-secret',SELLERFLOW_PURCHASE_WEBHOOK_URL:'https://example.invalid/receiver',SUPABASE_URL:'https://example.invalid',SUPABASE_SECRET_KEY:'fixture-only-key',COUPANG_VENDOR_ID:'fixture',COUPANG_ACCESS_KEY:'fixture',COUPANG_SECRET_KEY:'fixture'});
const backup={version:7,orders:[{id:'C1'}],products:[{id:1}],suppliers:[{id:1}]};
function req(body,method='POST'){return{method,body,headers:{host:'example.invalid',origin:'https://example.invalid',cookie:`sellerflow_admin=${createSessionValue()}`}};}
function res(){return{statusCode:0,body:null,status(s){this.statusCode=s;return this;},json(b){this.body=b;return this;}};}
const payload={batchId:'PO1',supplierName:'A농장',recipientId:'A',fileName:'A.xlsx',fileBase64:Buffer.from('PK fixture bytes').toString('base64'),orderCount:1};
const upstream=(body,status=200)=>({ok:status>=200&&status<300,status,text:async()=>typeof body==='string'?body:JSON.stringify(body),json:async()=>{if(typeof body==='string')throw new Error('bad json');return body;}});
test('malformed unrelated cookie does not crash session check',()=>{assert.doesNotThrow(()=>verifySession({headers:{cookie:'broken=%ZZ'}}));assert.equal(verifySession({headers:{cookie:'sellerflow_admin=%ZZ'}}),false);});
for(const [label,patch] of [['missing target',{recipientId:''}],['wrong type',{batchId:{}}],['bad count',{orderCount:NaN}],['fractional count',{orderCount:1.5}],['bad base64',{fileBase64:'abc==x'}],['non-XLSX',{fileName:'a.html'}],['path name',{fileName:'../a.xlsx'}],['non-ZIP data',{fileBase64:Buffer.from('hello').toString('base64')}]] )test(`dispatch validation ${label}`,async()=>{globalThis.fetch=async()=>{throw new Error('validation must happen before external call');};const r=res();await dispatch(req({...payload,...patch}),r);assert.equal(r.statusCode,400);assert.equal(r.body.ok,false);});
for(const [label,body] of [['explicit false',{ok:false}],['missing acknowledgment',{}],['HTML','<html>sign in</html>']])test(`upstream HTTP200 is not success: ${label}`,async()=>{globalThis.fetch=async()=>upstream(body);const r=res();await dispatch(req(payload),r);assert.equal(r.statusCode,502);assert.equal(r.body.ok,false);});
test('explicit ack succeeds and carries stable deduplication key',async()=>{const keys=[];globalThis.fetch=async(_,opts)=>{keys.push(opts.headers['Idempotency-Key']);const p=JSON.parse(opts.body);assert.equal(p.idempotencyKey,keys.at(-1));assert.ok(opts.signal);return upstream({ok:true});};for(let i=0;i<2;i++){const r=res();await dispatch(req(payload),r);assert.equal(r.statusCode,200);}assert.equal(keys[0],keys[1]);});
test('network failure reports unknown delivery, not success',async()=>{globalThis.fetch=async()=>{throw new Error('network');};const r=res();await dispatch(req(payload),r);assert.equal(r.body.code,'DELIVERY_UNKNOWN');assert.equal(r.body.ok,false);});
test('unconfigured webhook does not attempt transmission',async()=>{const old=process.env.SELLERFLOW_PURCHASE_WEBHOOK_URL;delete process.env.SELLERFLOW_PURCHASE_WEBHOOK_URL;try{const r=res();await dispatch(req(payload),r);assert.equal(r.body.code,'NOT_CONFIGURED');}finally{process.env.SELLERFLOW_PURCHASE_WEBHOOK_URL=old;}});
for(const body of ['bad json',{},[{data:{orders:'bad'}}]])test(`state read rejects malformed backend ${JSON.stringify(body)}`,async()=>{globalThis.fetch=async()=>upstream(body);const r=res();await stateApi(req(null,'GET'),r);assert.equal(r.statusCode,502);assert.equal(r.body.ok,false);});
test('state empty array correctly means no backup',async()=>{globalThis.fetch=async()=>upstream([]);const r=res();await stateApi(req(null,'GET'),r);assert.equal(r.statusCode,200);assert.equal(r.body.exists,false);});
test('state valid legacy numeric IDs restored',async()=>{globalThis.fetch=async()=>upstream([{data:backup,version:7}]);const r=res();await stateApi(req(null,'GET'),r);assert.equal(r.statusCode,200);assert.equal(r.body.state.orders[0].id,'C1');});
test('state write bad shape rejected before external write',async()=>{globalThis.fetch=async()=>{throw new Error('must not write');};const r=res();await stateApi(req({data:{orders:{}},version:7},'PUT'),r);assert.equal(r.statusCode,400);});
test('state write valid backup succeeds',async()=>{globalThis.fetch=async()=>upstream([]);const r=res();await stateApi(req({data:backup,version:7},'PUT'),r);assert.equal(r.statusCode,200);});
for(const data of ['HTML',{}, {ok:false}, {ok:true,orders:{}}, {ok:true,orders:[{}]}])test(`client rejects invalid order response ${JSON.stringify(data)}`,async()=>{globalThis.fetch=async()=>upstream(data);await assert.rejects(()=>fetchCoupangOrders());});
test('client accepts valid empty order list',async()=>{globalThis.fetch=async()=>upstream({ok:true,orders:[]});assert.deepEqual((await fetchCoupangOrders()).orders,[]);});
test('client health rejects HTML rather than reporting configured',async()=>{globalThis.fetch=async()=>upstream('HTML');await assert.rejects(()=>getCoupangHealth());});
for(const data of ['bad json',{}, {data:[],nextToken:'more'}])test(`order server does not treat malformed/partial result as complete ${JSON.stringify(data)}`,async()=>{globalThis.fetch=async()=>upstream(data);const r=res();await ordersApi({...req(null,'GET'),query:{}},r);assert.equal(r.statusCode,502);});
function syncHarness(){class Storage {constructor(){this.values=new Map();}getItem(k){return this.values.get(k)??null;}setItem(k,v){this.values.set(k,String(v));}removeItem(k){this.values.delete(k);}}const localStorage=new Storage();localStorage.setItem('sellerflow_v2_orders',JSON.stringify(backup.orders));localStorage.setItem('sellerflow_v2_products',JSON.stringify(backup.products));localStorage.setItem('sellerflow_v2_suppliers',JSON.stringify(backup.suppliers));let puts=0,release;const timers=[];const ctx={Storage,localStorage,console,document:{visibilityState:'visible'},window:{prompt:()=>null,confirm:()=>true,location:{reload(){}}},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:()=>{},setInterval:()=>0,fetch:async(_,opts)=>{if(opts.method==='PUT'){puts++;return new Promise(r=>release=()=>r(upstream({ok:true})));}return upstream({ok:true,exists:false});}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../server-sync.js',import.meta.url),'utf8'),ctx);return{ctx,localStorage,get puts(){return puts;},release:()=>release()};}
test('server backup prevents overlapping saves and skips unchanged snapshots',async()=>{const h=syncHarness();const one=h.ctx.window.SellerFlowServerSync.saveNow();await h.ctx.window.SellerFlowServerSync.saveNow();assert.equal(h.puts,1);h.release();await one;await h.ctx.window.SellerFlowServerSync.saveNow();assert.equal(h.puts,1);});

test("legacy dispatch defaults to disabled even with a configured webhook",async()=>{
 delete process.env.SELLERFLOW_LEGACY_DISPATCH;
 let calls=0;
 try{globalThis.fetch=async()=>calls++;const r=res();await dispatch(req(payload),r);assert.equal(r.body.code,"LEGACY_DISABLED");assert.equal(calls,0);}
 finally{process.env.SELLERFLOW_LEGACY_DISPATCH="true";}
});
