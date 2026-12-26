import {importDailyClicks,clickReview,seasonComparison,keywordIssue,importDailySearch,periods,searchBasis,searchReview} from "./search-evidence.js";
import {growthPlan} from "./growth-plan.js";
import React,{useEffect,useState} from "react";
import { adReview,marketComparison,overdueDispatches,recurringClaims } from "./commerce-observations.js";
import { marginPolicy } from "./commerce.js";

const won=value=>`₩${value.toLocaleString("ko-KR")}`;

function ProductObservations({products,settings,setSettings,kind,fields,title,children}) {
  const [selection,setSelection]=useState("");
  const product=products.find(row=>String(row.id)===selection) ?? products[0];
  const key=product ? `product-${product.id}` : null;
  const record=settings[kind]?.[key] ?? {};
  function merge(changes){
    setSettings(prev=>({...prev,[kind]:{...prev[kind],[key]:{...prev[kind]?.[key],...changes}}}));
  }
  function setField(field,value) {
    if(kind==="marketObservations" && ["date","source","previous","current","currentEnd"].includes(field)){
      return merge({[field]:value,confirmation:null,pastWeeks:null,...(field==="currentEnd"?periods(value):{})});
    }
    setSettings(prev=>({...prev,[kind]:{...prev[kind],[key]:{...prev[kind]?.[key],[field]:value}}}));
  }
  return <details className="panel commerceStation">
    <summary>{title}</summary>
    {!product ? <p>등록된 상품이 없어요.</p> : <>
      <label className="stationField">분석 상품<select value={String(product.id)} onChange={e=>setSelection(e.target.value)}>
        {products.map(row=><option key={row.id} value={String(row.id)}>{row.name} · {row.option || "기본"}</option>)}
      </select></label>
      <div className="formGrid">{fields.map(([field,label,type="number"])=>
        <label className="stationField" key={field}>{label}
          <input type={type} min={type==="number"?"0":undefined} maxLength={type==="text"?140:undefined} value={record[field] ?? ""}
            onChange={e=>setField(field,e.target.value)} />
        </label>)}</div>
      {children(record,product,merge)}
    </>}
  </details>;
}

function SeasonView({record}){
  const comparison=seasonComparison(record);
  if(!comparison)return null;
  return <section aria-label="지난 두 해 검색 흐름">
    <strong>같은 시기에서 다음 주로 · {comparison.label}</strong>
    {comparison.rows.map(r=><div key={r.end}>
      <p>{r.start} ~ {r.end} → 다음 7일({r.nextEnd}까지) · {r.direction}</p>
      {[[r.same,"같은 주"],[r.next,"다음 주"]].map(([value,label])=><div key={label}>
        {label} <meter min="0" max="700" value={value} aria-label={r.end+" "+label}/> {Number(value.toFixed(5))}
      </div>)}
    </div>)}
    <small>일별 상대 지표의 7일 합계예요. 두 해가 같아도 올해 출하일과 확보 물량은 따로 확인하세요.</small>
  </section>;
}

