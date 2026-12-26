import DepartmentVisuals from "./DepartmentVisuals.jsx";
import React, { useState } from "react";
import {operationExceptions} from "./operation-feed.js";
import {departments} from "./departments.js";
import AutonomousDiscovery from "./AutonomousDiscovery.jsx";
import { OperationsSummary } from "./CommerceOps.jsx";
import { evaluateOpportunity, marginPolicy } from "./commerce.js";
import { activeApprovals, reviseApprovals, productApprovalKey, supplierApprovalKey } from "./commerce-control.js";


const won = value => `₩${value.toLocaleString("ko-KR")}`;

export default function CommerceCenter({ focusMode,toggleFocus,candidates,monitor,tasks,followTask,orders, products, suppliers, invoices, purchaseBatches, returnCases, settings, setSettings, openPage, canAccess, pushActivity }) {
  const approvals=settings.commerceApprovals ?? {};
  const farms=activeApprovals(approvals.suppliers),items=activeApprovals(approvals.products);
  const admin=settings.currentRole==="관리자";
  const dailyCap=Number(settings.serverDailyCostLimit);
  const capReady=Number.isSafeInteger(dailyCap) && dailyCap>0;
  const shipmentChecks=orders.filter(row=>row.shippingCheckedAt);
  const shippingErrors=shipmentChecks.filter(row=>row.shippingCheckFailed).length;
  const held=orders.filter(row=>row.hold || row.cancelHold).length;
  const blocked=settings.serverAutomationSummary?.blocked ?? [];
  const claims=returnCases.filter(row=>!row.processed && row.reason!=="단순변심").length;
  const exceptions=operationExceptions({held,claims,shippingErrors,blocked}).filter(row=>canAccess(row.target));
  const {pendingSuppliers,pendingProducts}=candidates;
  const pending=candidates.reviewReasons.map(({row,reason})=>
    [row.name,row.option,row.supplier,reason].filter(Boolean).join(" · "));

  function approvePrepared(){
    if(!admin || !pending.length || !window.confirm(`자동발주 권한을 승인할까요? 같은 ID의 이전 승인은 대체됩니다.\n${pending.join("\n")}`))return;
    setSettings(previous=>{
      const current=previous.commerceApprovals ?? {};
      return {...previous,commerceApprovalRequired:true,commerceApprovals:{...current,
        suppliers:reviseApprovals(current.suppliers,pendingSuppliers.map(supplierApprovalKey),true),
        products:reviseApprovals(current.products,pendingProducts.map(productApprovalKey),true),
      }};
    });
    pushActivity("커머스 자동발주 권한",`공급처 ${pendingSuppliers.length}곳 · 상품 ${pendingProducts.length}개 승인`);
  }

  const update=(kind,key,checked)=>{
    if(!admin)return;
    if(checked && !window.confirm("이 항목의 자동발주를 승인할까요? 같은 ID의 이전 승인은 대체됩니다. 기존 예산·수익·주문 검증도 적용됩니다."))return;
    setSettings(prev=>{
      const policy=prev.commerceApprovals ?? {};
      return {...prev,commerceApprovalRequired:true,commerceApprovals:{...policy,[kind]:reviseApprovals(policy[kind],[key],checked)}};
    });
    pushActivity("커머스 자동발주 권한", checked?"항목 승인":"항목 승인 해제");
  };

  const confirmCap=()=>{
    if(!admin || !capReady || !window.confirm(`일일 발주 원가 한도 ${won(dailyCap)}를 승인할까요?`))return;
    setSettings(prev=>({...prev,commerceApprovalRequired:true,commerceApprovals:{...prev.commerceApprovals,dailyCap}}));
    pushActivity("커머스 자동발주 권한", `일일 원가 한도 승인 ${won(dailyCap)}`);
  };

  return <div className="commerceCenter commerceHome">
    <OperationsSummary {...{focusMode,toggleFocus,monitor,tasks,followTask,settings,orders,invoices,purchaseBatches,returnCases,openPage}} />
    <DepartmentVisuals name="커머스 센터" data={{orders,products,suppliers,invoices,purchaseBatches,returnCases,settings}} />
    <section className="panel commerceStation opsExceptions">
      <div className="panelHead"><h2>예외·승인 큐</h2><span>{exceptions.length}개 검토 항목</span></div>
      {exceptions.length ? <ul>{exceptions.map((row,index)=><li key={`${row.key}-${index}`}>
        <button type="button" onClick={()=>openPage(row.target)}>
          <span className="opsPriority" data-priority={row.priority}>{row.priority}</span>
          <span><strong>{row.label}{row.value ? ` ${row.value}건` : ""}</strong>{row.details && <small>{row.details}</small>}</span>
          <span aria-hidden="true">↗</span>
        </button>
      </li>)}</ul> : <p className="muted">현재 표시할 예외가 없어요.</p>}
    </section>
    <section hidden={focusMode} className="panel commerceStation"><div className="panelHead"><h2>AI 부서</h2></div>
    <div className="commerceDepartmentGrid" aria-label="커머스 업무">
      {departments.filter(row=>canAccess(row.name)).map(row=>
        <button key={row.name} className="panel" onClick={()=>openPage(row.name)}>
          <strong>{row.name} ↗</strong><small>{row.subtitle}</small>
        </button>)}
    </div>
    </section>
    {admin && <AutonomousDiscovery settings={settings} setSettings={setSettings} canManage={admin} openPage={openPage} compact />}
    {admin && <details id="core-approvals" className="panel commerceStation">
      <summary>신규 상품·공급처 및 자동발주 권한</summary>
      {pending.length>0 && <>
        <p>현재 조건과 저장된 승인 기록을 비교했어요. 변경된 항목은 원본과 대조한 뒤 결정하세요.</p>
        <ul>{pending.map((line,index)=><li key={index}>{line}</li>)}</ul>
      </>}
      <div className="formActions left">
        <button className="primary" disabled={!capReady || (settings.commerceApprovalRequired && dailyCap===approvals.dailyCap)} onClick={confirmCap}>
          {capReady ? `일일 ${won(dailyCap)} 승인` : "일일 한도를 먼저 설정하세요"}
        </button>
        <button className="secondary" onClick={()=>openPage("설정")}>일일 한도 설정</button>
        <button className="primary" disabled={!pending.length} onClick={approvePrepared}>준비된 공급처·상품 승인 ({pending.length})</button>
      </div>
      <p role="status">{settings.commerceApprovalRequired ? "승인 규칙 사용 중" : "승인 규칙 적용 전 · 첫 승인 시 새 규칙이 적용돼요"}</p>
      <details><summary>개별 권한 확인·해제</summary><div className="settingsGroups">
        <section><h3>상품과 등록된 농장 연결</h3>{products.map(row=>{
          const key=productApprovalKey(row);
          return <label className="checkLine" key={key}><input type="checkbox" disabled={!candidates.eligibleProducts.includes(row) && !items.has(key)} checked={items.has(key)} onChange={e=>update("products",key,e.target.checked)} />{row.name} · {row.option || "기본"} · {row.supplier || "미연결"}</label>;
        })}</section>
        <section><h3>공급처</h3>{suppliers.map(row=>{
          const key=supplierApprovalKey(row);
          return <label className="checkLine" key={key}><input type="checkbox" disabled={!candidates.eligibleSuppliers.includes(row) && !farms.has(key)} checked={farms.has(key)} onChange={e=>update("suppliers",key,e.target.checked)} />{row.name}</label>;
        })}</section>
      </div></details>
      <label className="checkLine"><input type="checkbox" checked={settings.autoShippingLookupReply===true} onChange={e=>{
        if(e.target.checked && !window.confirm("배송조회 위치만 묻는 문의에 공통 안내문을 자동 발송할까요?"))return;
        const value=e.target.checked;
        setSettings(prev=>({...prev,autoShippingLookupReply:value}));
      }} />배송조회 위치 안내 자동답변 승인</label>
    </details>}
  </div>;
}

