import RAPIER from '@dimforge/rapier3d-compat';
export class PhysicsWorld{
  constructor(game){this.game=game;this.bodies=new Map();this.accumulator=0;}
  async init(){
    await RAPIER.init();this.world=new RAPIER.World({x:0,y:-9.81,z:0});this.world.timestep=1/60;
    this.events=new RAPIER.EventQueue(true);
    const b=this.game.surfaceTracker.tableBounds;
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.width/2,.025,b.height/2).setTranslation(0,-.025,0).setFriction(.9));
  }
  addBody(owner){
    const p=owner.position;
    const body=this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x,p.y+.07,p.z).setLinearDamping(.4).setCcdEnabled(true));
    const collider=this.world.createCollider(RAPIER.ColliderDesc.ball(.07).setRestitution(.28).setFriction(.6).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),body);
    owner.rigid=body;owner.collider=collider;this.bodies.set(collider.handle,owner);
  }
  removeBody(owner){if(!owner.rigid)return;this.bodies.delete(owner.collider.handle);this.world.removeRigidBody(owner.rigid);owner.rigid=null;}
  update(dt){
    this.accumulator=Math.min(.1,this.accumulator+Math.min(.1,dt));
    while(this.accumulator>=1/60){
      // Cache velocity before contact impulses so a thrown enemy still registers impact.
      const speeds=new Map([...this.bodies].filter(([,e])=>!e.isDead&&e.rigid).map(([id,e])=>[id,e.rigid.linvel()]));
      this.world.step(this.events);this.accumulator-=1/60;
      this.events.drainCollisionEvents((a,b,started)=>{
        if(!started)return;const x=this.bodies.get(a),y=this.bodies.get(b);
        if(!x||!y||x.isDead||y.isDead||['held','climbing'].includes(x.state)||['held','climbing'].includes(y.state))return;
        if(x.state==='thrown'||y.state==='thrown'){
          const v=speeds.get(a),w=speeds.get(b);if(!v||!w)return;
          const speed=Math.hypot(v.x-w.x,v.y-w.y,v.z-w.z);
          if(speed>1.1){x.takeDamage(speed*30);y.takeDamage(speed*30);this.game.audioManager.playEnemyCollision();}
        }
      });
    }
  }
  reset(){this.accumulator=0;}
  cleanup(){this.bodies.clear();this.events?.free();this.world?.free();}
}
