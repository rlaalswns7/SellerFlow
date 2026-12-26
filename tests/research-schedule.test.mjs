import { test } from "node:test";
import assert from "node:assert/strict";
import { runScheduledResearch } from "../server/research-schedule.js";
import { researchPublicCatalog } from "../server/commerce-analysis.js";

const env={SELLERFLOW_AI_KEY:"mock",SELLERFLOW_AI_MODEL:"model-1",SELLERFLOW_AI_REVIEW_MODEL:"model-2"};
const now=()=>new Date("2026-12-16T22:10Z");

test("scheduled research reserves one daily run and records results without editing the catalog", async()=>{
 const state={products:[
  {id:1,name:"손실 상품",price:20000,cost:25000},
  {id:2,name:"검토 상품",price:25000,cost:15000},
 ],settings:{scheduledResearchEnabled:true,scheduledPublicResearch:true}};
 let snapshot=structuredClone(state),revision=0,analysisCalls=0,searchCalls=0;
 const store={rpc:async()=>{},load:async()=>({exists:true,state:structuredClone(snapshot),revision}),
   save:async(next,version)=>{assert.equal(version,revision);snapshot=structuredClone(next);revision++;}};
 const params={store,env,now,
  analyze:async product=>{assert.equal(product.id,2);analysisCalls++;return {analysis:{assessment:"확인"}};},
  research:async()=>{searchCalls++;return {text:"공개 조사",sources:[{url:"https://example.org",end:2}]};},
 };
 assert.equal((await runScheduledResearch(params)).status,"complete");
 assert.equal((await runScheduledResearch(params)).paused,true);
 assert.equal(analysisCalls,1);
 assert.equal(searchCalls,1);
 assert.deepEqual(snapshot.products,state.products);
 assert.equal(snapshot.settings.scheduledResearchReports[0].date,"2026-12-17");
});

test("public research passes only product name and option and requires cited public material",async()=>{
 const product={name:"사과",option:"5kg",supplier:"private",cost:12000};
 const send=async(_url,options)=>{
   const payload=JSON.parse(options.body);
   assert.deepEqual(JSON.parse(payload.input),{product:"사과",option:"5kg"});
   assert.equal(payload.tools[0].type,"web_search");
   return {ok:true,json:async()=>({status:"completed",output:[{content:[{type:"output_text",text:"좋은 자료",annotations:[
     {type:"url_citation",url:"https://example.org",title:"자료",end_index:5}
   ]}]}]})};
 };
 assert.equal((await researchPublicCatalog(product,env,send)).sources[0].title,"자료");
 const noEvidence=async()=>({ok:true,json:async()=>({status:"completed",output:[{content:[{type:"output_text",text:"미확인"}]}]})});
 await assert.rejects(researchPublicCatalog(product,env,noEvidence),{code:"MARKET_RESEARCH_UNVERIFIED"});
});

test("autonomous research and operations briefing work with an empty catalog",async()=>{
 let state={products:[],settings:{scheduledResearchEnabled:true,autonomousDiscoveryEnabled:true}};
 let calls=0;
 const store={rpc:async()=>{},load:async()=>({exists:true,state:structuredClone(state),revision:0}),
   save:async value=>{state=structuredClone(value);}};
 const options={store,env,now,
  analyze:async()=>assert.fail("no catalog product exists"),
  discover:async date=>{calls++;assert.equal(date,"2026-12-17");return {text:"후보",sources:[{url:"https://example.org"}]};},
  brief:async(scope,snapshot)=>{assert.equal(scope,"operations");assert.equal(snapshot.products.length,0);return {analysis:{assessment:"브리핑"}};},
 };
 assert.equal((await runScheduledResearch(options)).status,"complete");
 assert.equal((await runScheduledResearch(options)).paused,true);
 assert.equal(calls,1);
 assert.equal(state.settings.scheduledResearchReports[0].brief.analysis.assessment,"브리핑");
 assert.equal(state.settings.scheduledResearchReports[0].discovery.text,"후보");
 assert.deepEqual(state.products,[]);
});
