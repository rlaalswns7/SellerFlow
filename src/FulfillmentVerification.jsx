import React,{useState} from "react";

export default function FulfillmentVerification({settings,setSettings}) {
  const [orderId,setOrderId]=useState("");
  const [check,setCheck]=useState({});
  const [fee,setFee]=useState(settings.naverFulfillmentFeeRate ?? "");
  const runtime=window.SellerFlowRuntime;
  async function run(action){
    setCheck({busy:true});
    try{
      const response=await fetch("/api/automation?action="+action,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(action==="naver-fulfillment-preview"?{productOrderId:orderId.trim()}:{}),
        signal:AbortSignal.timeout(25000),
      });
      const result=await response.json();
      if(!response.ok || !result.ok)throw Error(result.message || "검증 결과를 확인하지 못했어요.");
      setCheck({result});
    }catch(error){setCheck({error:error.message});}
  }
  return <details className="panel commerceStation">
    <summary>자동 발주 검증실</summary>
    <p>가상 주문으로 주문 수집부터 농장 접수, 송장 회신까지 점검해요.</p>
    <button className="primary" disabled={check.busy || !runtime?.enabled}
      onClick={()=>run("fulfillment-rehearsal")}>가상 발주 처음부터 검증</button>
    <form className="studioForm" onSubmit={event=>{event.preventDefault();run("naver-fulfillment-preview");}}>
      <label className="stationField">스마트스토어 상품주문번호
        <input value={orderId} onChange={event=>setOrderId(event.target.value)} maxLength={64} required />
      </label>
      <button className="secondary" disabled={check.busy || !runtime?.enabled || !orderId.trim()}>실제 주문 읽기 검증</button>
    </form>
    <label className="stationField">스마트스토어 검증용 주문 수수료 (%)
      <input type="number" min="0" max="99.99" step=".01" value={fee} onChange={event=>setFee(event.target.value)} />
    </label>
    <button className="secondary" disabled={fee==="" || !Number.isFinite(Number(fee)) || Number(fee)<0 || Number(fee)>=100}
      onClick={()=>setSettings(previous=>({...previous,naverFulfillmentFeeRate:Number(fee)}))}>수수료 설정 저장</button>
    <p className="muted">실제 주문 검증은 서버에 저장된 상품·농장·원가 설정을 읽어요.</p>
    {check.busy && <progress aria-label="발주 검증 중" />}
    {check.error && <p role="alert">{check.error}</p>}
    {check.result?.mode==="sandbox" && <div role="status"><p>가상 주문 {check.result.stages.length}단계 통과</p>
      <ol>{check.result.stages.map(stage=><li key={stage.label}>{stage.label}</li>)}</ol></div>}
    {check.result?.mode==="read-only" && <div role="status">
      <p>{check.result.issues.length ? "보류 항목 확인" : "읽기 검증 통과"} · {check.result.id}</p>
      <p>{check.result.product ?? "상품 미연결"} · {check.result.supplier ?? "농장 미연결"} ·
        예상 기여이익 {check.result.estimatedContribution?.toLocaleString("ko-KR") ?? "미확인"}{check.result.estimatedContribution!==null && "원"}</p>
      <ul>{check.result.issues.map(issue=><li key={issue}>{issue}</li>)}</ul>
    </div>}
  </details>;
}
