import {catalogEvidence,validCopy} from "../src/pilot.js";
import {generateCatalogCopy} from "./commerce-analysis.js";
import crypto from "node:crypto";
import {analyzeWorkspace} from "./ai-workspaces.js";
import { analyzeProduct, analysisConfigured, researchPublicCatalog } from "./commerce-analysis.js";
import { kstDate } from "./wing.js";
import { marginPolicy, orderEconomics } from "../src/commerce.js";

function eligibleProducts(state) {
  return state.products.filter(product=>{
    if(product.active===false || product.stockout || !product.name)return false;
    const policy=marginPolicy(product,state.settings);
    if(!policy)return false;
    const costs=orderEconomics({price:product.price,quantity:1,cost:product.cost,shipping:product.shippingCost ?? 0,
      feeRate:product.feeRate ?? 10,riskReserve:policy.reserve});
    return costs?.contribution>0;
  });
}

export async function runScheduledResearch({store,env,now=()=>new Date(),analyze=analyzeProduct,research=researchPublicCatalog,discover=(date,env)=>researchPublicCatalog({date},env,fetch,"autonomous"),copy=generateCatalogCopy,brief=analyzeWorkspace}) {
  if(!analysisConfigured(env))return {ok:true,paused:true,reason:"모델 설정 필요"};
  const owner=crypto.randomUUID();
  const locked=async action=>{
    await store.rpc("lease",{owner});
    try{return await action();}
    finally{await store.rpc("release",{owner}).catch(()=>{});}
  };
  const started=now();
  const date=kstDate(started);
  const reservation=await locked(async()=>{
    const saved=await store.load();
    const state=saved.state;
    if(!saved.exists || !state.settings)return {reason:"예약 조사 꺼짐"};
    const prior=state.settings.lastResearchRun;
    const enabled=state.settings.scheduledResearchEnabled===true;
    if(prior?.status==="running"){
      const age=started-Date.parse(prior.startedAt);
      // Never replay a possibly billed request. Fence late writers by closing the run.
      if(enabled && age>=0 && age<10*60000)return {reason:"예약 조사 진행 중"};
      const stopped={date:prior.date,productId:prior.productId,status:"interrupted"};
      state.settings.lastResearchRun=stopped;
      const history=state.settings.scheduledResearchReports;
      state.settings.scheduledResearchReports=[{...stopped,productName:"예약 조사",
        message:"예약 조사 중단 · 결과 미확인으로 당일 재실행을 보류했어요."},
        ...(Array.isArray(history)?history:[])].slice(0,14);
      const updated=await store.save(state,saved.revision,owner);
      saved.revision=updated?.revision ?? saved.revision;
    }
    if(!enabled)return {reason:"예약 조사 꺼짐"};
    if(prior?.date>=date)return {reason:"오늘 실행 접수 완료"};
    const reports=Array.isArray(state.settings.scheduledResearchReports)?state.settings.scheduledResearchReports:[];
    const lastDates=state.settings.scheduledResearchLastDates ?? {};
    const lastDate=product=>lastDates[`product-${product.id}`] ??
      reports.find(report=>String(report.productId)===String(product.id))?.date ?? "";
    const product=eligibleProducts(state).sort((a,b)=>lastDate(a).localeCompare(lastDate(b)))[0];
    const automatic=state.settings.autonomousDiscoveryEnabled===true;
    if(!product && !automatic)return {reason:"기여이익이 양수인 조사 대상 없음"};
    const token=crypto.randomUUID();
    state.settings.lastResearchRun={date,token,startedAt:started.toISOString(),status:"running",productId:product?.id ?? null};
    state.settings.scheduledResearchLastDates={
      ...Object.fromEntries(state.products.map(row=>[`product-${row.id}`,lastDate(row)]).filter(([,value])=>typeof value==="string" && value)),
      ...(product ? {[`product-${product.id}`]:date} : {}),
    };
    await store.save(state,saved.revision,owner);
    return {token,product,automatic,state,settings:state.settings,publicSearch:state.settings.scheduledPublicResearch===true};
  });
  if(!reservation.token)return {ok:true,paused:true,reason:reservation.reason};
  const record={date,productId:reservation.product?.id ?? null,
    productName:reservation.product ? String(reservation.product.name).slice(0,100) : "자동 후보 발굴",status:"complete"};
  const tasks=[];
  if(reservation.product){
    if(reservation.settings.scheduledCopyEnabled===true){
      const input=catalogEvidence(reservation.product,reservation.settings);
      if(input){
        record.basis=input;
        tasks.push(["copy",()=>copy({name:input.name,facts:input.facts},env)]);
      }
    }
    tasks.push(["result",()=>analyze(reservation.product,reservation.settings,env)]);
    if(reservation.publicSearch)tasks.push(["market",()=>research(reservation.product,env)]);
  }
  if(reservation.automatic){
    tasks.push(["discovery",()=>discover(date,env)]);
    tasks.push(["brief",()=>brief("operations",reservation.state,env)]);
  }
  const outcomes=await Promise.allSettled(tasks.map(([,run])=>Promise.resolve().then(run)));
  outcomes.forEach((outcome,index)=>{
    if(outcome.status==="fulfilled")record[tasks[index][0]]=outcome.value;
  });
  if(outcomes.some(outcome=>outcome.status==="rejected")){
    record.status=record.result || record.market || record.discovery || record.brief || record.copy ? "partial" : "failed";
    record.message="모델 검토 또는 외부 자료 수집이 완료되지 않았어요.";
  }
  return locked(async()=>{
    const saved=await store.load();
    if(!saved.exists || saved.state.settings?.lastResearchRun?.status!=="running" || saved.state.settings.lastResearchRun.token!==reservation.token)return {ok:true,paused:true,reason:"예약 결과가 갱신됨"};
    const settings=saved.state.settings;
    if(settings.scheduledResearchEnabled!==true){
      settings.lastResearchRun={date,productId:record.productId,status:"interrupted"};
      await store.save(saved.state,saved.revision,owner);
      return {ok:true,paused:true,reason:"예약 조사 꺼짐"};
    }
    {
      const history=Array.isArray(settings.scheduledResearchReports)?settings.scheduledResearchReports:[];
      if(settings.scheduledPublicResearch!==true)delete record.market;
      if(settings.autonomousDiscoveryEnabled!==true){
        delete record.discovery;
        delete record.brief;
      }
      const latest=saved.state.products.find(row=>row.id===record.productId);
      if(!validCopy(record,latest,settings,now())){
        delete record.copy;
        delete record.basis;
      }
      if(tasks.some(([key])=>record[key]==null)){
        record.status=tasks.some(([key])=>record[key]!=null)?"partial":"failed";
        record.message="일부 또는 전체 조사 결과가 없거나 설정 변경으로 제외됐어요.";
      }
      settings.lastResearchRun={date,productId:record.productId,status:record.status};
      settings.scheduledResearchReports=[record,...history].slice(0,14);
    }
    await store.save(saved.state,saved.revision,owner);
    return {ok:true,status:record.status};
  });
}
