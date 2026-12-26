import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startRuntimeSync} from '../src/runtime-sync.js';
const fresh=()=>({version:7,orders:[{id:'CP1',customer:'cloud'}],products:[{id:1}],suppliers:[{id:1}],settings:{systemMode:'테스트'}});
async function fixture({omitOrders=false,local=null,remote=fresh()}={}){
 const old=Object.fromEntries(['Storage','localStorage','window','document','fetch','setInterval','setTimeout'].map(k=>[k,globalThis[k]]));
 class Storage {constructor(){this.values=new Map();}getItem(k){return this.values.get(k)??null;}setItem(k,v){this.values.set(k,String(v));}removeItem(k){this.values.delete(k);}}
 const storage=new Storage();if(local){storage.setItem('sellerflow_v2_orders',JSON.stringify(local.orders));storage.setItem('sellerflow_v2_products',JSON.stringify(local.products));storage.setItem('sellerflow_v2_suppliers',JSON.stringify(local.suppliers));storage.setItem('sellerflow_v2_settings',JSON.stringify(local.settings));}
 if(omitOrders)storage.removeItem("sellerflow_v2_orders");
 const window=new EventTarget();window.confirm=()=>true;let cloud=structuredClone(remote),revision=1,puts=0,delayPut=null;
 const timers=[];globalThis.Storage=Storage;globalThis.localStorage=storage;globalThis.window=window;globalThis.document={visibilityState:'hidden'};globalThis.setInterval=()=>0;globalThis.setTimeout=(fn,n,...args)=>{const timer=old.setTimeout(fn,n,...args);timers.push(timer);return timer;};
 globalThis.fetch=async(url,options={})=>{
  if(String(url).includes('health'))return{ok:true,json:async()=>({ok:true,runtimeEnabled:true})};
  if(options.method==='PUT'){
   puts++;if(delayPut)await delayPut;
   const body=JSON.parse(options.body);
   if(body.revision!==revision)return{ok:false,status:409,json:async()=>({ok:false,code:'REVISION_CONFLICT',message:'revision conflict'})};
   cloud=body.data;revision++;return{ok:true,json:async()=>({ok:true,revision})};
  }
  return{ok:true,json:async()=>({ok:true,exists:!!cloud,state:cloud,revision})};
 };
 const bridge=await startRuntimeSync();await new Promise(r=>old.setTimeout(r,5));
 return{bridge,storage,get cloud(){return cloud;},set cloud(value){cloud=value;revision++;},get puts(){return puts;},set delayPut(value){delayPut=value;},cleanup(){for(const t of timers)clearTimeout(t);for(const [k,v]of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}}};
}
test('cloud initial snapshot loads before UI, no default demo overwrite',async()=>{const h=await fixture();try{assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_orders'))[0].customer,'cloud');assert.equal(h.bridge.getStatus().paused,false);assert.equal(h.puts,0);}finally{h.cleanup();}});
test('existing divergent browser data pauses rather than silently replacing either copy',async()=>{const local=fresh();local.orders[0].customer='local';const h=await fixture({local});try{assert.equal(h.bridge.getStatus().paused,true);assert.equal(h.cloud.orders[0].customer,'cloud');assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_orders'))[0].customer,'local');assert.equal(h.puts,0);}finally{h.cleanup();}});
test('cloud revision updates storage and emits the state for React',async()=>{const h=await fixture();try{let event;window.addEventListener('sellerflow-server-state',e=>event=e.detail);const next=fresh();next.orders[0].customer='new cloud';h.cloud=next;await h.bridge.check();assert.equal(event.orders[0].customer,'new cloud');assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_orders'))[0].customer,'new cloud');}finally{h.cleanup();}});
test('dirty local snapshot and newer server revision become an explicit conflict',async()=>{const h=await fixture();try{const local=JSON.parse(h.storage.getItem('sellerflow_v2_orders'));local[0].customer='unsaved local';h.storage.setItem('sellerflow_v2_orders',JSON.stringify(local));const remote=fresh();remote.orders[0].customer='new cloud';h.cloud=remote;await h.bridge.check();assert.equal(h.bridge.getStatus().paused,true);assert.equal(h.cloud.orders[0].customer,'new cloud');assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_orders'))[0].customer,'unsaved local');}finally{h.cleanup();}});
test('snapshot writes require the same server revision',async()=>{const h=await fixture();try{const local=JSON.parse(h.storage.getItem('sellerflow_v2_orders'));local[0].customer='local change';h.storage.setItem('sellerflow_v2_orders',JSON.stringify(local));h.cloud=fresh();await assert.rejects(()=>h.bridge.saveNow(),/revision conflict/);assert.equal(h.bridge.getStatus().paused,true);assert.equal(h.cloud.orders[0].customer,'cloud');}finally{h.cleanup();}});
test('cross-tab local storage event pauses autosave',async()=>{const h=await fixture();try{const event=new Event('storage');event.key='sellerflow_v2_orders';window.dispatchEvent(event);assert.equal(h.bridge.getStatus().paused,true);}finally{h.cleanup();}});
test('restoring cloud state keeps a local backup before replacing edits',async()=>{const local=fresh();local.orders[0].customer='preserve local';const h=await fixture({local});try{await h.bridge.restoreNow();const backup=[...h.storage.values.entries()].find(([key])=>key.startsWith('sellerflow_runtime_before_restore_'));assert.ok(backup);assert.equal(JSON.parse(backup[1]).orders[0].customer,'preserve local');assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_orders'))[0].customer,'cloud');}finally{h.cleanup();}});
test('malformed remote snapshot never replaces local data',async()=>{const h=await fixture();try{h.cloud={orders:{},products:[],suppliers:[]};assert.equal(await h.bridge.check(),false);assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_orders'))[0].customer,'cloud');}finally{h.cleanup();}});

async function slowStock(t){
 const h=await fixture();
 const gate=Promise.withResolvers();
 t.after(()=>{gate.resolve();h.cleanup();});
 h.delayPut=gate.promise;
 const edit=stock=>h.storage.setItem('sellerflow_v2_products',JSON.stringify([{id:1,name:'가상 배',vendorItemId:'30',stock}]));
 edit(8);
 const first=h.bridge.saveNow();
 return {h,edit,first,release:gate.resolve};
}
test('same snapshot joins a slow save without a duplicate PUT',async t=>{
 const {h,first,release}=await slowStock(t);
 const all=Promise.all([first,h.bridge.saveNow(),h.bridge.saveNow()]);
 release();
 assert.deepEqual(await all,[true,true,true]);
 assert.equal(h.puts,1);
});
test('slow save coalesces pending stock edits onto the new revision',async t=>{
 const {h,first,edit,release}=await slowStock(t);
 edit(4);
 const pending=h.bridge.saveNow();
 edit(0);
 const all=Promise.all([first,pending,h.bridge.saveNow()]);
 release();await all;
 assert.equal(h.puts,2);
 assert.equal(h.cloud.products[0].stock,0);
 assert.equal(h.bridge.getStatus().revision,3);
});
test('revision conflict rejects all waiters without replay',async t=>{
 const {h,first,edit,release}=await slowStock(t);
 edit(0);h.cloud=fresh();
 const all=Promise.allSettled([first,h.bridge.saveNow()]);
 release();
 for(const r of await all)assert.equal(r.reason?.code,'REVISION_CONFLICT');
 assert.equal(h.puts,1);
 assert.ok(h.bridge.getStatus().paused);
});
test('tab conflict stays paused even after a late success',async t=>{
 const {h,first,edit,release}=await slowStock(t);
 edit(0);
 const all=Promise.allSettled([first,h.bridge.saveNow()]);
 window.dispatchEvent(Object.assign(new Event('storage'),{key:'sellerflow_v2_products'}));
 release();
 for(const r of await all)assert.match(r.reason?.message||'',/다른 탭/);
 assert.equal(h.puts,1);
 assert.ok(h.bridge.getStatus().paused);
});
test('no initialization, restore, sync or run queued behind saves',async t=>{
 const {h,first,release}=await slowStock(t);
 for(const action of [()=>h.bridge.saveNow({initialize:true}),h.bridge.restoreNow,h.bridge.syncNow,h.bridge.run]){
   await assert.rejects(action,/저장 중/);
 }
 release();await first;
 assert.equal(h.puts,1);
});
test('autosave timer during slow PUT preserves latest zero stock',async t=>{
 const {h,first,edit,release}=await slowStock(t);
 edit(0);
 await new Promise(resolve=>setTimeout(resolve,1250));
 assert.equal(h.puts,1);
 release();await first;
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.puts,2);
 assert.equal(h.cloud.products[0].stock,0);
});
test('late polling response cannot roll back a newer save',async t=>{
 const h=await fixture();t.after(h.cleanup);
 const original=globalThis.fetch;
 const gate=Promise.withResolvers(),started=Promise.withResolvers();
 globalThis.fetch=async(url,opts)=>{
   const result=await original(url,opts);
   if(opts.method==='GET'&&url.endsWith('state')){
     const stale=structuredClone(await result.json());
     started.resolve();await gate.promise;
     return {...result,json:async()=>stale};
   }
   return result;
 };
 const poll=h.bridge.check();await started.promise;
 h.storage.setItem('sellerflow_v2_products',JSON.stringify([{id:1,stock:0}]));
 await h.bridge.saveNow();gate.resolve();await poll;
 assert.equal(h.bridge.getStatus().revision,2);
 assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_products'))[0].stock,0);
});
for(const stock of [0,4])test('partial startup preserves local pear stock '+stock,async t=>{
 const local=fresh();local.products=[{id:1,name:'가상 배',stock}];
 const h=await fixture({local,omitOrders:true});t.after(h.cleanup);
 assert.equal(h.bridge.getStatus().missingOrders,true);
 h.cloud=fresh();
 assert.equal(await h.bridge.check(),false);
 assert.deepEqual(JSON.parse(h.storage.getItem('sellerflow_v2_products')),local.products);
 await assert.rejects(h.bridge.saveNow({initialize:true}),/주문 저장/);
 assert.equal(h.puts,0);
 await h.bridge.restoreNow();
 const backup=[...h.storage.values].find(([k])=>k.startsWith('sellerflow_runtime_before_restore_'));
 assert.deepEqual(JSON.parse(backup[1]).products,local.products);
 assert.equal(h.bridge.getStatus().missingOrders,false);
 assert.equal(h.bridge.getStatus().paused,false);
});
test('lost orders between polls cannot upload an empty order list',async t=>{
 const h=await fixture();t.after(h.cleanup);
 h.storage.removeItem('sellerflow_v2_orders');
 await assert.rejects(h.bridge.saveNow(),/주문 저장/);
 assert.equal(h.puts,0);assert.equal(h.cloud.orders.length,1);
});
test('explicit empty orders are valid',async t=>{
 const local=fresh();local.orders=[];
 const h=await fixture({local,remote:local});t.after(h.cleanup);
 assert.equal(h.bridge.getStatus().paused,false);
});
test('canceling partial recovery keeps the lock and stock',async t=>{
 const h=await fixture({local:fresh(),omitOrders:true});t.after(h.cleanup);
 window.confirm=()=>false;
 assert.equal(await h.bridge.restoreNow(),false);
 assert.equal(h.bridge.getStatus().missingOrders,true);
 assert.equal(h.storage.getItem('sellerflow_v2_orders'),null);
 assert.equal(h.puts,0);
});

for(const mode of ['paused','stale','fresh']){
 test('R37 주문 동기화 결과와 새 화면 버전 일치 확인 '+mode,async()=>{
  const h=await fixture();
  try{
    const original=globalThis.fetch;
    globalThis.fetch=async(url,opts)=>{
      if(!String(url).includes('action=sync'))return original(url,opts);
      if(mode==='fresh'){
        const changed=fresh();
        changed.settings.coupangInventory={rows:[{id:'123',amountInStock:0}]};
        h.cloud=changed;
      }
      return Response.json(mode==='paused'?{ok:true,paused:true,reason:'장애모드'}:{ok:true,synced:true,revision:2});
    };
    if(mode==='fresh'){
      await h.bridge.syncNow();
      assert.equal(JSON.parse(h.storage.getItem('sellerflow_v2_settings')).coupangInventory.rows[0].amountInStock,0);
    }else await assert.rejects(h.bridge.syncNow(),mode==='paused'?/장애모드/:/화면 갱신/);
  }finally{h.cleanup()}
 });
}
