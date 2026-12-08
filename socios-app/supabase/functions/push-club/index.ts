import webpush from 'npm:web-push@3.6.7';
const origin = 'https://casasdeharobtt.es';
const headers = {'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Vary':'Origin'};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
import {validEndpoint} from '../_shared/push-endpoint.ts';
export {validEndpoint} from '../_shared/push-endpoint.ts';
export async function handle(req:Request):Promise<Response> {
  if(req.method==='OPTIONS')return new Response(null,{headers:{...headers,'Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
  if(!['GET','POST'].includes(req.method))return json({error:'Método no permitido'},405);
  if(req.method==='POST' && (!Deno.env.get('WEBHOOK_SECRET') || req.headers.get('x-webhook-secret')!==Deno.env.get('WEBHOOK_SECRET')))return json({error:'No autorizado'},401);
  const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const base=Deno.env.get('SUPABASE_URL');
  if(!service || !base)return json({error:'Servicio no configurado'},503);
  const db=async(path:string,method='POST',data:unknown={})=>{
    const r=await fetch(`${base}/rest/v1/${path}`,{method,headers:{'Content-Type':'application/json',apikey:service,Authorization:`Bearer ${service}`},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw new Error(`Database ${r.status}`);
    const t=await r.text();return t?JSON.parse(t):null;
  };
  try {
    // Generate once, persist privately; concurrent initializations return the winning pair.
    const candidate=webpush.generateVAPIDKeys();
    const keys=await db('rpc/club_push_keys','POST',{pub:candidate.publicKey,priv:candidate.privateKey});
    if(req.method==='GET')return json({publicKey:keys.publicKey});
    // Read the published site, so a failed deployment never announces an unpublished article.
    let newsSync = 'ok';
    try {
      const response = await fetch(`${origin}/data/news.json?push=${Date.now()}`, {cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw new Error('News feed unavailable');
      const items = await response.json();
      if(!Array.isArray(items) || items.length>1000)throw new Error('Invalid news feed');
      await db('rpc/club_sync_news','POST',{items});
    } catch { newsSync = 'retry'; } // Keep route/chat delivery running; retry news next minute.
    const memberJobs=await db('rpc/club_claim_push','POST',{batch_size:10});
    const newsJobs=await db('rpc/club_claim_news_push','POST',{batch_size:10});
    const jobs=[...memberJobs.map((j:any)=>({...j,channel:'member'})),...newsJobs.map((j:any)=>({...j,channel:'news'}))];
    let sent=0,failed=0,expired=0;
    for(const job of jobs){
      const path=`club_push_jobs?id=eq.${job.job_id}&lease_token=eq.${job.token}&state=eq.processing`;
      const finish=async(outcome:string,last_error:string|null=null)=>{
        if(job.channel==='news')return db('rpc/club_finish_news_push','POST',{job_id:job.job_id,token:job.token,outcome});
        if(outcome==='expired')return db(`club_push_subscriptions?id=eq.${job.subscription_id}`,'DELETE',undefined);
        return db(path,'PATCH',{state:outcome,last_error,...(outcome==='sent'?{sent_at:new Date().toISOString()}:{}),...(outcome==='pending'?{due_at:new Date(Date.now()+300000).toISOString()}:{})});
      };
      try {
        if(!validEndpoint(job.endpoint)) {await finish('failed','Servicio push no admitido');failed++;continue;}
        const details=webpush.generateRequestDetails({endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth}},JSON.stringify({title:job.title,body:job.body,url:job.url,tag:job.job_id,news:job.url==='/news.html'}),{vapidDetails:{subject:origin,publicKey:keys.publicKey,privateKey:keys.privateKey},TTL:3600,urgency:'normal'});
        const r=await fetch(details.endpoint,{method:'POST',headers:details.headers,body:details.body,redirect:'error',signal:AbortSignal.timeout(8000)});
        await r.arrayBuffer();
        if(r.status===404 || r.status===410){await finish('expired');expired++;continue;}
        if(!r.ok)throw new Error(`Push ${r.status}`);
        await finish('sent');sent++;
      }catch(error){
        failed++;
        // Do not log endpoints, keys or notification contents.
        const message=error instanceof Error && /^Push \d+$/.test(error.message)?error.message:'No se pudo entregar el aviso';
        await finish('pending',message);
      }
    }
    return json({sent,failed,expired,newsSync});
  } catch {return json({error:'No se ha podido procesar push'},500);}
}
if(import.meta.main)Deno.serve(handle);
