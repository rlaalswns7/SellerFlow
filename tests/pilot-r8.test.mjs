import test from "node:test";
import assert from "node:assert/strict";
import {searchReview,searchBasis,periods,importDailySearch} from "../src/search-evidence.js";
import {analyzeProduct} from "../server/commerce-analysis.js";
const now=new Date("2026-12-16T15:05Z");
const p={id:1,name:"가상 배",option:"2kg",price:14000};
const data=()=>({startDate:"2026-12-03",endDate:"2026-12-16",timeUnit:"date",results:[{title:"가상",keywords:["가상 배"],data:Array.from({length:14},(_,i)=>({period:"2026-12-"+String(i+3).padStart(2,"0"),ratio:i<7?"20":40}))}]});
const record=importDailySearch(data(),p,now);
const confirm=o=>({...o,confirmation:searchBasis(o,p)});
test("one response, two closed KST weeks, human SKU verification",()=>{
 assert.equal(record.date,"2026-12-17");
 assert.equal(searchReview(record,p,now).trend,null);
 assert.equal(searchReview(confirm(record),p,now).trend.demand,100);
 assert.equal(importDailySearch(data(),p,new Date("2026-12-16T14:59Z")),null);
});
test("rejects skipped days, duplicates, mixed series, invalid scales and shorter samples",()=>{
 for(const change of [o=>o.results.push(o.results[0]),o=>o.results[0].data.pop(),o=>o.timeUnit="week",
 o=>o.results[0].data[3].period="2026-12-05",o=>o.startDate="2026-11-31",o=>o.results[0].data[4].ratio=101,
 o=>o.results[0].data[4].ratio=false,o=>o.results[0].data[4].ratio=""]){
  const d=data();change(d);assert.equal(importDailySearch(d,p,now),null);
 }
});
test("date edits cannot refresh old weeks, accept future data or overlaps",()=>{
 for(const patch of [periods("2026-12-09"),{date:"2026-12-18"},{date:"2026-12-15"},{currentEnd:"2026-11-31"},{previousEnd:"2026-12-10"},{previous:0},{source:42}]){
  assert.equal(searchReview(confirm({...record,...patch}),p,now).trend,null);
 }
 assert.ok(searchReview(confirm({...record,...periods("2026-12-10")}),p,now).trend);
});
test("changed SKU or signal invalidates review",()=>{
 const ok=confirm(record);
 assert.equal(searchReview(ok,{...p,option:"3kg"},now).trend,null);
 assert.equal(searchReview({...ok,current:400},p,now).trend,null);
});
test("neither mock model receives unverified or stale market evidence",async()=>{
 const env={SELLERFLOW_AI_KEY:"fixture",SELLERFLOW_AI_MODEL:"a",SELLERFLOW_AI_REVIEW_MODEL:"b"};
 const inputs=[];
 await analyzeProduct(p,{marketObservations:{"product-1":{...record,current:87654}}},env,async(_,opt)=>{
   inputs.push(JSON.parse(opt.body).input);
   return {ok:true,json:async()=>({status:"completed",output:[{content:[{type:"output_text",text:'{"assessment":"검사","risks":[],"nextChecks":[]}'}]}]})};
 });
 assert.equal(inputs.length,2);
 for(const input of inputs)assert.match(input,/"userMarketComparison":null/);
});
