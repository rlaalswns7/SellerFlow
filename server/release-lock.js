// Hosted verification release. Do not let UI, cron or legacy routes enable writes.
export function blockHosted(req,res,route,env=process.env){
  if(env.VERCEL!=="1" && !env.VERCEL_ENV && !env.VERCEL_URL && !env.AWS_LAMBDA_FUNCTION_NAME && env.NODE_ENV!=="production")return false;
  if(req.method==='GET'){
    if(route==='state')return false;
    if(route==='automation' && ['health','status','state','inspect-saved','market-read-config'].includes(String(req.query?.action||'status')))return false;
  }
  res.status(403).json({ok:false,code:'VERIFICATION_ONLY',message:'운영 점검 중에는 조회만 가능합니다. 외부 연결과 서버 저장이 잠겨 있습니다.'});
  return true;
}
