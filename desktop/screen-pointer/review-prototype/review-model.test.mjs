import {reviewModel} from './review-model.mjs';
function verify(m){
  let count=0;function check(v,name){if(!v)throw Error(name);count++;}
  const {initial,transition:t,view:v}=m;
  const s=initial();
  check(v(s).release==="HOLD","default hold");
  check(!v(s).approved,"no approval");
  check(!v(s).realCapabilities,"no capabilities");
  check(!v(s).canStart,"consent required");
  check(t(s,{type:"start"})===s,"denied start");
  check(t(s,{type:"gate",index:7,checked:true})===s,"bad gate");
  check(t(s,{type:"gate",index:0,checked:"true"})===s,"bad boolean");
  check(t(s,{type:"scenario",value:"unknown"})===s,"unknown scenario");
  check(t(s,{type:"approve"})===s,"no approve action");
  let all=s;for(let i=0;i<7;i++)all=t(all,{type:"gate",index:i,checked:true});
  check(v(all).checked===7,"checklist counter");
  check(v(all).release==="HOLD"&&!v(all).approved,"all checks never approve");
  let c=t(all,{type:"consent",checked:true});
  check(v(c).canStart,"consent enables simulation only");
  let running=t(c,{type:"start"});
  check(running.phase==="running","simulation starts");
  check(t(running,{type:"start"})===running,"no double start");
  check(t(running,{type:"scenario",value:"paused"})===running,"no switch during simulation");
  check(t(running,{type:"finish",epoch:running.epoch-1})===running,"stale completion");
  check(t(running,{type:"finish",epoch:running.epoch}).result==="simulated-success","normal result");
  let stopped=t(running,{type:"stop"});
  check(t(stopped,{type:"finish",epoch:running.epoch})===stopped,"stop invalidates completion");
  let revoked=t(running,{type:"consent",checked:false});
  check(!v(revoked).canStart&&revoked.result===null,"consent revoke");
  check(t(revoked,{type:"finish",epoch:running.epoch})===revoked,"revocation invalidates completion");
  let reset=t(running,{type:"reset"});
  check(v(reset).checked===0&&!reset.consent,"reset clears consent and checks");
  check(t(reset,{type:"finish",epoch:running.epoch})===reset,"reset invalidates completion");
  for(const scenario of m.scenarios.filter(x=>x!=="normal")){
    let x=t(c,{type:"scenario",value:scenario});x=t(x,{type:"start"});x=t(x,{type:"finish",epoch:x.epoch});
    check(x.result==="simulated-cancel",scenario);
    check(!v(x).realCapabilities&&v(x).release==="HOLD","hold "+scenario);
  }
  return count;
}
console.log('Passed '+verify(reviewModel())+' assertions');
