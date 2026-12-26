import React,{useState} from 'react'
import * as XLSX from 'xlsx-js-style'
import {products,offers,reason,estimate,samples,market,demo,batch,csvDemo} from './field.js'
import './field.css'
const won=n=>n==null?'확인 필요':n.toLocaleString('ko-KR')+'원'
const tabs=['공급처 비교','경쟁 분석','상세페이지','발주 검토']
function save(blob,name){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function excel(groups,name){
 const book=XLSX.utils.book_new()
 for(const [title,rows] of Object.entries(groups)){
  if(!rows.length)continue
  const sheet=XLSX.utils.json_to_sheet(rows)
  sheet['!cols']=Object.keys(rows[0]).map(()=>({wch:20}))
  XLSX.utils.book_append_sheet(book,sheet,title)
 }
 save(new Blob([XLSX.write(book,{type:'array',bookType:'xlsx'})]),'가상_'+name+'.xlsx')
}
function poster(p,o){
 const c=document.createElement('canvas');c.width=800;c.height=1360
 const ctx=c.getContext('2d')
 const i=products.indexOf(p)
 const colors=['#ad302b','#733e59','#164759']
 const g=ctx.createLinearGradient(0,0,750,850)
 g.addColorStop(0,colors[i]);g.addColorStop(1,'#141a26')
 ctx.fillStyle=g;ctx.fillRect(0,0,800,1360)
 function line(t,y,size,color='#fff'){
  ctx.fillStyle=color;ctx.font='bold '+size+'px sans-serif';ctx.fillText(t,54,y,690)
 }
 line('SELLERFLOW    /    가상 상품 시안    0'+(i+1),85,25,'#ffdfa8')
 line(['한 알씩 꺼내는 부사','구워 먹는 호박고구마','한 팩씩 꺼내는 고등어'][i],205,64)
 line(p.origin+'   ·   '+p.grade+'   ·   '+p.weight,280,36)
 function oval(x,y,rx,ry,angle,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,Math.PI*2);ctx.fill()
 }
 oval(400,635,224,18,0,'#070b1840')
 const fill=ctx.createLinearGradient(320,326,450,610)
 fill.addColorStop(0,['#ffb454','#e59782','#499cba'][i])
 fill.addColorStop(0.6,['#ef4538','#a1425d','#9dd9de'][i])
 fill.addColorStop(1,['#940e20','#58112a','#ecf8ef'][i])
 if(i===0){
  oval(405,381,9,54,.22,'#483226');oval(463,348,62,19,-.36,'#b5c976')
  for(const side of [-1,1])oval(400+side*49,497,103,127,side*.35,fill)
  oval(309,445,14,36,.65,'#fff8d796')
 }else if(i===1){
  oval(370,470,214,88,-.48,fill)
  oval(460,534,176,78,-.24,fill)
  oval(351,562,69,75,.1,'#ffd575');oval(350,561,60,66,.1,'#eca73e')
  for(let n=0;n<16;n++)oval(335+Math.cos(n*4)*40,560+Math.sin(n)*45,3,4,0,'#ffe298')
 }else{
  ctx.fillStyle='#5799b0';ctx.beginPath();ctx.moveTo(530,490);ctx.lineTo(665,395);ctx.lineTo(650,490);ctx.lineTo(665,582);ctx.fill()
  oval(380,490,202,105,0,fill)
  for(let j=0;j<6;j++)oval(340+34*j,432,8,30,-.4,'#123e5966')
  oval(247,473,16,16,0,'#143248');oval(242,469,5,5,0,'white')
 }
 line('일러스트 예시  /  실물 사진 확인 전',695,24,'#ffdfa8')
 ctx.fillStyle='#fff9ed';ctx.fillRect(0,740,800,620)
 ;[['구성',p.variety+'  '+p.weight+'  ·  '+p.size],['배송',p.temp+' 배송 예정  ·  '+o.combined],['구매 전 확인','원산지 증빙과 출고 일정을 확인하세요.']].forEach(([a,b],j)=>{
 line(a,830+j*165,26,colors[i]);line(b,892+j*165,36,'#232433')
 })
 line('판매용 사용 금지   /   예시 정보',1310,22,colors[i])
 return c
}
export default function Field(){
 const [i,choose]=useState(0)
 return <div className="sf34"><div className="fline"><strong>FLOW　/　35　 ·　 가상 실습</strong><span>외부 연결 없음 · 새로 열면 초기화</span></div>
 <div className="fline"><h2>산지에서 발주까지</h2><select aria-label="품목 선택" value={i} onChange={e=>choose(+e.target.value)}>{products.map((p,j)=><option key={j} value={j}>{p.name} · {p.weight}</option>)}</select></div>
 {products.map((p,j)=><div key={p.sku} hidden={i!==j}>{i===j&&<Session key={i} p={p} i={i}/>}</div>)}
 </div>
}
function Session({p,i}){
 const [step,go]=useState(0),[v,refresh]=useState(0),[price,setPrice]=useState(p.price),[fee,setFee]=useState(10),[id,pick]=useState(p.sku+'0')
 const [filter,F]=useState(''),[exclude,E]=useState(''),[stock,S]=useState(false),[sort,T]=useState('total'),[vendor,V]=useState('')
 const upload=React.useRef(0);const [rows,setRows]=useState(demo(p)),[err,error]=useState(''),[run,start]=useState(false),[multi,mix]=useState(false)
 const all=offers(p,v),o=all.find(a=>a.id===id)
 const calc=a=>estimate(a,+price,fee===''?NaN:+fee)
 const value=calc(o),ok=value?.contribution>0&&!reason(p,o)
 const visible=all.filter(a=>{
  const s=[a.name,a.variety,a.grade,a.size,a.weight,a.supplier].join(' ')
  return s.includes(filter.trim())&&(!vendor||a.supplier===vendor)&&(!stock||!reason(p,a))&&!exclude.split(/[,，]/).some(t=>t.trim()&&s.includes(t.trim()))
 }).sort((a,b)=>Number(!!reason(p,a))-Number(!!reason(p,b))||(sort==='total'?(calc(a)?.purchaseCost??Infinity)-(calc(b)?.purchaseCost??Infinity):a.cost-b.cost))
 const m=market(samples(i),'2026-12-20')
 const alt=products[(i+1)%3],extra={p:alt,o:offers(alt,v)[id.endsWith('0')?1:0]}
 const result=batch(p,o,rows,multi?extra:null)
 const csv='line,sku,qty,state\n'+demo(p).map(r=>[r.line,r.sku,r.qty,r.state].join(',')).join('\n')
 const exportOrders=()=>{
  const groups={}
  for(const r of result.ready)(groups[r.supplier]??=[]).push({가상주문:r.line,상품:r.item,규격:r.weight,구성:r.size,수량:r.qty,배송:r.temp,상태:'미전송 초안'})
  excel(groups,'발주서')
 }
 const cards=items=><div className="fcards">{items.map(([a,b])=><div key={a}><small>{a}</small><b>{b}</b></div>)}</div>
 return <>
 <div className="ftabs">{tabs.map((t,j)=><button key={t} aria-pressed={step===j} onClick={()=>go(j)}>0{j+1}　{t}</button>)}</div>
 <p>{p.variety} · {p.grade} · {p.size}　 /　{p.temp}　 /　{p.sku}　 /　선택한 공급처 {o.supplier}</p>
 {step===0&&<>
 {cards([['공급가',won(o.cost)],['포장·배송 포함',won(value?.purchaseCost)],['손실 충당액',won(o.loss)],['건당 예상 기여이익',won(value?.contribution)]])}
 <div className="fin"><label>판매가(원)<input type="number" value={price} onChange={e=>{setPrice(e.target.value);start(false)}}/></label><label>수수료(%)<input type="number" value={fee} onChange={e=>{setFee(e.target.value);start(false)}}/></label><label>검색<input placeholder="품종, 규격 등" value={filter} onChange={e=>F(e.target.value)}/></label><label>제외어<input placeholder="쉼표로 구분" value={exclude} onChange={e=>E(e.target.value)}/></label></div>
 <div className="fline"><select aria-label="공급처" value={vendor} onChange={e=>V(e.target.value)}><option value="">전체 공급처</option>{[...new Set(all.map(a=>a.supplier))].map(x=><option key={x}>{x}</option>)}</select>
 <select aria-label="정렬" value={sort} onChange={e=>T(e.target.value)}><option value="total">포장·배송 포함순</option><option value="cost">공급가순</option></select>
 <label><input type="checkbox" checked={stock} onChange={e=>S(e.target.checked)}/> 선택 가능만</label>
 <button onClick={()=>{refresh(1-v);start(false)}}>가상 가격표 {v?'복원':'갱신'}</button></div>
 <p>표 {v+1} · 견적 4건 / 시세 1건 · 표시 {visible.length}건 · 1개 단독 배송 기준, 세금·광고비 제외</p>
 <div className="fscroll"><table><thead><tr>{['공급처 / 구분','등급 · 규격','공급가','포장 + 배송','재고','기여이익','판정'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{visible.map(a=><tr key={a.id}><td>{a.supplier}<br/>{a.combined||a.basis}</td><td>{a.grade} · {a.weight}<br/>{a.size}</td><td>{won(a.cost)}</td><td>{a.ship==null?'미확인':won(a.pack)+' + '+won(a.ship)}</td><td>{a.stock??'—'}</td><td>{reason(p,a)?'—':won(calc(a)?.contribution)}</td><td>{reason(p,a)||<button aria-pressed={a.id===id} onClick={()=>{pick(a.id);start(false)}}>{a.id===id?'선택됨':'선택'}</button>}</td></tr>)}</tbody></table></div>
 {!visible.length&&<p>검색 조건을 바꿔 보세요. 기존 선택은 유지됩니다.</p>}
 {!ok&&<p role="alert">가격·수수료 또는 이익 확인 필요 · 발주 초안 보류</p>}
 </>}
 {step===1&&<>
 {cards([['표본 판정',m.level],['고유 판매자',m.sellers+'곳'],['중복 노출',m.valid.length-m.sellers+'건'],['로켓프레시 표시',m.fresh+'건']])}
 <p>가상 표본 8건 · 2026.12.20 기준 · 리뷰 1천 이상 또는 프레시가 절반 이상이면 경쟁 높음. 실제 매출이나 진입 성공을 예측하지 않습니다.</p>
 {m.bins.map((b,j)=><div className="fbar" key={j}><span>{['0~20','21~99','100~999','1,000 이상'][j]}</span><progress max="8" value={b}/>{b}건</div>)}
 <div className="fscroll"><table><thead><tr><th>순위</th><th>판매자</th><th>리뷰</th><th>월 구매 표시</th><th>최근 리뷰</th></tr></thead><tbody>{m.valid.slice(0,5).map((r,j)=><tr key={r.id}><td>{j+1}</td><td>{r.seller}</td><td>{r.reviews}</td><td>{r.buy}+</td><td>{r.date}</td></tr>)}</tbody></table></div>
 <button onClick={()=>excel({표본:m.valid},'경쟁표본')}>가상 표본 엑셀 저장</button>
 </>}
 {step===2&&<div className="fposter"><img alt="가상 상품 상세 시안" src={poster(p,o).toDataURL()}/><div><h3>상세페이지 자동 구성</h3>
 {['첫 화면 · '+p.variety+'의 이용 장면과 구성','산지 · '+p.origin+' 표시 증빙 확인 필요','규격 · '+p.weight+' / '+p.size,'배송 · '+p.temp+' / '+o.combined,'사진 · 실제 상품 및 사용권 확인 필요'].map(t=><p key={t}>{t}</p>)}
 <p>확인되지 않은 당도, 한정 수량, 당일 출고 문구는 생략했어요. 예시 그림만 사용하며 게시 기능은 꺼져 있어요.</p>
 <button onClick={()=>poster(p,o).toBlob(b=>save(b,'가상_'+p.name+'.png'))}>시안 PNG 저장</button></div></div>}
 {step===3&&<>
 <div className="fline"><button onClick={()=>{upload.current++;mix(!multi);start(false);error('');setRows(demo(p).map((r,j)=>!multi&&j<5?{...r,sku:alt.sku}:r))}}>{multi?'단일 품목으로 복원':'두 공급처 예시 적용'}</button>
 <button onClick={()=>save(new Blob(['\uFEFF'+csv]),'sample.csv')}>샘플 CSV</button>
 <label>가상 CSV 불러오기<input type="file" accept=".csv" onChange={async e=>{
 const file=e.target.files[0];if(!file)return
 const token=++upload.current;e.target.value='';start(false);setRows([])
 try{if(file.size>5000)throw Error();const data=await file.text();if(token!==upload.current)return;setRows(csvDemo(data));error('')}
 catch{if(token!==upload.current)return;error('가상 CSV 형식만 허용합니다. 샘플을 확인해 주세요.');setRows([])}
 }}/></label></div>
 <p>현재 연결　{p.sku} → {o.supplier} {multi&&' / '+alt.sku+' → '+extra.o.supplier} · 품목을 바꾸면 실습이 초기화돼요.</p>
 {err&&<p role="alert">{err}</p>}
 <button className="faccent" disabled={!ok||!rows.length} onClick={()=>start(true)}>{ok?'발주서 초안 생성 · '+rows.length+'건':'가격 확인 후 다시 시도'}</button>
 {run&&ok&&<>
 <p role="status">주문 검증 → 옵션 연결 → 재고 확인 → 공급처별 분류 완료 · 미전송</p>
 {cards([['총 주문',rows.length+'건'],['자동 매칭',result.ready.length+'건'],['확인 필요',result.hold.length+'건'],['공급처',new Set(result.ready.map(r=>r.supplier)).size+'곳']])}
 <h3>확인 필요 · 발주서에서 제외됨</h3>
 {result.hold.map((r,j)=><p key={j}>{r.line}　{r.why} · {r.qty}개　{r.why==='옵션 미연결'&&<button onClick={()=>{setRows(rows.map(a=>a.line===r.line?{...a,sku:p.sku}:a));start(false)}}>{p.variety}로 직접 연결</button>}</p>)}
 <details><summary>매칭 내역 검토</summary>{result.ready.map(r=><p key={r.line}>{r.line}　{r.item}　{r.qty}개　{r.supplier}</p>)}</details>
 <button disabled={!result.ready.length} onClick={exportOrders}>공급처별 엑셀 저장 · 미전송</button>
 </>}</>}
 {step<3&&<button className="faccent" onClick={()=>go(step+1)}>다음　{tabs[step+1]} →</button>}
 </>}
