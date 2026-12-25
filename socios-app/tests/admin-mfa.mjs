import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const out = new URL('../node_modules/.cache/admin-mfa.mjs', import.meta.url).pathname;
await mkdir(new URL('../node_modules/.cache/', import.meta.url), { recursive: true });
const mock = `export const supabase = {auth:{mfa:{
 getAuthenticatorAssuranceLevel:async()=>globalThis.__mfa.assuranceError?{error:{message:'Offline'}}:{data:{currentLevel:globalThis.__mfa.aal}},
 listFactors:async()=>({data:{all:globalThis.__mfa.factors,totp:globalThis.__mfa.factors.filter(f=>f.factor_type==='totp'&&f.status==='verified')}}),
 unenroll:async({factorId})=>{globalThis.__mfa.removed.push(factorId);return {error:null}},
 enroll:async()=>{globalThis.__mfa.enrolled++;return {data:{id:'new-factor',totp:{qr_code:'data:image/svg+xml;utf-8,TEST',secret:'TEST-MANUAL-KEY'}}}},
 challengeAndVerify:async(args)=>{globalThis.__mfa.attempt=args;if(globalThis.__mfa.verifyError)return {error:{message:'Invalid code'}};globalThis.__mfa.aal=globalThis.__mfa.nextAal;return {error:null}}
}}};`;
await build({entryPoints:[new URL('../src/AdminMfaGate.jsx',import.meta.url).pathname],outfile:out,bundle:true,format:'esm',platform:'node',jsx:'automatic',external:['react','react/jsx-runtime'],plugins:[{name:'mock-supabase',setup(b){b.onLoad({filter:/\/src\/supabase\.(?:js)?$/},()=>({contents:mock,loader:'js'}))}}]});
const {default:Gate} = await import(out);
let renderer;
const text = node => typeof node==='string'?node:(Array.isArray(node)?node:node?.children||[]).map(text).join('');
const button = name => renderer.root.findAllByType('button').find(b=>text(b).includes(name));
const visible = () => text(renderer.toJSON());
const reset = () => {globalThis.__mfa={aal:'aal1',nextAal:'aal2',factors:[],removed:[],enrolled:0}};
async function mount(){await act(async()=>{renderer=TestRenderer.create(React.createElement(Gate,{onLogout:()=>{globalThis.__mfa.logout=true}},React.createElement('div',null,'PRIVATE DASHBOARD')))});}
async function unmount(){await act(async()=>renderer.unmount());}
async function submit(code='123456') {
 await act(async()=>renderer.root.findByType('input').props.onChange({target:{value:code}}));
 await act(async()=>renderer.root.findByType('form').props.onSubmit({preventDefault(){}}));
}
reset(); await mount();
assert.ok(!visible().includes('PRIVATE DASHBOARD'));
assert.equal(globalThis.__mfa.enrolled,0,'No enrollment during rendering');
globalThis.__mfa.factors=[{id:'abandoned',factor_type:'totp',status:'unverified',friendly_name:'Casas de Haro BTT · 1'},{id:'other',factor_type:'totp',status:'unverified',friendly_name:'Another application'},{id:'verified',factor_type:'totp',status:'verified',friendly_name:'Casas de Haro BTT · 2'}];
await act(async()=>button('Configurar').props.onClick());
assert.deepEqual(globalThis.__mfa.removed,['abandoned'],'Verified and unrelated factors survive');
assert.equal(globalThis.__mfa.enrolled,1);
assert.ok(renderer.root.findAllByType('img').some(i=>i.props.src.startsWith('data:image/svg')));
globalThis.__mfa.verifyError=true; await submit();
assert.ok(visible().includes('No se ha podido verificar'));
assert.ok(!visible().includes('PRIVATE DASHBOARD'));
assert.equal(renderer.root.findByType('input').props.value,'');
globalThis.__mfa.verifyError=false; globalThis.__mfa.nextAal='aal1'; await submit();
assert.ok(!visible().includes('PRIVATE DASHBOARD'),'Successful API response without aal2 fails closed');
globalThis.__mfa.nextAal='aal2'; await submit();
assert.ok(visible().includes('PRIVATE DASHBOARD'));
assert.ok(!visible().includes('TEST-MANUAL-KEY'));
assert.deepEqual(globalThis.__mfa.attempt,{factorId:'new-factor',code:'123456'});
await unmount();
reset();globalThis.__mfa.factors=[{id:'existing',factor_type:'totp',status:'verified',friendly_name:'My phone'}];await mount();
assert.equal(button('Configurar'),undefined);assert.equal(globalThis.__mfa.enrolled,0);
await submit();assert.equal(globalThis.__mfa.attempt.factorId,'existing');assert.ok(visible().includes('PRIVATE DASHBOARD'));await unmount();
reset();globalThis.__mfa.assuranceError=true;await mount();assert.ok(!visible().includes('PRIVATE DASHBOARD'));assert.ok(button('Reintentar'));
globalThis.__mfa.assuranceError=false;await act(async()=>button('Reintentar').props.onClick());assert.ok(button('Configurar'));
await act(async()=>button('Cerrar sesión').props.onClick());assert.equal(globalThis.__mfa.logout,true);await unmount();
reset();globalThis.__mfa.aal='aal2';await mount();assert.ok(visible().includes('PRIVATE DASHBOARD'));await unmount();
console.log('MFA: enrollment explícito, factores preservados, errores, aal2 obligatorio y acceso posterior superados.');
