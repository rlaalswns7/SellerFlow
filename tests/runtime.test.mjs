import {confirmReply} from "../src/commerce-control.js";
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import XLSX from "xlsx-js-style";
import {PGlite} from "@electric-sql/pglite";
import {createWing,parseLosslessJson,wingJson,wingInteger,wingCourier,normalizeBox,AutomationError} from "../server/wing.js";
import {runAutomation,jobId,createSupplierSender,purchaseIssues,mergeBoxes,planJobs} from "../server/engine.js";
import {createAutomationHandler} from "../api/automation.js";
const now=()=>new Date("2026-11-14T10:00:00Z");
const boxId="642538971006401429",orderId="4000019469460",itemId="3823839899";
const makeBox=()=>({shipmentBoxId:boxId,orderId,status:"ACCEPT",orderedAt:"2026-11-14T09:00:00+09:00",receiver:{name:"데모고객",safeNumber:"01000000000",addr1:"서울특별시 테스트로 123",addr2:"101호",postCode:"01234"},orderItems:[{vendorItemId:itemId,sellerProductName:"토마토 2kg",sellerProductItemName:"2kg",vendorItemName:"토마토 2kg",shippingCount:1,salesPrice:{currencyCode:"KRW",units:21900,nanos:0},holdCountForCancel:0,cancelCount:0}]});
const baseState=()=>({version:7,orders:[],products:[{id:1,name:"토마토 2kg",option:"2kg",supplier:"A농장",active:true,cost:9000,shippingCost:3000,feeRate:10}],suppliers:[{id:1,name:"A농장",active:true,dispatchEnabled:true,dispatchRecipientId:"A",minOrderQty:1}],settings:{systemMode:"실운영",serverAutomationEnabled:true,serverDailyCostLimit:300000,senderName:"발신인",senderPhone:"01000000000",senderAddress:"서울 테스트로 1"}});
const env={SELLERFLOW_RUNTIME_ENABLED:"true",SELLERFLOW_LIVE_AUTOMATION:"true",SELLERFLOW_CRON_SECRET:"test-cron",SELLERFLOW_SUPPLIER_KEYS_JSON:'{"A농장":"fixture-supplier-key"}'};
async function setup(initial=baseState()){
 const db=new PGlite();await db.exec("create role anon;create role authenticated;create role service_role;");await db.exec(fs.readFileSync(new URL("../db/001-runtime.sql",import.meta.url),"utf8"));
 const store={async rpc(action,{owner=null,revision=null,data=null,job=null}={}){const r=(await db.query("select sf_runtime_rpc($1,$2,$3,$4::jsonb,$5::jsonb) as v",[action,owner,revision,data===null?null:JSON.stringify(data),job===null?null:JSON.stringify(job)])).rows[0].v;if(!r.ok)throw new AutomationError(r.code,r.code);return r;},async load(){return this.rpc("load");},async save(data,revision,owner=null){return this.rpc("save",{owner,revision,data});},async jobs(){return (await db.query("select * from sellerflow_jobs order by created_at,id")).rows;}};
 await store.save(initial,0);
 let box=makeBox(),sends=0,registers=0,acks=0,replies=0,refunds=0;
 const wing={async listOrders({status}){return box.status===status?[structuredClone(box)]:[];},async getBox(){return structuredClone(box);},async acknowledge(){acks++;box.status="INSTRUCT";box.receiver.addr2="최신 주소 202호";return{success:true};},async registerInvoice(o,i){registers++;box.status="DEPARTURE";box.invoiceNumber=i.invoice;box.deliveryCompanyCode="CJGLS";},async listInquiries(){return[];},async listReturns(){return[];},async reply(){replies++;},async getReturn(){return{};},async approveReturn(){refunds++;}};
 const sender=async(file,key)=>{sends++;const wb=XLSX.read(Buffer.from(file.fileBase64,"base64"),{type:"buffer"});const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);assert.equal(rows.length,1);assert.match(rows[0].주소,/최신 주소/);assert.equal(file.supplierName,"A농장");assert.match(key,/^[a-f0-9]{64}$/);return{receiptId:"provider-receipt-1"};};
 const tick=(opts={})=>runAutomation({store,wing,sendSupplier:sender,env,now,...opts});
 return{db,store,wing,sender,tick,get box(){return box;},get sends(){return sends;},get registers(){return registers;},get acks(){return acks;},get replies(){return replies;},get refunds(){return refunds;},close:()=>db.close()};
}
test("lossless JSON preserves 18-digit IDs and escaped quoted numbers",()=>{const value=parseLosslessJson('{"shipmentBoxId":642538971006401429,"s":"\\\"642538971006401429\\\"","price":21900,"negative":-9007199254740993}');assert.equal(value.shipmentBoxId,boxId);assert.equal(value.s,'"'+boxId+'"');assert.equal(value.price,21900);assert.equal(value.negative,"-9007199254740993");});
test("numeric ID serialization contains exact JSON number without rounding",()=>{const raw=wingJson({shipmentBoxId:boxId,orderId,invoiceNumber:"000123456789",shipmentBoxIds:[boxId]});assert.ok(raw.includes('"shipmentBoxId":'+boxId));assert.ok(raw.includes('"invoiceNumber":"000123456789"'));assert.ok(raw.includes('"shipmentBoxIds":['+boxId+']'));});
for(const value of [0,-1,1.5,Number(boxId),"x",'1,"injected":true',"00123"])test(`invalid provider integer ${value}`,()=>assert.throws(()=>wingInteger(value)));
for(const [carrier,num,expected]of[["CJ","123456789012","CJGLS"],["롯데택배","1234567890","HYUNDAI"],["우체국","1234567890123","EPOST"],["경동택배","12345678","KDEXP"]])test(`courier official mapping ${carrier}`,()=>assert.equal(wingCourier(carrier,num),expected));
for(const [carrier,num]of[["CJ","12345678"],["우체국","123456789012"],["없는택배","123456789012"],["DHL","RX614299816DE"]])test(`unsupported carrier format ${carrier}/${num}`,()=>assert.throws(()=>wingCourier(carrier,num)));
test("Coupang money objects normalize unit price and nested receiver",()=>{const o=normalizeBox(makeBox())[0];assert.equal(o.saleAmount,21900);assert.equal(o.customer,"데모고객");assert.equal(o.shipmentBoxId,boxId);});
test("fallback order total divided by quantity",()=>{const b=makeBox();delete b.orderItems[0].salesPrice;b.orderItems[0].shippingCount=2;b.orderItems[0].orderPrice={units:43800,nanos:0};assert.equal(normalizeBox(b)[0].saleAmount,21900);});
test("PGlite real SQL: full order→purchase→webhook→invoice pipeline is idempotent",async()=>{
 const h=await setup();try{
  await h.tick();assert.equal(h.sends,1);assert.equal(h.acks,1);
  let s=(await h.store.load()).state;assert.equal(s.orders[0].purchaseStatus,"발주완료");assert.match(s.orders[0].address,/최신 주소/);assert.equal(s.purchaseBatches[0].deliveries["A농장"].receiptId,"provider-receipt-1");
  const handler=createAutomationHandler({env,store:h.store,wing:h.wing,sender:h.sender});
  const req={method:"POST",query:{action:"inbox"},headers:{"x-sellerflow-supplier-key":"fixture-supplier-key"},body:{supplierName:"A농장",eventId:"event-1",rows:[{id:s.orders[0].id,carrier:"CJ",invoice:"123456789012"}]}};
  const r={status(n){this.code=n;return this;},json(v){this.value=v;return this;}};
  await handler(req,r);assert.equal(r.code,202);await handler(req,r);assert.equal(r.code,202);
  await h.tick({maxJobs:2});s=(await h.store.load()).state;assert.equal(s.invoices[0].status,"등록완료");assert.equal(h.registers,1);
  await h.tick();assert.equal(h.sends,1);assert.equal(h.registers,1);assert.equal((await h.store.jobs()).filter(j=>j.status==="succeeded").length,3);
 }finally{await h.close();}
});
test("real SQL: concurrent worker cannot claim same runtime",async()=>{const h=await setup();try{await h.store.rpc("lease",{owner:"first-owner-123456789"});await assert.rejects(()=>h.tick(),e=>e.code==="BUSY");assert.equal(h.sends,0);}finally{await h.close();}});
test("real SQL: stale browser snapshot cannot overwrite a newer revision",async()=>{const h=await setup();try{const before=await h.store.load();await h.tick();await assert.rejects(()=>h.store.save(before.state,before.revision),e=>e.code==="REVISION_CONFLICT");assert.equal((await h.store.load()).state.orders[0].purchaseStatus,"발주완료");}finally{await h.close();}});
test("real SQL: a lost supplier response is never automatically replayed",async()=>{const h=await setup();let calls=0;try{await h.tick({sendSupplier:async()=>{calls++;throw new AutomationError("DELIVERY_UNKNOWN","unknown",true);}});await h.tick();assert.equal(calls,1);assert.equal(h.sends,0);assert.equal((await h.store.jobs())[0].status,"needs_review");assert.equal((await h.store.load()).state.orders[0].purchaseStatus,"발주대기");}finally{await h.close();}});
test("real SQL: worker process death leaves in-flight jobs for review with fencing",async()=>{const h=await setup();try{
 const owner="abandoned-owner-123456",job={id:jobId("purchase",boxId),kind:"purchase",payload:{orderId:"x"}};
 await h.store.rpc("lease",{owner});await h.store.rpc("enqueue",{owner,job});await h.store.rpc("claim",{owner,job:{id:job.id}});
 await h.db.exec("update sellerflow_runtime set lease_until=now()-interval '1 second'");
 await h.store.rpc("lease",{owner:"next-owner-123456789"});assert.equal((await h.store.jobs())[0].status,"needs_review");
 await assert.rejects(()=>h.store.rpc("finish",{owner,job:{id:job.id,status:"succeeded"}}),e=>e.code==="LEASE_LOST");
 assert.equal(h.sends,0);
 }finally{await h.close();}});
