/** Rendering cadence is independent from the behavior clock. */
export function createAnimalTiming(){
 let last:number|null=null,next=0,average=0,slow=false,over=0,under=0;
 return {
  reset(){last=null;next=0;},
  sample(now:number,force30=false){
   if(!Number.isFinite(now))return null;
   const interval=1000/(force30||slow?30:60);
   if(last!==null&&now+1<next)return null;
   // Pausing resets the baseline; a stalled foreground frame never produces a
   // large animation teleport. Normal 30/60 Hz operation preserves elapsed time.
   const dt=last===null?0:Math.max(0,Math.min(.15,(now-last)/1000));
   last=now;next=next?Math.max(now+1,next+interval):now+interval;
   return {dt,fps:force30||slow?30:60};
  },
  record(cost:number){
   if(!Number.isFinite(cost)||cost<0)return;
   average=average?average*.92+cost*.08:cost;
   if(average>14){over++;under=0;}else if(average<8){under++;over=0;}else{over=under=0;}
   if(over>=10){slow=true;over=0;}
   if(under>=90){slow=false;under=0;}
  },
  get fps(){return slow?30:60;}
 };
}
export function dampAnimal(value:number,target:number,dt:number,rate:number){
 const d=Math.max(0,Math.min(.15,Number.isFinite(dt)?dt:0));
 return value+(target-value)*(-Math.expm1(-d*Math.max(0,rate)));
}

/** Critically damped spring: exact integration for constant target over dt.
 * Velocity survives target changes so the head does not snap on direction reversal. */
export function animalSpring(position:number,velocity:number,target:number,dt:number,frequency:number){
 const d=Math.max(0,Math.min(.15,Number.isFinite(dt)?dt:0)),w=Math.max(.1,Math.min(30,frequency));
 const offset=position-target,c=velocity+w*offset,e=Math.exp(-w*d);
 return {position:target+(offset+c*d)*e,velocity:(velocity-w*c*d)*e};
}
export function motionIntensity(value:string){return value==='still'?0:value==='low'?.55:value==='high'?1.18:1;}
/** Fast ocular attention followed by a slower neck response. Voice attention
 * does not interrupt the autonomous life clock, and takes priority over the mouse. */
export function createAnimalReaction(id='tiger'){
 const profile=animalReactionProfile(id);
 let x=0,y=0,vx=0,vy=0,eyeX=0,eyeY=0,interest=0,voice=0,focus=0,amount=1,curiosity=0,alert=0;
 return {
  reset(intensity=1){x=y=vx=vy=eyeX=eyeY=interest=voice=focus=curiosity=alert=0;amount=Number.isFinite(intensity)?Math.max(0,Math.min(1.18,intensity)):1;},
  update(dt:number,targetX:number,targetY:number,near:number,pulse:number,attention:number,intensity:number){
   const safe=(n:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(n)?n:0));
   targetX=safe(targetX,-1,1);targetY=safe(targetY,-1,1);near=safe(near);pulse=safe(pulse);attention=safe(attention);intensity=safe(intensity,0,1.18);
   voice=dampAnimal(voice,pulse,dt,pulse>voice?4:2.4);
   focus=dampAnimal(focus,attention,dt,1.7);
   interest=dampAnimal(interest,near,dt,near>interest?2.1:1.2);
   // First notice, then sustained inspection; excitement subsides more slowly.
   curiosity=dampAnimal(curiosity,near*(1-focus*.7),dt,profile.curiosity);
   alert=dampAnimal(alert,Math.max(voice*.35,near*(1-curiosity)),dt,near>alert?profile.alert:1.2);
   const priority=1-focus*.45;
   eyeX=dampAnimal(eyeX,targetX*priority,dt,profile.eye);eyeY=dampAnimal(eyeY,targetY*priority,dt,profile.eye);
   const sx=animalSpring(x,vx,eyeX,dt,profile.neck),sy=animalSpring(y,vy,eyeY,dt,profile.neck);
   x=sx.position;vx=sx.velocity;y=sy.position;vy=sy.velocity;
   amount=dampAnimal(amount,intensity,dt,3.2);
   return {x,y,eyeX,eyeY,interest,voice,focus,amount,curiosity,alert};
  }
 };
}

/** Species-specific visual response tuning, independent of rendering cadence. */
export function animalReactionProfile(id:string){
 switch(id){
 case 'turtle':return {eye:5,neck:2.2,curiosity:1.1,alert:2};
 case 'owl':return {eye:5,neck:6,curiosity:2,alert:5};
 case 'butterfly':return {eye:10,neck:5,curiosity:2.8,alert:6};
 case 'frog':return {eye:8,neck:3.5,curiosity:1.8,alert:5};
 case 'vulture':return {eye:10,neck:4.6,curiosity:2,alert:4};
 case 'british_cat':return {eye:13,neck:4.4,curiosity:2.1,alert:5};
 case 'doberman':return {eye:12,neck:5.4,curiosity:3,alert:6};
 case 'fox':return {eye:14,neck:5,curiosity:2.5,alert:6};
 default:return {eye:11,neck:4.2,curiosity:2,alert:4};
 }
}
