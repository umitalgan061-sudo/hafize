/** Renderer-independent clip mixer input. Actual GLB animation data remains
 * the responsibility of a renderer; no flat image is rotated by this module. */
export type AnimalClip='idle'|'walk'|'run'|'sit'|'stretch'|'jump'|'fly'|'call'|'groom';
export type ClipWeights=Partial<Record<AnimalClip,number>>;
const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(v)?v:0));
const smooth=(v:number)=>{const x=clamp(v);return x*x*x*(x*(x*6-15)+10);};
const TAU=Math.PI*2;
const loop=(t:number)=>((Number.isFinite(t)?t:0)%180+180)%180;
export function animal3DHeading(seconds:number,still=false){
 if(still)return 0;
 const t=loop(seconds);
 // Two complete turns, with zero velocity on entry and exit.
 return TAU*(smooth((t-35)/12)-smooth((t-125)/15));
}
export function animal3DClipWeights(available:readonly AnimalClip[],intent:ClipWeights):ClipWeights{
 if(!available.includes('idle'))return {};
 const weights:ClipWeights={idle:0};
 let remainder=1;
 // Exclusive action priority: airborne first, then active locomotion.
 for(const clip of ['jump','fly','run','walk','call','stretch','groom','sit'] as const){
  if(!available.includes(clip))continue;
  const w=clamp(intent[clip]??0)*remainder;
  weights[clip]=w;remainder-=w;
 }
 weights.idle=remainder;
 return weights;
}
/** Shortest-arc unit quaternion interpolation for joint rotation. */
export type Quat=readonly [number,number,number,number];
export function normalizeAnimalQuat(q:Quat):Quat{
 const norm=Math.hypot(...q);
 return !Number.isFinite(norm)||norm<1e-8?[0,0,0,1]:[q[0]/norm,q[1]/norm,q[2]/norm,q[3]/norm];
}
export function mixAnimalQuat(a:Quat,b:Quat,t:number):Quat{
 const q=normalizeAnimalQuat(a),r=normalizeAnimalQuat(b),w=clamp(t);
 const dot=q[0]*r[0]+q[1]*r[1]+q[2]*r[2]+q[3]*r[3],sign=dot<0?-1:1;
 const angle=Math.acos(clamp(Math.abs(dot)));
 const x=angle<.001?1-w:Math.sin((1-w)*angle)/Math.sin(angle);
 const y=(angle<.001?w:Math.sin(w*angle)/Math.sin(angle))*sign;
 return normalizeAnimalQuat([q[0]*x+r[0]*y,q[1]*x+r[1]*y,q[2]*x+r[2]*y,q[3]*x+r[3]*y]);
}

/** A clip's duration need not divide the 180-second life score. Quantize
 * only the number of whole cycles, not the frame time, to preserve the seam. */
export function animal3DClipTime(seconds:number,duration:number,pace=1){
 if(!Number.isFinite(duration)||duration<=0)return 0;
 const cycles=Math.max(1,Math.round(180/duration*clamp(pace,.25,3)));
 const phase=loop(seconds)/180*cycles;
 return (phase-Math.floor(phase))*duration;
}
/** The turn animation needs stepping while the body changes its orientation.
 * Normalized angular velocity is zero at the beginning and end of each turn. */
export function animal3DTurnActivity(seconds:number,still=false){
 if(still)return 0;
 const t=loop(seconds),derivative=(u:number)=>{const x=clamp(u);return 16*x*x*(1-x)*(1-x);};
 return Math.max(derivative((t-35)/12),derivative((t-125)/15));
}

/** A one-shot event is sampled once from beginning to end. Looping idle,
 * walk, run and fly retain the independently periodic clip clock. */
export function animal3DActionTime(seconds:number,duration:number,window?:{phase:number;weight:number}|null){
 if(!Number.isFinite(duration)||duration<=0)return 0;
 return window?clamp(window.phase)*duration:animal3DClipTime(seconds,duration);
}
