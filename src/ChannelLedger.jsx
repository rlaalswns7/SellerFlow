import React,{useRef,useState,useEffect} from "react";
import {ledgerTemplate,reconcile} from "./channel-ledger.js";
function save(name,value){
 const a=document.createElement("a");
 a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
 a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
export default function ChannelLedger(props){
 const [data,setData]=useState(null),[error,setError]=useState(""),token=useRef(0);
 const [,refresh]=useState(0);
 useEffect(()=>{if(!data)return;const t=setInterval(()=>refresh(x=>x+1),15000);return ()=>clearInterval(t);},[data]);
 function reset(){token.current++;setData(null);setError("");}
 async function read(e){
  const file=e.target.files?.[0];e.target.value="";reset();const seq=token.current;
  if(!file)return;
  try{
   if(file.size>2000000)throw Error();
   const input=JSON.parse(await file.text());
   if(seq===token.current){if(!input)throw Error();setData(input);}
  }catch{if(seq===token.current)setError("2MB 이하 JSON을 확인하세요.");}
 }
 let result,reason=error;
 if(data)try{result=reconcile(data,props,new Date());}catch(err){reason=err.message;}
 return <details className="commerceStation"><summary>공유 재고·주문·정산 일괄 대조</summary>
  <p>가상 파일만 사용하세요. 여섯 채널의 기초 재고와 이후 주문 내역을 한 번에 계산해요. 파일을 다시 열면 처음부터 재계산해요. 실제 등록·발주·환불은 실행하지 않아요.</p>
  <p>같은 원물을 파는 상품은 pool 코드를 맞추고 units에 차감 단위를 입력하세요. 예를 들어 1kg 단위 재고라면 2kg 상품은 2예요. pools에는 코드(id)와 기존 발주를 뺀 잔량(available)을 적으세요. 누락이 없으면 complete를 true로 바꾸세요.</p>
  <p>당일 배정량 파일은 allocations, 비교 견적은 offers, 공급 근거는 evidence에 넣으면 함께 대조해요. 대체 후보는 전체 수량 기준이며 여러 상품에 동시 배정할 수 있는지는 사람이 확인하세요.</p>
  <button className="secondary" onClick={()=>save("virtual-ledger.json",ledgerTemplate(props.products,new Date()))}>상품별 대조 양식 받기</button>
  <label className="stationField">가상 통합 내역 JSON<input type="file" accept=".json" onChange={read}/></label>
  {reason&&<p role="alert">{reason} · 전체 계산 보류</p>}
  {result&&<><p role="status">주문 {result.orders.length}건 · 중복 제외 {result.duplicates}건 · 확인 {result.issues.length}건</p>
   <ul>{result.issues.map(x=><li key={x}>{x}</li>)}</ul>
   {result.pools.map(x=><p key={x.id}>{x.id} · 공유 잔여 {x.free}단위</p>)}
   {result.balances.map(x=><p key={x.sku}>{x.name} · 주문 차감 {x.used}개 · 채널 잔량 합계 {x.listed}개</p>)}
   <p>감축안은 상품별 한도와 공유 잔량에 맞춰 비례 배분하고 소수점은 버려요. 이미 초과한 주문은 별도로 확인하세요.</p>
   {result.reductions.map(b=>b.rows.filter(r=>r.reduce).map(r=><p key={b.sku+"/"+r.id}>{b.name} · {r.name} {r.current} → {r.target}개 검토</p>))}
   {result.alternatives.map(b=><section key={b.sku}><b>{b.name} · 대체 공급처 검토 {b.required}개 기준</b>
    {b.choices.map(c=><p key={c.row}>{c.name} · 개당 예상 기여이익 {c.contribution}원 · {c.proof}</p>)}
    {b.rejected.map(c=><p key={c.row}>상품 내 견적 {c.row}행 보류 · {c.reason}</p>)}
   </section>)}
   <details><summary>주문별 다음 확인 사항</summary>{result.orders.map(x=><p key={x.key}>{x.key} · {x.task}</p>)}</details>
   <p>예상 입금액은 상품가에서 설정 수수료만 뺀 값이에요. 배송비 수입·쿠폰·추가 공제와 실제 입금은 별도 확인하세요.</p>
   <button className="secondary" onClick={()=>{try{save("virtual-review.json",reconcile(data,props,new Date()));}catch{refresh(x=>x+1);}}}>검토 결과 받기</button></>}
  <button className="secondary" onClick={reset}>대조 내역 지우기</button>
 </details>;
}