function ScheduledResearch({settings,setSettings,admin,ready}) {
  const reports=Array.isArray(settings.scheduledResearchReports)?settings.scheduledResearchReports:[];
  const run=settings.lastResearchRun;
  const [index,setIndex]=useState(0);
  const report=reports[index] ?? reports[0];
  const content=report?.market?.text ? Array.from(report.market.text) : [];
  let start=0;
  return <div className="researchFeed">
    <div className="panelHead"><h3>예약 상품 조사</h3>
      <span>{!ready ? "모델 연결 필요" : !settings.scheduledResearchEnabled ? "꺼짐" : run?.status==="running" ? "최근 실행 접수" : "예약 설정됨"}</span>
    </div>
    {run?.date && <p className="muted">최근 예약 실행 {run.date}</p>}
    {run?.status==="interrupted" && <p role="status">예약 조사가 중단됐어요. 중복 실행을 막기 위해 같은 날 다시 요청하지 않아요.</p>}
    {report && <>
      <label className="stationField">조사 결과
        <select value={reports.indexOf(report)} onChange={e=>setIndex(Number(e.target.value))}>
          {reports.map((row,i)=><option key={row.date+"-"+row.productId} value={i}>{row.date} · {row.productName}</option>)}
        </select>
      </label>
      {report.message && <p role="status">{report.message}</p>}
      {report.result && <div className="researchNotes">
        {[[ "상품 분석",report.result.analysis ],[ "독립 검토",report.result.review ]].map(([label,item])=>
          <section key={label}><h4>{label}</h4><p>{item.assessment}</p>
            {(item.risks.length>0 || item.nextChecks.length>0) && <ul>{[...item.risks,...item.nextChecks].map((text,i)=><li key={i}>{text}</li>)}</ul>}
          </section>)}
      </div>}
      {report.market && <section><h4>공개 시장자료</h4>
        <p className="researchSources">{report.market.sources.map(source=>{
          const segment=content.slice(start,source.end).join("");
          start=source.end;
          return <React.Fragment key={source.url+"-"+source.end}>{segment} <a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a></React.Fragment>;
        })}{content.slice(start).join("")}</p>
      </section>}
    </>}
    {admin && <details><summary>예약 조사 설정</summary>
      <p className="muted">서버 예약 실행과 모델 연결이 필요해요. 하루 최대 상품 1개를 분석하고, 모델·공개 검색 비용이 발생할 수 있어요.</p>
      <label className="checkLine"><input type="checkbox" checked={settings.scheduledResearchEnabled===true} onChange={e=>{
        const checked=e.target.checked;
        if(checked&&!window.confirm("하루 최대 상품 한 가지의 모델 분석과 독립 검토를 예약할까요?"))return;
        setSettings(prev=>({...prev,scheduledResearchEnabled:checked}));
      }} />상품 분석·독립 검토 예약</label>
      <label className="checkLine"><input type="checkbox" checked={settings.scheduledPublicResearch===true} onChange={e=>{
        const checked=e.target.checked;
        if(checked&&!window.confirm("상품명과 옵션으로 공개 시장자료를 검색할까요?"))return;
        setSettings(prev=>({...prev,scheduledPublicResearch:checked}));
      }} />공개 시장자료 검색 포함</label>
    </details>}
  </div>;
}

