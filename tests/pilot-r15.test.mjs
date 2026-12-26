import test from "node:test";
import assert from "node:assert/strict";
import {estimateOrder,settlementTotals} from "../src/settlement.js";
import {cashProjection} from "../src/commerce.js";
const order={id:"A",source:"coupang",product:"가상 감자",qty:2,saleAmount:20000};
const p={name:order.product,cost:9000,shippingCost:3000,feeRate:10};
const c={orderId:"A",source:"coupang",receiptId:"1",processed:true,status:"환불완료",cancelCount:1};
const row=(...cases)=>estimateOrder(order,[p],cases);
test("partial refund reverses revenue once without double charging costs",()=>{
 assert.equal(row().netAfterRefund,15000);
 assert.equal(row(c,{...c}).netAfterRefund,-5000);
 assert.equal(row(c,{...c,receiptId:"2"}).netAfterRefund,-25000);
 assert.equal(row({...c,cancelCount:2}).netAfterRefund,-25000);
 assert.equal(settlementTotals([row(c)]).net,-5000);
});
for(const change of [{cancelCount:null},{cancelCount:3},{cancelCount:-1},{cancelCount:1.5},{status:"환불승인완료"},{processed:false},{linkedOrderIds:["A","B"]},{remoteStatus:"PENDING"}])
 test("uncertain refund holds total "+JSON.stringify(change),()=>{
   assert.equal(settlementTotals([row(),row({...c,...change})]),null);
 });
test("conflicting copies and unknown costs hold net",()=>{
 assert.equal(row(c,{...c,cancelCount:2}).netAfterRefund,null);
 assert.equal(estimateOrder(order,[{...p,cost:null}],[]).netAfterRefund,null);
 assert.equal(estimateOrder(order,[p,p],[]).netAfterRefund,null);
 assert.equal(row({...c,source:"naver"}).netAfterRefund,15000);
});
test("scheduled payouts never increase available cash",()=>{
 const cash={balance:50000,duePurchases:10000,refundReserve:5000,taxReserve:0,operatingCosts:0,growthReserve:0};
 assert.equal(cashProjection({...cash,expectedPayout:90000}).available,35000);
});
