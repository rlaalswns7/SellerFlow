import React,{useState,useRef,useEffect} from "react";
import {allocationBatch,allocationTemplate,channelPlan} from "./batch-planning.js";
import {channels} from "./channel-support.js";
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
function download(name,data){
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}
export function AllocationBatch({products,suppliers,settings,setSettings}){
 const [pending,setPending]=useState(null),[message,setMessage]=useState("");
 const token=useRef(0);
 async function load(e){
   const seq=++token.current,file=e.target.files?.[0];
   e.target.value="";setPending(null);setMessage("");
   if(!file)return;
   try{
     if(file.size>512000)throw Error("500KB 이하 파일을 선택하세요.");
     const data=await file.text();
     if(seq!==token.current)return;
     let rows;try{rows=JSON.parse(data);}catch{throw Error("JSON 형식 확인");}
     const plan=allocationBatch(rows,products,suppliers,settings,new Date());
     setPending({...plan,rows,products,suppliers});
   }catch(err){if(seq===token.current)setMessage(err.message+" · 전체 미반영");}
 }
 const stale=pending&&(pending.before!==settings.supplyObservations||pending.products!==products||pending.suppliers!==suppliers);
 function apply(){
   if(!pending||stale)return;
   try{
     const plan=allocationBatch(pending.rows,products,suppliers,settings,new Date());
     setSettings(prev=>prev.supplyObservations===plan.before?{...prev,supplyObservations:plan.next}:prev);
     setMessage("반영 요청 "+plan.changes.length+"건 · 견적이 변경되면 적용하지 않아요. 저장 상태를 확인하세요.");
   }catch(err){setMessage(err.message+" · 전체 미반영");}
   setPending(null);
 }
 return <details className="commerceStation"><summary>여러 공급처 배정량 일괄 검토</summary>
   <p>당일 견적에서 상품과 공급처를 채워요. 변경할 행만 남기고 at에 한국시간 시각(HH:mm), total에 발주분을 포함한 당일 총량을 적으세요. 증량은 개별 견적에서 확인하세요.</p>
   <button className="secondary" onClick={()=>{
    const rows=allocationTemplate(products,suppliers,settings,day.format(new Date()));
    if(rows.length)download("allocation.json",rows);else setMessage("오늘 확인한 공급 견적이 없어요.");
   }}>당일 배정량 양식 받기</button>
   <label className="stationField">배정량 일괄 JSON<input type="file" accept=".json" onChange={load}/></label>
   {message&&<p role="status">{message}</p>}
   {pending&&<><ul>{pending.changes.map((r,i)=><li key={i}>{r.label} · {r.from} → {r.to}개 · {r.at}</li>)}</ul>
   {stale&&<p>상품이나 견적이 바뀌었어요. 다시 불러오세요.</p>}
   <button className="primary" disabled={!!stale} onClick={apply}>검토한 {pending.changes.length}건 반영</button>
   <button className="secondary" onClick={()=>setPending(null)}>일괄 검토 취소</button></>}
 </details>;
}
export function ChannelPlan({product,products,suppliers,settings,purchaseBatches}){
 const [targets,setTargets]=useState({}),[tick,setTick]=useState(0);
 useEffect(()=>{const t=setInterval(()=>setTick(n=>n+1),15000);return ()=>clearInterval(t);},[]);
 const compute=()=>channelPlan(product,products,suppliers,settings,purchaseBatches,targets,new Date());
 const plan=compute();
 return <details className="commerceStation"><summary>마켓별 재고 배분 검토</summary>
  <p>{product.name} · {product.option} · 당일 견적에서 발주·예약분을 뺀 수량을 기준으로 계산해요. 검토할 마켓만 입력하세요. 0도 별도 수량으로 기록해요.</p>
  <div className="formGrid">{channels.map(c=><label className="stationField" key={c.id}>{c.name} 배정안
   <input type="number" min="0" step="1" value={targets[c.id]??""} onChange={e=>setTargets({...targets,[c.id]:e.target.value})}/></label>)}</div>
  <p role="status">가용 {plan.available}개 · 배정 합계 {plan.total}개</p>
  {plan.issues.length>0&&<p>{plan.issues.join(" · ")}</p>}
  <p>선택 상품의 내부 검토용이에요. 기존 마켓 재고나 다른 상품과 공유하는 물량은 별도 확인하세요. 재고 예약·등록·전송은 실행하지 않아요.</p>
  <button className="secondary" disabled={!plan.draft} onClick={()=>{
    const current=compute();
    if(current.draft&&current.available===plan.available)download("channel-review.json",current.draft);
    else setTick(tick+1);
  }}>상품 상세·배정안 JSON 받기</button>
  <button className="secondary" onClick={()=>setTargets({})}>배정안 지우기</button>
 </details>;
}

import {offerReview,offerTemplate} from "./batch-planning.js";
export function Offers({product,suppliers,settings,purchaseBatches}){
 const [rows,setRows]=useState(null),[error,setError]=useState("");
 const request=useRef(0);
 async function read(e){
   const seq=++request.current,file=e.target.files?.[0];
   e.target.value="";setRows(null);setError("");
   if(!file)return;
   try{
     if(file.size>512000)throw Error();
     const data=JSON.parse(await file.text());
     if(!Array.isArray(data)||!data.length||data.length>500)throw Error();
     if(seq===request.current)setRows(data);
   }catch{if(seq===request.current)setError("500KB 이내의 견적 JSON 배열 1~500행을 확인하세요.");}
 }
 const result=rows&&offerReview(rows,product,suppliers,settings,purchaseBatches,new Date());
 return <details><summary>여러 농장 견적 파일 비교</summary>
   <p>등록된 공급처를 채운 양식에서 비교할 행만 남기세요. 가격·운임·예상 손실은 원 단위, 재고는 당일 총량, 시각은 한국시간 HH:mm입니다. 배송비 포함이면 shippingIncluded에 true, shipping에 0을 입력하세요.</p>
   <button className="secondary" disabled={!suppliers.some(s=>s.active)} onClick={()=>download("supplier-offers.json",offerTemplate(product,suppliers,settings,day.format(new Date())))}>공급처 견적 양식 받기</button>
   <label className="stationField">공급처 견적 JSON<input type="file" accept=".json" onChange={read}/></label>
   {error&&<p role="status">{error}</p>}
   {result&&<><p role="status">비교 가능 {result.accepted.length}건 · 보류 {result.rejected.length}건</p>
    <p>파일 안의 조건만 가정한 비교예요. 저장된 견적이나 발주처는 변경하지 않아요.</p>
    <ol>{result.accepted.map(r=><li key={r.row}>{r.name} · 예상 건당 기여이익 {r.contribution.toLocaleString("ko-KR")}원 · 가용 {r.stock}개 · 출고까지 {r.days}일</li>)}</ol>
    <ul>{result.rejected.map(r=><li key={r.row}>{r.row}행 · {r.reason}</li>)}</ul>
    <button className="secondary" onClick={()=>setRows(null)}>견적 비교 지우기</button></>}
 </details>;
}
