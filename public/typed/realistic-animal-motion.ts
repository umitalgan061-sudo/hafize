/** Natural life: a deterministic 180-second authored behavior score.
 * All autonomous channels are periodic in the same clock; voice/pointer input
 * is an independent, damped overlay and never resets or accelerates the score.
 */
export const LIFE_SECONDS=180;
export type State='idle'|'listening'|'thinking'|'speaking';
type Cue=readonly [arrival:number,pose:number,transition:number];
type Profile={breathCycles:number;breath:number;wind:number;sway:number;head:number;tail:number;cues:readonly Cue[]};
const profiles:Record<string,Profile>={
 butterfly:{breathCycles:30,breath:.003,wind:.42,sway:1.8,head:.5,tail:0,cues:[]},
 vulture:{breathCycles:30,breath:.006,wind:1.1,sway:1.2,head:1.1,tail:.2,cues:[[13,1,3],[24,2,4],[32,3,2.8],[41,2,3],[51,1,4],[59,0,3],[75,1,3],[84,2,4],[96,1,4],[108,0,3],[123,1,4],[135,3,5],[143,2,3],[153,1,4],[166,0,4]]},
 tiger:{breathCycles:36,breath:.008,wind:.55,sway:1.5,head:.85,tail:.8,cues:[[14,1,3.2],[23,2,3.8],[34,3,3.2],[44,4,4],[51,0,3],[68,1,3.5],[81,2,4],[91,1,3.8],[101,0,3],[116,4,3.5],[129,3,4],[141,2,4],[151,1,4],[165,0,3.8]]},
 frog:{breathCycles:45,breath:.009,wind:.22,sway:.45,head:.45,tail:0,cues:[[12,1,2.5],[22,2,3],[29,3,.22],[29.35,2,.35],[39,1,3],[49,0,3],[63,2,3.5],[72,3,.22],[72.4,4,.4],[83,1,3],[94,0,3],[108,1,3],[121,2,3],[133,3,.24],[133.4,2,.4],[146,4,3.5],[163,0,3.5]]},
 turtle:{breathCycles:24,breath:.0035,wind:.16,sway:.55,head:.65,tail:.1,cues:[[19,1,5],[32,2,6],[43,3,5],[58,4,6],[69,0,5],[87,1,5],[100,2,6],[113,4,6],[124,0,5],[140,1,5],[151,3,6],[166,0,6]]},
 british_cat:{breathCycles:36,breath:.006,wind:.8,sway:.8,head:.65,tail:.55,cues:[[11,1,2.8],[21,2,3.4],[31,3,.42],[31.35,4,.35],[31.95,5,.6],[43,0,2.8],[58,1,3],[68,2,3],[80,3,.45],[80.4,4,.4],[81.1,5,.7],[98,1,3],[110,0,3],[125,2,3.8],[137,3,.42],[137.35,4,.35],[138,5,.65],[157,1,3.3],[168,0,3.3]]},
 doberman:{breathCycles:40,breath:.0075,wind:.38,sway:1.1,head:.9,tail:.3,cues:[[9,1,2.1],[19,2,2.7],[28,3,2.5],[41,4,3],[48,0,2.8],[62,1,2.2],[73,2,2.6],[86,4,3],[98,0,2.8],[110,1,2.4],[123,3,3.1],[136,2,2.8],[147,4,3],[166,0,3.2]]},
 owl:{breathCycles:30,breath:.004,wind:.95,sway:.5,head:1.2,tail:.25,cues:[[13,1,3],[24,2,3.8],[35,3,.3],[35.5,4,.5],[47,5,3.5],[59,0,2.5],[75,1,3],[86,2,3.5],[96,3,.32],[96.55,4,.55],[110,0,3.5],[124,1,3.2],[137,2,3.5],[150,3,.32],[150.55,4,.55],[165,0,4]]},
 fox:{breathCycles:36,breath:.007,wind:1.05,sway:1.25,head:.8,tail:1.1,cues:[[12,1,3],[23,2,3.8],[34,3,.45],[34.6,4,.6],[46,5,3.3],[56,0,3],[70,1,3.1],[81,2,3.5],[93,3,.4],[93.6,4,.6],[107,0,3.3],[121,1,3.3],[134,2,3.8],[145,3,.45],[145.65,4,.65],[159,5,3.4],[168,0,3]]}
};
const TAU=Math.PI*2;
export const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
export const finite=(x:number)=>Number.isFinite(x)?x:0;
export const wrapLife=(t:number)=>((finite(t)%LIFE_SECONDS)+LIFE_SECONDS)%LIFE_SECONDS;
export const smooth=(x:number)=>{const u=clamp(x,0,1);return clamp(u*u*u*(u*(u*6-15)+10),0,1);};
function poseAt(id:string,profile:Profile,t:number){
 if(id==='butterfly'){
  // The modulation is periodic; individual wing beats are not identical.
  const a=t/LIFE_SECONDS*TAU;
  const u=((t/LIFE_SECONDS*24+.42*Math.sin(a*2)+.19*Math.sin(a*5))*6%6+6)%6;
  const frame=Math.floor(u);return {frame,next:(frame+1)%6,mix:smooth(u-frame)};
 }
 let previous=0;
 for(const [arrival,next,duration] of profile.cues){
  if(t<arrival-duration)return {frame:previous,next:previous,mix:0};
  if(t<arrival)return {frame:previous,next,mix:smooth((t-arrival+duration)/duration)};
  previous=next;
 }
 return {frame:0,next:0,mix:0};
}
export function realisticMotion(id:string,t:number,state:State,intensity:string,pulse:number,gaze=0){
 const p=Object.hasOwn(profiles,id)?profiles[id]!:profiles.tiger!;
 const seconds=wrapLife(t),a=seconds/LIFE_SECONDS*TAU;
 const m=intensity==='still'?0:intensity==='low'?.55:intensity==='high'?1.2:1;
 const energy=state==='speaking'?1.15:state==='listening'?.9:state==='thinking'?.72:.75;
 if(!m)return {frame:0,next:1,mix:0,breath:0,wind:0,drift:0,head:0,tail:0,flutter:0,orbit:0,voice:0,energy,m:0};
 const pose=poseAt(id,p,seconds);
 const breath=(Math.sin(a*p.breathCycles)+.17*Math.sin(a*(p.breathCycles-3)+.6))*p.breath*m;
 const wind=(Math.sin(a*4+.3)*.52+Math.sin(a*7-1)*.30+Math.sin(a*17+1.4)*.18)*p.wind*m;
 const drift=(Math.sin(a*3+.4)*.6+Math.sin(a*8)*.4)*p.sway*m;
 const head=(Math.sin(a*6-.4)*.6+Math.sin(a*11+1.2)*.4+clamp(finite(gaze),-1,1)*.45)*p.head*m;
 const tail=(Math.sin(a*12+.5)*.65+Math.sin(a*7-1.2)*.35)*p.tail*m;
 const flutter=Math.sin(a*29+.8)*.5+Math.sin(a*41)*.5;
 const voice=state==='speaking'?clamp(finite(pulse),0,1):0;
 return {...pose,breath,wind,drift,head,tail,flutter,orbit:a*5,voice,energy,m};
}
