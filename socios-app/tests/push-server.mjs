import assert from 'node:assert/strict';
import {build} from 'esbuild';
await build({entryPoints:[new URL('../supabase/functions/push-club/index.ts',import.meta.url).pathname],outfile:new URL('../node_modules/.cache/push-server.mjs',import.meta.url).pathname,bundle:true,format:'esm',platform:'node',plugins:[{name:'mock-webpush',setup(b){b.onResolve({filter:/^npm:web-push/},()=>({path:'web-push',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`export default {generateVAPIDKeys:()=>({publicKey:'public',privateKey:'private'}),generateRequestDetails:(s,p)=>({endpoint:s.endpoint,headers:{},body:p})}` }));}}]});
globalThis.Deno={env:{get:k=>({WEBHOOK_SECRET:'secret',SUPABASE_URL:'https://db.example',SUPABASE_SERVICE_ROLE_KEY:'server'}[k])}};
const {handle,validEndpoint}=await import('../node_modules/.cache/push-server.mjs');
assert.equal(validEndpoint('https://fcm.googleapis.com/wp/abc'),true);
assert.equal(validEndpoint('https://web.push.apple.com/Qabc'),true);
for(const bad of ['http://fcm.googleapis.com/','https://fcm.googleapis.com.evil.example/','https://127.0.0.1/','https://user:pass@web.push.apple.com/','https://web.push.apple.com:8080/'])assert.equal(validEndpoint(bad),false,bad);
let jobs=[],writes=[],newsCalls=0;let delivery=201,newsUnavailable=false;
globalThis.fetch=async(url,options)=>{
 if(url.startsWith('https://casasdeharobtt.es/data/news.json'))return newsUnavailable ? new Response(null,{status:503}) : Response.json([{title:'Crónica',date:'2026-12-08'}]);
 if(url.includes('/rpc/club_sync_news')){newsCalls++;return Response.json(1);}
 if(url.includes('/rpc/club_push_keys'))return Response.json({publicKey:'public',privateKey:'private'});
 if(url.includes('/rpc/club_claim_push'))return Response.json(jobs);
 if(url.includes('/rest/v1/')){writes.push([url,options]);return new Response(null,{status:204});}
 assert.equal(options.redirect,'error');return new Response(null,{status:delivery});
};
assert.equal((await handle(new Request('https://function.example',{method:'POST'}))).status,401);
assert.deepEqual(await (await handle(new Request('https://function.example'))).json(),{publicKey:'public'});
const request=()=>new Request('https://function.example',{method:'POST',headers:{'x-webhook-secret':'secret'}});
jobs=[{job_id:'one',token:'lease',subscription_id:'sub',endpoint:'https://fcm.googleapis.com/wp/one',title:'Ruta',body:'Una salida',url:'/socios/'}];
assert.equal((await (await handle(request())).json()).sent,1);
assert.ok(writes.some(([url,o])=>url.includes('lease_token=eq.lease')&&JSON.parse(o.body).state==='sent'));
writes=[];delivery=410;assert.equal((await (await handle(request())).json()).expired,1);
assert.ok(writes.some(([url,o])=>url.includes('club_push_subscriptions')&&o.method==='DELETE'));
writes=[];delivery=503;assert.equal((await (await handle(request())).json()).failed,1);
assert.ok(writes.some(([,o])=>JSON.parse(o.body).state==='pending'));
assert.equal(newsCalls,3,'each authenticated cron syncs the live feed');
newsUnavailable=true;delivery=201;
const fallback=await (await handle(request())).json();
assert.equal(fallback.newsSync,'retry');assert.equal(fallback.sent,1,'news outage does not block other push jobs');
newsUnavailable=false;
jobs[0].url='/news.html';
await handle(request());
assert.ok(writes.some(([url,o])=>url.includes('lease_token=eq.lease')&&JSON.parse(o.body).state==='sent'));
console.log('Push server auth, key privacy, endpoint restrictions, expiry and retry: OK');
