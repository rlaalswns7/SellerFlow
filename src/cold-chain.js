const kst=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"});
const modes=["냉장","냉동"];
export function coldProfile(p,settings){
  const key="product-"+p?.id;
  const facts=settings.catalogFacts?.[key];
  const fields=[p?.name,p?.option,facts?.storage,facts?.shipping];
  const manual=settings.coldRequirements?.[key]??"";
  const texts=fields.map(v=>String(v??"").normalize("NFC").replace(/\s/g,""));
  const found=modes.filter(m=>manual===m || texts.some(t=>t.includes(m)));
  const conflict=(manual!=="" && !modes.includes(manual)) || found.length>1 ||
    (found.length && texts.some(t=>/상온|실온/.test(t)));
  return {mode:conflict?"확인 필요":found[0]??"",basis:JSON.stringify([...fields,manual])};
}
const whole=v=>["number","string"].includes(typeof v) && /^\d{1,6}$/.test(String(v));
export function coldIssue(p,settings,q,now){
  const {mode,basis}=coldProfile(p,settings);
  if(!mode)return q?.coldBasis!=null || q?.coldMode!=null?"저온 조건 변경 · 재확인 필요":"";
  if(!modes.includes(mode))return "보관·배송 온도 조건 충돌";
  if(q?.source!=="supplier" || q.coldBasis!==basis || q.coldMode!==mode || q.packConfirmed!==true)
    return mode+" 배송·포장 확인 필요";
  if(!whole(q.shipDays) || !whole(q.transitHours) || !Number(q.transitHours) ||
      !whole(q.keepHours) || Number(q.keepHours)<Number(q.transitHours))
    return "출고·배송 시간 또는 보냉 지속시간 확인 필요";
  const end=q.arrivalBy;
  const day=new Date(end+"T00:00:00Z");
  if(typeof end!=="string" || !/^\d{4}-\d\d-\d\d$/.test(end) || !Number.isFinite(+day) ||
     day.toISOString().slice(0,10)!==end)return "신선도 도착 한계일 확인 필요";
  const eta=new Date(+now+(24*Number(q.shipDays)+Number(q.transitHours))*3600000);
  return !Number.isFinite(+eta) || eta.getUTCFullYear()>9999 || kst.format(eta)>end?"신선도 도착 한계일 초과":"";
}
