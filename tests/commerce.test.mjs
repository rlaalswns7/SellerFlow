import { test } from "node:test";
import assert from "node:assert/strict";
import { orderEconomics, visibleSales, evaluateOpportunity, cashProjection, inquiryDraft, capacityEstimate, supplierConfirmation } from "../src/commerce.js";

test("profit uses per-unit purchase price and per-order shipping and reserve", () => {
  assert.deepEqual(orderEconomics({price: 10000, quantity: 2, cost: 5000, shipping: 3000, feeRate: 10, riskReserve: 1000}),
    {revenue: 20000, purchaseCost: 13000, contribution: 4000, breakEvenRoas: 500});
  assert.equal(orderEconomics({price: 10000, quantity: 2, cost: "", feeRate: 10}), null);
});

test("sales uses KST, excludes sample and refund rows, and counts each order once", () => {
  const common = {source: "coupang", createdAt: "2026-12-10T16:00:00Z", saleAmount: 10000, qty: 1};
  const orders = [
    {...common, id: "a", coupangOrderId: "order-a"},
    {...common, id: "b", coupangOrderId: "order-a"},
    {...common, id: "c", source: "demo"},
    {...common, id: "d"},
  ];
  assert.deepEqual(visibleSales(orders, [{orderId: "d", status: "환불완료", processed: true}], 2, new Date("2026-12-11T10:00:00Z")), [
    {date: "12/10", orderCount: 0, revenue: 0},
    {date: "12/11", orderCount: 1, revenue: 20000},
  ]);
});

test("opportunity score requires all evidence and outlet readiness",()=>{
 const product={name:"사과",supplier:"농장",price:20000,cost:12000,feeRate:10};
 assert.equal(evaluateOpportunity(product,{},0).score,null);
 const evidence={demand:"5",competition:"5",supply:"5",quality:"5",season:"5"};
 assert.equal(evaluateOpportunity(product,evidence,0).score,100);
 assert.ok(evaluateOpportunity({...product,stockout:true},evidence,0).reasons.length);
});
test("cash planning only uses received balance and covers zero and missing inputs",()=>{
 const base={balance:"100000",duePurchases:"30000",refundReserve:"10000",taxReserve:"10000",operatingCosts:"10000",growthReserve:"10000",expectedPayout:"500000"};
 assert.deepEqual(cashProjection(base),{available:30000,reserved:70000,shortfall:0});
 assert.deepEqual(cashProjection({...base,balance:"0"}),{available:0,reserved:70000,shortfall:70000});
 assert.equal(cashProjection({...base,taxReserve:""}),null);
});
test("inquiry draft prioritizes quality when the shopper also mentions refund",()=>{
 assert.equal(inquiryDraft("상품이 상했어요. 환불해주세요").category,"품질·오배송");
 assert.equal(inquiryDraft("배송 언제 와요?").category,"배송");
});

test("capacity is bounded by available purchase funds and confirmed stock",()=>{
 assert.deepEqual(capacityEstimate({cash:30000,landedCost:12000,stock:4,dailyDemand:3}),{cashLimit:2,capacity:2,surgeShortfall:4});
 assert.equal(capacityEstimate({cash:30000,landedCost:12000,stock:""}),null);
});
test("supplier confirmation validates the amount and real calendar date",()=>{
 assert.equal(supplierConfirmation({availability:"available",totalCost:15000,shipDate:"2026-02-30"}),null);
 assert.deepEqual(supplierConfirmation({availability:"unavailable",totalCost:100}),{availability:"unavailable"});
});
