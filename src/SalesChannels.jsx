import Preflight from "./Preflight.jsx";
import MarketLookup from "./MarketLookup.jsx";
import ChannelLedger from "./ChannelLedger.jsx";
import {ChannelPlan} from "./BatchPlanning.jsx";
import React,{useEffect,useState} from "react";

import BulkCatalog from "./BulkCatalog.jsx";
import CatalogStudio from "./CatalogStudio.jsx";
import {catalogKey,channels,registrationCapacity} from "./catalog-studio.js";

const statusLabels={submitting:"등록 결과 확인 필요",registered:"등록 응답 수신",rejected:"접수 거절",needs_review:"등록 결과 확인 필요"};

export default function SalesChannels({orders=[],purchaseDispatches=[],products,suppliers=[],purchaseBatches=[],settings,setSettings,openPage}) {
  const [chosen,setChosen]=useState("");
  const [batchBusy,setBatchBusy]=useState(false);
  const [savedDraft,setDraft]=useState(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [latest,setLatest]=useState(null);
  const [health,setHealth]=useState(()=>window.SellerFlowRuntime?.getStatus()?.health);
  const product=products.find(row=>String(row.id)===chosen) ?? products[0];
  const basis=catalogKey(product,settings.catalogFacts?.[`product-${product?.id}`] ?? {});
  const draft=savedDraft?.basis===basis?savedDraft:null;
  const existing=latest?.productId===String(product?.id) ? latest : settings.channelListings?.[`naver-${product?.id}`];
  const configured=Boolean(health?.naverConfigured && health?.naverRegistrationEnabled);
  const capacity=registrationCapacity(settings.channelListings,health?.naverListingLimit);
  useEffect(()=>{
    const refresh=()=>setHealth(window.SellerFlowRuntime?.getStatus()?.health);
    window.addEventListener("sellerflow-runtime-status",refresh);
    return ()=>window.removeEventListener("sellerflow-runtime-status",refresh);
  },[]);

  async function loadDraft(event){
    const file=event.target.files?.[0];
    event.target.value="";
    if(!file)return;
    setDraft(null);
    setMessage("");
    try{
      if(file.size>180000)throw Error("등록 자료는 180KB 이하 JSON으로 올려주세요.");
      const loaded=JSON.parse(await file.text());
      if(!loaded?.originProduct || Array.isArray(loaded.originProduct))throw Error("스마트스토어 원상품 등록 자료인지 확인하세요.");
      setDraft({basis,name:file.name,data:loaded});
    }catch(error){setMessage(error.message);}
  }

  async function register(){
    if(busy || !configured || !product || !draft)return;
    if(!window.confirm(`스마트스토어에 ${product.name} 상품을 재고 0으로 등록할까요? 동일 상품이 이미 있는지도 확인해주세요.`))return;
    setBusy(true);
    setMessage("");
    try {
      await window.SellerFlowRuntime.saveNow();
      const response=await fetch("/api/automation?action=register-naver",{
        method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({approved:true,productId:String(product.id),draft:draft.data}),
      });
      const result=await response.json();
      if(!response.ok || !result.ok)throw Error(result.message || "등록 기록을 확인하세요.");
      setLatest(result.listing);
      if(result.listing.message)setMessage(result.listing.message);
      await window.SellerFlowRuntime?.check();
    }catch(error){setMessage(error.message);}
    finally{setBusy(false);}
  }

  return <>
    <header className="head"><div><h1>판매 채널</h1><p>공통 상품을 판매처에 연결하고 등록 상태를 확인해요.</p></div></header>
    <div className="settingsOverview">
      <section className="panel commerceStation">
        <div className="panelHead"><h2>쿠팡</h2></div>
        <p>{health?.wingConfigured ? "Wing 서버 설정 확인됨" : "Wing 연결 설정 필요"}</p>
        <p className="muted">{channels[0].status}</p>
        <button className="secondary" onClick={()=>openPage("상품 연결")}>쿠팡 상품 매칭</button>
      </section>
      <section className="panel commerceStation">
        <div className="panelHead"><h2>네이버 스마트스토어</h2></div>
        <p>{configured ? "재고 0 등록 요청 가능" : health?.naverConfigured ? "등록 기능이 꺼져 있어요" : "서버에 스마트스토어 API 연결 필요"}</p>
        <p className="muted">{channels[1].status}</p>
      </section>
    </div>
    <div className="channelGrid">
      {channels.slice(2).map(channel=><section key={channel.id} className="panel commerceStation">
        <h3>{channel.name}</h3><p className="muted">{channel.status}</p>
      </section>)}
    </div>
    <Preflight key={JSON.stringify([product,settings.catalogFacts?.["product-"+product?.id],settings.supplyObservations?.["product-"+product?.id],settings.productMarginPolicy?.["product-"+product?.id]])} {...{orders,purchaseDispatches,product,products,suppliers,settings,purchaseBatches,health}}/>
    <MarketLookup/>
    <ChannelLedger {...{products,suppliers,settings,purchaseBatches}}/>
    {product && <ChannelPlan key={String(product.id)} {...{product,products,suppliers,settings,purchaseBatches}}/>}
    <BulkCatalog {...{products,settings,setSettings,capacity}} configured={configured && !busy} onBusy={setBatchBusy} />
    <section className="panel commerceStation">
      <div className="panelHead"><h2>공통 상품 등록</h2></div>
      {product ? <>
        <label className="stationField">셀러플로우 상품
          <select value={String(product.id)} disabled={busy} onChange={e=>{setChosen(e.target.value);setDraft(null);setMessage("");}}>
            {products.map(row=><option key={row.id} value={String(row.id)}>{row.name} · {row.option || "기본"}</option>)}
          </select>
        </label>
        <div className="stationReadout"><div><span>공통 판매가</span><strong>{Number(product.price||0).toLocaleString("ko-KR")}원</strong></div>
          <div><span>스마트스토어 등록 기록</span><strong>{statusLabels[existing?.status] || "제출 전"}</strong></div></div>
        <p className="muted">SellerFlow 등록 슬롯 {capacity.used.toLocaleString("ko-KR")}건 사용{capacity.limit===null?" · 한도 미설정":` · ${capacity.remaining}건 남음`}</p>
        <CatalogStudio key={product.id} product={product} settings={settings} setSettings={setSettings} onDraft={value=>setDraft(value?{...value,basis}:null)} />
        <label className="fileLabel secondary">스마트스토어 등록 자료(JSON)<input type="file" accept=".json,application/json" disabled={busy} onChange={loadDraft} /></label>
        {draft && <p>{draft.name}</p>}
        <p className="muted">상품명과 판매가는 공통 상품 값을 사용해요. 카테고리·대표 이미지·배송과 고시는 채널 등록 자료에서 가져와요.</p>
        {existing?.channelId && <p>스마트스토어 상품번호 <strong>{existing.channelId}</strong></p>}
        {message && <p role="status">{message}</p>}
        <button className="primary" disabled={!configured || !draft || busy || batchBusy || capacity.remaining===0 || Boolean(existing && existing.status!=="rejected")}
          onClick={register}>{busy ? "등록 결과 확인 중…" : "승인 후 재고 0으로 등록"}</button>
      </> : <p>상품을 추가한 뒤 채널에 연결할 수 있어요.</p>}
    </section>
  </>;
}
