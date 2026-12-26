import {test} from "node:test";
import assert from "node:assert/strict";
import {preflight} from "../src/preflight.js";
import {inspectSaved} from "../server/engine.js";
import {skuBasis} from "../src/quote-basis.js";
import {createAutomationHandler} from "../api/automation.js";
import {createSessionValue} from "../api/_auth.js";
const now=new Date("2026-12-20T02:00Z");
function fixture(){
 const product={name:"가상 배",id:1,active:true,option:"1kg",supplier:"가상 농장",price:15000,cost:5000,shippingCost:0,feeRate:10};
 const q={productKey:"product-1",supplierId:"1",source:"supplier",basis:skuBasis(product),supplierPack:"1kg",
 date:"2026-12-20",confirmedAt:"09:00",validUntil:"16:00",cutoff:"14:00",stock:8,cost:5000,shipping:0,shippingIncluded:true,shipDays:1,expectedLoss:500};
 const settings={privacyMasking:true,productMarginPolicy:{"product-1":{packaging:1000,expectedLoss:0,advertising:0,minimum:200}},
 cashScenario:{balance:20000,duePurchases:0,refundReserve:2000,taxReserve:0,operatingCosts:0,growthReserve:0},
 catalogFacts:{"product-1":{weight:"1kg",origin:"가상",shipping:"택배",storage:"실온",image:"https://example.invalid/image.jpg"}},
 supplyObservations:{"product-1":[q]}};
 return {product,settings,products:[product],suppliers:[{id:1,name:"가상 농장",active:true}],market:"coupang"};
}
test("one-unit preview includes cost, fees, loss and packaging without granting approval",()=>{
 const a=fixture(),before=structuredClone(a),r=preflight(a,now);
 assert.deepEqual(r.holds,[]);assert.equal(r.contribution,7000);assert.equal(r.available,8);
 assert.ok(r.automation.length);assert.equal(r.approved,undefined);assert.deepEqual(a,before);
});
for(const [name,change] of Object.entries({
 cash:s=>s.settings.cashScenario.balance=8499,refund:s=>s.settings.cashScenario.refundReserve=0,
 policy:s=>delete s.settings.productMarginPolicy,stock:s=>s.settings.supplyObservations["product-1"][0].stock=0,
 outage:s=>s.settings.apiOutage=true,demo:s=>s.orders=[{source:"demo"}],legacy:s=>s.orders=[{id:"C10001"}],
 shipment:s=>s.purchaseDispatches=[{status:"결과확인필요"}],listing:s=>s.settings.channelListings={x:{status:"submitting"}},
 privacy:s=>s.settings.privacyMasking=false
}))test("review "+name,()=>{const a=fixture();change(a);assert.ok(preflight(a,now).holds.length);});
test("KST cutoff invalidates estimate",()=>assert.equal(preflight(fixture(),new Date("2026-12-20T05:00Z")).contribution,null));
test("missing saved data cannot become empty pass",async()=>assert.rejects(inspectSaved({load:async()=>({exists:false})})));
test("inspection is read only and never invokes market, supplier or jobs",async()=>{
 process.env.SELLERFLOW_ADMIN_PASSWORD="virtual-only";
 let reads=0,other=0;
 const blocked=()=>{other++;throw Error();};
 const state={settings:{systemMode:"실운영",serverAutomationEnabled:true},orders:[{id:"sample",source:"coupang",channelStatus:"ACCEPT",purchaseStatus:"도매처 연결 필요",customer:"private-customer"}]};
 const original=structuredClone(state);
 const handler=createAutomationHandler({env:{SELLERFLOW_RUNTIME_ENABLED:"true"},store:{load:async()=>{reads++;return {state,revision:3,exists:true};},rpc:blocked,save:blocked},wing:{listOrders:blocked},sender:blocked,marketFetch:blocked});
 const res={status(n){this.code=n;return this;},json(d){this.data=d;}};
 const req={method:"GET",query:{action:"inspect-saved"},headers:{cookie:"sellerflow_admin="+createSessionValue()}};
 await handler(req,res);assert.equal(res.code,200);assert.equal(res.data.scope,"stored");assert.equal(res.data.blocked.length,1);
 assert.equal(reads,1);assert.equal(other,0);assert.deepEqual(state,original);assert.doesNotMatch(JSON.stringify(res.data),/private-customer/);
});
import {allowSupplierTransfer} from "../src/preflight.js";
test("only verified source and live mode permit a manual transfer",()=>{
 const s={systemMode:"실운영",apiOutage:false},o={source:"coupang",shipmentBoxId:"12",coupangOrderId:"1"};
 assert.ok(allowSupplierTransfer(s,[o]));
 for(const mode of ["테스트","실운영 준비","",undefined])assert.equal(allowSupplierTransfer({...s,systemMode:mode},[o]),false);
 for(const change of [{source:"demo"},{source:"naver"},{source:undefined},{hold:true},{cancelHold:true},{shipmentBoxId:""}])
  assert.equal(allowSupplierTransfer(s,[o,{...o,...change}]),false);
 assert.equal(allowSupplierTransfer({...s,apiOutage:true},[o]),false);
});
