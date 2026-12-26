import {interestReview} from "./local-review.js";
import {AllocationBatch,Offers} from "./BatchPlanning.jsx";
import {auditPack} from "./price-audit.js";
import {evidenceFor} from "./supplier-evidence.js";
import {windowError,windowIssue,reduceStock,timed} from "./stock-window.js";
import {coldProfile,coldIssue} from "./cold-chain.js";
import {referencePreview,skuBasis,quoteIssue,needsPack} from "./quote-basis.js";
import React,{useMemo,useState} from "react";
import {operationsReview,settledResult,unattendedReadiness} from "./operating-decisions.js";

import {useAutomationStatus} from "./useAutomationStatus.js";

const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});
const money = value => Number.isFinite(value) ? value.toLocaleString("ko-KR")+"원" : "자료 필요";
function WholesaleReference({product,record,onChange,day}){
  const [draft,setDraft]=useState(null);
  const [message,setMessage]=useState("");
  const preview=referencePreview(product,draft??record,day);
  function prepare(e){
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    setDraft({...fields,source:"KAMIS",kind:"wholesale",price:Number(fields.price)});
    setMessage("");
  }
  return <details>
    <summary>KAMIS 중도매가격 비교</summary>
    <p>당일 조사한 단위당 가격을 한 번 입력하면 이 상품의 유효한 농장 견적에 함께 표시해요. 공급가와 발주 금액은 바뀌지 않아요.</p>
    <form className="studioForm" onSubmit={prepare} onChange={()=>{setDraft(null);setMessage("");}}>
      {Object.entries({date:"조사일",name:"상품명",variety:"품종",grade:"등급",origin:"원산지",unit:"거래 단위 (예시 10kg)",price:"거래 단위당 가격 (원)"}).map(([k,label])=>
        <label key={k} className="stationField">시세 {label}
          <input name={k} required maxLength={80} type={k==="date"?"date":k==="price"?"number":"text"}
            min={k==="price"?1:undefined} defaultValue={record?.date===day?record[k]:undefined}/>
        </label>)}
      <button type="submit" className="secondary">중량 환산 미리보기</button>
    </form>
    {(draft||record) && <p role="status">{draft?"입력 자료":"저장 자료"} · {preview.reason??("판매 단위 환산 "+money(preview.reference))}</p>}
    {draft && preview.reference && <button type="button" className="secondary" onClick={()=>{
      if(date.format(new Date())!==day){setMessage("조사일을 다시 확인하세요.");return;}
      onChange(draft);setDraft(null);setMessage("참고가만 저장했어요.");
    }}>조사 조건 확인 후 참고가 저장</button>}
    {record && <button type="button" className="secondary" onClick={()=>{onChange(null);setDraft(null);setMessage("참고가를 해제했어요.");}}>참고가 해제</button>}
    {message && <p role="status">{message}</p>}
  </details>;
}
const quoteFields={cost:"공급가 (원)",shipping:"배송비 (원)",stock:"오늘 SKU 출고 가능 수량",shipDays:"출고까지 예상 일수",expectedLoss:"추가 품질 손실 예상 (원)"};
const priority={"중단 검토":0,"품절 검토":1,"근거 보충":2,"판매량 유지":3,"소량 확대 검토":4};