function SearchPanel({input,product,merge}){
  const [notice,setNotice]=useState("");
  const [pending,setPending]=useState(null);
  const review=searchReview(input,product);
  const clicks=clickReview(input.shoppingClicks,product);
  const isClick=pending?.metric==="shoppingClick";
  const range=periods(input.currentEnd);
  const result=marketComparison(input,product.price);
  const revision=React.useRef(0);
  async function load(event){
    const token=++revision.current;
    const file=event.target.files?.[0];
    event.target.value="";
    if(!file)return;
    setPending(null);
    try{
      if(file.size>512000)throw Error();
      const data=JSON.parse(await file.text());
      if(token!==revision.current)return;
      const group=data?.results?.[0];
      const click=Object.hasOwn(group??{},"keyword");
      const issue=keywordIssue(click?group.keyword:group?.keywords,product);
      if(issue){setNotice(issue+" · 기존 자료는 유지됩니다.");return;}
      const record=(click?importDailyClicks:importDailySearch)(data,product);
      if(!record)throw Error();
      setPending(record);
      setNotice((click?"쇼핑 클릭 그룹 ":"검색어 그룹 ")+String(data.results[0].title??"미표시").slice(0,80)+" · 상품 일치 여부를 확인하세요.");
    }catch{
      if(token!==revision.current)return;
      setNotice("가져오지 못했어요. 최근 마감된 단일 그룹의 연속 일별 자료 14~1,100일을 확인하세요. 기존 자료는 유지됩니다.");
    }
  }
  return <>
    <label className="stationField">네이버 데이터랩 일별 JSON 가져오기
      <input type="file" accept=".json,application/json" onChange={load}/>
    </label>
    <p className="muted">최근 14일을 두 주로 나누어 같은 조회 결과 안에서 비교해요. 통합검색을 교체하면 경쟁가가 초기화돼요. 쇼핑인사이트 키워드별 파일은 클릭 지수만 교체해요. 검색 관심도만으로 판매량이나 제철을 확정하지 않아요.</p>
    <p className="muted">통합검색 일별 자료 한 파일에 재작년 같은 주부터 최근까지 모두 있으면 지난 두 해의 다음 주 흐름도 보여줘요. 쇼핑 클릭·구매 건수와 구분하세요. 2월 29일 마감은 연도 비교에서 제외해요.</p>
    {notice && <p role="status">{notice}</p>}
    {pending && <div>
      {!isClick && <SeasonView record={pending}/>}
      <p>실제 검색어 · {pending.searchWords.join(" / ")}</p>
      <p>{pending.previousStart} ~ {pending.currentEnd} · 직전 합계 {pending.previous} → 이번 합계 {pending.current}</p>
      <button type="button" className="secondary" onClick={()=>{
        if(isClick){
          merge({shoppingClicks:{...pending,confirmation:searchBasis(pending,product)}});
          setPending(null);setNotice("쇼핑 클릭 지수만 반영했어요.");return;
        }
        merge({...pending,confirmation:searchBasis(pending,product),low:"",high:""});
        setPending(null);setNotice("두 주의 검색 지표를 반영했어요. 경쟁가는 따로 확인하세요.");
      }}>{isClick?"쇼핑 분야·상품 확인 후 클릭 지수만 교체":"상품 일치 확인 후 지표 교체 및 경쟁가 초기화"}</button>
      <button type="button" className="secondary" onClick={()=>{setPending(null);setNotice("");}}>가져오기 취소</button>
    </div>}
    {input.shoppingClicks && <section aria-label="쇼핑 클릭 변화">
      <strong>쇼핑 클릭 지수 변화 · {clicks.reason ?? clicks.trend.demand+"%"}</strong>
      {clicks.trend && <p>{input.shoppingClicks.searchWords[0]} · {clicks.windows.previousStart} ~ {clicks.windows.currentEnd}</p>}
      <p>한 파일에서 비교한 두 주의 상대 지수예요. 실제 클릭 수나 판매량은 알 수 없어요.</p>
      {clicks.trend && review.trend && input.currentEnd!==input.shoppingClicks.currentEnd && <p>통합검색과 마감일이 달라요. 기간을 맞춰 확인하세요.</p>}
    </section>}
    {!pending && review.trend && <SeasonView record={input}/>}
    {Array.isArray(input.searchWords) && !keywordIssue(input.searchWords,product) && <p>저장된 검색어 · {input.searchWords.join(" / ")}</p>}
    {range && <p>{range.previousStart} ~ {range.previousEnd} → {range.currentStart} ~ {range.currentEnd}</p>}
    <label className="checkLine"><input type="checkbox" checked={Boolean(range && input.confirmation===searchBasis(input,product))}
      disabled={!range} onChange={e=>merge({confirmation:e.target.checked?searchBasis(input,product):null})}/>
      이 상품의 같은 검색어·조회 조건에서 나온 두 주의 지표임을 확인</label>
    <div className="stationReadout">
      <div><span>검색 지표 변화</span><strong>{review.reason ?? review.trend.demand+"%"}</strong></div>
      <div><span>현재 등록가 비교</span><strong>{result.competition ?? "최저·최고가 입력 필요"}</strong></div>
    </div>
  </>;
}

export function MarketSignals(props) {
  return <ProductObservations {...props} kind="marketObservations" title="검색 추세 · 경쟁가 비교"
    fields={[["source","수요 지표 출처","text"],["date","자료 확인일","date"],["currentEnd","이번 7일 종료일","date"],["previous","직전 기간 검색 지표"],["current","이번 기간 검색 지표"],["low","동일 규격 최저가 (원)"],["high","동일 규격 최고가 (원)"],["season","계절·날씨·명절 메모","text"]]}>
    {(input,product,merge)=><SearchPanel key={JSON.stringify([product.id,product.name,product.variety,product.option,product.origin,product.grade,product.weight])} {...{input,product,merge}}/>}
  </ProductObservations>;
}

