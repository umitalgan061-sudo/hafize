// Is the Windows helper running the browser code this Hafize release ships? The helper reports a hash of
// its files when it pairs; the server publishes the hash it expects. Only a match says "current".
const FINGERPRINT=/^sha256:[a-f0-9]{16}$/;
export type EngineVersions={worker:string|null;companion:string|null;commit:string|null};
export function parseEngineVersions(body:unknown):EngineVersions|null{
 if(!body||typeof body!=='object'||Array.isArray(body))return null;
 const b=body as Record<string,unknown>;
 const fp=(v:unknown)=>typeof v==='string'&&FINGERPRINT.test(v)?v:null;
 return {worker:fp(b.worker),companion:fp(b.companion),commit:typeof b.commit==='string'&&/^[a-f0-9]{40}$/.test(b.commit)?b.commit:null};
}
export type CompanionState='current'|'outdated'|'unknown';
export function companionState(own:string|null,expected:EngineVersions|null):CompanionState{
 if(!expected?.companion)return 'unknown';
 if(!own)return 'outdated';
 return own===expected.companion?'current':'outdated';
}
export function companionNote(state:CompanionState):string{
 if(state==='current')return 'Yardımcı uygulama güncel.';
 if(state==='outdated')return 'Yardımcı uygulama eski sürüm: pencereyi kapatıp "node scripts/companion-update.mjs" komutunu çalıştır, sonra yardımcıyı yeniden başlat.';
 return '';
}
export async function fetchEngineVersions(fetcher:typeof fetch=fetch,signal?:AbortSignal):Promise<EngineVersions|null>{
 try{const response=await fetcher('/api/browser/versions',{headers:{Accept:'application/json'},signal});if(!response.ok)return null;return parseEngineVersions(await response.json());}catch{return null;}
}
