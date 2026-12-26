import {blockHosted} from "../server/release-lock.js";
import {readConfig,readMarketProduct} from "../server/market-read.js";
import { operationsReview } from "../src/operating-decisions.js";
import {runFulfillmentRehearsal,naverFulfillmentPreview} from "../server/fulfillment-verification.js";
import {analyzeWorkspace} from "../server/ai-workspaces.js";
import crypto from "node:crypto";
import { createNaverCommerce, naverConfigured } from "../server/naver-commerce.js";
import { registerNaverListing } from "../server/channel-listings.js";
import { runScheduledResearch } from "../server/research-schedule.js";
import { analysisConfigured, analyzeProduct, researchPublicCatalog, generateCatalogCopy } from "../server/commerce-analysis.js";
import { supplierConfirmation } from "../src/commerce.js";
import XLSX from "xlsx-js-style";
import { requireAuth, sameOrigin } from "./_auth.js";
import { createStore } from "../server/store.js";
import { createWing, AutomationError } from "../server/wing.js";
import { inspectSaved, runAutomation, createSupplierSender, jobId, supplierFile } from "../server/engine.js";
import { parseInvoiceFile, validateBackup } from "../src/reliability.js";

export const config = { maxDuration: 60 };
const equalSecret = (a,b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length > 1024 || !b) return false;
  const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length && crypto.timingSafeEqual(x,y);
};
export function createAutomationHandler({env=process.env,marketFetch=fetch,store=createStore({env}),wing=createWing({env}),sender=createSupplierSender({env})}={}) {
  return async (req,res) => {
    res.setHeader?.("Cache-Control","no-store");
    const action=String(req.query?.action || "status");
    if(req.method==="GET" && action==="health") return res.status(200).json({ok:true,runtimeEnabled:env.SELLERFLOW_RUNTIME_ENABLED==="true",liveEnabled:env.SELLERFLOW_LIVE_AUTOMATION==="true",aiConfigured:analysisConfigured(env),naverConfigured:naverConfigured(env),naverListingLimit:Number(env.SELLERFLOW_NAVER_LISTING_LIMIT)||null,naverRegistrationEnabled:env.SELLERFLOW_NAVER_REGISTER==="true",dbConfigured:Boolean(env.SUPABASE_URL&&env.SUPABASE_SECRET_KEY),wingConfigured:Boolean(env.COUPANG_VENDOR_ID&&env.COUPANG_ACCESS_KEY&&env.COUPANG_SECRET_KEY),supplierConfigured:env.SELLERFLOW_SUPPLIER_DELIVERY_MODE==="portal"?Boolean(env.SELLERFLOW_SUPPLIER_KEYS_JSON):Boolean(env.SELLERFLOW_PURCHASE_WEBHOOK_URL&&env.SELLERFLOW_PURCHASE_WEBHOOK_TOKEN)});
    if(env.SELLERFLOW_RUNTIME_ENABLED!=="true")return res.status(503).json({ok:false,code:"RUNTIME_DISABLED",message:"서버 자동화 런타임이 꺼져 있습니다"});
    const isCron=["run","scheduled-research"].includes(action) && req.method==="POST" && equalSecret(String(req.headers?.authorization||""),`Bearer ${env.SELLERFLOW_CRON_SECRET||""}`) && Boolean(env.SELLERFLOW_CRON_SECRET);
    const isInbox=["inbox","supplier-list","supplier-file","supplier-ack","supplier-confirm"].includes(action) && req.method==="POST";
    if(!isCron && !isInbox){if(!sameOrigin(req))return res.status(403).json({ok:false,code:"BAD_ORIGIN"});if(!requireAuth(req,res))return;}
    try {
      if(action==="inspect-saved"&&req.method==="GET")
        return res.status(200).json(await inspectSaved(store));
      if(action==="market-read-config"&&req.method==="GET"){
        return res.status(200).json({ok:true,channels:readConfig(env)});
      }
      if(action==="market-product"&&req.method==="POST"){
        const {state}=await store.load();
        if(state?.settings?.systemMode!=="실운영"||state.settings.apiOutage)
          return res.status(409).json({ok:false,code:"READ_PAUSED",message:"모의 운영 또는 장애 상태에서는 외부 조회가 차단돼요."});
        const product=await readMarketProduct(req.body??{},{env,send:marketFetch});
        return res.status(200).json({ok:true,product});
      }
      if(action==="scheduled-research" && req.method==="POST"){
        if(!isCron)return res.status(403).json({ok:false,code:"CRON_REQUIRED"});
        return res.status(200).json(await runScheduledResearch({store,env}));
      }
      if(action==="state" && req.method==="GET")return res.status(200).json(await store.load());
      if(action==="state" && req.method==="PUT"){
        const {data,revision}=req.body||{};validateBackup(data);
        if(!Number.isSafeInteger(revision)||revision<0)throw new AutomationError("INVALID_REVISION","서버 버전이 필요합니다");
        const saved=await store.save(data,revision);return res.status(200).json({ok:true,...saved});
      }
      if(action==="status" && req.method==="GET"){
        const loaded=await store.load(),jobs=await store.jobs();
        return res.status(200).json({ok:true,exists:loaded.exists,revision:loaded.revision,updatedAt:loaded.updatedAt,lastSyncAt:loaded.state?.settings?.apiLastSyncAt||"",enabled:Boolean(loaded.state?.settings?.serverAutomationEnabled),liveEnabled:env.SELLERFLOW_LIVE_AUTOMATION==="true",paused:Boolean(loaded.state?.settings?.apiOutage)||loaded.state?.settings?.systemMode!=="실운영",summary:loaded.state?.settings?.serverAutomationSummary??null,jobs:jobs.slice(0,50).map(({id,kind,status,result,attempts,updated_at,payload})=>({id,kind,status,result,attempts,updated_at,targetId:payload?.orderId ?? payload?.batchId ?? payload?.inquiryId ?? payload?.receiptId ?? ""}))});
      }
      if(action==="workspace-ai" && req.method==="POST"){
        const {state}=await store.load();
        if(!state)throw new AutomationError("NO_STATE","서버에 저장된 운영 데이터가 필요합니다");
        const result=await analyzeWorkspace(req.body?.scope,state,env);
        return res.status(200).json({ok:true,analysis:result.analysis,review:result.review});
      }
      if(action==="product-analysis" && req.method==="POST"){
        const {state}=await store.load();
        const product=state?.products?.find(row=>String(row.id)===req.body?.productId);
        if(!product)throw new AutomationError("UNKNOWN_PRODUCT","서버에 저장된 상품을 선택하세요");
        const settings=state.settings ?? {};
        const decision=operationsReview({products:[product],suppliers:state.suppliers ?? [],orders:state.orders ?? [],
          invoices:state.invoices ?? [],purchaseBatches:state.purchaseBatches ?? [],returnCases:state.returnCases ?? [],settings}).reviewed[0];
        const operations=decision ? {action:decision.action,minimum:decision.minimum,units7Days:decision.units,
          marketTrend:decision.trend,capacity:decision.capacity,
          supply:decision.quotes.slice(0,5).map(({stock,days,contribution})=>({stock,days,contribution}))} : null;
        const result=await analyzeProduct(product,settings,env,fetch,operations);
        return res.status(200).json({ok:true,...result});
      }
      if(action==="fulfillment-rehearsal" && req.method==="POST"){
        return res.status(200).json({ok:true,...await runFulfillmentRehearsal()});
      }
      if(action==="naver-fulfillment-preview" && req.method==="POST"){
        const {state}=await store.load();
        if(!state)throw new AutomationError("NO_STATE","서버에 저장된 상품 및 농장 설정이 필요합니다");
        const row=await createNaverCommerce({env}).getProductOrder(req.body?.productOrderId);
        return res.status(200).json({ok:true,...naverFulfillmentPreview(row,state)});
      }
      if(action==="naver-order-changes" && req.method==="GET"){
        return res.status(200).json({ok:true,...await createNaverCommerce({env}).recentOrderChanges()});
      }
      if(action==="naver-customer-inquiries" && req.method==="GET"){
        return res.status(200).json({ok:true,...await createNaverCommerce({env}).unansweredCustomerInquiries()});
      }
      if(action==="naver-questions" && req.method==="GET"){
        return res.status(200).json({ok:true,...await createNaverCommerce({env}).unansweredQuestions()});
      }
      if(action==="catalog-copy" && req.method==="POST"){
        const description=await generateCatalogCopy(req.body ?? {},env);
        return res.status(200).json({ok:true,description});
      }
      if(action==="catalog-research" && req.method==="POST"){
        if(!env.SELLERFLOW_AI_KEY || !env.SELLERFLOW_AI_MODEL)return res.status(409).json({ok:false,message:"시장 조사용 AI 설정이 필요합니다"});
        const name=typeof req.body?.name==="string" ? req.body.name.trim() : "";
        if(!name || name.length>100)return res.status(400).json({ok:false,message:"100자 이하의 품목을 입력하세요"});
        const result=await researchPublicCatalog({name,option:typeof req.body.option==="string"?req.body.option.slice(0,80):""},env,fetch,req.body.focus==="timing"?"timing":"catalog");
        return res.status(200).json({ok:true,...result});
      }
      if(action==="register-naver" && req.method==="POST"){
        if(["source","channel"].some(key=>Object.hasOwn(req.body??{},key) && req.body[key]!=="naver"))
          return res.status(400).json({ok:false,message:"스마트스토어 등록 채널 불일치"});
        if(env.SELLERFLOW_NAVER_REGISTER!=="true")return res.status(409).json({ok:false,message:"스마트스토어 등록 기능이 아직 켜지지 않았습니다"});
        if(req.body?.approved!==true)return res.status(400).json({ok:false,message:"재고 0 등록 승인이 필요합니다"});
        const listing=await registerNaverListing({store,client:createNaverCommerce({env}),productId:req.body.productId,draft:req.body.draft,registrationLimit:Number(env.SELLERFLOW_NAVER_LISTING_LIMIT)});
        return res.status(200).json({ok:true,listing});
      }
      if(action==="sync" && req.method==="POST")return res.status(200).json(await runAutomation({store,wing,sendSupplier:sender,env,syncOnly:true}));
      if(action==="run" && req.method==="POST")return res.status(200).json(await runAutomation({store,wing,sendSupplier:sender,env,scheduled:isCron,dryRun:!isCron && req.body?.dryRun!==false,maxJobs:2}));
      if(action==="retry" && req.method==="POST"){
        if(!/^[a-f0-9]{64}$/.test(req.body?.id||""))throw new AutomationError("INVALID_JOB","작업 ID 오류");
        const owner=crypto.randomUUID();await store.rpc("lease",{owner});
        try{return res.status(200).json(await store.rpc("retry_failed",{owner,job:{id:req.body.id}}));}finally{await store.rpc("release",{owner}).catch(()=>{});}
      }
      if(isInbox){
        const body=req.body||{};
        let keys;try{keys=JSON.parse(env.SELLERFLOW_SUPPLIER_KEYS_JSON||"{}");}catch{throw new AutomationError("NOT_CONFIGURED","도매처 수신 키 설정 오류");}
        if(typeof body.supplierName!=="string" || !equalSecret(req.headers?.["x-sellerflow-supplier-key"],keys[body.supplierName]))return res.status(401).json({ok:false,code:"SUPPLIER_AUTH_REQUIRED"});

        const current=await store.load();if(!current.exists)throw new AutomationError("NO_STATE","서버 데이터가 없습니다");
        if(!current.state.suppliers.some(s=>s.name===body.supplierName&&s.active))throw new AutomationError("INVALID_SUPPLIER","활성 도매처가 아닙니다");
        if(action==="supplier-list") {
          const batches=current.state.purchaseBatches.filter(b=>b.serverCreated&&b.status==="발주완료"&&b.suppliers?.includes(body.supplierName)).slice(0,100).map(b=>({id:b.id,createdAt:b.createdAt,status:b.deliveries?.[body.supplierName]?.status||"도매처확인대기",orderCount:b.orderIds.length,confirmation:b.deliveries?.[body.supplierName]?.supplyConfirmation??null,
            ...(b.supplierExport?.order?.supplier===body.supplierName ? {product:b.supplierExport.productName,
              option:b.supplierExport.order.option,quantity:b.supplierExport.order.qty,purchaseCost:b.purchaseCost} : {}),
          }));
          const uploads=(await store.jobs()).filter(j=>j.kind==="inbox"&&j.payload?.supplierName===body.supplierName).map(({status,result})=>({status,result}));
          return res.status(200).json({ok:true,batches,uploads});
        }
        if(["supplier-file","supplier-ack","supplier-confirm"].includes(action)) {
          const batch=current.state.purchaseBatches.find(b=>b.id===body.batchId&&b.serverCreated&&b.status==="발주완료"&&b.suppliers?.includes(body.supplierName));
          if(!batch)throw new AutomationError("INVALID_BATCH","접근할 수 없는 발주입니다");
          if(action==="supplier-file") {
            if(!batch.supplierExport || batch.supplierExport.order.supplier!==body.supplierName)throw new AutomationError("INVALID_BATCH","보관한 발주서 정보가 없습니다");
            const frozen=batch.supplierExport;
            const exported=supplierFile(frozen.order,{suppliers:current.state.suppliers.filter(s=>s.name===body.supplierName),products:[{name:frozen.order.product,option:frozen.order.option,supplierProductName:frozen.productName}],settings:{senderName:frozen.senderName,senderPhone:frozen.senderPhone,senderAddress:frozen.senderAddress}});
            return res.status(200).json({ok:true,fileName:exported.fileName,fileBase64:exported.fileBase64});
          }
          const payload={batchId:batch.id,supplierName:body.supplierName};
          let key=`${batch.id}:${body.supplierName}`;
          if(action==="supplier-confirm") {
            const confirmation=supplierConfirmation(body);
            if(!confirmation)throw new AutomationError("INVALID_CONFIRMATION","공급 가능 여부와, 가능한 경우 확정 총액·출고 예정일을 확인하세요");
            payload.confirmation=confirmation;
            key+=":supply";
          }
          const owner=crypto.randomUUID();await store.rpc("lease",{owner});
          try {await store.rpc("enqueue",{owner,job:{id:jobId("receipt",key),kind:"receipt",payload}});return res.status(202).json({ok:true,accepted:true});}finally{await store.rpc("release",{owner}).catch(()=>{});}
        }
        if(typeof body.eventId!=="string"||!body.eventId||body.eventId.length>160)throw new AutomationError("INVALID_EVENT","고유 회신 eventId가 필요합니다");
        let rows;
        if(body.fileBase64){
          if(typeof body.fileBase64!=="string"||body.fileBase64.length>3*1024*1024)throw new AutomationError("FILE_TOO_LARGE","송장 파일 크기 초과");
          const bytes=Buffer.from(body.fileBase64,"base64");
          const parsed=await parseInvoiceFile({name:String(body.fileName||"송장.xlsx"),size:bytes.length,arrayBuffer:async()=>bytes},XLSX,current.state.suppliers.filter(s=>s.name===body.supplierName));
          rows=parsed.entries.map(r=>({id:r.id,carrier:r.carrier,invoice:r.invoice,...(r.parseError?{parseError:r.parseError}:{})}));
        }else{
          if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>1000)throw new AutomationError("INVALID_ROWS","송장 행은 1~1000개여야 합니다");
          rows=body.rows.map(r=>{if(!r||typeof r.id!=="string"||typeof r.carrier!=="string"||typeof r.invoice!=="string")throw new AutomationError("INVALID_ROWS","송장 ID·택배사·번호는 텍스트여야 합니다");return{id:r.id,carrier:r.carrier,invoice:r.invoice};});
        }
        const owner=crypto.randomUUID();await store.rpc("lease",{owner});
        try{const queued=await store.rpc("enqueue",{owner,job:{id:jobId("inbox",`${body.supplierName}:${body.eventId}`),kind:"inbox",payload:{supplierName:body.supplierName,rows}}});return res.status(202).json({ok:true,accepted:true,eventId:body.eventId,status:queued.job.status});}finally{await store.rpc("release",{owner}).catch(()=>{});}
      }
      return res.status(405).json({ok:false,code:"METHOD_NOT_ALLOWED"});
    }catch(error){
      const code=error.code||"AUTOMATION_FAILED";
      const status=["BUSY","REVISION_CONFLICT","LEASE_LOST","INTENT_CONFLICT","NOT_RETRYABLE"].includes(code)?409:/^INVALID_|FILE_TOO|BAD_ORDER/.test(code)?400:503;
      return res.status(status).json({ok:false,code,message:error instanceof AutomationError?error.message:"데이터 형식·서버 설정·작업 기록을 확인하세요"});
    }
  };
}
const hostedHandler=createAutomationHandler();
export default function handler(req,res){
  if(blockHosted(req,res,'automation'))return;
  return hostedHandler(req,res);
}
