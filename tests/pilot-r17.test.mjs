import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteMargin} from '../src/quote-margin.js';
import {supplyCandidates} from '../src/operating-decisions.js';
import {skuBasis} from '../src/quote-basis.js';
const base={price:10000,cost:6000,shipping:0,shippingIncluded:true,feeRate:10,reserve:500,minimum:1600};
test('가상 배송 포함, 별도 운임의 총원가 일치',()=>{
 const a=quoteMargin(base),b=quoteMargin({...base,cost:3000,shipping:3000,shippingIncluded:false});
 assert.deepEqual([a.percent,a.fee,a.floor,a.discount],[25,1000,9000,1000]);
 assert.equal(a.floor,b.floor);
});
for(const [name,change] of Object.entries({중복운임:{shipping:3000},불명:{shippingIncluded:undefined},비율누락:{feeRate:null},음수:{reserve:-1},비율초과:{feeRate:100},소수원:{price:10.5}}))
 test(name+' 보류',()=>assert.equal(quoteMargin({...base,...change}),null));
test('최소 이익과 일치하거나 1원 부족',()=>{
 assert.equal(quoteMargin({...base,minimum:2500}).discount,0);
 assert.equal(quoteMargin({...base,minimum:2501}).discount,null);
});
test('독립 전수 비교로 수수료 올림과 할인 한계 검증',()=>{
 for(const feeRate of [0,5,10.5,15,25,50,99]){
  const a=quoteMargin({...base,feeRate});
  let expected=null;
  for(let n=1;n<=10000;n++)if(n-Math.ceil(n*feeRate/100)-6500>=1600){expected=n;break}
  assert.equal(a.floor,expected);
 }
});
test('공급처 비교에 전역 최소값과 추가 손실 반영',()=>{
 const p={id:1,name:'가상 토마토',option:'1kg',feeRate:10,price:10000};
 const q={source:'supplier',productKey:'product-1',supplierId:2,date:'2026-12-18',basis:skuBasis(p),stock:2,cost:6000,shipping:0,shippingIncluded:true,expectedLoss:200,shipDays:0};
 const s={supplyObservations:{'product-1':[q]},serverMinContribution:1600,productMarginPolicy:{'product-1':{packaging:300,minimum:1000}}};
 const [row]=supplyCandidates(p,[{id:2,name:'B',active:true}],s,new Date('2026-12-18T05:00Z'));
 assert.deepEqual([row.contribution,row.margin.reserve,row.margin.floor],[2500,500,9000]);
});
