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
