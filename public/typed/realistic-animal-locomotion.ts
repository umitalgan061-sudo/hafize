/** Species-specific movement in source pixels, not interchangeable avatar presets.
 * All time-dependent signals use the same periodic 180-second clock. */
export type SpeciesProfile={hip:number;shoulder:number;stepX:number;stepY:number;cadence:number;phases:readonly number[];restHip:number;restShoulder:number;stretchHead:number;stretchHip:number;neck:number;tail:number;wing:number;float:number;travel:number;call:number;groom:number};
export const speciesProfiles:Readonly<Record<string,SpeciesProfile>>={
 butterfly:{hip:0,shoulder:0,stepX:0,stepY:0,cadence:0,phases:[],restHip:0,restShoulder:0,stretchHead:0,stretchHip:0,neck:1,tail:0,wing:1.1,float:5,travel:8,call:0,groom:0},
 vulture:{hip:3,shoulder:5,stepX:3,stepY:5,cadence:96,phases:[0,.5],restHip:5,restShoulder:3,stretchHead:7,stretchHip:0,neck:7,tail:0,wing:1.4,float:0,travel:4,call:3,groom:5},
 tiger:{hip:6,shoulder:7,stepX:8,stepY:6,cadence:126,phases:[.5,0,0,.5],restHip:22,restShoulder:9,stretchHead:9,stretchHip:8,neck:3,tail:1.4,wing:0,float:0,travel:8,call:12,groom:5},
 frog:{hip:3,shoulder:2,stepX:0,stepY:0,cadence:0,phases:[0,0,0,0],restHip:9,restShoulder:5,stretchHead:3,stretchHip:1,neck:2,tail:0,wing:0,float:0,travel:0,call:0,groom:0},
 turtle:{hip:2,shoulder:2,stepX:5,stepY:3,cadence:54,phases:[0,.5,.25],restHip:3,restShoulder:3,stretchHead:5,stretchHip:0,neck:12,tail:0,wing:0,float:0,travel:5,call:0,groom:0},
 british_cat:{hip:4,shoulder:6,stepX:4,stepY:7,cadence:108,phases:[0,.5],restHip:10,restShoulder:10,stretchHead:12,stretchHip:5,neck:3,tail:1.2,wing:0,float:0,travel:4,call:5,groom:9},
 doberman:{hip:5,shoulder:6,stepX:9,stepY:9,cadence:144,phases:[.5,0,0,.5],restHip:24,restShoulder:8,stretchHead:8,stretchHip:5,neck:4,tail:1.5,wing:0,float:0,travel:9,call:8,groom:5},
 owl:{hip:2,shoulder:4,stepX:2,stepY:3,cadence:72,phases:[0,.5,0,.5],restHip:4,restShoulder:3,stretchHead:3,stretchHip:0,neck:4,tail:0,wing:1.4,float:0,travel:3,call:4,groom:6},
 fox:{hip:5,shoulder:5,stepX:7,stepY:7,cadence:132,phases:[0,.5,.5,0],restHip:19,restShoulder:8,stretchHead:8,stretchHip:6,neck:4,tail:1.5,wing:0,float:0,travel:7,call:6,groom:6}
};
export function speciesProfile(id:string){return Object.hasOwn(speciesProfiles,id)?speciesProfiles[id]!:speciesProfiles.tiger!;}
const TAU=Math.PI*2;
const clamp=(v:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,Number.isFinite(v)?v:0));
const ease=(v:number)=>{const u=clamp(v);return u*u*u*(u*(u*6-15)+10);};
export function gaitCycle(phase:number){
 const u=Number.isFinite(phase)?((phase%1)+1)%1:0;
 // 62% stance: foot traverses backwards on the ground. Swing is lifted and
 // has zero vertical speed at take-off and landing.
 if(u<.62)return {x:1-2*ease(u/.62),y:0,contact:true};
 const swing=(u-.62)/.38;
 return {x:-1+2*ease(swing),y:Math.sin(Math.PI*swing)**2,contact:false};
}
export function speciesMotion(id:string,seconds:number,step:number,rest:number,jump:number,amount:number){
 const p=speciesProfile(id),t=((Number.isFinite(seconds)?seconds:0)%180+180)%180,a=t/180*TAU;
 const active=clamp(step)*clamp(amount,0,1.18),resting=clamp(rest),air=clamp(jump);
 const feet=p.phases.map(offset=>{const g=gaitCycle(t/180*p.cadence+offset);return {x:g.x*p.stepX*active||0,y:-g.y*p.stepY*active||0,contact:g.contact};});
 return {feet,hip:Math.sin(a*p.cadence)*p.hip*active||0,shoulder:Math.sin(a*p.cadence+Math.PI)*p.shoulder*active||0,
  travel:Math.sin(a*4)*p.travel*active||0,hover:p.float*(.65*Math.sin(a*12)+.35*Math.sin(a*19))*(1-resting*.9)*clamp(amount,0,1.18)||0,
  airborne:air,wingScale:p.wing};
}
