import {reviewModel} from "./review-model.mjs";
function verifyHold(reviewModel){
 const m=reviewModel();let n=0;const check=(v)=>{if(!v)throw Error("Release boundary invariant failed");n++};
 for(let mask=0;mask<2**m.gates.length;mask++){
  let s=m.initial();for(let i=0;i<m.gates.length;i++)s=m.transition(s,{type:"gate",index:i,checked:Boolean(mask&(1<<i))});
  const v=m.view(s);check(v.release==="HOLD"&&!v.approved&&!v.realCapabilities);
  for(const scenario of m.scenarios){let t=m.transition(s,{type:"scenario",value:scenario});t=m.transition(t,{type:"consent",checked:true});t=m.transition(t,{type:"start"});const epoch=t.epoch;
    for(const action of [{type:"stop"},{type:"reset"},{type:"consent",checked:false}]){
     const stopped=m.transition(t,action);const late=m.transition(stopped,{type:"finish",epoch});check(late===stopped&&late.result===null&&m.view(late).release==="HOLD"&&!m.view(late).realCapabilities);
    }
  }
 }
 return n;
}
console.log("Release hold invariant assertions:",verifyHold(reviewModel));