test("dry run reads real-shaped data but makes no provider or DB state writes",async()=>{const h=await setup();try{const before=await h.store.load();const report=await h.tick({dryRun:true});assert.equal(report.planned[0].kind,"purchase");assert.equal(h.sends,0);assert.equal(h.acks,0);assert.equal((await h.store.jobs()).length,0);assert.equal((await h.store.load()).revision,before.revision);}finally{await h.close();}});
for(const [label,change]of[["paused",s=>s.settings.serverAutomationEnabled=false],["not live mode",s=>s.settings.systemMode="테스트"],["API outage",s=>s.settings.apiOutage=true]])test(`runtime stops before provider reads: ${label}`,async()=>{const s=baseState();change(s);const h=await setup(s);try{h.wing.listOrders=async()=>{throw Error("must not read");};const r=await h.tick();assert.equal(r.paused,true);assert.equal(h.sends,0);}finally{await h.close();}});
for(const [label,change]of[["zero budget",s=>s.settings.serverDailyCostLimit=0],["low budget",s=>s.settings.serverDailyCostLimit=1000],["disabled supplier",s=>s.suppliers[0].dispatchEnabled=false],["missing recipient",s=>delete s.suppliers[0].dispatchRecipientId],["stockout",s=>s.products[0].stockout=true],["loss",s=>s.products[0].cost=30000],["missing sender",s=>delete s.settings.senderName]])test(`server purchase blocked: ${label}`,async()=>{const s=baseState();change(s);const h=await setup(s);try{const r=await h.tick();assert.ok(r.blocked.length);assert.equal(h.sends,0);assert.equal(h.acks,0);}finally{await h.close();}});
test("cancel request collected before purchase blocks dispatch",async()=>{const h=await setup();try{h.wing.listReturns=async()=>[{receiptId:"99",orderId,receiptType:"RETURN",receiptStatus:"RELEASE_STOP_UNCHECKED",cancelReasonCategory2:"단순변심",cancelCountSum:1,returnItems:[{vendorItemId:itemId}],createdAt:now().toISOString()}];await h.tick();assert.equal(h.sends,0);assert.equal(h.acks,0);assert.equal((await h.store.load()).state.returnCases.length,1);}finally{await h.close();}});
test("daily budget counts all previously committed server purchases",async()=>{const h=await setup();try{await h.tick();const loaded=await h.store.load(),s=loaded.state;s.settings.serverDailyCostLimit=15000;s.orders.push({...s.orders[0],id:"second",shipmentBoxId:"123456789012345678",purchaseStatus:"발주대기",purchaseBatchId:null});const issues=purchaseIssues(s.orders[1],s,now());assert.ok(issues.includes("일일 발주 원가 한도 확인 필요"));}finally{await h.close();}});
test("changed quantity after preparation blocks supplier send",async()=>{const h=await setup();try{const ack=h.wing.acknowledge;h.wing.acknowledge=async()=>{await ack();h.box.orderItems[0].shippingCount=2;};await h.tick();assert.equal(h.sends,0);assert.equal((await h.store.jobs())[0].status,"failed");}finally{await h.close();}});
test("inbox authentication rejects other supplier before accessing storage",async()=>{const handler=createAutomationHandler({env,store:{load(){throw Error("must not access DB");}},wing:{},sender:()=>{}});const r={status(n){this.code=n;return this;},json(v){this.value=v;}};await handler({method:"POST",query:{action:"inbox"},headers:{"x-sellerflow-supplier-key":"wrong"},body:{supplierName:"A농장",eventId:"1"}},r);assert.equal(r.code,401);});
test("inbox changed payload with same event ID is rejected, no overwrite",async()=>{const h=await setup();try{await h.tick();const id=(await h.store.load()).state.orders[0].id;const handler=createAutomationHandler({env,store:h.store,wing:h.wing,sender:h.sender});const request={method:"POST",query:{action:"inbox"},headers:{"x-sellerflow-supplier-key":"fixture-supplier-key"},body:{supplierName:"A농장",eventId:"1",rows:[{id,carrier:"CJ",invoice:"123456789012"}]}};const r={status(n){this.code=n;return this;},json(v){this.value=v;}};await handler(request,r);assert.equal(r.code,202);request.body.rows[0].invoice="999999999999";await handler(request,r);assert.equal(r.code,409);}finally{await h.close();}});
test("explicit supplier acceptance is insufficient without delivered receipt",async()=>{for(const data of [{ok:true},{ok:true,delivered:false,receiptId:"x"},{ok:true,delivered:true,receiptId:"x",test:true}]){const send=createSupplierSender({env:{SELLERFLOW_PURCHASE_WEBHOOK_URL:"https://example.invalid",SELLERFLOW_PURCHASE_WEBHOOK_TOKEN:"fixture"},fetchImpl:async()=>({ok:true,json:async()=>data})});await assert.rejects(()=>send({},"fixed-id"),e=>e.ambiguous===true);}});
test("Wing HTTP200 partial failure is not invoice success",async()=>{const wing=createWing({env:{COUPANG_VENDOR_ID:"A",COUPANG_ACCESS_KEY:"K",COUPANG_SECRET_KEY:"S"},now,fetchImpl:async()=>({ok:true,status:200,text:async()=>JSON.stringify({code:"200",data:{responseCode:1,responseList:[{shipmentBoxId:boxId,succeed:false,resultCode:"INVALID_INVOICE_NUMBER"}]}})})});await assert.rejects(()=>wing.registerInvoice({...normalizeBox(makeBox())[0]},{carrier:"CJ",invoice:"123456789012"}),e=>e.code==="INVALID_INVOICE_NUMBER");});
test("Wing HMAC includes method path and encoded query, IDs stay exact",async()=>{let captured;const wing=createWing({env:{COUPANG_VENDOR_ID:"A1",COUPANG_ACCESS_KEY:"access",COUPANG_SECRET_KEY:"secret"},now,fetchImpl:async(url,opts)=>{captured={url,opts};return{ok:true,status:200,text:async()=>`{"code":"200","data":{"responseList":[{"shipmentBoxId":${boxId},"succeed":true,"resultCode":"OK"}]}}`};}});await wing.acknowledge(boxId);assert.match(captured.opts.body,new RegExp('\\['+boxId+'\\]'));const date="261114T100000Z",path="/v2/providers/openapi/apis/api/v4/vendors/A1/ordersheets/acknowledgement";const sig=crypto.createHmac("sha256","secret").update(date+"PATCH"+path).digest("hex");assert.ok(captured.opts.headers.Authorization.endsWith(sig));});
test("Wing order pagination consumes all pages without truncation",async()=>{const urls=[];const wing=createWing({env:{COUPANG_VENDOR_ID:"A",COUPANG_ACCESS_KEY:"K",COUPANG_SECRET_KEY:"S"},fetchImpl:async(url)=>{urls.push(url);return{ok:true,status:200,text:async()=>JSON.stringify({code:200,data:[{shipmentBoxId:String(urls.length)}],nextToken:urls.length===1?"token+1":""})};}});const list=await wing.listOrders({from:"2026-11-13",to:"2026-11-14"});assert.equal(list.length,2);assert.match(urls[1],/nextToken=token%2B1/);assert.match(urls[0],/createdAtFrom=2026-11-13%2B09%3A00/);});
test("Wing repeated page token fails rather than infinite loop",async()=>{const wing=createWing({env:{COUPANG_VENDOR_ID:"A",COUPANG_ACCESS_KEY:"K",COUPANG_SECRET_KEY:"S"},fetchImpl:async()=>({ok:true,status:200,text:async()=>JSON.stringify({code:200,data:[],nextToken:"same"})})});await assert.rejects(()=>wing.listOrders({from:"2026-11-13",to:"2026-11-14"}),e=>e.code==="PAGING_LOOP");});
test("CS approved answer is sent once via persistent ledger",async()=>{const s=baseState();const q={id:"CQ-12",source:"coupang",inquiryId:"12",content:"문의",providerOrders:[],providerItem:""};s.inquiries=[confirmReply(q,q,"현재 송장을 확인하고 안내드리겠습니다.")];const h=await setup(s);try{h.wing.listOrders=async()=>[];h.wing.listInquiries=async()=>[{inquiryId:12,content:"문의",commentDtoList:[]}];await h.tick();assert.equal(h.replies,1);await h.tick();assert.equal(h.replies,1);}finally{await h.close();}});
test("simple refund approval is restricted to confirmed warehouse receipt",async()=>{const s=baseState();s.settings.serverSimpleRefund=true;const h=await setup(s);try{h.wing.listOrders=async({status})=>status==="INSTRUCT"?[{...makeBox(),status:"INSTRUCT"}]:[];const r={receiptId:"99",orderId,receiptType:"RETURN",receiptStatus:"VENDOR_WAREHOUSE_CONFIRM",cancelCountSum:1,returnItems:[{vendorItemId:itemId}],cancelReasonCategory2:"단순변심",createdAt:now().toISOString()};h.wing.listReturns=async()=>[r];h.wing.getReturn=async()=>r;await h.tick();assert.equal(h.refunds,1);assert.equal(h.sends,0);await h.tick();assert.equal(h.refunds,1);}finally{await h.close();}});
for(const reason of ["품질문제","오배송","파손","사기의심"])test(`manual CS never auto-refunds: ${reason}`,async()=>{const s=baseState();s.settings.serverSimpleRefund=true;const h=await setup(s);try{const r={receiptId:"99",orderId,receiptStatus:"VENDOR_WAREHOUSE_CONFIRM",cancelCountSum:1,returnItems:[{vendorItemId:itemId}],cancelReasonCategory2:reason};h.wing.listReturns=async()=>[r];await h.tick();assert.equal(h.refunds,0);assert.equal(h.sends,0);}finally{await h.close();}});

 test("unconfirmed purchase reserves budget before any supplier write",async()=>{const h=await setup();try{await h.tick({sendSupplier:async()=>{const saved=(await h.store.load()).state;const reservations=Object.values(saved.settings.serverCostReservations);assert.equal(reservations[0].cost,12000);throw new AutomationError("DELIVERY_UNKNOWN","unknown",true);}});const state=(await h.store.load()).state;assert.equal(Object.values(state.settings.serverCostReservations).reduce((n,r)=>n+r.cost,0),12000);}finally{await h.close();}});
 test("successful purchase converts its reservation into committed cost without double count",async()=>{const h=await setup();try{await h.tick();const s=(await h.store.load()).state;assert.equal(Object.keys(s.settings.serverCostReservations).length,0);assert.equal(s.purchaseBatches[0].purchaseCost,12000);}finally{await h.close();}});
 test("definitive pre-dispatch failure releases reserved budget",async()=>{const h=await setup();try{h.wing.acknowledge=async()=>{throw new AutomationError("INVALID_STATUS","blocked");};await h.tick();const s=(await h.store.load()).state;assert.equal(Object.keys(s.settings.serverCostReservations).length,0);assert.equal(h.sends,0);}finally{await h.close();}});
 test("read-only synchronization works with live automation disabled",async()=>{const s=baseState();s.settings.serverAutomationEnabled=false;const h=await setup(s);try{await h.tick({syncOnly:true,env:{...env,SELLERFLOW_LIVE_AUTOMATION:"false"}});assert.equal((await h.store.load()).state.orders.length,1);assert.equal(h.sends,0);assert.equal(h.acks,0);}finally{await h.close();}});
 test("long outage fails explicitly instead of silently skipping old orders",async()=>{const s=baseState();s.settings.serverLastCompleteSyncAt="2026-11-01T00:00:00Z";const h=await setup(s);try{await assert.rejects(()=>h.tick(),e=>e.code==="SYNC_GAP");assert.equal(h.sends,0);}finally{await h.close();}});
 test("unprivileged DB roles cannot read jobs or execute privileged runtime function",async()=>{const h=await setup();try{await h.db.exec("set role anon");await assert.rejects(()=>h.db.query("select * from sellerflow_jobs"));await assert.rejects(()=>h.db.query("select sf_runtime_rpc('load')"));await h.db.exec("reset role");}finally{await h.close();}});

