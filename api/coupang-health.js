import { requireAuth, sameOrigin } from "./_auth.js";

export function readiness(env=process.env) {
  const names=["COUPANG_VENDOR_ID","COUPANG_ACCESS_KEY","COUPANG_SECRET_KEY"];
  const missing=names.filter(k=>!env[k]?.trim());
  const invalid=names.filter(k=>!missing.includes(k) && (
    !/^[!-~]+$/.test(env[k]) || /[,]/.test(env[k]) ||
    (k===names[0] && !/^[A-Za-z0-9_-]+$/.test(env[k])) ||
    Boolean(env["VITE_"+k])
  ));
  const configured=!missing.length && !invalid.length;
  return {configured,missing,invalid,canRead:configured && env.SELLERFLOW_COUPANG_READ_APPROVED==="true" &&
    (!env.VERCEL_ENV || env.VERCEL_ENV==="production"),mode:"read-only-orders",liveVerified:false};
}

export default function handler(req,res){
  res.setHeader?.("Cache-Control","private, no-store");
  if(req.method!=="GET")return res.status(405).json({ok:false});
  if(!sameOrigin(req))return res.status(403).json({ok:false});
  if(!requireAuth(req,res))return;
  return res.status(200).json({ok:true,...readiness()});
}
