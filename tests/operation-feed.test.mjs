import test from "node:test";
import assert from "node:assert/strict";
import {operationChanges,operationExceptions,operationSnapshot} from "../src/operation-feed.js";

test("only revised statuses produce feedback after initial load",()=>{
  const initial={orders:[{id:"1",channelStatus:"ACCEPT"}],invoices:[{id:"1",status:"대기"}],purchaseBatches:[]};
  const before=operationSnapshot(initial);
  assert.deepEqual(operationChanges(null,before),[]);
  assert.deepEqual(operationChanges(before,operationSnapshot(initial)),[]);
  const next=operationSnapshot({orders:[{id:"1",channelStatus:"INSTRUCT"}],
    invoices:[{id:"1",status:"등록완료"}],purchaseBatches:[{id:"p1",status:"발주완료"}]});
  assert.deepEqual(operationChanges(before,next).map(row=>[row.type,row.from,row.value]),
    [["주문","결제 완료","상품 준비 중"],["발주",null,"발주완료"],["송장","대기","등록완료"]]);
});

test("exception queue omits zero counts and prioritizes protected actions",()=>{
  const rows=operationExceptions({held:0,claims:2,shippingErrors:0,blocked:[{id:"a",issues:["예산 부족"]}]});
  assert.deepEqual(rows.map(row=>[row.key,row.priority]),[["claims","우선"],["blocked-a","확인"]]);
});