test('portal publishes an immutable supplier file without claiming actual receipt',async()=>{
 const h=await setup();const portalEnv={...env,SELLERFLOW_SUPPLIER_DELIVERY_MODE:'portal',SELLERFLOW_SUPPLIER_KEYS_JSON:'{"A농장":"a-supplier-secret-at-least-24-characters"}'};
 try{
  await h.tick({sendSupplier:createSupplierSender({env:portalEnv,fetchImpl:async()=>{throw Error('portal must not call external sender');}})});
  let loaded=await h.store.load(),batch=loaded.state.purchaseBatches[0];assert.equal(batch.deliveries['A농장'].status,'도매처확인대기');assert.equal(batch.deliveries['A농장'].sentAt,'');
  loaded.state.orders[0].address='변경된 주소';loaded.state.products[0].supplierProductName='변경된 상품';loaded.state.settings.senderName='변경된 발신자';await h.store.save(loaded.state,loaded.revision);
  const handler=createAutomationHandler({env:portalEnv,store:h.store,wing:h.wing,sender:h.sender});const r={status(n){this.code=n;return this;},json(v){this.value=v;}};
  const request={method:'POST',query:{action:'supplier-file'},headers:{'x-sellerflow-supplier-key':'a-supplier-secret-at-least-24-characters'},body:{supplierName:'A농장',batchId:batch.id}};
  await handler(request,r);assert.equal(r.code,200);const wb=XLSX.read(Buffer.from(r.value.fileBase64,'base64'),{type:'buffer'});const row=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])[0];assert.match(row.주소,/최신 주소/);assert.equal(row.상품명,'토마토 2kg');assert.equal(row.보내는사람,'발신인');
 }finally{await h.close();}
});
test('portal supplier acknowledgment is separate and idempotent',async()=>{
 const h=await setup();try{const send=async()=>({receiptId:'portal:fixture',deliveryState:'portal_available'});await h.tick({sendSupplier:send});const batch=(await h.store.load()).state.purchaseBatches[0];const handler=createAutomationHandler({env,store:h.store,wing:h.wing,sender:send});const req={method:'POST',query:{action:'supplier-ack'},headers:{'x-sellerflow-supplier-key':'fixture-supplier-key'},body:{supplierName:'A농장',batchId:batch.id}};const res={status(n){this.code=n;return this;},json(v){this.value=v;}};await handler(req,res);assert.equal(res.code,202);await handler(req,res);assert.equal(res.code,202);assert.equal((await h.store.load()).state.purchaseBatches[0].deliveries['A농장'].status,'도매처확인대기');await h.tick();assert.equal((await h.store.load()).state.purchaseBatches[0].deliveries['A농장'].status,'전달완료');assert.equal((await h.store.jobs()).filter(j=>j.kind==='receipt').length,1);}finally{await h.close();}
});
test('portal refuses a valid other-supplier key for both file download and receipt',async()=>{
 const s=baseState();s.suppliers.push({id:2,name:'C농장',active:true});const h=await setup(s);try{await h.tick();const batch=(await h.store.load()).state.purchaseBatches[0];const other={...env,SELLERFLOW_SUPPLIER_KEYS_JSON:'{"C농장":"other-secret"}'};const handler=createAutomationHandler({env:other,store:h.store,wing:h.wing,sender:h.sender});for(const action of ['supplier-file','supplier-ack']){const r={status(n){this.code=n;return this;},json(v){this.value=v;}};await handler({method:'POST',query:{action},headers:{'x-sellerflow-supplier-key':'other-secret'},body:{supplierName:'C농장',batchId:batch.id}},r);assert.equal(r.code,400);assert.equal(r.value.fileBase64,undefined);}}finally{await h.close();}
});
test('portal list only shows the authenticated supplier batches',async()=>{
 const s=baseState();s.suppliers.push({id:2,name:'C농장',active:true});const h=await setup(s);try{await h.tick();const handler=createAutomationHandler({env:{...env,SELLERFLOW_SUPPLIER_KEYS_JSON:'{"C농장":"other-secret"}'},store:h.store,wing:h.wing,sender:h.sender});const r={status(n){this.code=n;return this;},json(v){this.value=v;}};await handler({method:'POST',query:{action:'supplier-list'},headers:{'x-sellerflow-supplier-key':'other-secret'},body:{supplierName:'C농장'}},r);assert.equal(r.code,200);assert.equal(r.value.batches.length,0);}finally{await h.close();}
});

