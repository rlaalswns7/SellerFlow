import {packageIssues} from "./package-check.js";
import {localCopy} from "./local-review.js";
import {validCopy} from "./pilot.js";
import React,{useState} from "react";
import {catalogKey,buildNaverDraft,catalogReadiness,detailHtml} from "./catalog-studio.js";

const fields={origin:"원산지",weight:"구성·중량",storage:"보관 방법",shipping:"배송 안내",image:"대표 이미지 HTTPS 주소",description:"상품 소개"};

export default function CatalogStudio({product,settings,setSettings,onDraft}) {
  const [notice,setNotice]=useState("");
  const [profile,setProfile]=useState(null);
  const [writing,setWriting]=useState(false);
  const [saved,setSuggestion]=useState("");
  const key=`product-${product.id}`;
  const facts=settings.catalogFacts?.[key] ?? {};
  const basis=catalogKey(product,facts);
  const suggestion=saved?.basis===basis?saved.description:"";
  function update(field,value){
    setNotice("");
    setSuggestion("");
    onDraft(null);
    setSettings(previous=>({...previous,catalogFacts:{...previous.catalogFacts,
      [key]:{...previous.catalogFacts?.[key],[field]:value}}}));
  }
  async function loadProfile(event){
    const file=event.target.files?.[0];
    event.target.value="";
    if(!file)return;
    onDraft(null);
    setProfile(null);
    setNotice("");
    try{
      if(file.size>100000)throw Error("100KB 이하의 JSON을 선택하세요.");
      const data=JSON.parse(await file.text());
      if(!data?.originProduct?.leafCategoryId)throw Error("스마트스토어 카테고리 프로필을 확인하세요.");
      setProfile({name:file.name,data});
    }catch(error){setNotice(error.message);}
  }
  const prepared=settings.scheduledResearchReports?.find(row=>validCopy(row,product,settings));
  const offline=localCopy(product,settings);
  const html=detailHtml(product,facts);
  const missing=catalogReadiness(product,facts,profile?.data);
  async function suggest(){
    setWriting(true);
    setSuggestion("");
    setNotice("");
    try{
      const response=await fetch("/api/automation?action=catalog-copy",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({name:product.name,facts}),signal:AbortSignal.timeout(22000),
      });
      const result=await response.json();
      if(!response.ok || !result.ok)throw Error(result.message || "AI 상품 소개를 만들지 못했어요.");
      const errors=packageIssues(product,{...facts,description:result.description});
      if(errors.length)throw Error("AI 소개 보류 · "+errors.join(", "));
      setSuggestion({basis,description:result.description});
    }catch(error){setNotice(error.message);}
    finally{setWriting(false);}
  }
  function download(){
    const url=URL.createObjectURL(new Blob([`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>상품 상세페이지</title>${html}</html>`],{type:"text/html"}));
    const anchor=document.createElement("a");
    anchor.href=url;
    anchor.download="SellerFlow-product-detail.html";
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <details className="catalogStudio">
    <summary>상품 상세페이지 제작</summary>
    <div className="studioLayout">
      <div>
        {Object.entries(fields).map(([key,label])=><label key={key} className="stationField">{label}
          {key==="description" ? <textarea aria-label={label} disabled={writing} maxLength={1500} value={facts[key] ?? ""} onChange={e=>update(key,e.target.value)} /> :
            <input disabled={writing} maxLength={key==="image"?1500:240} value={facts[key] ?? ""} onChange={e=>update(key,e.target.value)} />}
        </label>)}
        {offline && <details><summary>입력 정보로 소개 초안 보기</summary>
          <p style={{whiteSpace:"pre-wrap"}}>{offline}</p>
          <button className="secondary" disabled={writing} onClick={()=>{if(localCopy(product,settings)===offline)update("description",offline);}}>검토한 기본 문구 적용</button>
        </details>}
        {prepared && <div className="petBrief"><strong>오늘의 자동 초안</strong><p>{prepared.copy}</p>
          <button className="secondary" disabled={writing} onClick={()=>{
            if(validCopy(prepared,product,settings))update("description",prepared.copy);
            else setNotice("초안 검토 시간이 지났어요.");
          }}>검토한 문구 적용</button></div>}
        <button className="secondary" disabled={writing || packageIssues(product,{...facts,description:""}).length>0 || !facts.origin?.trim() || !facts.weight?.trim()} onClick={suggest}>
          {writing?"상품 소개 작성 중…":"AI 상품 소개 제안"}
        </button>
        {suggestion && <div className="opsResearch"><p>{suggestion}</p>
          <button className="secondary" onClick={()=>update("description",suggestion)}>검토한 소개 적용</button></div>}
        <p role="status" className="muted">{missing.length ? `확인 필요 · ${missing.join(", ")}` : "공통 상세페이지 준비됨"}</p>
        <button className="secondary" onClick={download} disabled={missing.length>0}>상세페이지 HTML 저장</button>
        <label className="fileLabel secondary">스마트스토어 카테고리 프로필<input type="file" accept=".json,application/json" onChange={loadProfile} /></label>
        {profile && <p>{profile.name}</p>}
        <button className="primary" disabled={!profile || missing.length>0} onClick={()=>{
          try{onDraft({name:"셀러플로우 제작 상세페이지",data:buildNaverDraft(product,facts,profile.data)});setNotice("스마트스토어 등록 초안을 준비했어요.");}
          catch(error){setNotice(error.message);}
        }}>스마트스토어 초안 준비</button>
        {notice && <p role="status">{notice}</p>}
      </div>
      <iframe sandbox="" referrerPolicy="no-referrer" title="상품 상세페이지 미리보기" srcDoc={`<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">${html}`} />
    </div>
  </details>;
}
