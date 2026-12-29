import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {normalizeBox} from '../server/wing.js'
import {readOrders} from '../api/coupang-orders.js'
import {readiness} from '../api/coupang-health.js'
const box={orderId:'23',shipmentBoxId:'12',status:'ACCEPT',orderedAt:'2024-02-29T00:01:00+09:00',orderItems:[{vendorItemId:1,sellerProductName:'가상',shippingCount:1,salesPrice:200}]}
for(const orderedAt of ['2026-02-30T09:12:00+09:00','2025-02-29T09:00:00Z','2026-04-31T00:00:00','2026-01-01T24:00:00Z','2026-01-01T12:00:00+14:30',null,[box.orderedAt]]){
 test('R43 reject invalid timestamp '+orderedAt,async()=>{
  const bad={...box,shipmentBoxId:'14',orderedAt}
  assert.throws(()=>normalizeBox(bad),/주문 일시/)
  await assert.rejects(readOrders({listOrders:async()=>[box,bad]}),/주문 일시/)
 })
}
test('R43 leap day, UTC boundary, local and fractional times',()=>{
 for(const orderedAt of [box.orderedAt,'2024-02-29T23:59:59.123Z','2026-01-01T00:00:00'])assert.equal(normalizeBox({...box,orderedAt})[0].createdAt,orderedAt)
})
test('R43 access matrix with synthetic secrets',()=>{
 const fields=['COUPANG_VENDOR_ID','COUPANG_ACCESS_KEY','COUPANG_SECRET_KEY','SELLERFLOW_SESSION_SECRET','SELLERFLOW_COUPANG_READ_APPROVED']
 for(let i=0;i<32;i++)for(const stage of ['production','preview']){
  const state=readiness({VERCEL_ENV:stage,...Object.fromEntries(fields.map((k,j)=>[k,i&(1<<j)?(j===4?'true':'fake'+j):'']))})
  assert.equal(state.canRead,stage==='production'&&i===31)
  assert.equal(state.salesReady,false)
  assert.equal(state.liveVerified,false)
 }
})
test('R43 install metadata and icons',()=>{
 const html=readFileSync('index.html','utf8')
 assert.ok(html.includes('href="/manifest.webmanifest"')&&html.includes('href="/touch.png"'))
 const m=JSON.parse(readFileSync('public/manifest.webmanifest'))
 assert.equal(m.start_url,'/')
 assert.equal(m.display,'standalone')
 for(const icon of [...m.icons,{src:'/touch.png',sizes:'180x180'}]){
  const png=readFileSync('public'+icon.src)
  assert.equal(png.toString('ascii',1,4),'PNG')
  assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),icon.sizes)
 }
})