test('refund reason changed after collection is rechecked before approval',async()=>{const s=baseState();s.settings.serverSimpleRefund=true;const h=await setup(s);try{const r={receiptId:'99',orderId,receiptType:'RETURN',receiptStatus:'VENDOR_WAREHOUSE_CONFIRM',cancelCountSum:1,returnItems:[{vendorItemId:itemId}],cancelReasonCategory2:'단순변심'};h.wing.listReturns=async()=>[r];h.wing.getReturn=async()=>({...r,cancelReasonCategory2:'품질문제'});await h.tick();assert.equal(h.refunds,0);assert.equal((await h.store.jobs()).find(j=>j.kind==='refund').status,'failed');}finally{await h.close();}});

test('old rounded shipment ID with existing purchase cannot create an automatic duplicate',()=>{const state=baseState();state.orders=[{...normalizeBox(makeBox())[0],id:'legacy',shipmentBoxId:String(Number(boxId)),purchaseStatus:'발주완료',purchaseBatchId:'OLD'}];const merged=mergeBoxes(state,[makeBox()]);const fresh=merged.orders.find(o=>o.id!=='legacy');assert.equal(fresh.hold,true);assert.equal(merged.orders.find(o=>o.id==='legacy').purchaseBatchId,'OLD');});
test('duplicate item IDs within a shipment are rejected before data loss',()=>{const box=makeBox();box.orderItems.push({...box.orderItems[0]});assert.throws(()=>normalizeBox(box),e=>e.code==='DUPLICATE_ITEM');});

