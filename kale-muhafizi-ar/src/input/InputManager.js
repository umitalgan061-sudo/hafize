import * as THREE from 'three';
export class InputManager{
  constructor(game){this.game=game;this.holds=new Map();this.previous=new Map();this.pointers=new Map();this.lastHit=0;this.events=new AbortController();}
  async init(){
    const signal=this.events.signal;
    const pointer=(e,down=false)=>{
      if(this.game.gameState!=='playing'||e.target.closest?.('button,#hud,#game-over,#controls-help,#camera-prompt,#calibration-panel'))return;
      const p=this.game.surfaceTracker.screenToTableWorld(e.clientX,e.clientY);if(!p)return;
      const id='touch-'+e.pointerId,old=this.pointers.get(id),now=performance.now();
      if(!down&&!old)return;
      const velocity=old?p.clone().sub(old.position).divideScalar(Math.max(.016,(now-old.at)/1000)).clampLength(0,4):new THREE.Vector3();
      this.pointers.set(id,{id,position:p,velocity,pinch:true,open:false,at:now});
      if(down){this.interact(this.pointers.get(id));this.game.renderer.domElement.setPointerCapture?.(e.pointerId);}
    };
    window.addEventListener('pointerdown',e=>pointer(e,true),{signal});
    window.addEventListener('pointermove',e=>pointer(e),{signal});
    const release=(e,drop)=>{const id='touch-'+e.pointerId,old=this.pointers.get(id);if(!old)return;this.pointers.delete(id);this.release(id,performance.now()-old.at<200?old.velocity:new THREE.Vector3(),drop);this.previous.delete(id);};
    window.addEventListener('pointerup',e=>release(e,false),{signal});window.addEventListener('pointercancel',e=>release(e,true),{signal});
  }
  interact(s){
    const old=this.previous.get(s.id),held=this.holds.get(s.id);
    if(held?.isDead)this.holds.delete(s.id);
    if(s.pinch){
      if(!held&&(!old?.pinch||s.id.startsWith('touch-'))&&this.game.handPower>=8){
        const enemy=this.game.enemyManager.nearest(s.position,.16);
        if(enemy?.grab(s.id,s.position)){this.holds.set(s.id,enemy);this.game.useHandPower(8);navigator.vibrate?.(15);}
      }else held?.moveHeld(s.position);
    }else{
      if(held)this.release(s.id,s.velocity,false);
      if(s.open&&s.velocity.length()>1.35&&performance.now()-this.lastHit>350&&this.game.handPower>=12){
        if(this.game.enemyManager.swipe(s.position,s.velocity.clone().multiplyScalar(1.4))){this.lastHit=performance.now();this.game.useHandPower(12);this.game.audioManager.playPunchHit();}
      }
    }
    this.previous.set(s.id,s);
  }
  release(id,velocity,drop){const enemy=this.holds.get(id);this.holds.delete(id);enemy?.release(velocity,drop);}
  update(dt){
    const hands=this.game.handTracker.getSamples(),samples=[...hands,...this.pointers.values()],seen=new Set(samples.map(s=>s.id));
    for(const s of samples)this.interact(s);
    for(const id of this.previous.keys())if(!seen.has(id)){this.release(id,new THREE.Vector3(),true);this.previous.delete(id);}
    const shield=hands.filter(h=>h.open&&!h.pinch).length>=2&&this.game.handPower>1;
    this.game.shield=shield;if(shield)this.game.useHandPower(dt*13);
    this.game.castle.setShield(shield);
  }
  reset(){for(const id of this.holds.keys())this.release(id,new THREE.Vector3(),true);this.previous.clear();this.pointers.clear();this.game.shield=false;this.game.castle?.setShield(false);}
  cleanup(){this.reset();this.events.abort();}
}