function PriceAudit(){
  const [text,setText]=useState("");
  const lines=text.trim()?text.trim().split(/\r?\n/):[];
  return <details>
    <summary>중량별 판매가·공급가 검산</summary>
    <p>같은 품종·등급·원산지의 한 팩 기준으로 한 줄씩 붙여 넣으세요. 공백이나 탭으로 구분해요.</p>
    <label className="stationField">판매중량 판매가 공급중량 공급가
      <textarea rows={4} maxLength={8000} placeholder={"500g 15000 0.5kg 10000\n1kg 26000 1kg 18000 - 10% 0 500"}
        value={text} onChange={e=>setText(e.target.value)} />
    </label>
    <p>뒤에 주장 이익(모르면 -)을 붙이고, 비용까지 알면 수수료율(%)·별도 배송비·기타 비용 합계도 순서대로 넣으세요. 배송 포함이면 별도 배송비는 0원입니다. 기타 비용에는 포장비와 예상 반품 손실을 포함하세요.</p>
    {lines.length>50?<p role="alert">한 번에 50줄까지 검산할 수 있어요.</p>:<ol aria-live="polite">
      {lines.map((line,i)=>{
        const r=auditPack(line);
        return <li key={i}><strong>{r.issue}</strong>
          {r.weight!=null && <p>{r.weight}g · 비용 차감 전 차액 {money(r.spread)}</p>}
          {r.profit!=null && <p>예상 기여이익 {money(r.profit)} · 판매가 대비 {r.percent.toFixed(2)}%</p>}
        </li>;
      })}
    </ol>}
    <small>검산 전용 · 쿠폰·세금 등 누락 비용과 실제 견적은 따로 확인하세요. 입력값은 저장하거나 발주에 사용하지 않아요.</small>
    {text && <button type="button" className="secondary" onClick={()=>setText("")}>검산 지우기</button>}
  </details>;
}

