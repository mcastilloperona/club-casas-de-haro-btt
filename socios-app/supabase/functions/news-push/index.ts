import webpush from 'npm:web-push@3.6.7';
import {validEndpoint} from '../_shared/push-endpoint.ts';
const origin='https://casasdeharobtt.es';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store'};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
async function readBody(req:Request):Promise<any>{
 const reader=req.body?.getReader();if(!reader)throw new Error('Empty request');
 const parts:Uint8Array[]=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();throw new Error('Large request');}parts.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
 return JSON.parse(new TextDecoder().decode(bytes));
}
export async function handle(req:Request):Promise<Response>{
 if(req.method==='OPTIONS')return new Response(null,{headers:{...headers,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
 if(!['GET','POST'].includes(req.method))return json({error:'Método no permitido'},405);
 if(req.method==='POST' && (req.headers.get('origin')!==origin || !req.headers.get('content-type')?.startsWith('application/json')))return json({error:'Solicitud no permitida'},403);
 let input:any;
 if(req.method==='POST'){
  try{input=await readBody(req);}catch{return json({error:'Solicitud no válida'},400);}
  const s=input.subscription;
  if(!['subscribe','status','unsubscribe','test'].includes(input.action) || !s || !validEndpoint(s.endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(s.keys?.p256dh||'') || !/^[A-Za-z0-9_-]{20,30}$/.test(s.keys?.auth||''))return json({error:'Suscripción no válida'},400);
 }
 const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),base=Deno.env.get('SUPABASE_URL');
 if(!service || !base)return json({error:'Servicio no configurado'},503);
 const db=async(path:string,data:unknown)=>{
  const response=await fetch(`${base}/rest/v1/rpc/${path}`,{method:'POST',headers:{'Content-Type':'application/json',apikey:service,Authorization:`Bearer ${service}`},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('Database error');return response.json();
 };
 try{
  const candidate=webpush.generateVAPIDKeys();
  const keys=await db('club_push_keys',{pub:candidate.publicKey,priv:candidate.privateKey});
  if(req.method==='GET')return json({publicKey:keys.publicKey});
  const ip=req.headers.get('x-forwarded-for')?.split(',')[0].trim()||'unknown';
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(keys.privateKey+':'+ip));
  const rateKey=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const s=input.subscription;
  const active=await db('club_news_device',{operation:input.action,device_endpoint:s.endpoint,device_p256dh:s.keys.p256dh,device_auth:s.keys.auth,rate_key:rateKey});
  return json({active});
 }catch{return json({error:'No se pudieron guardar los avisos. Inténtalo de nuevo en unos minutos.'},503);}
}
if(import.meta.main)Deno.serve(handle);
