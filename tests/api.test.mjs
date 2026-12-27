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
Object.assign(process.env,{SELLERFLOW_LEGACY_DISPATCH:'true',SELLERFLOW_RUNTIME_ENABLED:'false',SELLERFLOW_ADMIN_PASSWORD:'fixture-only-password',SELLERFLOW_SESSION_SECRET:'fixture-only-secret',SELLERFLOW_PURCHASE_WEBHOOK_URL:'https://example.invalid/receiver',SUPABASE_URL:'https://example.invalid',SUPABASE_SECRET_KEY:'fixture-only-key',COUPANG_VENDOR_ID:'fixture',COUPANG_ACCESS_KEY:'fixture-access',COUPANG_SECRET_KEY:'fixture-secret'});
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
for(const data of ['bad json',{}, {data:[],nextToken:'more'}])test(`order server does not treat malformed/partial result as complete ${JSON.stringify(data)}`,async()=>{globalThis.fetch=async()=>upstream(data);const r=res();process.env.SELLERFLOW_COUPANG_READ_APPROVED='true';await ordersApi({...req(null,'GET'),query:{}},r);assert.equal(r.statusCode,502);});
function syncHarness(){class Storage {constructor(){this.values=new Map();}getItem(k){return this.values.get(k)??null;}setItem(k,v){this.values.set(k,String(v));}removeItem(k){this.values.delete(k);}}const localStorage=new Storage();localStorage.setItem('sellerflow_v2_orders',JSON.stringify(backup.orders));localStorage.setItem('sellerflow_v2_products',JSON.stringify(backup.products));localStorage.setItem('sellerflow_v2_suppliers',JSON.stringify(backup.suppliers));let puts=0,release;const timers=[];const ctx={Storage,localStorage,console,document:{visibilityState:'visible'},window:{prompt:()=>null,confirm:()=>true,location:{reload(){}}},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:()=>{},setInterval:()=>0,fetch:async(_,opts)=>{if(opts.method==='PUT'){puts++;return new Promise(r=>release=()=>r(upstream({ok:true})));}return upstream({ok:true,exists:false});}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../server-sync.js',import.meta.url),'utf8'),ctx);return{ctx,localStorage,get puts(){return puts;},release:()=>release()};}
test('server backup prevents overlapping saves and skips unchanged snapshots',async()=>{const h=syncHarness();const one=h.ctx.window.SellerFlowServerSync.saveNow();await h.ctx.window.SellerFlowServerSync.saveNow();assert.equal(h.puts,1);h.release();await one;await h.ctx.window.SellerFlowServerSync.saveNow();assert.equal(h.puts,1);});

test("legacy dispatch defaults to disabled even with a configured webhook",async()=>{
 delete process.env.SELLERFLOW_LEGACY_DISPATCH;
 let calls=0;
 try{globalThis.fetch=async()=>calls++;const r=res();await dispatch(req(payload),r);assert.equal(r.body.code,"LEGACY_DISABLED");assert.equal(calls,0);}
 finally{process.env.SELLERFLOW_LEGACY_DISPATCH="true";}
});

import {readOrders} from '../api/coupang-orders.js';
import healthApi,{readiness} from '../api/coupang-health.js';
import {createWing} from '../server/wing.js';
const fixture40={COUPANG_VENDOR_ID:"A01234",COUPANG_ACCESS_KEY:"mock-id",COUPANG_SECRET_KEY:"mock-key"};
const box40={shipmentBoxId:"123456789012345679",orderId:"123456789012345678",status:"ACCEPT",receiver:{name:"PRIVATE"},orderedAt:"2026-12-26T09:12:00+09:00",orderItems:[{vendorItemId:33,sellerProductName:"가상 사과",shippingCount:2,salesPrice:{units:2000}}]};
const now40=new Date("2026-12-25T15:01:00Z");
test("R40 settings do not enable traffic or reveal credentials",async()=>{
 assert.equal(readiness(fixture40).canRead,false);
 assert.equal(readiness({...fixture40,COUPANG_SECRET_KEY:" "}).configured,false);
 assert.equal(readiness({...fixture40,VITE_COUPANG_ACCESS_KEY:"leak"}).configured,false);
 assert.equal(readiness({...fixture40,VERCEL_ENV:"preview",SELLERFLOW_COUPANG_READ_APPROVED:"true"}).canRead,false);
 const r=res();healthApi(req(null,"GET"),r);assert.equal(r.body.liveVerified,false);assert.ok(!JSON.stringify(r.body).includes("fixture"));
});
test("R40 signed v5 paging, precision, KST, no recipient",async()=>{
 const urls=[];
 const wing=createWing({env:fixture40,now:()=>now40,fetchImpl:async(url,options)=>{
  assert.equal(options.method,"GET");assert.equal(options.redirect,"error");assert.match(options.headers.Authorization,/signature=[0-9a-f]{64}$/);
  urls.push(new URL(url));
  return new Response(JSON.stringify({code:200,data:urls.length===1?[box40]:[],nextToken:urls.length===1?"token+9":""}).replace('"123456789012345678"','123456789012345678'));
 }});
 const data=await readOrders(wing,{},now40);
 assert.equal(data.from,"2026-12-24");assert.equal(data.to,"2026-12-26");
 assert.equal(urls.length,2);assert.match(urls[0].pathname,/v5\/vendors\/A01234\/ordersheets$/);
 assert.equal(urls[0].searchParams.get("createdAtFrom"),"2026-12-24+09:00");
 assert.equal(urls[1].searchParams.get("nextToken"),"token+9");
 assert.equal(data.orders[0].id,"CP-123456789012345678-123456789012345679-33");
 assert.equal(data.orders[0].saleAmount,2000);assert.doesNotMatch(JSON.stringify(data),/PRIVATE|phone|address|customer/);
});
for(const [label,patch] of Object.entries({cancel:{orderItems:[{...box40.orderItems[0],cancelCount:1}]},split:{splitShipping:true},status:{status:"DEPARTURE"},empty:{orderItems:[]},date:{orderedAt:""}}))
 test("R40 reject "+label,()=>assert.rejects(readOrders({listOrders:async()=>[{...box40,...patch}]})));
test("R40 duplicate blocks entire response",()=>assert.rejects(readOrders({listOrders:async()=>[box40,box40]})));
test("R40 zero results valid",async()=>assert.equal((await readOrders({listOrders:async()=>[]})).sourceCount,0));
for(const q of [{createdAtFrom:"2026-02-30"},{createdAtTo:"2026-12-27"},{createdAtFrom:"2026-12-20"},{status:"ALL"}])
 test("R40 reject query "+JSON.stringify(q),()=>assert.rejects(readOrders({},q,now40),/RANGE/));
test("R40 hosted locked GET never sends and prevents caching",async()=>{
 const saved=process.env.SELLERFLOW_COUPANG_READ_APPROVED;
 delete process.env.SELLERFLOW_COUPANG_READ_APPROVED;
 let calls=0;globalThis.fetch=async()=>{calls++};
 const r=res();r.setHeader=(k,v)=>assert.match(v,/no-store/);
 await ordersApi(req(null,"GET"),r);assert.equal(calls,0);assert.equal(r.statusCode,403);
 if(saved)process.env.SELLERFLOW_COUPANG_READ_APPROVED=saved;
});

const approved42={...fixture40,SELLERFLOW_SESSION_SECRET:"session42",SELLERFLOW_COUPANG_READ_APPROVED:"true",VERCEL_ENV:"production"};
test("R42 approved preview never grants sales or reveals keys",()=>{
 const r=readiness(approved42);
 assert.equal(r.canRead,true);assert.equal(r.salesReady,false);assert.equal(r.checks.length,8);
 for(const k of ["mock-id","mock-key","session42","A01234"])assert.ok(!JSON.stringify(r).includes(k));
});
for(const [label,patch] of Object.entries({session:{SELLERFLOW_SESSION_SECRET:""},duplicate:{COUPANG_SECRET_KEY:"mock-id"},exposed:{VITE_LABEL:"prefix-mock-key"},sample:{COUPANG_SECRET_KEY:"changeme"},preview:{VERCEL_ENV:"preview"}})){
 test("R42 block "+label,()=>assert.equal(readiness({...approved42,...patch}).canRead,false));
}
for(const [label,patch] of Object.entries({canceled:{canceled:"true"},hold:{holdCountForCancel:"?"},negative:{cancelCount:-1},qty:{shippingCount:true},blank:{salesPrice:""},nullPrice:{salesPrice:null,orderPrice:8000},currency:{salesPrice:{units:10,currencyCode:"USD"}},fraction:{salesPrice:{units:100,nanos:10}},overflow:{salesPrice:Number.MAX_SAFE_INTEGER}})){
 test("R42 stop entire preview "+label,()=>assert.rejects(readOrders({listOrders:async()=>[box40,{...box40,shipmentBoxId:44,orderItems:[{...box40.orderItems[0],...patch}]}]}, {},now40),/REVIEW/));
}
test("R42 pre-split shipment held",()=>assert.rejects(readOrders({listOrders:async()=>[{...box40,preSplitShipped:true}]},{},now40),/REVIEW/));
