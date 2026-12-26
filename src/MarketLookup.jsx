import React,{useState,useRef} from "react";
import {channels} from "./channel-support.js";
const status={configured:"서버 설정 있음 · 인증 미확인",disabled:"조회 꺼짐",missing:"서버 설정 부족"};
export default function MarketLookup(){
 const [market,setMarket]=useState("coupang"),[id,setId]=useState(""),[config,setConfig]=useState({});
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const pending=useRef(false);
 async function load(check){
  if(pending.current)return;
  pending.current=true;setBusy(true);setMessage("");
  if(check)setConfig({});
  try{
   const res=await fetch("/api/automation?action="+(check?"market-read-config":"market-product"),{
     method:check?"GET":"POST",credentials:"same-origin",cache:"no-store",redirect:"error",
     headers:{"Content-Type":"application/json"},body:check?undefined:JSON.stringify({market,id})});
   const data=await res.json();
   if(!res.ok||data.ok!==true)throw Error();
   if(check&&data.channels)setConfig(data.channels);
   else if(!check&&data.product?.id===id&&data.product.market===market&&data.product.name)
     setMessage("조회 응답 확인 · "+data.product.name+" ("+id+")");
   else throw Error();
  }catch{setMessage("확인 실패 · 관리자 로그인, 운영 모드, 서버 설정과 상품 번호를 확인하세요.");}
  finally{pending.current=false;setBusy(false);}
 }
 return <details className="commerceStation"><summary>마켓 API 연결과 상품 조회</summary>
  <p>설정 확인은 SellerFlow 서버만 조회해요. 상품 조회는 설정된 채널에만 요청해요. 상품 등록이나 재고 변경은 실행하지 않아요.</p>
  <button className="secondary" disabled={busy} onClick={()=>load(true)}>서버 연결 설정 확인</button>
  <div className="formGrid"><label className="stationField">조회할 마켓<select disabled={busy} value={market} onChange={e=>{setMarket(e.target.value);setId("");setMessage("");}}>
   {channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   <label className="stationField">{market==="coupang"?"쿠팡 등록상품 ID":market==="naver"?"네이버 원상품 번호":"마켓 상품 번호"}
   <input disabled={busy} value={id} maxLength={25} onChange={e=>{setId(e.target.value.trim());setMessage("");}}/></label></div>
  <p>{status[config[market]]??"서버 설정 미확인"}</p>
  <button className="secondary" disabled={busy||!id||config[market]!=="configured"} onClick={()=>load(false)}>상품 1건 조회</button>
  <p role="status">{busy?"확인 중…":message}</p>
 </details>;
}
