import React,{useState} from "react";

export default function WorkspaceAI({scope,global=false}) {
  const [state,setState]=useState({});
  async function analyze(){
    setState({busy:true});
    try{
      const response=await fetch("/api/automation?action=workspace-ai",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope}),signal:AbortSignal.timeout(45000),
      });
      const data=await response.json();
      if(!response.ok || !data.ok)throw Error(data.message || "AI 분석 결과를 확인하지 못했어요.");
      setState({data});
    }catch(error){setState({error:error.message});}
  }
  return <details id={global?"core-ai-panel":"department-ai-panel"} className="panel commerceStation workspaceAI">
    <summary>{global?"통합 AI 점검":"이 업무 AI 점검"}</summary>
    <p className="muted">서버에 저장된 집계를 검토해 위험과 다음 확인 항목을 알려줘요.</p>
    <button className="secondary" disabled={state.busy || !window.SellerFlowRuntime?.enabled} onClick={analyze}>
      {state.busy?"AI 분석·독립 검토 중…":global?"운영 병목 분석":"현재 업무 분석"}
    </button>
    {state.error && <p role="status">{state.error}</p>}
    {state.data && <div className="decisionSignals" role="status">{[["업무 분석",state.data.analysis],["독립 검토",state.data.review]].map(([label,result])=>
      <div key={label}><h3>{label}</h3><p>{result.assessment}</p>
        {!!result.risks.length && <ul>{result.risks.map((item,index)=><li key={index}>{item}</li>)}</ul>}
        {!!result.nextChecks.length && <ol>{result.nextChecks.map((item,index)=><li key={index}>{item}</li>)}</ol>}
      </div>)}</div>}
  </details>;
}
