import {pathToFileURL} from 'node:url';

// Local diagnostics only. Never return values, arbitrary environment names or exceptions.
export function preflight(env){
  const issues=[];
  const required=['SELLERFLOW_ADMIN_PASSWORD','SELLERFLOW_SESSION_SECRET','SUPABASE_URL','SUPABASE_SECRET_KEY','COUPANG_VENDOR_ID','COUPANG_ACCESS_KEY','COUPANG_SECRET_KEY'];
  const val=k=>String(env[k]??'');
  const secrets=new Set();
  for(const k of required){
    const v=val(k);
    if(!v.trim()){issues.push(k+' 누락');continue;}
    if(v!==v.trim() || /^(example|replace[-_]?me|changeme|undefined|null|<.*>)$/i.test(v))issues.push(k+' 입력 확인');
    if(k.endsWith('_URL')||k.endsWith('_ID'))continue;
    if(secrets.has(v))issues.push(k+' 비밀값 중복');
    secrets.add(v);
  }
  if(val('SELLERFLOW_RUNTIME_ENABLED')!=='true')issues.push('서버 런타임 미설정');
  for(const name of ['LIVE_AUTOMATION','LEGACY_DISPATCH','NAVER_REGISTER','MARKET_READ','INVENTORY_READ','SCHEDULE_ENABLED']){
    const k='SELLERFLOW_'+name;
    if(!['','false'].includes(val(k)))issues.push(k+' 사전 점검 중 꺼짐 필요');
  }
  if(val('SELLERFLOW_AI_KEY')||val('SELLERFLOW_PURCHASE_WEBHOOK_URL'))issues.push('모델 또는 외부 발송 설정 존재');
  const url=val('SUPABASE_URL');
  if(url&&!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url))issues.push('기본 Supabase 프로젝트 주소 형식 확인');
  const key=val('SUPABASE_SECRET_KEY');
  if(key&&!/^sb_secret_[A-Za-z0-9_-]+$/.test(key))issues.push('서버 전용 DB 키 형식 확인');
  if(Object.entries(env).some(([k,v])=>k.startsWith('VITE_')&&v&&
    (/PASSWORD|SECRET|TOKEN|ACCESS_KEY|AI_KEY/i.test(k)||[...secrets].some(s=>String(v).includes(s)))))
    issues.push('브라우저 공개 변수에 비밀값 의심');
  return {scope:'로컬 설정 형식만 검사 · 외부 접속 및 인증 미검증',issues,
    result:issues.length?'확인 필요':'형식 검사 통과',liveVerified:false};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=preflight(process.env);
  console.log(JSON.stringify(report,null,2));
  if(report.issues.length)process.exitCode=1;
}
