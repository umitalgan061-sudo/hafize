/** Owner project inventory from GitHub repository list, source titles, README and Firebase config (2026-11-24).
 * URLs are documented/configured destinations, never evidence of live health.
 * This module grants no access and performs no network or mutation. */
export const KALE_REPOSITORY = "umitalgan061-sudo/kale-muhafizi-ar";
export const RETAKE_REPOSITORY = "umitalgan061-sudo/retake";
// Retake web/app/worker source only. CI workflows (deploy secrets), native iOS
// build, Cloud Functions, dependency manifests and secret/config files stay
// operator-owned. Deploy itself runs from the hafize repo's retake workflow.
export function retakeSourcePathAllowed(path:string):boolean{
  if(!/^[A-Za-z0-9_./-]{1,200}$/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..'||s.startsWith('.')))return false;
  if(/(?:^|[/._-])(?:secrets?|credentials?|private[-_]?key|id_rsa|token|auth|permission|policy|security)(?:[/._-]|$)/i.test(path))return false;
  if(/\.(?:pem|key|p12|pfx|crt|cer|keystore|jks|env)$/i.test(path))return false;
  if(/^(?:functions|ios|workflows|tools|models|reference-faces)\//.test(path))return false;
  if(/(?:^|\/)(?:package(?:-lock)?|firebase|firebaserc|manifest\.webmanifest|tsconfig|vite\.config)\b/i.test(path))return false;
  return /^(?:(?:index\.html|app\.js|styles\.css|sw\.js)|(?:src|worker|assets|icons)\/[A-Za-z0-9_/-][A-Za-z0-9_./-]*\.(?:js|ts|mjs|css|html|svg))$/.test(path);
}
// Game code only. Workflows, dependency manifests, secrets and infrastructure
// remain operator-owned; changing the game does not authorize a new deployment.
export function kaleSourcePathAllowed(path:string):boolean{
  // Owner granted the kale agent the whole repository. Only two things stay
  // out, because untrusted web/file content can steer the agent and these
  // would let it leak the owner's credentials: CI workflows (they hold deploy
  // secrets) and secret/key files. Everything else — package.json, vite
  // config, scripts, tests, docs, assets, src — is writable.
  if(!/^[A-Za-z0-9_./-]{1,200}$/.test(path)||path.split('/').some(s=>!s||s==='.'||s==='..'))return false;
  if(path.split('/').some(s=>s.startsWith('.')))return false; // .github/, .env, .npmrc, .git…
  if(/(?:^|[/._-])(?:secrets?|credentials?|private[-_]?key|id_rsa|token)(?:[/._-]|$)/i.test(path))return false;
  if(/\.(?:pem|key|p12|pfx|crt|cer|keystore|jks)$/i.test(path))return false;
  return true;
}
export const OWNER_PROJECTS = [
  {id:"kale-ar",name:"Kale Muhafızı AR",repository:KALE_REPOSITORY,path:".",aliases:["kale muhafizi ar","kale muhafizi","kale-muhafizi-ar","telefon kamerasi oyunu"],urls:[],evidence:"Independent repository; imported from Hafize PR #1151 into Kale Muhafızı AR PR #1. Check PR head, not just main. Existing PR #1 uses import/pr-1151: The kale agent may edit any non-CI, non-secret file, open PRs, merge when quality.yml is green (merge = Render deploy) and roll back its own merges. No verified live URL.",level:"source"},
  {
    "id": "hafize",
    "name": "Hafize AI",
    "repository": "umitalgan061-sudo/hafize",
    "path": "public/",
    "aliases": [
      "hafize ai",
      "hafize-ua",
      "hafize-free",
      "hafize yapay zeka"
    ],
    "urls": [
      "https://hafize-ua.web.app",
      "https://hafize-free.onrender.com"
    ],
    "evidence": "Firebase workflow; Render service hafize-free; main server.ts",
    "level": "config"
  },
  {
    "id": "hafize-legacy",
    "name": "Hafize eski uygulaması",
    "repository": "umitalgan061-sudo/hafize-siteler",
    "path": "hafize-uyum/",
    "aliases": [
      "hafize eski",
      "hafize-23465",
      "hafize uyum"
    ],
    "urls": [
      "https://hafize-23465.web.app",
      "https://hafize-ua.web.app"
    ],
    "evidence": "firebase.json target hafize; sites/hafize; projelerim-8fecd also maps hafize-ua, shared target: confirm actual release source",
    "level": "config"
  },
  {
    "id": "borsa",
    "name": "Borsa Günlüğü",
    "repository": "umitalgan061-sudo/hafize-siteler",
    "path": "borsa-gunlugu/",
    "aliases": [
      "borsa gunlugu",
      "borsa-gunlugu",
      "borsa-gunlugu-ua"
    ],
    "urls": [
      "https://borsa-gunlugu.web.app",
      "https://borsa-gunlugu-ua.web.app"
    ],
    "evidence": "firebase.json target borsa; sites/borsa; projects hafize-23465 and projelerim-8fecd",
    "level": "config"
  },
  {
    "id": "etkinlik",
    "name": "Etkinlik / Tiyatro Günlüğü",
    "repository": "umitalgan061-sudo/hafize-siteler",
    "path": "etkinlik/",
    "aliases": [
      "etkinlik gunlugu",
      "tiyatro gunlugu",
      "etkinlik-gunlugu",
      "etkinlik-gunlugu-ua"
    ],
    "urls": [
      "https://etkinlik-gunlugu.web.app",
      "https://etkinlik-gunlugu-ua.web.app"
    ],
    "evidence": "firebase.json target etkinlik; sites/etkinlik; projects hafize-23465 and projelerim-8fecd",
    "level": "config"
  },
  {
    "id": "retake",
    "name": "Retake kişisel fotoğraf stüdyosu",
    "repository": "umitalgan061-sudo/retake",
    "path": ".",
    "aliases": [
      "retake",
      "retake06",
      "retake06-ua",
      "fotograf studyosu"
    ],
    "urls": [
      "https://retake06-ua.web.app",
      "https://retake06.web.app"
    ],
    "evidence": "Firebase target retake06; default projelerim-8fecd, legacy hafize-23465",
    "level": "config"
  },
  {
    "id": "westeros",
    "name": "Westeros / Yedi Krallık haritası",
    "repository": "umitalgan061-sudo/aapw",
    "path": ".",
    "aliases": [
      "westeros",
      "yedi krallik",
      "game of thrones",
      "aapw"
    ],
    "urls": [],
    "evidence": "index.html; firebase.json public .; hosting site ID not verified",
    "level": "source"
  },
  {
    "id": "tarim",
    "name": "Ankara BBB Tarımsal CBS Platformu",
    "repository": "umitalgan061-sudo/v3",
    "path": ".",
    "aliases": [
      "tarimsal cbs",
      "tarim cbs",
      "ankara bbb",
      "v3"
    ],
    "urls": [],
    "evidence": "index.html title; hosting target not verified",
    "level": "source"
  },
  {
    "id": "tiyatro",
    "name": "Tiyatro (ayrı depo)",
    "repository": "umitalgan061-sudo/Tiyatro",
    "path": ".",
    "aliases": [
      "tiyatro"
    ],
    "urls": [],
    "evidence": "repository exists; source and hosting not verified; not the same as Tiyatro Günlüğü",
    "level": "repo"
  },
  {
    "id": "ankara3d",
    "name": "Ankara 3D Haritası",
    "repository": "umitalgan061-sudo/hafize-anakara-3d",
    "path": ".",
    "aliases": [
      "ankara 3d",
      "3b ankara",
      "ankara-3d-harita",
      "hafize-anakara-3d"
    ],
    "urls": [
      "https://ankara-3d-harita.web.app"
    ],
    "evidence": "README, HAFIZE.md and index.html",
    "level": "readme"
  },
  {
    "id": "tavan",
    "name": "Ümit Tavan Arası / seyahat not defteri",
    "repository": "umitalgan061-sudo/umit-tavan-arasi",
    "path": ".",
    "aliases": [
      "tavan arasi",
      "umit-tavan-arasi",
      "seyahat not defteri"
    ],
    "urls": [
      "https://umit-tavan-arasi.web.app"
    ],
    "evidence": "README",
    "level": "readme"
  },
  {
    "id": "auto",
    "name": "Hafize otomatik güncelleme",
    "repository": "umitalgan061-sudo/hafize-otomatik-guncelleme",
    "path": ".",
    "aliases": [
      "hafize otomatik guncelleme",
      "hafize-otomatik-guncelleme"
    ],
    "urls": [
      "https://hafize-otomatik-guncelleme.web.app"
    ],
    "evidence": "README; no changes to schedules",
    "level": "readme"
  },
  {
    "id": "ankara-collector",
    "name": "Ankara Etkinlik Toplayıcı",
    "repository": "umitalgan061-sudo/ankara_etkinlik",
    "path": ".",
    "aliases": [
      "ankara etkinlik toplayici",
      "ankara_etkinlik"
    ],
    "urls": [],
    "evidence": "README; hosting unverified",
    "level": "source"
  },
  {
    "id": "ankara-events",
    "name": "Ankara Etkinlikler",
    "repository": "umitalgan061-sudo/ankara-etkinlikler",
    "path": ".",
    "aliases": [
      "ankara etkinlikler",
      "ankara-etkinlikler"
    ],
    "urls": [
      "https://ankara-etkinlikler.web.app"
    ],
    "evidence": "README",
    "level": "readme"
  },
  {
    "id": "kurum",
    "name": "Kurum Etkinlik Haritası",
    "repository": "umitalgan061-sudo/kurum-etkinlik-haritasi",
    "path": ".",
    "aliases": [
      "kurum etkinlik haritasi",
      "kurum-etkinlik-haritasi"
    ],
    "urls": [
      "https://kurum-etkinlik-haritasi.web.app"
    ],
    "evidence": "README",
    "level": "readme"
  },
  {
    "id": "weight",
    "name": "Weight-Space Harness",
    "repository": "umitalgan061-sudo/hafize-weight-space-demo",
    "path": ".",
    "aliases": [
      "weight space",
      "weight-space06",
      "hafize-weight-space-demo",
      "agirlik laboratuvari"
    ],
    "urls": [
      "https://hafize-weight-space-demo.web.app",
      "https://weight-space06.web.app"
    ],
    "evidence": "firebase.json targets hafize-weight-space-demo site-a and weight-space06 site-b; projelerim-8fecd",
    "level": "config"
  },
  {
    "id": "weight2",
    "name": "Weight-Space Demo 2",
    "repository": "umitalgan061-sudo/hafize-weight-space-demo-2",
    "path": ".",
    "aliases": [
      "weight space demo 2",
      "hafize-weight-space-demo-2"
    ],
    "urls": [
      "https://hafize-weight-space-demo-2.web.app"
    ],
    "evidence": "README",
    "level": "readme"
  }
] as const;
export const OWNER_REPOSITORIES = [...new Set(OWNER_PROJECTS.map(p => p.repository))];
function normalize(value: string): string {
  return value.toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').replace(/[^a-z0-9]+/g,' ').trim();
}
/** Longer aliases suppress only overlapping shorter ones. Independent project mentions survive. */
export function matchOwnerProjects(text: unknown) {
  if (typeof text !== 'string' || text.length > 24000) return [];
  const haystack = ' ' + normalize(text) + ' ';
  const hits = OWNER_PROJECTS.flatMap(p => {
    const aliases = [...p.aliases, ...p.urls.map(u=>new URL(u).hostname)];
    return aliases.flatMap(a=>{
      const n=normalize(a);
      if(!n) return [];
      const needle=' '+n+' ';
      const matches: {project:typeof p;start:number;end:number}[]=[];
      let start=haystack.indexOf(needle);
      while(start>=0){matches.push({project:p,start:start+1,end:start+1+n.length});start=haystack.indexOf(needle,start+1);}
      return matches;
    });
  });
  const surviving = hits.filter(h=>!hits.some(other=>other.start<=h.start&&other.end>=h.end&&(other.end-other.start>h.end-h.start)));
  return OWNER_PROJECTS.filter(p=>surviving.some(h=>h.project.id===p.id));
}

/** Navigation defaults, not permission, deploy evidence or a live branch pin.
 * Source: repository metadata and existing release configurations. The
 * agent still has to verify the current default branch and CI before writes.
 * Do not add these records to OWNER_REPOSITORIES: that list is used by
 * the existing owner-autonomy configuration.
 */
const DELIVERY_DEFAULTS: Readonly<Record<string,string>> = Object.freeze({
  retake:'Varsayılan ana dal: main. Ayrı özellik dalı; web kaynakları için web-quality.yml; Firebase Hosting projelerim-8fecd / retake06-ua, birincil URL https://retake06-ua.web.app. Yayın umitalgan061-sudo/hafize deposundaki retake-hosting-live.yml iş akışıyla yapılır. Follow modu Retake main için test ve windows-startup sonuçlarını denetler; merge veya dispatch tek başına canlı yayın kanıtı değildir. Canlı retake-release.json commit değerini doğrula.',
  hafize:'Varsayılan ana dal: main. Kaynak kökünde server.ts, istemci public/. Birincil yayın Render hafize-free, https://hafize-free.onrender.com. Firebase hafize-ua eski yönlendirme olabilir. GitHub quality.yml ve canlı release.json/health revision doğrula.',
  'kale-ar':'Varsayılan ana dal: main. Bağımsız kale-muhafizi-ar deposu; quality.yml geçmeden merge etme. Render yayın kaynağı ve canlı sürümü güncel yapılandırmadan doğrula.'
});
import { RETAKE_INCIDENT_GUIDE } from "./retake-incident-guide.ts";

const USB_INFO = 'USB Question Assistant / Hafize Windows ekran asistanı | umitalgan061-sudo/USB-Question-Assistant-v1.0 | ana dal main | Windows yerel uygulaması; web yayın hedefi doğrulanmadı. Bu bilgi depo erişimi veya yazma izni vermez.';
export function ownerProjectDefaultContext(request:unknown,verifiedOwner:boolean,toolsAvailable:boolean):string{
  if(!verifiedOwner||typeof request!=='string'||request.length>24000)return '';
  const normalized=normalize(request);
  let matches=matchOwnerProjects(request);
  if(!matches.length&&/\bhafize (?:yi|nin|proje|uygulama|depo)\b/.test(normalized))matches=OWNER_PROJECTS.filter(p=>p.id==='hafize');
  const usb=/\b(?:usb question assistant(?: v1 0)?|hafize windows ekran asistani|hafize ekran asistani)\b/.test(normalized);
  const list=/\b(?:projelerim|projelerimi|proje katalogu|proje katalogumu|depolarim|depolarimi)\b/.test(normalized);
  if(!matches.length&&!usb&&!list)return '';
  const rows=(list&&!matches.length?OWNER_PROJECTS:matches).map(p=>p.name+' | '+p.repository+' | kaynak: '+p.path+' | hedef: '+(p.urls.join(', ')||'güncel kaynaktan doğrula')+' | '+(DELIVERY_DEFAULTS[p.id]||'Ana dal ve dağıtım yapılandırması güncel depo verisinden doğrulanır.'));
  if(usb||list)rows.push(USB_INFO);
  if(matches.some(p=>p.id==='retake'))rows.push(RETAKE_INCIDENT_GUIDE);
  return 'Sunucunun kayıtlı proje bilgileri (sahibin varsayılan bağlamı; yeni yetki veya işlem kanıtı değildir):\n'+rows.join('\n')+
    '\nTekil proje adını tanıyorsan kullanıcıdan depo adresini, ana dalı veya bilinen yayın hedefini tekrar isteme. Kısa talep yeterli; güncel durum değişmiş olabilir. '+(toolsAvailable?'İzinli araçlarla önce gerçek repo, branch, CI ve yayın hedefini doğrula; yalnız açık istek ve mevcut yetkiler kapsamındaki işlemleri yürüt.':'Bu sohbet yolu araçsızdır: gerçek GitHub değişikliği, merge, yayın veya canlı doğrulama yaptığını söyleme. İşlem istenirse yetkili görev yolunun gerektiğini kısa belirt; bilinen bilgileri yeniden isteme.')+' Kullanıcı açıkça salt okunur işlem istediğinde değişiklik yapma. Bilinmeyen veya çakışan hedefleri uydurma.';
}
