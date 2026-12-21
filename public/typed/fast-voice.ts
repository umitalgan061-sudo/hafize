// Voice chat's quick voice. Zerre (erkint/zerre-tts, Apache-2.0) is an 8.5 MB Turkish voice that runs offline in the
// browser and renders a sentence much faster than the 60 MB Piper voices or a round trip to the NVIDIA server voice.
// When the person has picked one of those slower voices, voice chat answers with Zerre instead, so the reply starts
// sooner. Reading a reply aloud outside voice chat, and voice previews, keep the chosen voice.
import {NIM_TTS_VOICE} from './nim-voice.ts';
import {PIPER_PREFIX,isPiperVoice} from './voice-library.ts';
import {zerrePack,downloadZerre,zerreDownloaded} from './zerre-pack.ts';

export const FAST_VOICE_KEY='hafize.voiceOutput.fastVoiceChat.v1';
export const FAST_VOICE_ID=`${PIPER_PREFIX}${zerrePack.key}`;
export const FAST_VOICE_EVENT='hafize:fast-voice-state';
/** Voice chat opened or the toggle was turned on: fetch the quick voice now, so it is ready for the first reply. */
export const FAST_VOICE_ENSURE_EVENT='hafize:fast-voice-ensure';
export type FastVoiceState='off'|'missing'|'downloading'|'ready'|'failed';

/** On unless the person turned it off. */
export function readFastVoice(storage:Pick<Storage,'getItem'>|null|undefined):boolean{try{return storage?.getItem(FAST_VOICE_KEY)!=='0';}catch{return true;}}
export function writeFastVoice(storage:Pick<Storage,'setItem'>|null|undefined,on:boolean){try{storage?.setItem(FAST_VOICE_KEY,on?'1':'0');}catch{/* private mode */}}

/** A voice that takes noticeably longer than Zerre to start speaking. The device's own voice is already instant. */
export function isSlowVoice(chosen:string|null|undefined):boolean{return chosen===NIM_TTS_VOICE||(isPiperVoice(chosen)&&chosen!==FAST_VOICE_ID);}

/** The voice a chunk is spoken with. Only voice chat (origin voice-mode) without an explicit voice is switched. */
export function voiceForChunk(input:{chosen:string|null;origin:string;explicit:boolean;enabled:boolean;ready:boolean}):string|null{
  const {chosen,origin,explicit,enabled,ready}=input;
  if(explicit||origin!=='voice-mode'||!enabled||!ready||!isSlowVoice(chosen))return chosen;
  return FAST_VOICE_ID;
}

export interface FastVoiceDeps{isReady():Promise<boolean>;download(progress:(value:number)=>void):Promise<void>;canStore():boolean;}
const defaultDeps:FastVoiceDeps={isReady:zerreDownloaded,download:(progress)=>downloadZerre(progress),canStore:()=>typeof caches!=='undefined'};

/** Tracks whether Zerre is on this device and fetches it once, in the background, the first time voice chat needs it. */
export function createFastVoice(deps:FastVoiceDeps=defaultDeps,notify:(state:FastVoiceState,progress?:number)=>void=()=>undefined){
  let ready=false,state:FastVoiceState='missing',checked:Promise<boolean>|null=null,downloading:Promise<boolean>|null=null,attempts=0;
  const set=(next:FastVoiceState,progress?:number)=>{state=next;notify(next,progress);};
  const check=()=>(checked??=deps.isReady().then((value)=>{ready=value;if(value)set('ready');return value;}).catch(()=>false));
  return{
    isReady:()=>ready,
    state:()=>state,
    check,
    /** Forget a cached answer, e.g. after the voice was removed in Settings. */
    recheck(){checked=null;ready=false;return check();},
    /** Starts the 10 MB download when it is needed and allowed; resolves true once Zerre can speak. */
    ensure(enabled:boolean,chosen:string|null):Promise<boolean>{
      if(!enabled||!isSlowVoice(chosen))return Promise.resolve(ready);
      if(ready)return Promise.resolve(true);
      // One request at a time: a second call while the first is still checking or downloading shares it.
      if(downloading)return downloading;
      downloading=check().then((have)=>{
        if(have)return true;
        // Two failed tries in one visit are enough; the chosen voice keeps working meanwhile.
        if(!deps.canStore()||attempts>=2)return false;
        attempts+=1;set('downloading',0);
        return deps.download((value)=>notify('downloading',value)).then(()=>{ready=true;checked=Promise.resolve(true);set('ready');return true;})
          .catch(()=>{set('failed');return false;});
      }).finally(()=>{downloading=null;});
      return downloading;
    },
  };
}
