import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importDailyClicks,importDailySearch,searchBasis,searchReview,clickReview} from '../src/search-evidence.js';
const p={name:"사과",variety:"홍로",option:"2kg"},now=new Date("2026-12-19T01:00Z");
const file=()=>({timeUnit:"date",startDate:"2026-12-05",endDate:"2026-12-18",results:[{
 keyword:["홍로사과"],title:"가상 사과",data:Array.from({length:14},(_,i)=>({
 period:"2026-12-"+String(5+i).padStart(2,"0"),ratio:i<7?100:50}))}]});
const read=f=>importDailyClicks(f,p,now);
function confirmed(){
 const r=read(file());return {...r,confirmation:searchBasis(r,p)};
}
test("shopping click decline is isolated from sales and search",()=>{
 const r=confirmed();
 assert.equal(clickReview(r,p,now).trend.demand,-50);
 assert.equal(searchReview(r,p,now).trend,null);
 assert.equal(importDailySearch(file(),p,now),null);
 assert.equal(r.pastWeeks,undefined);
 assert.equal(clickReview(read(file()),p,now).trend,null);
});
test("click evidence expires on changed pack, edits or stale period",()=>{
 const r=confirmed();
 assert.equal(clickReview(r,{...p,option:"5kg"},now).trend,null);
 assert.equal(clickReview({...r,current:0},p,now).trend,null);
 assert.equal(clickReview(r,p,new Date("2026-12-27")).trend,null);
});
for(const [label,mutate] of Object.entries({
 mixed:g=>g.keywords=g.keyword,other:g=>g.keyword=["부사사과"],multiple:g=>g.keyword.push("홍로사과"),
 search:g=>{g.keywords=g.keyword;delete g.keyword;},gap:g=>g.data[4].period=g.data[3].period,
 segment:g=>g.data[0].group="m",invalid:g=>g.data[2].ratio=101,
 zero:g=>g.data.slice(0,7).forEach(d=>d.ratio=0)
}))test('reject shopping click input '+label,()=>{
 const f=file();mutate(f.results[0]);assert.equal(read(f),null);
 if(label==="mixed")assert.equal(importDailySearch(f,p,now),null);
});
