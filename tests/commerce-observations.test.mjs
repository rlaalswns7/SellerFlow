import {test} from "node:test";
import assert from "node:assert/strict";
import {adContribution,marketComparison,overdueDispatches,recurringClaims} from "../src/commerce-observations.js";

test("market comparison reports missing data and compares observed prices",()=>{
 assert.deepEqual(marketComparison({},20000),{demand:null,competition:null});
 assert.deepEqual(marketComparison({previous:100,current:80,low:12000,high:18000},20000),{demand:-20,competition:"경쟁가 상단보다 높음"});
});
test("ads report losses including spend when no orders convert",()=>{
 assert.deepEqual(adContribution({spend:15000,orders:0,revenue:0},{},0),{result:-15000,roas:0});
 assert.equal(adContribution({spend:0,orders:0,revenue:1000},{},0),null);
});
test("overdue dispatches detect missing and unregistered waybills using Korean date",()=>{
 const order={id:"o",purchaseBatchId:"p",supplier:"A"};
 const batch={id:"p",status:"발주완료",deliveries:{A:{supplyConfirmation:{shipDate:"2026-12-11"}}}};
 const now=new Date("2026-12-11T15:01Z");
 assert.equal(overdueDispatches([order],[],[batch],now)[0].issue,"송장 미수신");
 assert.equal(overdueDispatches([order],[{id:"o",invoice:"123",carrier:"CJ"}],[batch],now)[0].issue,"쿠팡 등록 확인");
 assert.deepEqual(overdueDispatches([order],[{id:"o",status:"등록완료"}],[batch],now),[]);
});
test("repeat claims only count Coupang records in the rolling window",()=>{
 const row={id:"c1",createdAt:"2026-12-08",source:"coupang",product:"사과",supplier:"A",reason:"파손"};
 const now=new Date("2026-12-12");
 assert.deepEqual(recurringClaims([row,{...row,source:"demo"},{...row,createdAt:"2026-10-10"}],now),[]);
 assert.deepEqual(recurringClaims([row,row],now),[]);
 assert.equal(recurringClaims([row,{...row,id:"c2"}],now)[0].count,2);
});
