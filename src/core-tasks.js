import {pilotHealth} from "./pilot.js";
import {activeApprovals,productApprovalKey,supplierApprovalKey} from "./commerce-control.js";

// Compare only existing approval key fields. Never copy recipient values into UI messages.
function reasons(rows,history,key,fields,kind){
  const prior=new Map();
  let malformed=history!=null && !Array.isArray(history);
  for(const raw of Array.isArray(history)?history:[]){
    try{
      const entry=JSON.parse(raw);
      if(typeof raw!=="string" || !Array.isArray(entry) || entry.length!==fields.length ||
         entry.some(v=>typeof v!=="string" && !Number.isSafeInteger(v)))throw Error();
      const id=String(entry[0]).trim();
      if(!prior.has(id))prior.set(id,new Map());
      prior.get(id).set(JSON.stringify(entry),entry);
    }catch{malformed=true;}
  }
  return rows.map(row=>{
    const old=prior.get(String(row.id).trim());
    let reason=kind+" 승인 기록 없음";
    if(malformed)reason=kind+" 승인 기록 형식 확인";
    else if(old?.size>1)reason=kind+" 과거 승인 조건 여러 개 · 개별 대조 필요";
    else if(old){
      const before=old.values().next().value;
      const current=JSON.parse(key(row));
      const changed=fields.filter((_,i)=>before[i]!==current[i]);
      reason=changed.length?changed.join("·")+" 변경 · 재승인 검토":kind+" 승인 기록 형식 확인";
    }
    return {row,reason};
  });
}

export function approvalCandidates(products,suppliers,settings) {
  const policy=settings.commerceApprovals ?? {};
  const counts=(rows,key)=>{
    const map=new Map();
    for(const row of rows){
      const value=String(row[key]??"").trim();
      map.set(value,(map.get(value)??0)+1);
    }
    return value=>!!value && map.get(String(value).trim())===1 && String(value).trim()!=="";
  };
  const uniqueSupplier=counts(suppliers,"id"),uniqueName=counts(suppliers,"name"),uniqueProduct=counts(products,"id");
  const eligibleSuppliers=suppliers.filter(row=>row.active && row.dispatchEnabled===true &&
    uniqueSupplier(row.id) && uniqueName(row.name) && row.dispatchRecipientId && String(row.dispatchRecipientId).trim());
  const names=new Set(eligibleSuppliers.map(row=>row.name));
  const eligibleProducts=products.filter(row=>uniqueProduct(row.id) && row.name?.trim() && row.active!==false && !row.stockout && names.has(row.supplier));
  const farms=activeApprovals(policy.suppliers),items=activeApprovals(policy.products);
  const pendingSuppliers=eligibleSuppliers.filter(row=>!farms.has(supplierApprovalKey(row)));
  const pendingProducts=eligibleProducts.filter(row=>!items.has(productApprovalKey(row)));
  const reviewReasons=settings.currentRole==="관리자" ? [
    ...reasons(pendingSuppliers,policy.suppliers,supplierApprovalKey,["공급처 ID","공급처명","발주 수신처"],"공급처"),
    ...reasons(pendingProducts,policy.products,productApprovalKey,["상품 ID","상품명","옵션","쿠팡 옵션 ID","연결 공급처"],"상품"),
  ] : [];
  return {eligibleSuppliers,eligibleProducts,pendingSuppliers,pendingProducts,reviewReasons};
}

export function coreTasks({alerts,status,settings,pending,reviewReasons=[],canAccess}) {
  const tasks=[];
  function add(label,target,signal,priority,anchor){
    if(!canAccess(target)||tasks.some(row=>row.label===label && row.target===target))return;
    tasks.push({label,target,priority,anchor,key:JSON.stringify([label,target,signal])});
  }
  const health=pilotHealth(settings,status);
  if(health)add(health,"자동 처리 현황",health,0);
  if(status?.summary?.pilot?.error)add("운영 분석 자료 확인","자동 처리 현황","pilot",0);
  const visible=alerts.filter(row=>row.page && row.type && canAccess(row.page));
  for(const row of visible.filter(row=>row.level==="danger" && row.type!=="운영 오류"))
    add(row.type+" 확인",row.page,row.id ?? row.message,0);
  if(status?.unavailable || settings.apiOutage)add("서버 연결 확인","설정","offline",0);
  const failed=status?.jobs?.filter(row=>["failed","needs_review"].includes(row.status)) ?? [];
  const blocked=status?.summary?.blockedCount ?? settings.serverAutomationSummary?.blockedCount ?? 0;
  if(failed.length || blocked)add("자동화 보류·오류 검토","자동 처리 현황",[blocked,failed.map(row=>row.id)],0);
  for(const row of visible.filter(row=>row.level==="danger" && row.type==="운영 오류"))
    add("운영 오류 확인",row.page,row.message,0);
  if(Number.isSafeInteger(pending) && pending>0 && settings.currentRole==="관리자")
  {
    const reasons=[...new Set(reviewReasons.map(item=>item.reason))];
    const summary=reasons.slice(0,2).join(" / ")+(reasons.length>2?" 외 "+(reasons.length-2)+"가지":"");
    add(`상품·공급처 ${pending}건 승인 검토`+(summary?" · "+summary:""),"커머스 센터",[pending,reasons],1,"core-approvals");
  }
  for(const row of visible.filter(row=>row.level==="warning" || (row.level==="info" && row.type==="쿠팡 등록")))
    add(row.type+" 확인",row.page,row.id ?? row.message,2);
  return tasks;
}