test('corrupted historic budget totals block new spending instead of bypassing limits',()=>{const state=baseState();const order=normalizeBox(makeBox())[0];order.supplier='A농장';order.purchaseStatus='발주대기';state.orders=[order];state.purchaseBatches=[{id:'bad',serverCreated:true,costDate:'2026-11-14',status:'발주완료',purchaseCost:'invalid'}];assert.ok(purchaseIssues(order,state,now()).includes('일일 발주 원가 한도 확인 필요'));});


test("server holds a below-floor order before changing Wing or sending to a supplier", async () => {
 const state = baseState();
 state.settings.serverOrderRiskReserve = 1000;
 state.settings.serverMinContribution = 7000;
 const h = await setup(state);
 try {
  await h.tick();
  assert.equal(h.acks, 0);
  assert.equal(h.sends, 0);
  const summary = (await h.store.load()).state.settings.serverAutomationSummary;
  assert.equal(summary.blockedCount, 1);
  assert.deepEqual(summary.blocked[0].issues, ["자동발주 최소 이익 미달"]);
 } finally { await h.close(); }
});

test("100 simulated orders plan once after duplicate collection and hold unsafe orders", () => {
 const boxes=Array.from({length:100},(_,i)=>({...makeBox(),shipmentBoxId:String(BigInt(boxId)+BigInt(i)),orderId:String(BigInt(orderId)+BigInt(i))}));
 const state=mergeBoxes(baseState(),[...boxes,...boxes]);
 assert.equal(state.orders.length,100);
 assert.equal(planJobs(state,now()).jobs.length,25);
 state.settings.serverDailyCostLimit=1200000;
 assert.equal(new Set(planJobs(state,now()).jobs.map(job=>job.id)).size,100);
 state.orders[0].cancelHold=true;
 state.products[0].stockout=true;
 const blocked=planJobs(state,now());
 assert.equal(blocked.jobs.length,0);
 assert.equal(blocked.blocked.length,100);
 assert.ok(blocked.blocked[0].issues.includes("보류·취소·CS 확인 필요"));
});

