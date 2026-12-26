import test from 'node:test';
import assert from 'node:assert/strict';
import {skuBasis} from '../src/quote-basis.js';
import {operationsReview} from '../src/operating-decisions.js';
const date="2026-12-18",now=new Date(date+"T05:00Z");
const p={id:1,name:"가상 감자",option:"2kg",cost:9000,shippingCost:0,feeRate:10,price:20000,supplier:"A"};
const suppliers=["A","B","C"].map((name,i)=>({id:i+1,name,active:true}));
const q={source:"supplier",productKey:"product-1",supplierId:2,date,basis:skuBasis(p),stock:6,cost:"9000",shipping:"0",shippingIncluded:true,expectedLoss:100,shipDays:"0",confirmedAt:"13:00",validUntil:"16:00",cutoff:"15:00"};
const cashScenario={balance:45000,duePurchases:0,refundReserve:0,taxReserve:0,operatingCosts:0,growthReserve:0};
function review(rows,extra={},qty=21){return operationsReview({products:[p],suppliers,orders:[{source:"coupang",id:"x",product:p.name,option:p.option,createdAt:now.toISOString(),qty}],returnCases:[],invoices:[],purchaseBatches:[],settings:{cashScenario,supplyObservations:{"product-1":rows},...extra}},now).reviewed[0].backup}
const all=[{...q,supplierId:1,stock:100},q,{...q,supplierId:3,stock:4}];
test('주 공급처 제외, 대체처 합산 금지, 자금 상한',()=>{
 const {target,count,best}=review(all);
 assert.deepEqual([target,count,best.name,best.capacity,best.shortfall],[6,2,'B',5,1]);
});
test('예약 차감 후 후보 변경',()=>{
 const best=review(all,{serverCostReservations:{job:{date,supplier:"B",supplyProductId:1,supplyQty:4}}}).best;
 assert.deepEqual([best.name,best.capacity,best.shortfall],['C',4,2]);
});
test('자금 미확인',()=>assert.equal(review(all,{cashScenario:{}}).best.capacity,null));
test('수요 올림',()=>assert.equal(review(all,{},22).target,7));
const {confirmedAt,validUntil,cutoff,...untimed}=q;
for(const [name,rows] of Object.entries({
 중복:[q,q],마감:[{...q,cutoff:'14:00'}],만료:[{...q,validUntil:'14:00'}],
 이월:[{...q,date:'2026-12-17'}],익일:[{...q,shipDays:1}],시세:[{...q,source:'market'}],
 손실:[{...q,cost:22000}],시간없음:[untimed],규격:[{...q,basis:skuBasis({...p,option:'5kg'})}]
})) test(name+' 제외',()=>assert.equal(review(rows).count,0));
