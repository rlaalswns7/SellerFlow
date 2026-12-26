import test from "node:test";
import assert from "node:assert/strict";
import {importDailySearch,seasonComparison,searchBasis,searchReview} from "../src/search-evidence.js";
const p={name:"사과",variety:"홍로",id:1,price:10000};
function fixture(endDate="2026-08-03",length=760){
 const day=86400000,end=Date.parse(endDate);
 const data=Array.from({length},(_,i)=>{
   const period=new Date(end-(length-1-i)*day).toISOString().slice(0,10);
   return {period,ratio:period.slice(5)>="08-04"?40:20};
 });
 const input={startDate:data[0].period,endDate,timeUnit:"date",results:[{keywords:["홍로 사과"],data}]};
 const now=new Date(end+day);
 return {data,input,now,read:()=>importDailySearch(input,p,now)};
}
test("calendar weeks align across leap years",()=>{
 const r=fixture().read(),c=seasonComparison(r);
 assert.equal(c.label,"두 해 모두 상승");
 assert.deepEqual(c.rows.map(x=>[x.start,x.nextEnd,x.same,x.next]),[["2025-07-28","2025-08-10",140,280],["2024-07-28","2024-08-10",140,280]]);
 assert.equal(r.current,140);
});
test("year boundary",()=>assert.equal(seasonComparison(fixture("2026-12-31").read()).rows[0].nextEnd,"2026-01-07"));
test("leap day not silently shifted",()=>assert.equal(fixture("2024-02-29").read().pastWeeks,null));
test("short history clears calendar evidence",()=>assert.equal(fixture(undefined,400).read().pastWeeks,null));
test("different directions",()=>{
 const f=fixture();f.data.find(r=>r.period==="2025-08-03").ratio=100;
 f.data.find(r=>r.period==="2025-08-02").ratio=100;
 assert.equal(seasonComparison(f.read()).label,"두 해 흐름 다름");
});
test("zero base",()=>{
 const f=fixture();for(const r of f.data)if(r.period<"2025")r.ratio=0;
 assert.equal(seasonComparison(f.read()).label,"비교 보류");
});
test("modified evidence loses confirmation",()=>{
 const f=fixture(),r=f.read();r.confirmation=searchBasis(r,p);
 assert.ok(searchReview(r,p,f.now).trend);
 r.pastWeeks[1].next=701;
 assert.equal(seasonComparison(r),null);
 assert.equal(searchReview(r,p,f.now).trend,null);
});
test("historical gap or mixed variety rejected",()=>{
 const f=fixture();f.data[23].period=f.data[22].period;
 assert.equal(f.read(),null);
 const g=fixture();g.input.results[0].keywords.push("부사 사과");
 assert.equal(g.read(),null);
});