test("automation planner stops both orders when a stored tracking number is duplicated", () => {
 const second={...makeBox(),shipmentBoxId:String(BigInt(boxId)+1n),orderId:String(BigInt(orderId)+1n)};
 const state=mergeBoxes(baseState(),[makeBox(),second]);
 for(const order of state.orders) {
  order.purchaseStatus="발주완료";
  state.invoices.push({id:order.id,supplier:order.supplier,status:"등록대기",carrier:"CJ대한통운",invoice:"123456789012"});
 }
 const plan=planJobs(state,now());
 assert.equal(plan.jobs.length,0);
 assert.equal(plan.blocked.filter(row=>row.issues.includes("다른 주문과 운송장 번호 중복")).length,2);
});

test("farm quote with a changed total is retained and blocks automatic invoice upload",async()=>{
 const h=await setup();
 try{
  await h.tick();
  let state=(await h.store.load()).state;
  const batch=state.purchaseBatches[0];
  const handler=createAutomationHandler({env,store:h.store,wing:h.wing,sender:h.sender});
  const req={method:"POST",query:{action:"supplier-confirm"},headers:{"x-sellerflow-supplier-key":"fixture-supplier-key"},
   body:{supplierName:"A농장",batchId:batch.id,availability:"available",totalCost:15000,shipDate:"2026-11-15"}};
  const res={status(n){this.code=n;return this;},json(v){this.value=v;return this;}};
  await handler(req,res);assert.equal(res.code,202);
  await handler(req,res);assert.equal(res.code,202);
  await h.tick();
  const loaded=await h.store.load();state=loaded.state;
  assert.equal(state.purchaseBatches[0].deliveries["A농장"].supplyConfirmation.needsReview,true);
  assert.equal(state.purchaseBatches[0].purchaseCost,12000);
  Object.assign(state.invoices[0],{carrier:"CJ대한통운",invoice:"123456789012",status:"등록대기"});
  await h.store.save(state,loaded.revision);
  const preview=await h.tick({dryRun:true});
  assert.ok(preview.blocked.some(row=>row.issues.includes("농장 확정 회신 검토 필요")));
  assert.equal(h.registers,0);
  assert.equal((await h.store.jobs()).filter(job=>job.kind==="receipt").length,1);
 }finally{await h.close();}
});

test("product margin policy applies packaging, advertising and loss allowances during planning",()=>{
 const state=mergeBoxes(baseState(),[makeBox()]);
 state.settings.productMarginPolicy={"product-1":{packaging:1000,advertising:2000,expectedLoss:1000,minimum:4000}};
 const plan=planJobs(state,now());
 assert.equal(plan.jobs.length,0);
 assert.ok(plan.blocked[0].issues.includes("자동발주 최소 이익 미달"));
});

test("scheduler checks registered shipments when monitoring is enabled", async () => {
 const initial=mergeBoxes(baseState(),[makeBox()]);
 const order=initial.orders[0];
 order.purchaseStatus="발주완료";
 initial.invoices=[{id:order.id,status:"등록완료",carrier:"CJ대한통운",invoice:"123456789012"}];
 initial.settings.serverShipmentMonitoring=true;
 const h=await setup(initial);
 try{
  h.wing.listOrders=async()=>[];
  h.wing.getBox=async()=>({...makeBox(),status:"FINAL_DELIVERY"});
  await h.tick();
  const saved=(await h.store.load()).state.orders[0];
  assert.equal(saved.shippingStatus,"FINAL_DELIVERY");
  assert.equal(saved.shippingCheckFailed,false);
  assert.equal(h.registers,0);
 }finally{await h.close();}
});

