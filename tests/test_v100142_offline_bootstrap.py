"""Reproduce an iPhone offline restart after a media-heavy service-worker update."""

from pathlib import Path
import subprocess

from versioning import CURRENT_APP_VERSION

ROOT = Path(__file__).resolve().parents[1]
WORKER = (ROOT / "service-worker.js").read_text(encoding="utf-8")
HTML = (ROOT / "index.html").read_text(encoding="utf-8")


def run_node(source):
    result = subprocess.run(
        ["node", "-e", source], cwd=ROOT, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_core_install_and_archived_boot_assets_do_not_require_network():
    run_node(r"""
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const listeners={},storage=new Map(),deleted=[],requests=[];
const scope='https://example.test/app/';
const key=value=>new URL(typeof value==='string'?value:value.url,scope).href;
const cacheFor=name=>{
  if(!storage.has(name))storage.set(name,new Map());
  const data=storage.get(name);
  return {
    async addAll(paths){
      assert(paths.includes('./index.html'));
      assert(paths.some(p=>p.includes('app.js?v=')));
      // An iPhone rejecting a portrait/audio during one giant addAll must not
      // abort installation of the HTML, JavaScript, CSS, and game data.
      if(paths.some(p=>/\.(?:png|webp|ogg|mp3)(?:\?|$)/.test(p)))
        throw Error('QuotaExceededError: an optional image was too large');
      for(const p of paths)data.set(key(p),new Response('new:'+p));
    },
    async match(path,options){
      const k=key(path);
      const result=data.get(k);
      if(result)return result.clone();
      if(options?.ignoreSearch){
        const plain=new URL(k).pathname;
        for(const [cached,response] of data)
          if(new URL(cached).pathname===plain)return response.clone();
      }
    },
    async add(path){throw Error('Should not load optional media during install');},
    async put(path,response){data.set(key(path),response.clone());},
    async keys(){return [...data.keys()].map(url=>new Request(url));}
  };
};
const old='tomb-world-battle-guide-previous';
storage.set(old,new Map([
  [key('./index.html'),new Response('old shell')],
  [key('./Assets/Images/TombUI/DeathKorps/Death_Korps_gunner_flamer.png'),new Response('old gunner')],
  [key('./Player_Operatives/manifest.json'),new Response('{"teams":[]}')]
]));
const context={
  URL,Request,Response,console,
  fetch:async request=>{requests.push(key(request));throw Error('offline');},
  caches:{
    open:async name=>cacheFor(name),
    keys:async()=>[...storage.keys()],
    delete:async name=>{deleted.push(name);return storage.delete(name);}
  },
  self:{
    location:{origin:'https://example.test'},
    clients:{claim:async()=>{}},
    addEventListener:(name,fn)=>{listeners[name]=fn;}
  }
};
vm.createContext(context);
vm.runInContext(fs.readFileSync('service-worker.js','utf8'),context);
const dispatch=async event=>{
  let promise;
  listeners[event]({waitUntil:p=>promise=p});
  await promise;
};
(async()=>{
  await dispatch('install');
  await dispatch('activate');
  assert.deepEqual(deleted,[],'the last offline cache was deleted prematurely');
  const navigation={method:'GET',mode:'navigate',url:scope,headers:new Headers()};
  let outgoing;
  listeners.fetch({request:navigation,respondWith:p=>outgoing=p});
  assert.equal(await (await outgoing).text(),'new:./');
  // Simulate iOS evicting the current app shell: the previous one must
  // still recover the navigation rather than returning a white page.
  for(const cached of storage.values())
    for(const url of [...cached.keys()])
      if(url===key('./')||url===key('./index.html'))cached.delete(url);
  storage.get(old).set(key('./index.html'),new Response('old shell'));
  listeners.fetch({request:navigation,respondWith:p=>outgoing=p});
  assert.equal(await (await outgoing).text(),'old shell');
  const script={method:'GET',mode:'cors',url:key('app.js?v=older'),headers:new Headers()};
  storage.get(old).set(key('app.js?v=older'),new Response('old js'));
  listeners.fetch({request:script,respondWith:p=>outgoing=p});
  assert.equal(await (await outgoing).text(),'old js');
  const image={method:'GET',mode:'cors',url:key('Assets/Images/TombUI/DeathKorps/Death_Korps_gunner_flamer.png'),headers:new Headers()};
  listeners.fetch({request:image,respondWith:p=>outgoing=p});
  assert.equal(await (await outgoing).text(),'old gunner');
  assert.equal(requests.length,0,'Cached shell, code, and art should not attempt network requests');
})().catch(e=>{console.error(e);process.exit(1)});
""")


def test_static_contract_version_and_no_saved_game_changes():
    assert "const CORE_PRECACHE_ASSETS=PRECACHE_ASSETS.filter" in WORKER
    assert "const OPTIONAL_PRECACHE_ASSETS=PRECACHE_ASSETS.filter" in WORKER
    assert "cache.addAll(CORE_PRECACHE_ASSETS)" in WORKER
    assert "cache.addAll(PRECACHE_ASSETS)" not in WORKER
    assert "archivedCacheMatch(request)" in WORKER
    assert "event.waitUntil(self.clients.claim());" in WORKER
    assert "V" + CURRENT_APP_VERSION in HTML
    assert f"styles.css?v={CURRENT_APP_VERSION}" in HTML
    assert f"app.js?v={CURRENT_APP_VERSION}" in HTML
    assert f"const APP_VERSION = '{CURRENT_APP_VERSION}';" in WORKER


def test_reuses_unversioned_media_refreshes_versioned_art_and_prunes_only_when_ready():
    run_node(r"""
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const scope='https://example.test/app/',old='tomb-world-battle-guide-older';
const key=v=>new URL(typeof v==='string'?v:v.url,scope).href;
const listeners={},data=new Map([[old,new Map([
  [key('./Assets/Images/TombUI/DeathKorps/Death_Korps_gunner_flamer.png'),new Response('old gunner')],
  [key('./Assets/Maps/mission-01.png?v=old'),new Response('old map')]
])]]);
const added=[],removed=[];
const cacheFor=name=>{
  if(!data.has(name))data.set(name,new Map());
  const values=data.get(name);
  return {
    async addAll(paths){for(const p of paths)values.set(key(p),new Response('bootstrap'));},
    async match(req,options){
      const k=key(req);if(values.has(k))return values.get(k).clone();
      if(options?.ignoreSearch){
        for(const [url,value] of values)
          if(new URL(url).pathname===new URL(k).pathname)return value.clone();
      }
    },
    async add(path){added.push(path);values.set(key(path),new Response('fresh:'+path));},
    async put(path,response){values.set(key(path),response.clone());},
    async delete(req,options){
      const k=key(req);
      for(const url of [...values.keys()])
        if(url===k||(options?.ignoreSearch&&new URL(url).pathname===new URL(k).pathname))values.delete(url);
      return true;
    },
    async keys(){return [...values.keys()].map(url=>new Request(url));}
  };
};
const manifests={
  'narration-manifest':{entries:{}},
  'ambient-config':{schemaVersion:1,file:'Ambient/caverns.ogg'},
  'Backgrounds/manifest':{landscape:[]}
};
const context={
 URL,Request,Response,console,
 caches:{
  open:async name=>cacheFor(name),
  keys:async()=>[...data.keys()],
  delete:async name=>{removed.push(name);return data.delete(name);}
 },
 fetch:async url=>{
  const match=Object.entries(manifests).find(([k])=>String(url).includes(k));
  return new Response(match?JSON.stringify(match[1]):'media',{status:200});
 },
 self:{location:{origin:'https://example.test'},clients:{claim:async()=>{}},addEventListener:(n,h)=>listeners[n]=h}
};
vm.createContext(context);vm.runInContext(fs.readFileSync('service-worker.js','utf8'),context);
async function dispatch(type,message){
  let pending;
  listeners[type]({data:message,source:{postMessage:()=>{}},waitUntil:p=>pending=p});
  await pending;
}
(async()=>{
  await dispatch('install');
  assert(data.has(old),'older offline assets were deleted during install');
  await dispatch('activate');
  assert(data.has(old),'older offline assets were deleted before package preparation');
  await dispatch('message',{type:'ENSURE_OFFLINE_PACKAGE'});
  const current=[...data.keys()].find(name=>name!==old);
  assert(current,'missing current cache');
  assert.equal(await (await cacheFor(current).match('./Assets/Images/TombUI/DeathKorps/Death_Korps_gunner_flamer.png')).text(),'old gunner');
  assert.equal(await (await cacheFor(current).match('./Assets/Maps/mission-01.png?v='+current.split('-').at(-1))).text(),'fresh:./Assets/Maps/mission-01.png?v='+current.split('-').at(-1));
  assert(!added.includes('./Assets/Images/TombUI/DeathKorps/Death_Korps_gunner_flamer.png'),'unversioned image re-downloaded instead of being moved');
  assert(added.some(x=>x.startsWith('./Assets/Maps/mission-01.png?v=')),'new map version did not download');
  assert(!data.has(old)&&removed.includes(old),'old caches not pruned after full package completion');
  assert(await cacheFor(current).match('./__offline-package-complete__'),'package readiness marker not written');
})().catch(e=>{console.error(e);process.exit(1)});
""")
