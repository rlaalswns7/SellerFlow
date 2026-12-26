import { validateBackup } from "./reliability.js";
const PREFIX = "sellerflow_v2_";
const KEYS = {orders:"orders",products:"products",suppliers:"suppliers",invoices:"invoices",purchaseBatches:"purchase_batches",purchaseDispatches:"purchase_dispatches",inquiries:"cs_inquiries",returnCases:"cs_returns",csLogs:"cs_logs",invoiceLogs:"invoice_logs",activityLogs:"activity_logs",notifications:"notifications",marketingLogs:"marketing_logs",settings:"settings"};
export function fingerprint(data) {
  const pick=Object.fromEntries(Object.keys(KEYS).map(k=>[k,data[k]??(k==="settings"?{}:[])]));
  // Ignore timestamps added during export, but preserve all operational data and evidence.
  return JSON.stringify(pick);
}
export async function startRuntimeSync() {
  const originalSet=Storage.prototype.setItem,originalRemove=Storage.prototype.removeItem;
  const snapshot=()=>{const d={version:7};for(const [key,local]of Object.entries(KEYS)){const raw=localStorage.getItem(PREFIX+local);d[key]=raw?JSON.parse(raw):(key==="settings"?{}:[]);}return d;};
  let revision=null,accepted="",saving=false,paused=true,suppress=false,timer,error="서버 연결 확인 중",health={runtimeEnabled:true};
  let active=null,epoch=0,missingOrders=false;
  const busy=()=>new Error("서버에 저장 중입니다");
  function exclusive(kind,work){
    if(active)throw busy();
    const token=++epoch;
    saving=true;
    const promise=Promise.resolve().then(()=>work(token)).finally(()=>{
      active=null;saving=false;notify();
    });
    active={kind,promise};
    notify();
    return promise;
  }
  function ensureCurrent(token){
    if(token!==epoch)throw new Error(error||"동기화 상태가 변경됐습니다");
  }
  const notify=()=>window.dispatchEvent(new CustomEvent("sellerflow-runtime-status"));
  const bridge={enabled:true,getStatus:()=>({revision,paused,saving,error,health,missingOrders}),saveNow,restoreNow,run,check,syncNow,inspect:async()=>{const r=await request("inspect-saved");if(r.scope!=="stored"||r.revision!==revision||active||paused)throw Error("서버 저장 상태와 버전을 확인하세요.");return r;}};
  window.SellerFlowRuntime=bridge;
  async function request(action,method="GET",body){
    const response=await fetch(`/api/automation?action=${action}`,{method,credentials:"same-origin",headers:{"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(70000)});
    let d;try{d=await response.json();}catch{throw new Error("서버 JSON 응답 확인 필요");}
    if(!response.ok||d?.ok!==true){const e=new Error(d?.message||`서버 연결 오류 (${response.status})`);e.code=d?.code;throw e;}return d;
  }
  function backupLocal(){
    const key="sellerflow_runtime_before_restore_"+Date.now();
    // A quota failure stops restoration instead of discarding unsaved work.
    originalSet.call(localStorage,key,JSON.stringify(snapshot()));
  }
  function adopt(remote){
    validateBackup(remote.state);
    const previous=snapshot();suppress=true;
    try{for(const [key,local]of Object.entries(KEYS))originalSet.call(localStorage,PREFIX+local,JSON.stringify(remote.state[key]??(key==="settings"?{}:[])));}
    catch(e){for(const [key,local]of Object.entries(KEYS))originalSet.call(localStorage,PREFIX+local,JSON.stringify(previous[key]));throw e;}
    missingOrders=false;revision=remote.revision;accepted=fingerprint(snapshot());paused=false;error="";
    window.dispatchEvent(new CustomEvent("sellerflow-server-state",{detail:remote.state}));
    // Effects produced by the remote state must not turn into an immediate overwrite.
    setTimeout(()=>{suppress=false;notify();},0);
  }
  // A missing orders key does not prove this browser has no local edits.
  function incomplete(){
    if(!missingOrders && localStorage.getItem(PREFIX+"orders")!==null)return false;
    if(!missingOrders&&accepted===""&&!Object.values(KEYS).some(k=>localStorage.getItem(PREFIX+k)!==null))return false;
    missingOrders=true;paused=true;
    error="주문 저장 자료가 누락되어 재고 동기화를 멈췄습니다. 현재 재고를 백업하고 최신 서버 데이터를 불러오세요.";
    notify();
    return true;
  }
  async function check(){
    if(active)return false;
    const token=epoch;
    try{
      if(incomplete())return false;
      const status=await request("health");
      if(token!==epoch)return false;
      health=status;
      if(!health.runtimeEnabled){bridge.enabled=false;paused=true;error="서버 자동화 설정 전입니다";notify();return false;}
      const remote=await request("state");
      if(token!==epoch)return false;
      if(incomplete())return false;
      if(!remote.exists){revision=remote.revision;paused=true;error="초기 설정: 현재 데이터를 서버에 저장해주세요";notify();return false;}
      const local=snapshot(),hasLocal=localStorage.getItem(PREFIX+"orders")!==null;
      if(!hasLocal){adopt(remote);return true;}
      if(revision===null){
        if(fingerprint(local)===fingerprint(remote.state)){revision=remote.revision;accepted=fingerprint(local);paused=false;error="";}
        else{paused=true;error="브라우저와 서버 데이터가 다릅니다. 백업 후 사용할 데이터를 선택해주세요";}
      }else if(remote.revision!==revision){
        if(fingerprint(local)!==accepted||saving){paused=true;error="동시 편집 충돌입니다. 현재 JSON을 백업하고 최신 서버 데이터를 불러오세요";}
        else adopt(remote);
      }
      notify();return !paused;
    }catch(e){if(token===epoch){error=e.message;notify();}return false;}
  }
  async function saveNow({initialize=false}={}){
    while(active){
      if(initialize||active.kind!=="save")throw busy();
      await active.promise;
    }
    if(incomplete())throw new Error(error);
    if(paused&&!initialize)throw new Error(error||"서버 동기화가 중지됐습니다");
    const state=snapshot(),serialized=fingerprint(state);
    if(!initialize && serialized===accepted)return true;
    return exclusive(initialize?"initialize":"save",async token=>{
      ensureCurrent(token);
      let expected=revision;
      if(initialize){
        const remote=await request("state");
        ensureCurrent(token);
        if(remote.exists&&!window.confirm("현재 브라우저 데이터로 서버 데이터를 교체할까요? 서버 변경 내용을 먼저 백업해주세요."))return false;
        expected=remote.revision;
        if(incomplete())throw new Error(error);
        if(fingerprint(snapshot())!==serialized)throw new Error("초기화 중 변경된 데이터를 확인해주세요");
      }
      try{
        const saved=await request("state","PUT",{data:state,revision:expected});
        ensureCurrent(token);
        revision=saved.revision;accepted=serialized;paused=false;error="";return true;
      }catch(e){if(token===epoch){paused=true;error=e.message;}throw e;}
    });
  }
  async function restoreNow(){
    if(active)throw busy();
    if(!window.confirm("현재 브라우저 데이터를 백업하고 최신 서버 데이터를 불러올까요?"))return false;
    const before=fingerprint(snapshot());
    backupLocal();
    return exclusive("restore",async token=>{
      const remote=await request("state");
      ensureCurrent(token);
      if(!remote.exists)throw new Error("서버 데이터가 없습니다");
      if(before!==fingerprint(snapshot()))throw new Error("복원 중 변경된 데이터를 확인해주세요");
      adopt(remote);return true;
    });
  }
  async function syncNow(){if(active)throw busy();await saveNow();const result=await request("sync","POST",{});
    if(result.paused || !result.synced)throw Error(result.reason||"동기화가 보류됐습니다");
    if(!await check() || !Number.isSafeInteger(result.revision) || revision < result.revision)throw Error("서버 수집 후 화면 갱신을 확인할 수 없습니다. 저장 상태를 확인하세요");
    return result;}
  async function run(dryRun=true){if(active)throw busy();await saveNow();const result=await request("run","POST",{dryRun});await check();return result;}
  function schedule(){if(paused||suppress)return;clearTimeout(timer);timer=setTimeout(()=>saveNow().catch(()=>{}),1200);}
  Storage.prototype.setItem=function(key,value){originalSet.call(this,key,value);if(this===localStorage&&Object.values(KEYS).some(k=>PREFIX+k===key))schedule();};
  Storage.prototype.removeItem=function(key){originalRemove.call(this,key);if(this===localStorage&&Object.values(KEYS).some(k=>PREFIX+k===key))schedule();};
  window.addEventListener("storage",event=>{if(event.key===null||event.key?.startsWith(PREFIX)){epoch++;paused=true;error="다른 탭에서 변경됐습니다. 백업 후 최신 상태를 불러오세요";notify();}});
  setInterval(()=>{if(document.visibilityState!=="hidden")check();},10000);
  await check();return bridge;
}