test("high-risk text added after collection prevents a preapproved delivery reply", async () => {
 const state=baseState();
 state.settings.autoShippingLookupReply=true;
 const h=await setup(state);
 let calls=0;
 try{
  h.wing.listInquiries=async()=>[{inquiryId:"123",content:++calls===1?"배송 조회는 어디서 하나요?":"배송 조회는 어디서 하나요? 환불해주세요",commentDtoList:[]}];
  await h.tick();
  assert.equal(h.replies,0);
  assert.equal((await h.store.jobs()).find(job=>job.kind==="reply").result.code,"REPLY_CONTENT_CHANGED");
 }finally{await h.close();}
});

test("scheduled inquiry collection persists a classified draft without approving it", async () => {
 const h=await setup();
 try{
  h.wing.listInquiries=async()=>[{inquiryId:"2468",content:"받은 상품이 파손되었어요",commentDtoList:[]}];
  await h.tick({syncOnly:true});
  const inquiry=(await h.store.load()).state.inquiries[0];
  assert.equal(inquiry.category,"품질·오배송");
  assert.match(inquiry.draft,/확인한 뒤/);
  assert.equal(inquiry.approvedAnswer,undefined);
  assert.equal(h.replies,0);
 }finally{await h.close();}
});

test("worker observation survives manual sync without refreshing its timestamp",async()=>{
 const h=await setup();
 try{
  await h.tick({scheduled:true});
  const first=(await h.store.load()).state.settings;
  assert.ok(first.serverAutomationSummary.lastWorkerAt);
  assert.equal(first.pilotHistory.length,1);
  await h.tick({syncOnly:true,now:()=>new Date(Date.parse(first.serverAutomationSummary.lastWorkerAt)+60000)});
  const next=(await h.store.load()).state.settings;
  assert.equal(next.serverAutomationSummary.lastWorkerAt,first.serverAutomationSummary.lastWorkerAt);
  assert.notEqual(next.serverLastCompleteSyncAt,first.serverLastCompleteSyncAt);
 }finally{await h.close();}
});

for(const fault of ["sender","beforeCommit","afterCommit"])test("R3 purchase interruption "+fault,async()=>{
 const h=await setup();
 try{
  const rpc=h.store.rpc.bind(h.store);
  let injected=false;
  const interrupted=()=>{injected=true;throw Object.assign(new Error("fixture disconnect"),{code:"ECONNRESET"});};
  h.store.rpc=async(action,args)=>{
   if(action==="finish" && args.job.status==="succeeded" && !injected){
    if(fault==="beforeCommit")interrupted();
    if(fault==="afterCommit"){await rpc(action,args);interrupted();}
   }
   return rpc(action,args);
  };
  const tick=()=>h.tick({sendSupplier:async(...args)=>{
    const receipt=await h.sender(...args);
    if(fault==="sender")interrupted();
    return receipt;
  }});
  if(fault==="afterCommit")await assert.rejects(tick(),{code:"PERSISTENCE_UNKNOWN"});
  else await tick();
  assert.equal(injected,true);
  await h.tick();await h.tick();
  const jobs=await h.store.jobs();
  const state=(await h.store.load()).state;
  const committed=fault==="afterCommit";
  assert.equal(h.sends,1);
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].status,committed?"succeeded":"needs_review");
  assert.equal(state.purchaseBatches.length,committed?1:0);
  const reserved=Object.values(state.settings.serverCostReservations);
  assert.deepEqual(reserved.map(r=>r.cost),committed?[]:[12000]);
  assert.equal(state.orders[0].purchaseStatus,committed?"발주완료":"발주대기");
 }finally{await h.close();}
});

test("supplier freight interval is shared by plan, reservation and committed purchase",async()=>{
 const state=baseState();
 state.settings.productMarginPolicy={"product-1":{shippingEvery:2}};
 const box=makeBox();box.orderItems[0].shippingCount=3;
 const planned=mergeBoxes(state,[box]);
 planned.settings.serverDailyCostLimit=32999;
 assert.ok(planJobs(planned,now()).blocked[0].issues.includes("일일 발주 원가 한도 확인 필요"));
 state.settings.serverDailyCostLimit=33000;
 const h=await setup(state);
 try{
   h.box.orderItems[0].shippingCount=3;
   let held;
   await h.tick({sendSupplier:async(...args)=>{
     held=Object.values((await h.store.load()).state.settings.serverCostReservations)[0].cost;
     return h.sender(...args);
   }});
   assert.equal(held,33000);
   assert.equal((await h.store.load()).state.purchaseBatches[0].purchaseCost,33000);
 }finally{await h.close();}
});

test("cold shipment without evidence prevents purchase job creation",()=>{
 const state=mergeBoxes(baseState(),[makeBox()]);
 assert.equal(planJobs(state,now()).jobs.length,1);
 state.settings.catalogFacts={"product-1":{shipping:"냉장 택배"}};
 const plan=planJobs(state,now());
 assert.equal(plan.jobs.length,0);
 assert.ok(plan.blocked[0].issues.includes("오늘 확인된 농장 재고 필요"));
});

test("purchase cutoff reached during final lease renewal prevents supplier send",async()=>{
 const {executeJob}=await import("../server/engine.js");
 const box={...makeBox(),status:"INSTRUCT"};
 const state=mergeBoxes(baseState(),[box]);
 state.settings.supplyObservations={"product-1":[{supplierId:1,date:"2026-11-14",cost:9000,shipping:3000,stock:4,confirmedAt:"18:00",validUntil:"20:00",cutoff:"19:01"}]};
 const job=planJobs(state,now()).jobs.find(j=>j.kind==="purchase");
 assert.ok(job);
 let t=now(),sent=0;
 await assert.rejects(executeJob(job,state,{now:()=>t,wing:{getBox:async()=>box},beforeEffect:async()=>{t=new Date(+t+60000)},sendSupplier:async()=>{sent++}}),e=>e.code==="STALE_TERMS");
 assert.equal(sent,0);
});

