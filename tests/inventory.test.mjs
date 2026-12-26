import test from 'node:test';
import assert from 'node:assert/strict';
import {createWing} from '../server/wing.js';
import {inventorySnapshot} from '../server/inventory.js';
const env={COUPANG_VENDOR_ID:'A',COUPANG_ACCESS_KEY:'test',COUPANG_SECRET_KEY:'test'};
const now=()=>new Date('2026-12-20T00:00:00Z');
const row={sellerItemId:123,amountInStock:0,onSale:true,salePrice:22000};
const client=data=>createWing({env,now,fetchImpl:async(url,init)=>{
  assert.equal(init.method,'GET');
  assert.ok(url.endsWith('/marketplace/vendor-items/123/inventories'));
  return Response.json({code:'SUCCESS',data});
}});
test('판매 중인 옵션의 잔여 0 보존',async()=>{
  assert.deepEqual(await client(row).readInventory('123'),{amountInStock:0,onSale:true});
});
for(const change of [{sellerItemId:124},{amountInStock:-1},{amountInStock:null},{amountInStock:1.5},{onSale:'false'}]){
  test('비정상 응답 거부 '+JSON.stringify(change),async()=>{
    await assert.rejects(client({...row,...change}).readInventory('123'),{code:'BAD_INVENTORY'});
  });
}
test('잘못된 페이지 토큰을 마지막 페이지로 간주하지 않음',async()=>{
  for(const nextToken of [false,0,{},' ']){
    const wing=createWing({env,fetchImpl:async()=>Response.json({code:200,data:[],nextToken})});
    await assert.rejects(wing.listOrders({from:'2026-12-19',to:'2026-12-20'}),{code:'BAD_RESPONSE'});
  }
});
test('판매 중지와 품절 분리, 중복·타 마켓 제외',async()=>{
  const products=[123,123,124,125].map(vendorItemId=>({vendorItemId}));
  products[3].source='naver';
  const result=await inventorySnapshot(products,{readInventory:async()=>({onSale:false,amountInStock:7})},now);
  assert.deepEqual(result.rows.map(r=>r.status),['중복 연결','판매 중지']);
});
test('수동 조회 한도 및 다음 순번',async()=>{
  const products=Array.from({length:7},(_,i)=>({vendorItemId:i+1}));
  const wing={readInventory:async()=>row};
  const first=await inventorySnapshot(products,wing,now);
  assert.equal(first.rows.filter(r=>r.checkedAt).length,5);
  const second=await inventorySnapshot(products,wing,now,[],first);
  assert.equal(second.rows[0].id,'6');
});
test('미래 수집 기준은 주문 조회와 저장 전에 차단',async()=>{
  const {runAutomation}=await import('../server/engine.js');
  const store={rpc:async()=>{},load:async()=>({exists:true,state:{settings:{serverLastCompleteSyncAt:'2026-12-21T00:00:00Z'}}})};
  await assert.rejects(runAutomation({store,wing:{},env:{},now,syncOnly:true}),{code:'SYNC_GAP'});
});
