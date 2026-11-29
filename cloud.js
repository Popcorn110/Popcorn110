'use strict';
const cfg=window.GUEST_CONFIG||{};
let auth,account,base=null,pending=null,busy=false,ready=false,blocked=false,lastSync='',storageKey='';
const status=(msg,kind='')=>{$('cloudStatus').textContent=msg;$('cloudStatus').className='cloud-status '+kind;};
const formatTime=v=>new Date(v).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'});
const hasDialog=()=>!!document.querySelector('dialog[open]');
function controls(){
 $('workspace').hidden=!account||!ready;
 $('workspace').inert=busy||blocked||!!pending;
 $('cloudBackup').hidden=!account||(!ready&&!pending);
 $('syncBtn').hidden=!account;$('syncBtn').disabled=busy;
 $('logoutBtn').hidden=!account;$('logoutBtn').disabled=busy;
 $('loginForm').hidden=!!account;$('loginBtn').disabled=busy||!auth;
 $('cloudAccount').textContent=account?'Konto: '+(account.email||'Angemeldet'):'Noch nicht angemeldet';
 $('storageInfo').textContent=lastSync?'Cloud: zuletzt geprüft '+lastSync:'Cloud – noch nicht synchronisiert.';
}
function remember(){try{if(pending)localStorage.setItem(storageKey,JSON.stringify(pending));else localStorage.removeItem(storageKey);return true;}catch{return false;}}
function check(r){if(r.error)throw Error(r.error.message);return r.data;}
async function readCloud(){const row=check(await auth.from('guest_lists').select('revision,data,updated_at').eq('owner_id',account.id).maybeSingle());return row?{...row,data:validate(row.data)}:null;}
function clearConflict(){blocked=false;$('conflicts').hidden=true;$('conflicts').replaceChildren();}
function showConflict(remote){blocked=true;const el=$('conflicts');el.hidden=false;el.replaceChildren();const h=document.createElement('h3');h.textContent='Zwei unterschiedliche Datenstände';el.append(h);const p=document.createElement('p');p.textContent='Ein anderes Gerät hat inzwischen Änderungen gespeichert. Sichere beide Versionen als JSON, bevor du entscheidest. Es wird nichts automatisch überschrieben.';el.append(p);
 const entries=[{label:'Meine lokalen Änderungen',data:pending.data,local:true},{label:'Cloud-Version'+(remote?' · '+formatTime(remote.updated_at):' (leer)'),data:remote?.data||blank(),local:false}];
 for(const entry of entries){const row=document.createElement('div');row.className='conflict-row';const caption=document.createElement('span');caption.textContent=entry.label;const dl=document.createElement('button');dl.textContent='JSON sichern';dl.onclick=()=>download(JSON.stringify(entry.data,null,2),'Gaesteliste-'+(entry.local?'lokal':'cloud')+'-'+fileDate()+'.json','application/json');const use=document.createElement('button');use.textContent='Diesen Stand übernehmen';use.onclick=()=>{if(busy||!confirm('Diesen Datenstand als gemeinsame Liste übernehmen? Sichere vorher beide Versionen.'))return;run(async()=>{const latest=await readCloud();if((latest?.revision||null)!==(remote?.revision||null)){showConflict(latest);return;}if(entry.local){pending={revision:crypto.randomUUID(),base:latest?.revision||null,data:validate(entry.data)};remember();await push();}else{pending=null;remember();accept(latest);}});};row.append(caption,dl,use);el.append(row);}
 status('Konflikt erkannt – bitte eine Version auswählen.','error');controls();}
