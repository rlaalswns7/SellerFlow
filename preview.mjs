import {products,offers,estimate,market,samples,demo,batch,reason} from './src/field.js'
const won=n=>n.toLocaleString('ko-KR')+'원'
const body=products.map((p,i)=>{
 const list=offers(p),m=market(samples(i),'2026-12-20')
 const name='vendor'+i
 return `<article><h2>${p.variety} · ${p.weight}</h2><p>${p.origin} · ${p.grade} · ${p.size} · ${p.temp} 배송</p>
 <h3>01　공급처 비교</h3><p>공급처를 누르면 아래의 예상 비용과 발주 요약이 바뀝니다.</p>
 ${list.slice(0,2).map((o,k)=>`<input type="radio" name="${name}" id="${name+k}" ${k?'':'checked'}><label for="${name+k}">${o.supplier}　${won(o.cost)}</label>`).join('')}
 ${list.slice(0,2).map((o,k)=>{
 const {purchaseCost,contribution}=estimate(o,p.price,10)
 const {ready,hold}=batch(p,o,demo(p))
 return `<section class="v${k}"><div class="tiles">${[['판매가',p.price],['포장·배송 포함 원가',purchaseCost],['건당 기여이익',contribution]].map(([n,v])=>`<div>${n}<b>${won(v)}</b></div>`).join('')}</div>
 <p>포장 ${won(o.pack)} + 배송 ${won(o.ship)} · 수수료 10% · 손실 충당 ${won(o.loss)} · 세금과 광고비 제외</p>
 <p>비교 제외　${list.slice(2).map(a=>reason(p,a)).join(' / ')}</p>
 <h3>02　경쟁 분석　<span>${m.level}</span></h3>
 <p>표본 8건 · 판매자 ${m.sellers}곳 · 로켓프레시 표시 ${m.fresh}건</p>
 ${m.bins.map((n,j)=>`<div class="bar"><span>리뷰 ${['0~20','21~99','100~999','1천 이상'][j]}</span><div><div style="width:${n*12.5}%"></div></div>${n}건</div>`).join('')}
 <h3>03　상세페이지 시안</h3><div class="sample">${['🍎','🍠','🐟'][i]}　${p.variety} ${p.weight}　·　${p.size}<p>${p.temp} 배송 예정 · ${o.combined} · 실물 사진과 원산지 확인 전</p></div>
 <h3>04　발주 요약 · ${o.supplier}</h3>
 <div class="tiles"><div>총 주문<b>14건</b></div><div>자동 매칭<b>${ready.length}건</b></div><div>확인 필요<b>${hold.length}건</b></div></div>
 <p>${hold.map(r=>r.line+' '+r.why).join('　/　')} · 미전송</p></section>`
 }).join('')}</article>`
}).join('')
export const preview=`<style>
#lite{font:16px/1.5 system-ui,sans-serif;color:#e6f2ff;max-width:1040px;margin:auto;padding:clamp(12px,3vw,36px);border-radius:22px;background:linear-gradient(150deg,#133344,#0e192b 40%);word-break:keep-all}
#lite strong,#lite h3 span{color:#6ce4d5}#lite p{color:#bbcfdf;font-size:14px}#lite h2{font-size:26px;margin-bottom:0}#lite h3{border-top:1px solid #2c4358;padding-top:20px;margin-top:24px}
#lite input{position:absolute;opacity:0;width:1px;height:1px}#lite input:focus-visible+label{outline:2px solid white}#lite label{display:inline-block;cursor:pointer;border-radius:12px;padding:12px;margin:3px;background:#223951;font-weight:bold;font-size:15px}
#lite input:checked+label{background:#65e3d8;color:#0d2832}
#lite article,#lite section{display:none}
#lite #p0:checked~article:nth-of-type(1),#lite #p1:checked~article:nth-of-type(2),#lite #p2:checked~article:nth-of-type(3),#lite article input:first-of-type:checked~.v0,#lite article input:nth-of-type(2):checked~.v1{display:block}
#lite .tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:15px 0}#lite .tiles>div,#lite .sample{padding:clamp(8px,2vw,20px);background:#192e45;border-radius:14px;font-size:14px}#lite b{display:block;font-size:clamp(16px,3vw,27px);margin-top:5px}#lite .tiles>div:last-child b{color:#65e3d8}
#lite .bar{display:grid;grid-template-columns:110px 1fr 35px;gap:10px;align-items:center;margin:10px 0;font-size:14px}#lite .bar div{background:#28425c;border-radius:10px;height:10px}#lite .bar div div{background:#60daca}
</style><main id="lite"><strong>SELLERFLOW　/　R35　 ·　 가상 데이터</strong><h2>산지에서 발주까지</h2>
<p>간편 보기 · 품목과 공급처를 선택해 보세요. 직접 입력과 파일 저장은 JavaScript가 실행되는 뷰어에서 지원합니다.</p>
${products.map((p,i)=>`<input name="item" type="radio" id="p${i}" ${i?'':'checked'}><label for="p${i}">${p.name}</label>`).join('')}
${body}</main>`
