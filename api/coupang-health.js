import { requireAuth, sameOrigin } from "./_auth.js";

export function readiness(env=process.env) {
  const names=["COUPANG_VENDOR_ID","COUPANG_ACCESS_KEY","COUPANG_SECRET_KEY"];
  const missing=names.filter(k=>!env[k]?.trim());
  const invalid=names.filter(k=>!missing.includes(k) && (
    !/^[!-~]+$/.test(env[k]) || /[,]/.test(env[k]) ||
    (k===names[0] && !/^[A-Za-z0-9_-]+$/.test(env[k])) ||
    Boolean(env["VITE_"+k])
  ));
  const secretNames=["COUPANG_ACCESS_KEY","COUPANG_SECRET_KEY","SELLERFLOW_SESSION_SECRET","SELLERFLOW_ADMIN_PASSWORD","SUPABASE_SECRET_KEY"];
  const secrets=secretNames.map(k=>env[k]).filter(Boolean);
  const exposed=Object.entries(env).some(([k,v])=>k.startsWith("VITE_") && v &&
    (/PASSWORD|SECRET|TOKEN|ACCESS_KEY|AI_KEY/i.test(k)||secrets.some(secret=>String(v).includes(secret))));
  const duplicate=new Set(secrets).size!==secrets.length;
  const sample=names.some(k=>/^(example|replace[-_]?me|changeme|undefined|null|<.*>)$/i.test(env[k]||""));
  const configured=!missing.length && !invalid.length && !exposed && !duplicate && !sample;
  const checks=[
    ["쿠팡 인증값 3종",missing.length||invalid.length||sample?"누락 또는 형식 확인":"입력 형식 확인 · 실제 인증 미검증"],
    ["공개 변수 및 비밀값",exposed?"공개 변수 노출 의심 · 키 점검 필요":duplicate?"비밀값 중복 · 분리 필요":"설정상 중복·노출 징후 없음"],
    ["관리자 세션",env.SELLERFLOW_SESSION_SECRET?.trim()?"세션 키 설정됨":"별도 세션 키 필요"],
    ["주문 조회 승인",env.SELLERFLOW_COUPANG_READ_APPROVED==="true"?"승인 설정 있음":"잠금"],
    ["데이터베이스",env.SUPABASE_URL?.trim()&&env.SUPABASE_SECRET_KEY?.trim()?"설정 있음 · 연결 미검사":"설정 누락"],
    ["공급처 전달",env.SELLERFLOW_SUPPLIER_DELIVERY_MODE==="portal"?
      (env.SELLERFLOW_SUPPLIER_KEYS_JSON?"포털 설정 있음 · 미검증":"포털 설정 누락"):
      (env.SELLERFLOW_PURCHASE_WEBHOOK_URL&&env.SELLERFLOW_PURCHASE_WEBHOOK_TOKEN?"전송 설정 있음 · 미검증":"전송 설정 누락")],
    ["서버 자동화",env.SELLERFLOW_RUNTIME_ENABLED==="true"?"런타임 설정 있음 · 실행 미검증":"꺼짐"],
    ["발주·송장·고객 응대","이 미리보기에서는 실행 불가"]
  ];
  return {configured,missing,invalid,checks,salesReady:false,canRead:configured && Boolean(env.SELLERFLOW_SESSION_SECRET?.trim()) && env.SELLERFLOW_COUPANG_READ_APPROVED==="true" &&
    (!env.VERCEL_ENV || env.VERCEL_ENV==="production"),mode:"read-only-orders",liveVerified:false};
}

export default function handler(req,res){
  res.setHeader?.("Cache-Control","private, no-store");
  if(req.method!=="GET")return res.status(405).json({ok:false});
  if(!sameOrigin(req))return res.status(403).json({ok:false});
  if(!requireAuth(req,res))return;
  return res.status(200).json({ok:true,...readiness()});
}
