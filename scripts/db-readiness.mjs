import {pathToFileURL} from 'node:url';
export async function checkDb(env,request=fetch){
  const url=env.SUPABASE_URL||'',key=env.SUPABASE_SECRET_KEY||'';
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)||!key)return ['CONFIG_MISSING'];
  const result=[];
  for(const table of ['sellerflow_runtime','sellerflow_jobs']){
    try{
      const headers={apikey:key};
      if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
      const r=await request(url.replace(/\/$/,'')+'/rest/v1/'+table+'?select=id&limit=0',
        {method:'HEAD',headers,redirect:'error',signal:AbortSignal.timeout(8000)});
      result.push(r.status===200?'OK':'HTTP_'+Number(r.status));
    }catch{result.push('UNREACHABLE')}
  }
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href&&process.argv.includes("--hosted")){
  if(envMissing())throw Error("Vercel environment not confirmed");
  function envMissing(){return !["preview","production"].includes(process.env.VERCEL_ENV)}
  if(process.env.VERCEL_ENV==="preview")process.exit(0);
  const results=await checkDb(process.env);
  console.log('R39 DB HEAD runtime/jobs',...results);
  if(results.length!==2||results.some(x=>x!=='OK'))process.exitCode=1;
}
