// One place that says which browser engine can do a task right now, and what
// to do when none can. It never reports an engine as working unless the facts
// it is given show that: a paired, probed companion; a cloud worker that is
// configured for this target; a device that can reach the computer at all.
// The facts come from the caller (probe results, panel state); nothing here
// reaches the network.
export type EngineId='local'|'cloud'|'external'|'chat';
export type EngineTask='live-web'|'live-form'|'map'|'read';
export type EngineFacts={
  /** Companion paired and probed in this panel. */
  local:{paired:boolean;exercise:boolean;generalWeb:boolean;version:'current'|'outdated'|'unknown'};
  /** The separate cloud worker: the approved city map, and the owner's general-web live tab only when the server turned it on. */
  cloud:{configured:boolean;memoryPressure?:boolean;generalWeb?:boolean};
  /** A phone or tablet cannot reach the companion on 127.0.0.1 of the computer. */
  device:{mobile:boolean};
};
export type EngineAlternative={engine:EngineId;label:string;how:string};
export type EngineChoice={task:EngineTask;engine:EngineId|null;ready:boolean;label:string;reason:string;alternatives:EngineAlternative[];notes:string[]};

const LABEL:Record<EngineId,string>={local:'Bu bilgisayardaki yerel motor',cloud:'Bulut tarayıcı işçisi',external:'Kendi tarayıcı sekmen',chat:'Sohbette sunucu okuması'};
const ALT={
  external:{engine:'external',label:LABEL.external,how:'Sayfayı “Harici aç” ile kendi sekmende açıp işlemi sen yapabilirsin.'},
  chat:{engine:'chat',label:LABEL.chat,how:'Herkese açık bir sayfayı sohbette sorarsan sunucu sayfayı okuyup özetleyebilir; tıklama veya form doldurma yapılmaz.'},
  pair:{engine:'local',label:LABEL.local,how:'Bilgisayarında “node browser-worker/local-companion.mjs --handoff-test” ile yerel motoru başlatıp panelde “Yerel motoru bağla” ile eşleştir.'},
  pairWeb:{engine:'local',label:LABEL.local,how:'Yerel motoru “--no-general-web” olmadan, “node browser-worker/local-companion.mjs --handoff-test” ile yeniden başlatıp panelden tekrar bağla.'},
  update:{engine:'local',label:LABEL.local,how:'Yerel motoru güncelle: “node scripts/companion-update.mjs”, sonra yeniden başlatıp bağla.'},
} as const satisfies Record<string,EngineAlternative>;
const CLOUD_WEB_OFF='Bulut motoru genel web için kapalı; ağ yalıtımı ve güvenlik testleri tamamlanana kadar yalnız Kent Rehberi haritasını açar.';

export function chooseEngine(task:EngineTask,facts:EngineFacts):EngineChoice{
  const {local,cloud,device}=facts;
  const notes:string[]=[];
  if(local.paired&&local.version==='outdated')notes.push('Yerel motor eski sürüm; “node scripts/companion-update.mjs” ile güncelleyebilirsin.');
  const choice=(engine:EngineId|null,ready:boolean,reason:string,alternatives:EngineAlternative[]):EngineChoice=>({task,engine,ready,label:engine?LABEL[engine]:'Uygun motor yok',reason,alternatives,notes});
  if(task==='read')return choice('chat',true,'Herkese açık sayfalar sunucuda okunur; tarayıcı gerekmez.',local.paired?[ALT.external]:[ALT.external]);
  if(task==='map'){
    if(local.paired)return choice('local',true,'Harita bu bilgisayardaki yerel motorda açılır.',[ALT.external]);
    if(cloud.configured&&!cloud.memoryPressure)return choice('cloud',true,'Harita ayrı bulut tarayıcı işçisinde açılır; uyuyan ücretsiz işçinin uyanması bir dakikayı bulabilir.',[...(device.mobile?[]:[ALT.pair]),ALT.external]);
    const reason=cloud.configured?'Bulut işçisinde şu an bellek yetersiz.':'Bulut tarayıcı işçisi bu kurulumda tanımlı değil.';
    return choice(null,false,reason,[...(device.mobile?[]:[ALT.pair]),ALT.external]);
  }
  const cloudWeb=Boolean(cloud.generalWeb)&&!cloud.memoryPressure;
  const cloudLive=()=>choice('cloud',true,'Canlı sekme bulut tarayıcı işçisinde, herkese açık sitelerde açılır; uyuyan ücretsiz işçinin uyanması bir dakikayı bulabilir.',[ALT.external]);
  // Live tab tasks need the companion (a phone cannot reach it) or the owner's cloud live tab when it is on.
  if(cloudWeb&&(device.mobile||!local.paired||!local.generalWeb))return cloudLive();
  if(device.mobile)return choice(null,false,'Canlı sekme bu bilgisayardaki yerel motorla çalışır; telefon veya tabletten ona ulaşılamaz. '+CLOUD_WEB_OFF,[ALT.chat,ALT.external]);
  if(!local.paired)return choice(null,false,'Canlı sekme için yerel motor bağlı değil. '+CLOUD_WEB_OFF,[ALT.pair,ALT.chat,ALT.external]);
  if(!local.exercise)return choice(null,false,'Bağlı yerel motor canlı sekme açık başlatılmamış ya da eski bir sürüm.',[ALT.pair,ALT.update]);
  if(task==='live-web'&&!local.generalWeb)return choice('local',true,'Yerel motor bağlı ama genel web kapalı; yalnız çevrimdışı test formunda çalışabilir.',[ALT.pairWeb,ALT.chat,ALT.external]);
  return choice('local',true,task==='live-web'?'Canlı sekme bu bilgisayardaki yerel motorda, herkese açık sitelerde çalışır.':'Canlı sekme bu bilgisayardaki yerel motorda çalışır.',[ALT.external]);
}

/** One short Turkish paragraph for the chat when the task cannot start: the reason and up to two alternatives. */
export function engineMessage(choice:EngineChoice):string{
  if(choice.ready)return [choice.reason,...choice.notes].join(' ');
  const alts=choice.alternatives.slice(0,2).map(a=>a.how);
  return [choice.reason,...alts,...choice.notes].join(' ');
}

/** Phone or tablet, from the user agent and touch support; a desktop with a touch screen stays desktop. */
export function isMobileDevice(nav:{userAgent?:string;maxTouchPoints?:number}|undefined):boolean{
  const ua=String(nav?.userAgent||'');
  if(/Android|iPhone|iPad|iPod|Mobile/i.test(ua))return true;
  return /Macintosh/.test(ua)&&Number(nav?.maxTouchPoints)>1;
}
