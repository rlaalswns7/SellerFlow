import test from 'node:test';
import assert from 'node:assert/strict';
import {packSpec,skuBasis,quoteIssue,referenceComparison} from '../src/quote-basis.js';
import {supplyCandidates,supplyGate} from '../src/operating-decisions.js';
const date='2026-12-19',now=new Date(date+'T01:00Z');
const p={id:1,name:'가상 배',grade:'상',origin:'가상 산지',variety:'가상 품종',option:'500g × 4팩',weight:'2kg',cost:9000,shippingCost:0,feeRate:10,price:20000};
const farm={id:1,name:'가상 농장',active:true};
const q={source:'supplier',supplierId:1,date,basis:skuBasis(p),stock:6,cost:9000,shipping:0,shippingIncluded:true,expectedLoss:100,shipDays:1,supplierPack:'0.5kg x 4'};
const settings=quotes=>({supplyGuard:{'product-1':true},supplyObservations:{'product-1':quotes}});
const gate=quote=>supplyGate(p,farm,settings([quote]),[],1,now);
test('matching equal packs use grams and preserve the order unit',()=>{
 assert.deepEqual(packSpec('0.5kg x 4'),{each:500,count:4,total:2000});
 assert.deepEqual(gate(q),[]);
 assert.equal(supplyCandidates(p,[farm],settings([q]),now)[0].stock,6);
});
test('cheaper two-pack cannot outrank four-pack or pass guarded order',()=>{
 const bad={...q,supplierId:2,supplierPack:'1kg × 2',cost:6000};
 const list=supplyCandidates(p,[farm,{id:2,name:'가상 어장',active:true}],settings([q,bad]),now);
 assert.deepEqual(list.map(x=>x.supplier.id),[1]);
 assert.match(gate({...q,supplierPack:'1kg × 2'})[0],/포장 수량/);
});
test('explicit bundle needs supplier confirmation even for legacy rows',()=>{
 const {supplierPack,...old}=q;
 assert.match(gate(old)[0],/공급처 포장/);
 assert.ok(quoteIssue(p,{cost:9000}));
});
test('contradictory product mass blocks a matching supplier string',()=>{
 const item={...p,weight:'1kg x 2'};
 assert.match(quoteIssue(item,{...q,basis:skuBasis(item)}),/상품 옵션/);
});
test('pack mismatch blocks reference spread even at equal total weight',()=>{
 const item={...p,option:'2kg'};
 const ref={...skuBasis(item),date,source:'KAMIS',unit:'10kg',price:40000};
 const offer={...q,basis:skuBasis(item)};
 assert.equal(referenceComparison(item,offer,ref),null);
 assert.equal(referenceComparison(item,{...offer,supplierPack:'2000g'},ref).reference,8000);
});
for(const supplierPack of ['500g × 3','2km','500g × 0','500g × 4.5','500g × 4 × 1','500g~600g',''])
 test('hold inconsistent or ambiguous pack '+supplierPack,()=>assert.ok(gate({...q,supplierPack}).length));
