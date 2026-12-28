/**
 * Session-scoped Web Speech transcript state.
 *
 * SpeechRecognitionResultList is a rolling snapshot: final results before
 * resultIndex remain valid, while resultIndex and the following entries may
 * have changed. Keep slots by index so a new interim hypothesis cannot erase
 * earlier final words or be appended to them repeatedly.
 */
export type RecognitionResultLike = ArrayLike<{readonly transcript?:unknown}> & {readonly isFinal?:boolean};
export type RecognitionEventLike = {readonly results?:ArrayLike<RecognitionResultLike>;readonly resultIndex?:number};
export type RecognitionTranscriptSnapshot = {
  final:string;
  interim:string;
  stableInterim:string;
  rejectedEcho:boolean;
  resultCount:number;
};
type Segment = {text:string;isFinal:boolean};

function clean(value:unknown):string {
  return typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
}

export function createRecognitionTranscriptState() {
  let segments:Segment[]=[];
  let previousInterim='';
  let stableUpdates=0;

  const snapshot=(isEcho:(text:string)=>boolean):RecognitionTranscriptSnapshot=>{
    const finals:string[]=[];
    const interims:string[]=[];
    let rejectedEcho=false;
    for(const segment of segments){
      if(!segment.text)continue;
      let echoed=false;
      try{echoed=isEcho(segment.text);}catch{/* A diagnostic predicate must never break ASR. */}
      if(echoed){rejectedEcho=true;continue;}
      (segment.isFinal?finals:interims).push(segment.text);
    }
    const final=clean(finals.join(' '));
    const interim=clean(interims.join(' '));
    if(interim&&interim===previousInterim)stableUpdates+=1;
    else {previousInterim=interim;stableUpdates=interim?1:0;}
    return {
      final,
      interim,
      stableInterim:stableUpdates>=2?interim:'',
      rejectedEcho,
      resultCount:segments.length
    };
  };

  return {
    update(event:RecognitionEventLike|null|undefined,isEcho:(text:string)=>boolean=()=>false):RecognitionTranscriptSnapshot {
      const results=event?.results;
      if(!results)return snapshot(isEcho);
      const length=Number.isSafeInteger(results.length)?Math.max(0,results.length):0;

      // A shortened result list means the recognizer reset its current result
      // window. Drop stale slots before applying the new snapshot.
      if(length<segments.length)segments.length=length;

      const rawIndex=event?.resultIndex;
      const index=Number.isInteger(rawIndex)&&rawIndex!>=0&&rawIndex!<=length?rawIndex!:0;
      // On a fresh session or an impossible index, rebuild from zero instead
      // of leaving holes. Otherwise, preserve the unchanged prefix.
      const from=segments.length===0||index>segments.length?0:index;
      for(let i=from;i<length;i+=1){
        const result=results[i];
        const text=clean(result?.[0]?.transcript);
        segments[i]={text,isFinal:Boolean(result?.isFinal)};
      }
      segments.length=length;
      return snapshot(isEcho);
    },
    reset(){
      segments=[];
      previousInterim='';
      stableUpdates=0;
    },
    current(isEcho:(text:string)=>boolean=()=>false):RecognitionTranscriptSnapshot {
      return snapshot(isEcho);
    }
  };
}

/**
 * Automatic turns send only finalized ASR. A trailing interim hypothesis must
 * not erase earlier finalized words. A deliberate manual stop may include the
 * current interim, except when the capture overlapped assistant playback.
 */
export function joinTranscriptParts(...parts:unknown[]):string {
  return clean(parts.map(clean).filter(Boolean).join(' '));
}

/**
 * Return a submit-ready transcript for one recognition session.
 * Automatic turns wait while any interim segment remains; the voice-mode
 * runtime carries that session's finalized prefix across a bounded re-arm.
 */
export function transcriptForSubmit(input:{final:unknown;interim:unknown;manualEnd:boolean;heardDuringReply:boolean}):string {
  const final=clean(input.final);
  const interim=clean(input.interim);
  if(input.manualEnd&&!input.heardDuringReply)return joinTranscriptParts(final,interim);
  return interim?'':final;
}