export function GrowthReview(props) {
  const plan=growthPlan(props);
  return <>
    <section className="panel commerceStation"><h2>이번 주 먼저 볼 상품</h2>
      <p className="muted">최근 7일과 직전 7일의 쿠팡 판매 수량을 비교해요. 취소·보류·클레임을 제외한 저장 기록 기준입니다. 가격 충격은 판매가 5% 하락과 원가 10% 상승을 함께 가정해요.</p>
      {!plan.length && <p>활성 상품을 연결하면 자동으로 비교해요.</p>}
      {plan.slice(0,5).map((row,i)=><article className="petBrief" key={i}>
        <strong>{row.name} {row.option} · {row.step}</strong>
        {row.backup && <p>오늘 견적 기준 · {row.backup.supplier} 전환 시 건당 {won(row.backup.gain)} 개선 예상 · 계약과 출고 조건 확인 후 결정</p>}
        <p>판매 {row.previous}개 → {row.current}개　·　14일 내 주문 중 클레임 {row.claims}건</p>
        <div className="stationReadout">{[["예상 건당 이익",row.contribution],["가격 충격 후",row.stress],["광고 기여이익 추정",row.adNet],["최근 30일 내 종료 정산 손익",row.net]].map(([label,n])=>
          <div key={label}><span>{label}</span><strong>{n==null?"자료 없음":won(n)}</strong></div>)}</div>
      </article>)}
      <small>광고는 저장한 리포트 기간에 주문당 1개를 가정해요. 정산과 기간이 다를 수 있어요. 추천은 가격이나 광고를 변경하지 않아요.</small>
    </section>
    <AdReview {...props}/></>;
}
function AdReview(props) {
  return <ProductObservations {...props} kind="growthObservations" title="광고 손익 · 상품 페이지 점검"
    fields={[["period","광고 리포트 기간","text"],["spend","광고비 (원)"],["orders","광고 기여 주문 (건)"],["revenue","해당 주문 판매액 (원)"],["keyword","검증한 검색어","text"],["creative","대표 이미지·상세페이지 개선 사항","text"],["promotion","확인한 노출 프로모션","text"]]}>
    {(input,product)=>{
      const policy=marginPolicy(product,props.settings);
      const result=adReview(input,product,policy,props.settings.serverMinContribution);
      return <>
        <div className="stationReadout">
          <div><span>광고비 반영 추정 기여이익</span><strong>{result ? won(result.result) : "광고 집행·비용 자료 확인 필요"}</strong></div>
          <div><span>광고수익률</span><strong>{result?.roas != null ? `${Math.round(result.roas)}%` : "—"}</strong></div>
        </div>
        {result && <p>해당 기간 최소 이익 기준 광고비 상한 {won(result.ceiling)} · {result.targetRoas==null?"광고 확대 보류":"필요 광고수익률 약 "+result.targetRoas+"%"} · {result.meetsFloor?"기준 충족":"기준 미달"}</p>}
        <p className="muted">한 주문에 상품 1개가 판매된 경우의 추정이에요. 매입·배송·수수료·설정한 비용을 반영해요.</p>
      </>;
    }}
  </ProductObservations>;
}

export function DispatchWatch({orders,invoices,purchaseBatches}) {
  const rows=overdueDispatches(orders,invoices,purchaseBatches);
  return <details className="panel commerceStation">
    <summary>농장 출고 예정일 경과 · {rows.length}건</summary>
    {rows.length ? <ul>{rows.slice(0,20).map(row=><li key={row.id}><strong>{row.id} · {row.product}</strong><p>{row.supplier} · 예정 {row.shipDate} · {row.issue}</p></li>)}</ul> : <p>확정 출고일을 넘긴 미등록 주문이 없어요.</p>}
  </details>;
}

export function ClaimPatterns({returnCases}) {
  const rows=recurringClaims(returnCases);
  return <details className="panel commerceStation">
    <summary>반복 CS 원인 · 최근 30일</summary>
    {rows.length ? <ul>{rows.slice(0,15).map(row=><li key={row.key}>{row.product} · {row.supplier || "농장 미확인"} · {row.reason} <strong>{row.count}건</strong></li>)}</ul> : <p>같은 상품·농장·사유의 쿠팡 클레임이 2건 이상인 기록이 없어요.</p>}
  </details>;
}

export function AutomationAudit({settings,openPage}) {
  const [server,setServer]=useState(null);
  useEffect(()=>{
    if(!window.SellerFlowRuntime?.enabled)return;
    const controller=new AbortController();
    async function load(){
      try{
        const r=await fetch("/api/automation?action=status",{signal:controller.signal,credentials:"same-origin"});
        const data=await r.json();
        if(!controller.signal.aborted)setServer(r.ok && data.ok ? data : {error:true});
      }catch{if(!controller.signal.aborted)setServer({error:true});}
    }
    load();
    return ()=>controller.abort();
  },[]);
  const summary=server?.summary ?? settings.serverAutomationSummary;
  const failures=(server?.jobs ?? []).filter(job=>["failed","needs_review"].includes(job.status));
  return <section className="panel commerceStation" id="commerce-audit">
    <div className="panelHead"><h2>감사·품질관리 센터</h2><button className="secondary" onClick={()=>openPage("운영 센터")}>운영 센터</button></div>
    <p>최근 서버 검증 보류 {summary?.blockedCount ?? "—"}건 · 서버 작업 실패·확인 {server?.jobs ? failures.length : "—"}건</p>
    {server?.error && <p role="status">최신 서버 기록을 불러오지 못했어요.</p>}
    {summary?.checkedAt && <p className="muted">최근 검증 {new Date(summary.checkedAt).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})}</p>}
    {(failures.length>0 || summary?.blocked?.length>0) && <ul>
      {failures.slice(0,5).map(job=><li key={job.id}>{job.kind} · {job.result?.message || "서버 작업 확인 필요"}</li>)}
      {(summary?.blocked ?? []).slice(0,5).map((row,i)=><li key={row.id+i}>{row.id} · {row.issues.join(" · ")}</li>)}
    </ul>}
  </section>;
}
