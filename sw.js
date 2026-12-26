const CACHE='lobit-local-health-camera-v5';
const SHELL=['./','./index.html','./app.js','./local-db.js','./config.js','./rabbit-bot.js','./rabbit-bot.css','./rabbit-knowledge.json','./rabbit-mini.css','./rabbit-mini.js','./mobile-install.js','./health-camera.js','./health-camera.css','./privacy.html','./manifest.json','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('lobit-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 const url=new URL(e.request.url);const scope=new URL('./',self.location.href);
 if(!url.pathname.startsWith(scope.pathname))return;
 const relative='./'+url.pathname.slice(scope.pathname.length);
 if(!SHELL.includes(relative))return;
 e.respondWith(caches.match(relative).then(hit=>hit||fetch(e.request)));
});
