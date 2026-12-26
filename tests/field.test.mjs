import test from 'node:test'
import assert from 'node:assert/strict'
import {products,offers,reason,estimate,samples,market,demo,batch,csvDemo} from '../src/field.js'
const p=products[0],o=offers(p)[0],rows=demo(p)
for(const item of products)test('field simulation '+item.name,()=>{
 const list=offers(item),a=batch(item,list[0],demo(item))
 assert.deepEqual(a.hold.map(r=>r.why),['옵션 미연결','취소·상태 확인','재고 부족'])
 assert.equal(a.ready.length,11)
 assert.deepEqual(batch(item,list[0],demo(item)),a)
 assert.deepEqual(list.map(x=>reason(item,x)),['','','품절','규격 불일치','참고 시세'])
})
test('cost',()=>{assert.equal(estimate(o,22900,10).contribution,4260);assert.equal(estimate({...o,ship:null},1,0),null)})
test('duplicates across suppliers',()=>{
 const alt=products[1],a=batch(p,o,[rows[0],{...rows[0],sku:alt.sku}],{p:alt,o:offers(alt)[1]})
 assert.equal(a.ready.length,0);assert.equal(a.hold.length,2)
})
test('stock',()=>assert.equal(batch(p,{...o,stock:3},rows).ready.length,3))
test('invalid CSV',()=>assert.throws(()=>csvDemo('line,sku,qty,state\nD01,=1,5,대기')))
test('valid CSV',()=>assert.deepEqual(csvDemo('line,sku,qty,state\r\nD01,V0,1,대기'),[rows[0]]))
test('market',()=>{const data=samples(0),m=market(data,'2026-12-20');assert.equal(m.sellers,6);assert.deepEqual(m.bins,[3,3,1,1]);assert.equal(market(data,'2026-12-11').level,'자료 확인')})
