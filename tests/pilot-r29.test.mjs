import test from 'node:test';
import assert from 'node:assert/strict';
import {referencePreview,skuBasis} from '../src/quote-basis.js';
import {supplyCandidates,supplyGate} from '../src/operating-decisions.js';
const date="2026-12-19",now=new Date(date+"T01:00Z");
const p={id:1,name:"사과",variety:"가상 품종",grade:"상",origin:"가상 산지",option:"2kg",cost:9000,shippingCost:0,feeRate:10,price:20000};
const farms=[1,2].map(id=>({id,name:"가상 농장"+id,active:true}));
const ref={name:p.name,grade:p.grade,variety:p.variety,origin:p.origin,source:"KAMIS",kind:"wholesale",date,unit:"10kg",price:30000};
const settings=(product,reference)=>({wholesaleReferences:{"product-1":reference},supplyGuard:{"product-1":true},supplyObservations:{"product-1":farms.map(({id})=>({
 source:"supplier",supplierPack:product.option,supplierId:id,date,basis:skuBasis(product),stock:6,cost:8000+id*1000,shipping:0,shippingIncluded:false,expectedLoss:100,shipDays:1
}))}});
const rank=(item,r)=>supplyCandidates(item,farms,settings(item,r),now);
test('one observation annotates both farms without reranking or changing costs',()=>{
 const rows=rank(p,ref);
 assert.deepEqual(rows.map(r=>r.comparison.difference),[3000,4000]);
 assert.deepEqual(rows.map(({comparison,...row})=>row),rank(p,null));
 assert.ok(supplyGate(p,farms[0],{...settings(p,ref),supplyObservations:{}},[],1,now).length);
});
test('equal bundles show a mass reference but no inferred spread',()=>{
 const rows=rank({...p,option:"500g × 4팩"},ref);
 assert.deepEqual(rows[0].comparison,{reference:6000,difference:null});
});
for(const change of [{kind:'retail'},{unit:'10개'},{unit:'2kg × 5'},{date:'2026-12-18'},{grade:'중'},{price:1.2},{price:0},{origin:''}]){
 test('hold reference '+JSON.stringify(change),()=>{
  const bad={...ref,...change};
  assert.ok(referencePreview(p,bad,date).reason);
  assert.deepEqual(rank(p,bad),rank(p,null));
 });
}
test('reject impossible observation and matching quote dates',()=>{
 const date='2026-02-30';
 assert.ok(referencePreview(p,{...ref,date},date).reason);
});
