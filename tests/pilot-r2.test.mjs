import test from "node:test";
import assert from "node:assert/strict";
import {demandWindows} from "../src/demand.js";
import {supplyCandidates,operationsReview} from "../src/operating-decisions.js";
import {growthPlan} from "../src/growth-plan.js";
import {catalogEvidence} from "../src/pilot.js";
import {buildNaverDraft,catalogKey,weightConflict} from "../src/catalog-studio.js";

const date="2026-12-16", now=new Date(date+"T03:00Z");
const p={id:1,name:"가상 상품",supplier:"A",option:"2kg",price:20000,cost:10000,shippingCost:2000,feeRate:10};
const suppliers=[{id:1,name:"A",active:true},{id:2,name:"B",active:true}];
const q={date,supplierId:1,cost:10000,shipping:2000,stock:6,shipDays:1,expectedLoss:0};
const config=(...quotes)=>({supplyObservations:{"product-1":quotes}});
const order={id:1,source:"coupang",product:p.name,option:p.option,qty:3,createdAt:now.toISOString()};
const age=days=>new Date(now-days*86400000).toISOString();
const batch={serverCreated:true,costDate:date,suppliers:["A"],supplyProductId:1,supplyQty:2};
test("demand excludes duplicate, held, claimed, future and expired units across views",()=>{
 const state={products:[p],suppliers,orders:[order,{...order,id:"1"},{...order,id:2,createdAt:age(7),qty:4},
  {...order,id:3,createdAt:age(14)},{...order,id:4,hold:true},{...order,id:5},{...order,id:6,createdAt:age(-1)}],
  returnCases:[{linkedOrderIds:["5"]}],settings:{},purchaseBatches:[],invoices:[]};
 const review=operationsReview(state,now).reviewed[0];
 const {current,previous,claims}=growthPlan(state,now)[0];
 assert.deepEqual([current,previous,claims,review.units],[3,4,1,3]);
 assert.deepEqual(review.demand,{current,previous,claims});
});
test("conflicting repeats never revive, regardless of order",()=>{
 for(const patch of [{qty:2},{channelStatus:"cancelled"},{hold:true},{option:"3kg"}]){
  const other={...order,...patch};
  for(const list of [[order,other,order],[other,order],[order,other]])
   assert.equal(demandWindows([p],list,[],now).get(p).current,0);
 }
 assert.equal(demandWindows([p,{...p,id:2}],[order],[],now).get(p).current,0);
});
test("compare available stock after dispatches and pending reservations",()=>{
 const settings={...config(q,{...q,supplierId:2,cost:9000}),serverCostReservations:{a:{date,supplyProductId:1,supplyQty:3,supplier:"A"}}};
 const quotes=supplyCandidates(p,suppliers,settings,now,[batch,{...batch,status:"취소"}]);
 assert.deepEqual(quotes.map(r=>[r.supplier.name,r.stock,r.allocated]),[["B",6,0],["A",1,5]]);
 assert.equal(supplyCandidates(p,suppliers,settings,now,[{...batch,supplyQty:3}]).length,1);
 assert.deepEqual(supplyCandidates(p,suppliers,settings,now,[{...batch,supplyProductId:null}]).map(r=>r.supplier.name),["B"]);
});
test("ambiguous quote, supplier and exhausted backup are not recommended",()=>{
 assert.deepEqual(supplyCandidates(p,suppliers,config(q,{...q,stock:null}),now),[]);
 assert.deepEqual(supplyCandidates(p,[...suppliers,{...suppliers[0],id:9}],config(q),now),[]);
 const state={products:[p],suppliers,settings:config(q,{...q,supplierId:2,cost:9000,stock:2})};
 assert.equal(growthPlan(state,now)[0].backup.gain,1000);
 assert.equal(growthPlan({...state,purchaseBatches:[{...batch,suppliers:["B"]}]},now)[0].backup,null);
});
const facts={origin:"가상 산지",storage:"서늘한 곳",weight:"2000g",shipping:"택배",image:"https://example.invalid/a.jpg"};
const profile={originProduct:{leafCategoryId:"1",deliveryInfo:{},detailAttribute:{},name:"old",salePrice:1}};
test("inconsistent simple weights stop both auto copy and generated draft",()=>{
 const bad={...facts,weight:"1kg"};
 assert.equal(catalogEvidence(p,{catalogFacts:{"product-1":bad}}),null);
 assert.throws(()=>buildNaverDraft(p,bad,profile),/불일치/);
 assert.equal(weightConflict("1kg × 2","2kg"),false);
 assert.equal(weightConflict("0.5kg","500g"),false);
});
test("draft reflects current product and changes invalidate its basis",()=>{
 const d=buildNaverDraft(p,facts,profile).originProduct;
 assert.deepEqual([d.name,d.salePrice,d.stockQuantity],[p.name,p.price,0]);
 assert.match(d.detailContent,/선택 옵션/);
 assert.notEqual(catalogKey(p,facts),catalogKey({...p,price:1},facts));
 assert.notEqual(catalogKey(p,facts),catalogKey(p,{...facts,origin:"다른 산지"}));
});
test("quality loss below margin floor stops expansion and unknown fee blocks comparison",()=>{
 const settings=config({...q,expectedLoss:7000});
 const state={products:[p],suppliers,settings,orders:[order],purchaseBatches:[],returnCases:[],invoices:[]};
 assert.equal(operationsReview(state,now).reviewed[0].action,"중단 검토");
 assert.deepEqual(supplyCandidates({...p,feeRate:null},suppliers,settings,now),[]);
});