function accept(row){base=row?.revision||null;db=row?validate(row.data):blank();ready=true;lastSync=formatTime(Date.now());clearConflict();render();status(row?'In der Cloud gespeichert · '+lastSync:'Cloud bereit – noch keine Gästeliste gespeichert.','ok');}
async function push(){if(!pending)return;const p=pending;status('Speichere in der Cloud …','wait');const values={revision:p.revision,data:p.data,updated_at:new Date().toISOString()};let r;
 if(p.base===null){r=await auth.from('guest_lists').insert({owner_id:account.id,...values}).select('revision,data,updated_at').single();if(r.error&&r.error.code!=='23505')throw Error(r.error.message);}else{r=await auth.from('guest_lists').update(values).eq('owner_id',account.id).eq('revision',p.base).select('revision,data,updated_at').maybeSingle();if(r.error)throw Error(r.error.message);}
 if(r.data){pending=null;remember();accept(r.data);return;}
 const remote=await readCloud();if(remote?.revision===p.revision){pending=null;remember();accept(remote);}else showConflict(remote);
}
async function reconcile(){const remote=await readCloud();if(pending){if(remote?.revision===pending.revision){pending=null;remember();accept(remote);return;}if((remote?.revision||null)!==pending.base){showConflict(remote);return;}await push();return;}if(base!==null&&!remote)throw Error('Cloud-Liste fehlt. Bitte Projekt prüfen.');if(!ready||base!==(remote?.revision||null))accept(remote);else{lastSync=formatTime(Date.now());clearConflict();status('Synchronisiert · '+lastSync,'ok');}}
async function run(fn){if(busy)return;busy=true;controls();try{await fn();}catch(e){blocked=true;status((pending?'Noch nicht in der Cloud gespeichert. '+(remember()?'Entwurf auf diesem Gerät gesichert. ':'Bitte jetzt JSON sichern! '):'Synchronisierung fehlgeschlagen. ')+e.message,'error');}finally{busy=false;controls();}}
function cloudSave(msg){if(!ready||blocked||busy||pending){tell('Bearbeitung ist derzeit nicht verfügbar.',true);return;}try{pending={revision:crypto.randomUUID(),base,data:validate(db)};remember();render();tell(msg+' Cloud-Speicherung läuft …');run(reconcile);}catch(e){blocked=true;status(e.message,'error');controls();}}
async function connect(a){account=a;storageKey='guest-supabase-pending:'+cfg.url+':'+a.id;try{const raw=localStorage.getItem(storageKey);if(raw){const p=JSON.parse(raw);if(typeof p.revision!=='string'||!(p.base===null||typeof p.base==='string'))throw Error('Lokaler Entwurf ungültig.');p.data=validate(p.data);pending=p;db=p.data;}}catch(e){blocked=true;status('Lokaler Entwurf nicht lesbar: '+e.message,'error');controls();return;}await run(reconcile);}
$('cloudBackup').onclick=()=>download(JSON.stringify(pending?.data||db,null,2),'Gaesteliste-Sicherung-'+fileDate()+'.json','application/json');
$('syncBtn').onclick=()=>{if(hasDialog())return alert('Bitte zuerst die Bearbeitung schließen.');run(reconcile);};
$('loginForm').onsubmit=async e=>{e.preventDefault();if(busy||!auth)return;busy=true;controls();try{const result=check(await auth.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value}));$('password').value='';busy=false;await connect(result.user);}catch(e){status('Anmeldung fehlgeschlagen: '+e.message,'error');}finally{busy=false;controls();}};
$('logoutBtn').onclick=async()=>{if(hasDialog())return alert('Bitte zuerst die Bearbeitung schließen.');if(pending)return alert('Bitte zuerst synchronisieren oder Konflikt lösen. Sichere den Entwurf bei Bedarf als JSON.');await run(async()=>{check(await auth.auth.signOut({scope:'local'}));account=null;base=null;db=blank();ready=false;lastSync='';clearConflict();render();status('Abgemeldet.');});};
window.addEventListener('beforeunload',e=>{if(pending||busy){e.preventDefault();e.returnValue='';}});
function autoRefresh(){if(account&&!busy&&!hasDialog()&&!document.hidden)run(reconcile);}
window.addEventListener('online',autoRefresh);document.addEventListener('visibilitychange',autoRefresh);setInterval(autoRefresh,30000);
(async()=>{controls();if(location.protocol!=='https:'&&location.hostname!=='localhost'&&location.hostname!=='127.0.0.1'){status('Bitte über die HTTPS-Adresse der veröffentlichten Anwendung öffnen.','error');return;}if(!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(cfg.url||'')||!cfg.key||cfg.key.startsWith('DEIN-')||cfg.key.startsWith('sb_secret_')){status('Einrichtung erforderlich: Projekt-URL und öffentlichen Publishable Key in config.js eintragen.','wait');return;}try{if(!window.supabase)throw Error('Supabase-Bibliothek konnte nicht geladen werden.');auth=window.supabase.createClient(cfg.url,cfg.key);const {session}=check(await auth.auth.getSession());if(session)await connect(session.user);else status('Bitte mit deinem Gästelisten-Konto anmelden.');}catch(e){status('Verbindung konnte nicht initialisiert werden: '+e.message,'error');}finally{controls();}})();
