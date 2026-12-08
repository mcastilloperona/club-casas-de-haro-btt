import assert from 'node:assert/strict';
import {build} from 'esbuild';
await build({entryPoints:[new URL('../src/push.js',import.meta.url).pathname],outfile:new URL('../node_modules/.cache/push-client-isolation.mjs',import.meta.url).pathname,bundle:true,format:'esm',platform:'node',define:{'import.meta.env':'{}'},plugins:[{name:'mock-db',setup(b){b.onResolve({filter:/^\.\/supabase$/},()=>({path:'db',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`export const supabase={from:()=>({delete:()=>({eq:async()=>({error:null})})})};`}));}}]});
let unsubscribed=0;
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:{getRegistration:async()=>({pushManager:{getSubscription:async()=>({endpoint:'https://fcm.googleapis.com/wp/shared',unsubscribe:async()=>{unsubscribed++;return true;}})}})}}});
const {disablePush}=await import('../node_modules/.cache/push-client-isolation.mjs');
await disablePush();assert.equal(unsubscribed,0,'member sign-out must preserve the shared public News endpoint');
console.log('Member push disable preserves independent public News: OK');
