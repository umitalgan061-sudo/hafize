// Only monotonic timing and coarse engine type; never audio, transcript, user or device IDs.
export type VoiceStage = 'micReady'|'speechStart'|'firstAsr'|'speechEnd'|'finalAsr'|'sent'|'replyVisible'|'phrase'|'ttsRequested'|'ttsReady'|'playback'|'stopRequested'|'stopReturned'|'micRearmed';
export type VoiceMarks = Partial<Record<VoiceStage,number>>;
export type VoiceEngine = 'browser'|'piper'|'nim';
export type VoiceFailure = 'submitTimeout'|'emptyReply'|'ttsError'|'ttsTimeout'|'noPlayback'|'superseded'|'interrupted';
type Attempt = {played:boolean;failure?:VoiceFailure};
const pairs = {
  recognition:['speechStart','firstAsr'],
  asrFinalization:['firstAsr','finalAsr'],
  endpoint:['speechEnd','sent'],
  finalToSend:['finalAsr','sent'],
  reply:['sent','replyVisible'],
  phrase:['replyVisible','phrase'],
  firstAudio:['replyVisible','playback'],
  synthesis:['ttsRequested','playback'],
  ttsPreparation:['ttsRequested','ttsReady'],
  readyToPlayback:['ttsReady','playback'],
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
  const attempts=new Map<number,Attempt>();
  function fail(turn:number|null,reason:VoiceFailure){
    if(!current||turn!==current.id)return;
    const row=attempts.get(current.id);
    if(row&&!row.failure)row.failure=reason;
  }
  function abandon(){if(current&&!attempts.get(current.id)?.played)fail(current.id,'superseded');}
  function begin(marks:VoiceMarks={}){
    abandon();
    current={id:++id,marks:{...marks,sent:now()}};
    attempts.set(id,{played:false});
    if(attempts.size>100)attempts.delete(attempts.keys().next().value!);
    return id;
  }
  function mark(turn:number|null,stage:VoiceStage,engine?:VoiceEngine){
    if(!current||turn!==current.id)return;
    if(engine)current.engine=engine;
    const at=now();if(!Number.isFinite(at))return;
    if(stage==='micRearmed'&&current.marks.stopReturned===undefined)return;
    current.marks[stage]??=at;
    const attempt=attempts.get(current.id);
    if(stage==='playback'&&attempt)attempt.played=true;
    if(stage==='stopReturned'&&current.marks.stopRequested!==undefined)fail(turn,'interrupted');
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
  function outcomes(){
    const rows=[...attempts.values()];
    const failures:Partial<Record<VoiceFailure,number>>={};
    for(const row of rows)if(row.failure)failures[row.failure]=(failures[row.failure]??0)+1;
    return {submitted:rows.length,played:rows.filter(r=>r.played).length,failed:rows.filter(r=>r.failure&&r.failure!=='superseded'&&r.failure!=='interrupted').length,interrupted:rows.filter(r=>r.failure==='interrupted'||r.failure==='superseded').length,pending:rows.filter(r=>!r.played&&!r.failure).length,failures};
  }
  return {begin,mark,fail,summary,outcomes,reset(){current=null;samples.length=0;attempts.clear();},invalidate(){abandon();current=null;},get current(){return current?.id??null;}};
}
