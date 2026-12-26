import {orderEconomics} from './commerce.js'
export const products=[
 ['사과','부사','상','2kg','13~17과','경북','냉장',22900,12400],
 ['고구마','호박고구마','상','3kg','개당 100~200g','전남','상온',19800,9700],
 ['고등어','손질 냉동','일반','1kg','5팩','부산','냉동',17900,8600]
].map(([name,variety,grade,weight,size,origin,temp,price,cost],i)=>({name,variety,grade,weight,size,origin,temp,price,cost,sku:'V'+i}))
export const factories=['가상 산지 A','가상 유통 B','가상 센터 C']
export function offers(p,version=0){
 return factories.map((supplier,i)=>({...p,supplier,id:p.sku+i,cost:p.cost+[0,-1400,600][i]+version*[300,0,-200][i],pack:[600,900,400][i],ship:[2900,4200,2800][i],loss:[450,900,500][i],stock:[18,12,0][i],inspection:true,combined:i===0?'동일 수취지 2개까지':'개별 배송',basis:'견적'})).concat(
 {...p,id:p.sku+'x',supplier:factories[0],size:'혼합',grade:'실속',cost:p.cost-2000,basis:'견적',stock:4},
 {...p,id:p.sku+'m',supplier:'가상 중도매 시세',basis:'시세',weight:'10kg',cost:p.cost*3})
}
export function reason(p,o){
 if(!o||o.basis!=='견적')return '참고 시세'
 if(['name','variety','grade','weight','size','origin','temp','sku'].some(k=>!p[k]||p[k]!==o[k]))return '규격 불일치'
 if(!Number.isSafeInteger(o.stock)||o.stock<1)return '품절'
 if(![o.cost,o.pack,o.ship,o.loss].every(x=>Number.isSafeInteger(x)&&x>=0)||!o.cost)return '비용 미확인'
 if(!o.inspection)return '검수 미확인'
 return ''
}
export function estimate(o,price,fee){
 if(![price,o.cost,o.ship,o.pack,o.loss].every(Number.isSafeInteger)||!Number.isFinite(fee)||[o.ship,o.pack,o.loss].some(x=>x<0))return null
 return orderEconomics({price,quantity:1,cost:o.cost+o.pack,shipping:o.ship,feeRate:fee,riskReserve:o.loss})
}
export function market(rows,day){
 const seen=new Set(), valid=[]
 for(const r of rows){
  if(!r.id||seen.has(r.id)||!r.seller||!Number.isSafeInteger(r.reviews)||r.reviews<0)continue
  seen.add(r.id);valid.push(r)
 }
 const sellers=new Set(valid.map(r=>r.seller)).size
 const bins=[0,0,0,0]
 for(const r of valid)bins[r.reviews<=20?0:r.reviews<100?1:r.reviews<1000?2:3]++
 const fresh=valid.filter(r=>r.fresh).length
 const errors=valid.filter(r=>!r.date||r.date>day||!Number.isFinite(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date).length
 const level=errors||valid.length<5||rows.length!==valid.length?'자료 확인':bins[3]>=valid.length/2||fresh>=valid.length/2?'경쟁 높음':bins[0]>=valid.length/2?'추가 검토':'관찰'
 return {sellers,bins,fresh,errors,level,valid}
}
export function samples(i){
 return [[3,27,510,1300,12,88,36,9],[1430,3200,54,1230,5,2900,18,504],[1,3,4,85,130,12,55,710]][i].map((reviews,j)=>({id:'P'+j,seller:'S'+[1,2,3,2,4,5,1,6][j],reviews,fresh:j<i+1,buy:[400,200,100,90,50,40,30,20][j],date:'2026-12-'+(18-j)}))
}
export function demo(p){
 return Array.from({length:14},(_,i)=>({line:'D'+String(i+1).padStart(2,'0'),sku:i===11?'미연결':p.sku,qty:i===13?20:1,state:i===12?'취소':'대기'}))
}
export function plan(p,o,orders){
 const counts=new Map()
 for(const row of orders)counts.set(row.line,(counts.get(row.line)||0)+1)
 const ready=[],hold=[]
 let left=o?.stock??0
 for(const row of orders){
  const why=!/^D[0-9]{2}$/.test(row.line)||counts.get(row.line)!==1?'중복·번호 확인':row.state!=='대기'?'취소·상태 확인':row.sku!==p.sku?'옵션 미연결':reason(p,o)||(!Number.isSafeInteger(row.qty)||row.qty<1?'수량 오류':row.qty>left?'재고 부족':'')
  if(why)hold.push({...row,why})
  else{left-=row.qty;ready.push({...row,supplier:o.supplier})}
 }
 return {ready,hold,left}
}
export function batch(p,o,rows,extra){
 const unique=new Set(),dup=new Set()
 for(const r of rows){if(unique.has(r.line))dup.add(r.line);unique.add(r.line)}
 const groups=new Map([[p.sku,{p,o,rows:[]}]]),hold=[],ready=[]
 if(extra)groups.set(extra.p.sku,{...extra,rows:[]})
 for(const row of rows){
  if(dup.has(row.line))hold.push({...row,why:'중복 번호'})
  else if(!groups.has(row.sku))hold.push({...row,why:'옵션 미연결'})
  else groups.get(row.sku).rows.push(row)
 }
 for(const g of groups.values()){
  const result=plan(g.p,g.o,g.rows)
  hold.push(...result.hold)
  ready.push(...result.ready.map(r=>({...r,item:g.p.variety,weight:g.p.weight,size:g.p.size,temp:g.p.temp})))
 }
 return {ready,hold}
}
export function csvDemo(text){
 const lines=text.trim().replace(/^\uFEFF/,'').split(/\r?\n/)
 if(lines.shift()!=='line,sku,qty,state'||!lines.length||lines.length>99)throw Error('형식 오류')
 return lines.map(s=>{
  if(!/^D\d{2},(V[012]|미연결),\d{1,3},(대기|취소)$/.test(s))throw Error('가상 주문 형식만 허용')
  const [line,sku,qty,state]=s.split(',')
  return {line,sku,qty:Number(qty),state}
 })
}