export function ProductResearchWorkspace({products,settings,setSettings}) {
  const admin=settings.currentRole==="관리자";
  const [productId,setProductId]=useState("");
  const [analysis,setAnalysis]=useState({});
  const product=products.find(row=>String(row.id)===productId) ?? products[0];
  const ready=window.SellerFlowRuntime?.getStatus()?.health?.aiConfigured===true;
  const ranked=products.map(row=>({
    product:row,
    result:evaluateOpportunity(row,settings.opportunityEvidence?.[`product-${row.id}`] ?? {},marginPolicy(row,settings)?.reserve ?? NaN),
  })).filter(row=>row.result.score!==null && row.result.reasons.length===0)
    .sort((a,b)=>b.result.score-a.result.score).slice(0,5);

  async function runAnalysis(){
    setAnalysis({busy:true});
    try {
      const response=await fetch("/api/automation?action=product-analysis",{
        method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({productId:String(product.id)}),
      });
      const result=await response.json();
      if(!response.ok || !result.ok)throw Error(result.message || "상품 분석에 실패했습니다.");
      setAnalysis({result});
    }catch(error){setAnalysis({error:error.message});}
  }

  return (
    <section className="panel commerceStation">
      <div className="panelHead"><h2>상품 후보와 AI 교차검토</h2></div>
      {ranked.length ? <ol>{ranked.map(row=><li key={row.product.id}>{row.product.name} · {row.result.score} / 100</li>)}</ol> :
        <p className="muted">평가를 완료하고 수익·판매 조건을 통과한 후보가 여기에 표시돼요.</p>}
      <ScheduledResearch settings={settings} setSettings={setSettings} admin={admin} ready={ready} />
      <details className="manualResearch"><summary>직접 교차검토 실행</summary>
      {product && <div className="formActions left">
        <select aria-label="교차검토 상품" value={String(product.id)} disabled={analysis.busy} onChange={e=>{setProductId(e.target.value);setAnalysis({});}}>
          {products.map(row=><option key={row.id} value={String(row.id)}>{row.name} · {row.option || "기본"}</option>)}
        </select>
        <button className="primary" disabled={!ready || analysis.busy} onClick={runAnalysis}>{analysis.busy?"분석·독립 검토 중…":"상품 AI 교차검토"}</button>
      </div>}
      <p className="muted">{ready ? "상품명·옵션, 원가 계산과 입력한 시장 비교값을 AI에 보내 검토합니다." : "AI 교차검토는 서버에서 분석 모델과 검토 모델을 설정하면 활성화돼요."}</p>
      {analysis.error && <p role="alert">{analysis.error}</p>}
      {analysis.result && <div role="status">{[["상품 분석",analysis.result.analysis],["독립 검토",analysis.result.review]].map(([label,item])=>
        <section key={label}><h3>{label}</h3><p>{item.assessment}</p><ul>{[...item.risks,...item.nextChecks].map((text,index)=><li key={index}>{text}</li>)}</ul></section>)}</div>}
      </details>
    </section>
  );
}

export function SupplierPortalLinks({suppliers,purchaseBatches}) {
  return (
    <details className="panel commerceStation"><summary>공급처 전용 발주 링크</summary>
      <p className="muted">링크는 공급처 이름을 미리 입력해요. 전용 키는 별도로 전달하세요.</p>
      <ul>{suppliers.filter(row=>row.active).map(row=><li key={row.id}><a target="_blank" rel="noreferrer" href={`/supplier.html#supplier=${encodeURIComponent(row.name)}`}>{row.name} 발주 포털 ↗</a></li>)}</ul>
      <ul>{purchaseBatches.filter(batch=>batch.serverCreated && batch.status==="발주완료").slice(0,8).flatMap(batch=>
        batch.suppliers.map(supplier=><li key={JSON.stringify([batch.id,supplier])}>
          <a target="_blank" rel="noreferrer" href={`/supplier.html#supplier=${encodeURIComponent(supplier)}&batch=${encodeURIComponent(batch.id)}`}>{supplier} · {batch.id} 발주서 ↗</a>
        </li>))}</ul>
    </details>
  );
}
