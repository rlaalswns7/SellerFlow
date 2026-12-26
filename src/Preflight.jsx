import React,{useEffect,useState} from "react";
import {preflight,manualChecks} from "./preflight.js";
import {channels} from "./channel-support.js";
export default function Preflight(props){
 const [market,choose]=useState("coupang"),[checked,setChecked]=useState([]);
 const [,refresh]=useState(0);
 useEffect(()=>{const t=setInterval(()=>refresh(x=>x+1),15000);return()=>clearInterval(t);},[]);
 const now=new Date(),p=props.product;
 const {holds,automation,available,contribution}=preflight({...props,market},now);
 const pending=manualChecks.filter(x=>!checked.includes(x));
 function download(){
  const report={scope:"판매 전 참고용 · 판매 승인 아님",time:now.toISOString(),market,product:p?.name,option:p?.option,
    holds,automation,pending,available,contribution};
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  a.download="sellerflow-preflight.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 }
 return <details className="commerceStation"><summary>첫 판매 전 점검 · {holds.length}건 보류 · 직접 확인 {pending.length}건</summary>
  <p>선택 상품 {p?.name||"없음"} · {p?.option} · 당일 1개 판매 기준</p>
  <label className="stationField">점검할 판매처<select value={market} onChange={e=>{choose(e.target.value);setChecked([]);}}>
   {channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
  <p>입력된 수수료와 견적 기준 가용 {available??0}개 · 건당 예상 기여이익 {contribution==null?"산출 보류":contribution.toLocaleString("ko-KR")+"원"}</p>
  <ul>{holds.map(x=><li key={x}>{x}</li>)}</ul>
  <strong>자동화 별도 확인</strong>
  <ul>{automation.map(x=><li key={x}>{x}</li>)}</ul>
  <p>이 화면에서만 체크해요. 실제 서류·연결 검증이나 판매 승인, 자동 실행으로 이어지지 않아요.</p>
  {manualChecks.map(x=><label style={{display:"block",padding:"8px 0"}} key={x}><input style={{width:"auto"}} type="checkbox" checked={checked.includes(x)} onChange={e=>setChecked(e.target.checked?[...checked,x]:checked.filter(v=>v!==x))}/> {x}</label>)}
  <button className="secondary" onClick={download}>미확인 항목과 점검 결과 받기</button>
 </details>;
}