export default function DecisionCenter(props) {
  const {products,suppliers,orders,invoices,purchaseBatches,returnCases,settings,setSettings,openPage,canAccess}=props;
  const [tick,setTick]=useState(0);
  React.useEffect(()=>{
    const refresh=()=>setTick(t=>t+1);
    const timer=setInterval(refresh,15000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[]);
  const review=useMemo(()=>operationsReview(props),[tick,products,suppliers,orders,invoices,purchaseBatches,returnCases,settings]);
  const {status}=useAutomationStatus();
  const [selection,setSelection]=useState("");
  const [proof,setProof]=useState([]);
  const [proofMessage,setProofMessage]=useState("");
  const revision=React.useRef(0);
  async function readProof(event){
    const file=event.target.files?.[0];
    event.target.value="";
    const token=++revision.current;
    setProof([]);
    setProofMessage("");
    if(!file)return;
    try{
      if(file.size>262144)throw Error();
      const rows=JSON.parse(await file.text());
      if(token!==revision.current)return;
      if(!Array.isArray(rows)||!rows.length||rows.length>500||rows.some(r=>typeof r?.productKey!=="string"||typeof r.supplierId!=="string"))throw Error();
      setProof(rows);
      setProofMessage(rows.length+"행 읽음 · 일치 여부는 각 견적에서 확인하세요.");
    }catch{if(token===revision.current)setProofMessage("자료 형식이나 크기를 확인하세요. 이전 자료를 지웠어요.");}
  }
  const [farm,setFarm]=useState("");
  const [notice,setNotice]=useState("");
  const sorted=review.reviewed.slice().sort((a,b)=>priority[a.action]-priority[b.action] ||
    (b.opportunity.score ?? 0)-(a.opportunity.score ?? 0));
  const chosen=sorted.find(row=>String(row.product.id)===selection) ?? sorted[0];
  const key=`product-${chosen?.product.id}`;
  const observations=settings.supplyObservations?.[key];
  const previousQuote=Array.isArray(observations) && observations.find(row=>row && String(row.supplierId)===farm);
  const formDay=date.format(new Date());
  const cold=coldProfile(chosen?.product,settings);
  const warning=previousQuote && coldIssue(chosen.product,settings,previousQuote,new Date());
  const saved=!warning &&previousQuote && chosen && previousQuote.date===date.format(new Date()) && !quoteIssue(chosen.product,previousQuote)?previousQuote:null;
  const signals=chosen && interestReview(chosen.product,settings.marketObservations?.[key],chosen.demand);
  const actual=chosen?.actual;
  const candidate=review.reviewed.filter(row=>row.action==="소량 확대 검토").sort((a,b)=>b.opportunity.score-a.opportunity.score)[0];
  const exceptions=sorted.filter(row=>priority[row.action]<2);
  const admin=canAccess("판매 채널");

  async function loadReduction(event){
    const file=event.target.files?.[0];
    event.target.value="";
    if(!file)return;
    try {
      if(file.size>16384)throw new Error();
      const row=JSON.parse(await file.text());
      const updated=reduceStock(saved,row,new Date());
      if(!window.confirm(key+" · "+farm+" · 오늘 총 배정량 "+saved.stock+" → "+updated.stock+"개로 반영할까요?"))return;
      setSettings(prev=>{
        const list=prev.supplyObservations?.[key];
        if(!Array.isArray(list) || !list.includes(saved) || date.format(new Date())!==saved.date)return prev;
        return {...prev,supplyObservations:{...prev.supplyObservations,[key]:list.map(q=>q===saved?updated:q)}};
      });
      setNotice("변경 후 표시된 배정량을 확인하세요. 견적이 바뀌면 가져오지 않아요.");
    }catch{setNotice("재고 파일을 적용하지 않았어요. 상품·공급처·당일 총 배정량·갱신 시각을 확인하세요.");}
  }
  function saveQuote(event){
    event.preventDefault();
    if(formDay!==date.format(new Date())){setNotice("날짜가 바뀌어 오늘 배정량을 다시 확인하세요.");return;}
    if(observations!=null && !Array.isArray(observations)){setNotice("견적 목록 형식 확인 필요");return;}
    const values=Object.fromEntries(new FormData(event.currentTarget));
    const quote={...values,productKey:key,source:"supplier",basis:skuBasis(chosen.product),shippingIncluded:values.shippingIncluded==="on",supplierId:farm,date:formDay};
    if(saved?.reducedAt && quote.confirmedAt<=saved.reducedAt)quote.reducedAt=saved.reducedAt;
    if(cold.mode)Object.assign(quote,{coldBasis:cold.basis,packConfirmed:values.packConfirmed==="on"});
    const issue=windowError(quote,new Date()) || quoteIssue(chosen.product,quote) || coldIssue(chosen.product,settings,quote,new Date());
    if(saved && (quote.confirmedAt<saved.confirmedAt || (saved.reducedAt && quote.confirmedAt<=saved.reducedAt && Number(quote.stock)>Number(saved.stock)))){setNotice("이전 재고 확인 시각보다 오래된 견적이에요.");return;}
    if(issue){setNotice(issue);return;}
    setSettings(previous=>({...previous,supplyObservations:{...previous.supplyObservations,
      [key]:[...(previous.supplyObservations?.[key] ?? []).filter(row=>row && String(row.supplierId)!==farm),quote]}}));
    setNotice("오늘 공급 견적을 저장했어요.");
  }
  return <section className="panel commerceStation decisionCenter">
    <div className="panelHead"><h2>운영 판단</h2><span className="muted">가격·원가·판매 추이·공급량 교차 확인</span></div>
    <div className="decisionSignals">
      <span>판매 중단·품절 검토 <strong>{exceptions.length}건</strong></span>
      <span>출고 지연 <strong>{review.late.length}건</strong></span>
      <span>반복 클레임 <strong>{review.claims.length}유형</strong></span>
      <span>자금 부족 추정 <strong>{money(review.cash?.shortfall)}</strong></span>
    </div>
    {!!exceptions.length && <ul>{exceptions.slice(0,5).map(row=><li key={row.product.id}>
      {row.product.name} · {row.action}{row.economics ? ` · 예상 건당 ${money(row.economics.contribution)}` : ""}
    </li>)}</ul>}
    {admin && <AllocationBatch {...{products,suppliers,settings,setSettings}}/>}
    <details id="supply-continuity"><summary>상품별 판단·공급처 비교</summary>
      {chosen ? <>
        <label className="stationField">검토 상품
          <select value={String(chosen.product.id)} onChange={event=>{setSelection(event.target.value);setFarm("");setNotice("");}}>
            {sorted.map(row=><option key={row.product.id} value={String(row.product.id)}>{row.product.name} · {row.action}</option>)}
          </select>
        </label>
        <div className="decisionSignals">
          <span>예상 건당 기여이익 <strong>{money(chosen.economics?.contribution)}</strong></span>
          <span>최저 기준 <strong>{money(chosen.minimum)}</strong></span>
          <span>쿠팡 직전 7일 → 최근 7일 <strong>{chosen.demand.previous}개 → {chosen.units}개</strong></span>
          <span>수요 2배 시 부족 예상 <strong>{chosen.capacity ? chosen.capacity.surgeShortfall+"개" : "자료 필요"}</strong></span>
        </div>
        <p className="muted">기여이익은 입력한 수수료·발주·배송·포장·예상 손실을 반영한 추정치예요. 수요 2배는 현재 연결된 농장과 이 상품에 자금을 배정한 경우를 가정해요.</p>
        <section aria-label="수요 근거 교차 확인" className="petBrief">
          <strong>수요 근거 교차 확인</strong>
          <p>통합검색 {signals.search==null?"미확인":signals.search+"%"} · 쇼핑 클릭 {signals.clicks==null?"미확인":signals.clicks+"%"} · 과거 다음 주 {signals.season??"자료 부족"}</p>
          <p>{signals.reason}</p>
          {signals.baseline!=null && <small>최근 두 주 주문 수량의 주평균 약 {signals.baseline}개 · 주문 누락이나 품절이 있으면 실제 수요와 다를 수 있어요.</small>}
        </section>
        <PriceAudit key={"audit-"+key}/>
        {admin && <Offers key={key} product={chosen.product} {...{suppliers,settings,purchaseBatches}}/>}
        {admin && <WholesaleReference key={JSON.stringify([key,skuBasis(chosen.product),formDay,settings.wholesaleReferences?.[key]])}
          product={chosen.product} day={formDay} record={settings.wholesaleReferences?.[key]}
          onChange={value=>setSettings(prev=>({...prev,wholesaleReferences:{...prev.wholesaleReferences,[key]:value}}))}/>}
        <h3>주 공급처가 오늘 출고를 중단하면?</h3>
        {chosen.backup ? <div role="status">
          <p>최근 7일 일평균의 두 배 · 목표 {chosen.backup.target}개 · 당일 대체 후보 {chosen.backup.count}곳</p>
          {chosen.backup.best ? <>
            <strong>{chosen.backup.best.name} · 잔여 {chosen.backup.best.stock}개</strong>
            {chosen.backup.best.capacity===null ? <p>자금 확인 전에는 대체 가능 수량을 계산하지 않아요.</p> :
             <p><progress aria-label="대체 공급 충족량" max={chosen.backup.target} value={Math.min(chosen.backup.target,chosen.backup.best.capacity)}/> 자금 반영 최대 {chosen.backup.best.capacity}개 · 부족 {chosen.backup.best.shortfall}개</p>}
          </> : <p>조건에 맞는 대체 견적이 없어요. 배정 수량과 주문 마감을 확인하세요.</p>}
          <small>한 곳에 가용 자금을 배정한 가정입니다. 공급처 변경은 별도 승인이 필요하며 자동 전환하지 않습니다.</small>
        </div> : <p>연결 공급처와 최근 판매 수량이 필요합니다.</p>}
        {chosen.searchIssue && <p>검색 추세 보류 · {chosen.searchIssue}</p>}
        {chosen.trend && <p>검색 지표 변화 {chosen.trend.demand ?? "미확인"}{chosen.trend.demand===null?"":"%"} · {chosen.trend.competition ?? "경쟁가 미확인"}</p>}
        {admin && <details><summary>공급처 검수·GAP 자료 대조</summary>
          <p>현재 화면에서만 비교해요. 연락처·주소는 제외하세요. 인증기관 조회나 자동 발주 판단에는 사용하지 않아요.</p>
          <label>당일 공급 근거 (JSON, 최대 500행·256 KiB)<input type="file" accept=".json" onChange={readProof}/></label>
          <button type="button" className="secondary" onClick={()=>{
            const rows=chosen.quotes.map(({supplier})=>({productKey:key,supplierId:String(supplier.id),supplierName:supplier.name,
              date:formDay,basis:skuBasis(chosen.product),producer:"",item:"",parcel:null,inspection:null,notice:null,claims:null,
              gap:{number:"",producer:"",item:"",start:"",end:"",scopeChecked:false}}));
            const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:"application/json"}));
            const a=document.createElement("a");a.href=url;a.download="supplier-check.json";a.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
          }} disabled={!chosen.quotes.length}>현재 상품 견적 양식 받기</button>
          <p>parcel 택배 출고 · inspection 산지 검수 · notice 지연 통보 · claims 보상 조건. 확인은 true, 미충족은 false, 모르면 null로 두세요. GAP은 생산자·품목과 해당 상품의 인증 범위를 직접 대조한 뒤 scopeChecked를 true로 표시하세요.</p>
          <p role="status">{proofMessage}</p>
        </details>}
        {!!chosen.quotes.length && <ol>{chosen.quotes.map(row=><li key={row.supplier.id}>{row.supplier.name} · {row.contribution<chosen.minimum?"최소 이익 미달 · ":""}예상 기여이익 {money(row.contribution)} · 가용 {row.stock}개 (발주·예약 {row.allocated}개 차감) · 예상 출고 {row.days}일
          {admin && proof.length>0 && <p role="status">{evidenceFor(proof,chosen.product,row.supplier,formDay)}</p>}
          {row.margin ? <details>
            <summary>기여이익률 {row.margin.percent.toFixed(2)}% · {row.margin.discount===null?"기준 미달 · 할인 보류":"최대 할인 폭 "+money(row.margin.discount)}</summary>
            <p>1개 판매가 {money(row.margin.price)} − 공급가 {money(row.cost)} {row.margin.shippingIncluded?"(배송 포함)":"− 별도 배송비 "+money(row.shipping)} − 수수료 {money(row.margin.fee)} ({row.margin.feeRate}%) − 기타 비용·손실 대비액 {money(row.margin.reserve)} = {money(row.contribution)}</p>
            <p>최소 기여이익 {money(row.margin.minimum)}{row.margin.floor!==null && " · 할인 후 최저 판매가 "+money(row.margin.floor)}</p>
            <small>판매자 부담 할인 가정입니다. 설정 수수료율만 적용하며 부가세를 따로 더하지 않아요. 포장비·광고비·손실 등 누락된 비용과 수수료 포함 범위를 확인하세요. 실제 순이익이나 가격 변경 지시가 아닙니다.</small>
          </details> : <p>할인 검토 보류 · 배송비 포함 여부와 금액 기준을 확인하세요.</p>}
          {row.comparison && <small> · KAMIS 중량 환산 {money(row.comparison.reference)} · {row.comparison.difference===null?"배송 포함 또는 묶음 포장으로 차액 비교 보류":"공급가 − 시세 "+money(row.comparison.difference)+" (절감액 아님)"}</small>}</li>)}</ol>}
        <h3>운영 질문</h3>
        <dl className="decisionAnswers">
          <div><dt>어떤 상품을 팔까?</dt><dd>{candidate ? `${candidate.product.name} 소량 확대 검토 · ${candidate.opportunity.score}점` : "지금은 확대 기준을 충족한 상품이 없어요."}</dd></div>
          <div><dt>실제로 얼마가 남았나?</dt><dd>{actual ? `${actual.start}~${actual.end} · 정산금에서 별도 비용을 뺀 금액 ${money(actual.net)} · 개당 ${money(actual.perUnit)}` : `실제 정산 자료 필요 · 현재 예상 건당 ${money(chosen.economics?.contribution)}`}</dd></div>
          <div><dt>경쟁자가 늘기 전에 어떤 기회가 있나?</dt><dd>{chosen.trend?.demand>0 && chosen.trend.competition ? `최근 입력한 수요 지표 +${chosen.trend.demand}% · ${chosen.trend.competition} · 소량 검증 후보` : "최근 수요와 경쟁 가격 자료를 함께 확인해야 해요."}</dd></div>
          <div><dt>어느 농장의 손실이 적을까?</dt><dd>{chosen.quotes[0] && chosen.quotes[0].contribution>=chosen.minimum ? `${chosen.quotes[0].supplier.name} · 입력한 품질 손실을 반영한 예상 건당 ${money(chosen.quotes[0].contribution)}` : "최소 이익과 가용 재고를 충족하는 당일 견적이 없어요."}</dd></div>
          <div><dt>주문이 갑자기 늘면 감당할 수 있나?</dt><dd>{chosen.capacity ? `수요 2배 가정 · 최대 ${chosen.capacity.capacity}개 · 부족 예상 ${chosen.capacity.surgeShortfall}개` : "최근 판매량·당일 재고·사용 가능 자금이 필요해요."}</dd></div>
          <div><dt>내가 개입하지 않아도 되나?</dt><dd>{unattendedReadiness(status,settings)}</dd></div>
          <div><dt>늘릴까, 유지할까, 멈출까?</dt><dd>{chosen.action}</dd></div>
        </dl>
        {admin && <details key={`settlement-${key}`}><summary>상품별 실제 정산 입력</summary>
          <p className="muted">같은 상품과 기간 기준으로 정산 입금액과 정산에서 이미 공제된 금액을 제외한 별도 비용을 입력하세요. 포장·반품비는 실제로 따로 지출한 금액만 한 번 반영하고, 예상 손실은 넣지 마세요.</p>
          <form className="studioForm" onSubmit={event=>{
            event.preventDefault();
            const values=Object.fromEntries(new FormData(event.currentTarget));
            if(!settledResult(values)){setNotice("정산 기간과 금액, 판매 수량을 확인하세요.");return;}
            setSettings(previous=>({...previous,productSettlements:{...previous.productSettlements,[key]:values}}));
            setNotice("정산 자료를 저장했어요.");
          }}>
            {Object.entries({start:"정산 시작일",end:"정산 종료일",received:"정산 입금액",costs:"정산 외 비용 합계",units:"정산 수량"}).map(([name,label])=>
              <label className="stationField" key={name}>{label}
                <input name={name} type={name==="start" || name==="end" ? "date" : "number"} min={name==="units"?1:0} required defaultValue={settings.productSettlements?.[key]?.[name]} />
              </label>)}
            <button className="primary">정산 자료 저장</button>
          </form>
        </details>}
        {admin && <details key={key}><summary>당일 농장 견적·재고 안전장치</summary>
          <p className="muted">공급처별 상품 규격을 확인한 후 오늘 배정받은 총 출고 가능 수량을 입력하세요. 안전장치를 켜면 연결된 농장의 당일 견적이 없거나, 원가가 다르거나, 잡힌 주문을 합쳐 재고를 넘길 때 자동발주를 보류해요.</p>
          <label className="checkLine"><input type="checkbox" checked={Boolean(settings.supplyGuard?.[key])} onChange={event=>{
            const enabled=event.target.checked;
            setSettings(previous=>({...previous,supplyGuard:{...previous.supplyGuard,[key]:enabled}}));
          }} />이 상품에 당일 재고 검증 적용</label>
          <label className="stationField">저온 배송 조건
            <select value={settings.coldRequirements?.[key]??""} onChange={e=>{
              const value=e.target.value;
              setSettings(prev=>({...prev,coldRequirements:{...prev.coldRequirements,[key]:value}}));
              setNotice("");
            }}><option value="">상품 정보에서 감지</option><option>냉장</option><option>냉동</option></select>
          </label>
          <p role="status">{cold.mode ? cold.mode+" · 재고 검증 설정과 관계없이 당일 견적과 포장 조건을 확인해요." : "저온 조건 미감지 · 저온 상품이면 직접 지정하세요."} {warning}</p>
          <label className="stationField">공급처
            <select value={farm} onChange={event=>{setFarm(event.target.value);setNotice("");}}>
              <option value="">공급처 선택</option>
              {suppliers.filter(row=>row.active).map(row=><option key={row.id} value={String(row.id)}>{row.name}</option>)}
            </select>
          </label>
          {saved && timed(saved) && <>
            <p role="status">{key} · 공급처 {farm} · 오늘 총 배정 {saved.stock}개 · {windowIssue(saved,new Date()) || "시간 조건 충족"}</p>
            <label>배정량 감소 반영 (JSON)<input type="file" accept=".json" onChange={loadReduction}/></label>
          </>}
          {farm && <form key={JSON.stringify([formDay,farm,cold.basis,skuBasis(chosen.product),saved])} className="studioForm" onSubmit={saveQuote}>
            <p>농장이 확인한 {chosen.product.name} · {chosen.product.option} 1개 기준 견적만 저장하세요. 도매 시세는 제외합니다.</p>
            {needsPack(chosen.product) && <label className="stationField">공급처 포장 구성
              <input required name="supplierPack" maxLength={40} placeholder="예시 2kg 또는 500g × 4팩" defaultValue={saved?.supplierPack??""}/>
              <small>공급처가 확인한 한 판매 단위의 구성을 적어 주세요. 중량만 쓰면 한 팩으로 비교해요.</small>
            </label>}
            {previousQuote && !saved && <p role="status">이전 견적의 날짜 또는 규격·출처가 맞지 않아 값을 불러오지 않았어요.</p>}
            <label><input type="checkbox" name="shippingIncluded" defaultChecked={saved?.shippingIncluded===true}
              onChange={e=>{e.target.form.elements.namedItem("shipping").value=e.target.checked?"0":"";}} />공급가에 배송비 포함 (별도 배송비 0원)</label>
            {Object.entries(quoteFields).map(([name,label])=><label key={name} className="stationField">{label}
              <input type="number" name={name} min={name==="cost"?1:0} step="1" required defaultValue={saved?.[name]} />
            </label>)}
            <p>한국시간 기준으로 재고 만료와 주문 마감 중 먼저 도달한 시각부터 자동발주를 보류해요. 당일 총 배정량에서 발주·예약 수량을 자동으로 빼요.</p>
            {Object.entries({confirmedAt:"오늘 재고 확인",validUntil:"재고 확인 만료",cutoff:"공급처 주문 마감"}).map(([name,label])=>
              <label key={name} className="stationField">{label}<input required type="time" name={name} defaultValue={saved?.[name]??(name==="cutoff"?previousQuote?.cutoff:"")}/></label>)}
            {cold.mode && <>
              <label className="stationField">공급처 확인 배송 방식<select required name="coldMode" defaultValue={saved?.coldMode??""}><option value="">선택</option><option>냉장</option><option>냉동</option></select></label>
              <label className="stationField">출고 후 최대 배송 시간<input required name="transitHours" type="number" min="1" defaultValue={saved?.transitHours}/></label>
              <label className="stationField">포장 보냉 지속시간<input required name="keepHours" type="number" min="1" defaultValue={saved?.keepHours}/></label>
              <label className="stationField">해당 물량 도착 한계일 (한국 기준)<input required name="arrivalBy" type="date" defaultValue={saved?.arrivalBy}/></label>
              <label><input type="checkbox" required name="packConfirmed" defaultChecked={saved?.packConfirmed===true}/>공급처의 해당 온도대 포장 확인</label>
            </>}
            <button className="primary">오늘 견적 저장</button>
          </form>}
        </details>}
        {notice && <p role="status">{notice}</p>}
      </> : <p>공통 상품을 추가하면 판매 판단을 시작해요.</p>}
    </details>
    <div className="formActions left">
      {canAccess("운송장 관리") && <button className="secondary" onClick={()=>openPage("운송장 관리")}>물류 관제</button>}
      {canAccess("CS 관리") && <button className="secondary" onClick={()=>openPage("CS 관리")}>고객 응대</button>}
      {canAccess("정산 분석") && <button className="secondary" onClick={()=>openPage("정산 분석")}>자금 관리</button>}
    </div>
  </section>;
}