test("market sync preserves foreign approvals and does not reuse their return IDs",async()=>{
 const s=baseState();
 s.inquiries=[{source:"naver",id:"n-12",inquiryId:"12",approvedAnswer:"다른 채널 승인"}];
 s.returnCases=[{source:"naver",id:"n-7",receiptId:"7",evidence:"타 채널 증빙"}];
 const h=await setup(s);
 try{
  h.wing.listOrders=async()=>[];
  h.wing.listInquiries=async()=>[{inquiryId:12,content:"가상 문의"}];
  h.wing.listReturns=async()=>[{receiptId:7,orderId,receiptType:"RETURN",cancelCountSum:1}];
  await h.tick();
  const after=(await h.store.load()).state;
  assert.deepEqual(after.inquiries[0],s.inquiries[0]);
  assert.deepEqual(after.returnCases[0],s.returnCases[0]);
  assert.equal(after.inquiries[1].id,"CQ-12");assert.equal(after.returnCases[1].id,"CR-7");
  assert.equal(after.returnCases[1].evidence,undefined);assert.equal(h.replies,0);
 }finally{await h.close();}
});
test("order sync rejects internal ID collision instead of overwriting another market",()=>{
 const s=baseState();s.orders=[{...normalizeBox(makeBox())[0],source:"temu"}];
 assert.throws(()=>mergeBoxes(s,[makeBox()]),{code:"CHANNEL_CONFLICT"});
});

for (const [label,change] of [
 ["cancel",b=>b.orderItems[0].holdCountForCancel=1],
 ["quantity",b=>b.orderItems[0].shippingCount=2],
 ["amount",b=>b.orderItems[0].salesPrice.units++],
 ["destination",b=>b.receiver.addr2="다른 주소"],
 ["invoice",b=>b.invoiceNumber="123456789012"],
 ["order",b=>b.orderId="444"],
 ["composition",b=>b.orderItems.push({...b.orderItems[0],vendorItemId:"555"})]
]) test("conflicting shipment rejected in either order: "+label,()=>{
 const a=makeBox(),b=makeBox();
 change(b);
 for(const boxes of [[a,b],[b,a]]) assert.throws(()=>mergeBoxes(baseState(),boxes),{code:"SHIPMENT_CONFLICT"});
});
test("shipment replay ignores option ordering and normalized quantity type",()=>{
 const a=makeBox();
 a.orderItems.push({...a.orderItems[0],vendorItemId:"555"});
 const b=structuredClone(a);
 b.orderItems.reverse();
 b.orderItems[0].shippingCount="1";
 assert.equal(mergeBoxes(baseState(),[a,b]).orders.length,2);
});
test("status race aborts before checkpoint and clean retry dispatches once",async()=>{
 const h=await setup();
 try {
  const before=await h.store.load(),read=h.wing.listOrders;
  h.wing.listOrders=async({status})=>[{...makeBox(),status}];
  await assert.rejects(h.tick(),{code:"SHIPMENT_CONFLICT"});
  assert.deepEqual(await h.store.load(),before);
  assert.deepEqual(await h.store.jobs(),[]);
  assert.equal(h.acks,0);
  assert.equal(h.sends,0);
  h.wing.listOrders=read;
  await h.tick();
  await h.tick();
  assert.equal(h.acks,1);
  assert.equal(h.sends,1);
 } finally {await h.close();}
});

test("changed inquiry invalidates human approval even for an automatic shipping question",async()=>{
 const s=baseState();
 s.settings.autoShippingLookupReply=true;
 const q={id:"CQ-12",source:"coupang",inquiryId:"12",content:"신선도 문의",providerOrders:[],providerItem:""};
 s.inquiries=[confirmReply(q,q,"기존 답변")];
 const h=await setup(s);
 try{
  h.wing.listOrders=async()=>[];
  h.wing.listInquiries=async()=>[{inquiryId:12,content:"배송 조회는 어디서 하나요?",commentDtoList:[]}];
  await h.tick();await h.tick();
  const saved=(await h.store.load()).state.inquiries[0];
  assert.equal(saved.status,"답변 재승인 필요");
  assert.equal(saved.approvedAnswer,undefined);
  assert.equal(h.replies,0);
  assert.deepEqual(await h.store.jobs(),[]);
  assert.equal(confirmReply(saved,q,"오래된 화면"),saved);
  assert.equal(confirmReply(saved,saved,"새 답변").replyReview,false);
 }finally{await h.close();}
});

test("R37 수동 주문 동기화와 재고 조회 분리 및 장애 복구",async()=>{
  const initial=baseState();
  initial.products[0].stock=18;
  const h=await setup(initial);
  try{
    let calls=0;
    h.wing.readInventory=async id=>{
      calls++;
      if(id!==itemId||calls===2)throw Error('fixture unavailable');
      return {amountInStock:0,onSale:true};
    };
    await h.tick({syncOnly:true});
    assert.equal(calls,0);
    for(const status of ['잔여 없음','조회 실패','잔여 없음']){
      await h.tick({syncOnly:true,env:{...env,SELLERFLOW_INVENTORY_READ:'true',SELLERFLOW_LIVE_AUTOMATION:'false'}});
      const state=(await h.store.load()).state;
      assert.equal(state.orders.length,1);
      assert.equal(state.products[0].stock,18);
      const rows=state.settings.coupangInventory.rows;
      assert.equal(rows.length,1);
      assert.equal(rows[0].status,status);
      if(status==='조회 실패')assert.equal(rows[0].amountInStock,undefined);
    }
    assert.equal(h.sends+h.registers+h.acks,0);
  }finally{await h.close()}
});
