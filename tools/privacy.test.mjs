import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import vm from 'node:vm';

test('public pages have a referrer policy and cannot load Google frames or analytics', () => {
  for (const file of readdirSync('.').filter(f=>f.endsWith('.html')).concat('socios/index.html','salir/index.html')) {
    const html=readFileSync(file,'utf8');
    assert.match(html, /name="referrer" content="no-referrer"/, file);
    assert.match(html, /frame-src 'none'/, file);
    assert.doesNotMatch(html, /<iframe|<script[^>]+(?:cloudflareinsights|visit-counter)/, file);
    assert.ok(html.indexOf('Content-Security-Policy')<html.indexOf('<script'), file);
  }
});

test('retired counter clears its marker without clearing member sessions or contacting servers', () => {
  for (const file of ['assets/privacy.js','assets/visit-counter.js']) {
    const removed=[];
    vm.runInNewContext(readFileSync(file,'utf8'), {
      localStorage:{removeItem:key=>removed.push(key)},
      document:{getElementById:()=>null},
      fetch:()=>assert.fail('counter must not contact a server'),
    });
    assert.deepEqual(removed,['cdh_visit_session_v1']);
  }
});

test('expired coordinate queries are removed while preferences and auth data survive', () => {
  const state={ 'salir-query-v3:expired':JSON.stringify({at:Date.now()-700000,data:{}}), 'salir-query-v3:fresh':JSON.stringify({at:Date.now(),data:{}}), 'salir-location':'private location', 'sb-auth-token':'session' };
  const storage=new Proxy({getItem:k=>state[k]||null,removeItem:k=>delete state[k]}, {ownKeys:()=>Object.keys(state),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})});
  vm.runInNewContext(readFileSync('salir/data-client.js','utf8'),{localStorage:storage,window:{},Date,Map,Object,Number,JSON});
  assert.equal(state['salir-query-v3:expired'],undefined);
  assert.ok(state['salir-query-v3:fresh']);
  assert.equal(state['salir-location'],'private location');
  assert.equal(state['sb-auth-token'],'session');
});

test('route sync cannot silently reinstall retired analytics', () => {
  assert.doesNotMatch(readFileSync('scripts/sync_next_route.py','utf8'),/cloudflareinsights|cf-beacon|ensure_cloudflare/);
});
