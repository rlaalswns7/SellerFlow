import React,{useState} from "react";
import {buildNaverDraft,catalogReadiness,submitCatalogBatch} from "./catalog-studio.js";

export default function BulkCatalog({products,settings,setSettings,configured,capacity,onBusy}) {
  const [checked,setChecked]=useState([]);
  const [progress,setProgress]=useState(null);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const profiles=settings.naverCatalogProfiles ?? {};
  const bindings=settings.naverCatalogBindings ?? {};
  const rows=products.filter(product=>product.active!==false).map(product=>{
    const id=String(product.id),key=`product-${id}`;
    const profile=profiles[bindings[key]];
    const facts=settings.catalogFacts?.[key] ?? {};
    const missing=catalogReadiness(product,facts,profile?.data);
    const listing=settings.channelListings?.[`naver-${id}`];
    return {id,key,product,profile,facts,missing,eligible:!!profile && !missing.length && (!listing || listing.status==="rejected")};
  });
  const targets=rows.filter(row=>row.eligible && checked.includes(row.id));

  async function upload(event){
    const file=event.target.files?.[0];
    event.target.value="";
    if(!file)return;
    try{
      if(file.size>100000)throw Error("카테고리 프로필은 100KB 이하 JSON이어야 해요.");
      const data=JSON.parse(await file.text());
      const origin=data?.originProduct;
      if(!/^\d+$/.test(origin?.leafCategoryId ?? "") || !origin.deliveryInfo || !origin.detailAttribute ||
        origin.detailAttribute.optionInfo || origin.optionInfo){
        throw Error("단일 옵션 카테고리 ID·배송·고시가 포함된 프로필이 필요해요.");
      }
      const id=crypto.randomUUID();
      const name=`${origin.leafCategoryId} · ${file.name}`;
      // The batch generator supplies the product-specific title, price, images and description.
      const template={originProduct:{leafCategoryId:String(origin.leafCategoryId),
        deliveryInfo:origin.deliveryInfo,detailAttribute:origin.detailAttribute},
        smartstoreChannelProduct:data.smartstoreChannelProduct};
      setSettings(previous=>({...previous,naverCatalogProfiles:{...previous.naverCatalogProfiles,[id]:{name,data:template}}}));
      setNotice("공통 프로필을 저장했어요. 같은 카테고리와 배송·고시 조건인 상품에만 지정하세요.");
    }catch(error){setNotice(error.message);}
  }

  async function submit(){
    if(busy || !configured || !targets.length || targets.length>(capacity.remaining ?? Infinity))return;
    if(!window.confirm(`${targets.length}개 상품을 스마트스토어에 재고 0으로 등록할까요? 각 상품의 카테고리·고시·배송 조건을 확인한 경우에만 진행하세요.`))return;
    setBusy(true);
    onBusy(true);
    setProgress({done:0,total:targets.length});
    try{
      const payloads=targets.map(row=>({approved:true,productId:row.id,draft:buildNaverDraft(row.product,row.facts,row.profile.data)}));
      await window.SellerFlowRuntime.saveNow();
      const done=await submitCatalogBatch(payloads,async payload=>{
        const response=await fetch("/api/automation?action=register-naver",{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(55000),
        });
        return {ok:response.ok,data:await response.json()};
      },results=>setProgress({done:results.length,total:payloads.length,results}));
      setChecked(ids=>ids.filter(id=>!done.some(row=>row.id===id)));
      await window.SellerFlowRuntime.check();
    }catch(error){setNotice(error.message);}
    finally{setBusy(false);onBusy(false);}
  }

  return <details className="panel commerceStation">
    <summary>스마트스토어 일괄 등록</summary>
    <p className="muted">공통 카테고리 프로필을 한 번 저장하고, 상품별 상세 정보가 준비된 상품만 선택해요. 결과가 불명확하면 남은 제출을 멈춰요.</p>
    <label className="fileLabel secondary">공통 카테고리 프로필 추가<input type="file" accept=".json,application/json" disabled={busy} onChange={upload} /></label>
    <div className="table"><table><thead><tr><th>선택</th><th>상품</th><th>카테고리 프로필</th><th>등록 준비</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>
        <td><input type="checkbox" aria-label={row.product.name+" 선택"} disabled={busy || !row.eligible} checked={checked.includes(row.id) && row.eligible}
          onChange={e=>{const selected=e.target.checked;setChecked(ids=>selected?[...ids,row.id]:ids.filter(id=>id!==row.id));}} /></td>
        <td>{row.product.name}</td>
        <td><select aria-label={row.product.name+" 카테고리 프로필"} value={bindings[row.key] ?? ""} disabled={busy} onChange={e=>{
          const id=e.target.value;
          setChecked(ids=>ids.filter(item=>item!==row.id));
          setSettings(previous=>({...previous,naverCatalogBindings:{...previous.naverCatalogBindings,[row.key]:id}}));
        }}><option value="">프로필 선택</option>{Object.entries(profiles).map(([id,profile])=><option key={id} value={id}>{profile.name}</option>)}</select></td>
        <td>{row.eligible?"등록 가능":row.missing.join(" · ") || "프로필 또는 기존 등록 확인"}</td>
      </tr>)}</tbody></table></div>
    <button className="primary" disabled={busy || !configured || !targets.length || targets.length>(capacity.remaining ?? Infinity)} onClick={submit}>
      {busy?"처리 중…":`선택 상품 ${targets.length}개 검토 후 등록`}
    </button>
    {notice && <p role="status">{notice}</p>}
    {progress && <div role="status"><p>요청 확인 {progress.done}/{progress.total}개</p>
      <ul>{progress.results?.map(row=><li key={row.id}>{products.find(product=>String(product.id)===row.id)?.name} · {row.status}</li>)}</ul></div>}
  </details>;
}
