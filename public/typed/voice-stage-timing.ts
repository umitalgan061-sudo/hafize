// Only monotonic timing and coarse engine type; never audio, transcript, user or device IDs.
export type VoiceStage = 'micReady'|'speechStart'|'firstAsr'|'speechEnd'|'finalAsr'|'sent'|'replyVisible'|'phrase'|'ttsRequested'|'playback'|'stopRequested'|'stopReturned'|'micRearmed';
export type VoiceMarks = Partial<Record<VoiceStage,number>>;
export type VoiceEngine = 'browser'|'piper'|'nim';
const pairs = {
  recognition:['speechStart','firstAsr'],
  endpoint:['speechEnd','sent'],
  reply:['sent','replyVisible'],
  phrase:['replyVisible','phrase'],
  synthesis:['ttsRequested','playback'],
  response:['speechEnd','playback'],
  submitted:['sent','playback'],
  interruption:['stopRequested','stopReturned'],
  rearm:['stopReturned','micRearmed']
} as const;
type Metric = keyof typeof pairs;
type Sample = { engine:VoiceEngine; durations:Partial<Record<Metric,number>> };
export function voiceStageSummary(values:readonly number[]){
  if(!values.length)return null;
  const sorted=[...values].sort((a,b)=>a-b);
  const percentile=(p:number)=>Math.round(sorted[Math.max(0,Math.ceil(sorted.length*p)-1)]!);
  return {count:sorted.length,p50:percentile(.5),p95:percentile(.95),worst:Math.round(sorted[sorted.length-1]!)};
}
export function createVoiceTiming(now:()=>number){
  let id=0, current:{id:number;marks:VoiceMarks;engine?:VoiceEngine;sample?:Sample}|null=null;
  const samples:Sample[]=[];
  function begin(marks:VoiceMarks={}){
    current={id:++id,marks:{...marks,sent:now()}};
    return id;
  }
  function mark(turn:number|null,stage:VoiceStage,engine?:VoiceEngine){
    if(!current||turn!==current.id)return;
    if(engine)current.engine=engine;
    const at=now();if(!Number.isFinite(at))return;
    current.marks[stage]??=at;
    if(!current.engine)return;
    // A real engine callback, not a queued utterance, is needed for a playback sample.
    if(current.marks.playback===undefined&&current.marks.stopReturned===undefined)return;
    const durations:Sample['durations']={};
    for(const [key,[start,end]] of Object.entries(pairs)){
      const a=current.marks[start],b=current.marks[end];
      if(a!==undefined&&b!==undefined&&Number.isFinite(b-a)&&b>=a&&b-a<=300000)durations[key as Metric]=b-a;
    }
    if(!current.sample){current.sample={engine:current.engine,durations};samples.push(current.sample);if(samples.length>100)samples.shift();}
    else current.sample.durations=durations;
  }
  function summary(){
    return (['browser','piper','nim'] as const).flatMap(engine=>{
      const rows=samples.filter(s=>s.engine===engine);
      if(!rows.length)return [];
      const metrics=Object.fromEntries(Object.keys(pairs).map(k=>[k,voiceStageSummary(rows.flatMap(s=>s.durations[k as Metric]===undefined?[]:[s.durations[k as Metric]!]))]));
      return [{engine,turns:rows.length,metrics}];
    });
  }
  return {begin,mark,summary,reset(){current=null;samples.length=0;},invalidate(){current=null;},get current(){return current?.id??null;}};
}
