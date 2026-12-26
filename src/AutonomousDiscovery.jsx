import React from "react";

export default function AutonomousDiscovery({settings,setSettings,canManage,openPage,compact=false}) {
  const report=(settings.scheduledResearchReports ?? []).find(row=>row.discovery);
  const briefing=(settings.scheduledResearchReports ?? []).find(row=>row.brief);
  const enabled=settings.scheduledResearchEnabled===true && settings.autonomousDiscoveryEnabled===true;
  const healthy=window.SellerFlowRuntime?.getStatus()?.health?.aiConfigured===true;
  const run=settings.lastResearchRun;
  function toggle(){
    if(!enabled && !window.confirm("서버 예약 실행에서 하루 한 번 AI가 시장 조사와 운영 브리핑을 만들도록 설정할까요? 모델과 검색 사용량에 따라 비용이 발생할 수 있어요."))return;
    setSettings(previous=>({...previous,
      scheduledResearchEnabled:enabled?previous.scheduledResearchEnabled:true,
      autonomousDiscoveryEnabled:!enabled,
    }));
  }
  return <section className="panel commerceStation">
    <div className="panelHead"><h2>AI가 먼저 고른 판매 후보</h2>
      {canManage && compact && <button className="secondary" type="button" onClick={toggle}>{enabled?"자동 후보 발굴 끄기":"자동 후보 발굴 켜기"}</button>}
    </div>
    {canManage && compact && settings.scheduledResearchEnabled && <button className="secondary" onClick={()=>{
      if(!settings.scheduledCopyEnabled && !window.confirm("상품명과 원산지·구성·보관·배송 정보를 모델에 보내 하루 최대 1건의 소개 초안을 만들까요? 추가 비용이 발생할 수 있어요. 게시 전에는 직접 검토합니다."))return;
      setSettings(s=>({...s,scheduledCopyEnabled:!s.scheduledCopyEnabled}));
    }}>{settings.scheduledCopyEnabled?"소개 자동 초안 끄기":"소개 자동 초안 켜기"}</button>}
    {!healthy && <p className="muted">서버와 AI 모델 연결이 필요해요.</p>}
    {enabled && healthy && !report && <p className="muted">예약 작업이 실행되면 여기에 조사 결과가 나타나요.</p>}
    {enabled && run?.status==="failed" && <p role="status">최근 예약 조사 실패 · 다음 예약 실행과 모델 설정을 확인하세요.</p>}
    {briefing && compact && <details><summary>AI 운영 브리핑 · {briefing.date}</summary>
      {[["운영 분석",briefing.brief.analysis],["독립 검토",briefing.brief.review]].filter(([,row])=>row)
        .map(([label,row])=><div key={label}><strong>{label}</strong><p>{row.assessment}</p>
          <ul>{[...(row.risks ?? []),...(row.nextChecks ?? [])].map((item,index)=><li key={index}>{item}</li>)}</ul>
        </div>)}
    </details>}
    {report && compact && <p>최근 후보 조사 {report.date} · <button className="secondary" onClick={()=>openPage("AI 상품 발굴 센터")}>후보 검토</button></p>}
    {report && !compact && <div className="opsResearch">
      <p className="muted">최근 조사 {report.date}</p>
      <p>{report.discovery.text}</p>
      <ul>{(report.discovery.sources ?? []).filter(source=>/^https:\/\//i.test(source.url)).map((source,index)=>
        <li key={index}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>)}</ul>
      {canManage && <button className="secondary" type="button" onClick={()=>openPage("AI 채널 운영 센터")}>승인할 상품 준비</button>}
    </div>}
  </section>;
}
