import * as THREE from 'three';
const center=new THREE.Vector3();
const horizontal=(v)=>new THREE.Vector3(v.x,0,v.z);
export class Enemy {
  constructor(position,game,wave=1,index=0){
    this.game=game;this.position=position.clone();this.spawn=position.clone();this.state='climbing';this.climb=0;
    this.isDead=false;this.holder=null;this.attackCooldown=0;this.phase=Math.random()*Math.PI*2;
    this.kind=wave>=3&&index%5===0?'tank':wave>=2&&index%3===0?'runner':'grunt';
    this.health=this.kind==='tank'?150:65;this.speed=this.kind==='runner'?.36:this.kind==='tank'?.15:.23;
    this.damage=this.kind==='tank'?14:7;this.thrownTime=0;
    this.mesh=this.createMesh();this.mesh.position.copy(position);game.scene.add(this.mesh);
    game.physicsWorld.addBody(this);this.rigid.setGravityScale(0,true);this.collider.setSensor(true);
  }
  createMesh(){
    const group=new THREE.Group();const color=this.kind==='tank'?0x5a626c:this.kind==='runner'?0xcfa333:0x9c2e36;
    const material=new THREE.MeshStandardMaterial({color,roughness:.72,metalness:.15});
    const limb=new THREE.MeshStandardMaterial({color:0x3f3533,roughness:.9});
    const add=(geo,mat,x,y,z,parent=group)=>{const mesh=new THREE.Mesh(geo,mat);mesh.position.set(x,y,z);mesh.castShadow=true;parent.add(mesh);return mesh;};
    add(new THREE.CapsuleGeometry(.038,.067,4,8),material,0,.095,0);
    add(new THREE.SphereGeometry(.035,10,8),material,0,.169,0);
    const eyes=new THREE.MeshBasicMaterial({color:0xffc16d});
    add(new THREE.SphereGeometry(.006,6,4),eyes,-.013,.174,.03);add(new THREE.SphereGeometry(.006,6,4),eyes,.013,.174,.03);
    this.legs=[];this.arms=[];
    for(const side of [-1,1]){
      const leg=new THREE.Group();leg.position.set(side*.023,.065,0);group.add(leg);
      add(new THREE.CapsuleGeometry(.013,.035,3,6),limb,0,-.025,0,leg);this.legs.push(leg);
      const arm=new THREE.Group();arm.position.set(side*.041,.128,0);group.add(arm);
      add(new THREE.CapsuleGeometry(.011,.042,3,6),limb,0,-.028,0,arm);this.arms.push(arm);
    }
    if(this.kind==='tank')add(new THREE.BoxGeometry(.105,.08,.065),new THREE.MeshStandardMaterial({color:0x77828c,metalness:.55,roughness:.4}),0,.11,0);
    group.userData={type:'enemy',ref:this};return group;
  }
  beforePhysics(dt){
    if(this.isDead)return;this.attackCooldown=Math.max(0,this.attackCooldown-dt);
    if(this.state==='climbing'){
      this.climb=Math.min(1,this.climb+dt/.75);
      const p=this.spawn.clone().lerp(horizontal(this.spawn).multiplyScalar(.91),this.climb);
      this.rigid.setTranslation({x:p.x,y:p.y+.07,z:p.z},true);this.rigid.setLinvel({x:0,y:0,z:0},true);
      if(this.climb===1){this.state='walking';this.collider.setSensor(false);this.rigid.setGravityScale(1,true);}
      return;
    }
    if(this.state==='held')return;
    const p=this.rigid.translation(),dist=Math.hypot(p.x,p.z);
    if(this.state==='thrown'){
      this.thrownTime+=dt;
      if(this.thrownTime>1.1&&p.y<.15&&Math.hypot(p.x,p.z)<.65){this.state='walking';}
      return;
    }
    const v=this.rigid.linvel();
    if(dist<.27){
      this.state='attacking';this.rigid.setLinvel({x:0,y:v.y,z:0},true);
      if(this.attackCooldown===0){this.attackCooldown=1.4;this.game.damageCastle(this.damage);this.game.audioManager.playCastleHit();}
    }else{
      this.state='walking';const speed=this.speed*Math.min(1.5,1+(this.game.currentWave-1)*.045);
      this.rigid.setLinvel({x:-p.x/dist*speed,y:v.y,z:-p.z/dist*speed},true);
    }
  }
  update(dt){
    if(this.isDead||!this.rigid)return;
    const p=this.rigid.translation();this.position.set(p.x,p.y-.07,p.z);this.mesh.position.copy(this.position);
    if(p.y<-.45||Math.abs(p.x)>2||Math.abs(p.z)>2){this.die();return;}
    if(this.state==='walking'||this.state==='attacking'||this.state==='climbing'){
      this.mesh.rotation.set(0,Math.atan2(-p.x,-p.z),0);this.phase+=dt*(this.state==='attacking'?9:13);
      this.legs.forEach((l,i)=>l.rotation.x=Math.sin(this.phase+i*Math.PI)*.72);
      this.arms.forEach((l,i)=>l.rotation.x=Math.sin(this.phase+i*Math.PI+Math.PI)*.65);
    }else if(this.state==='thrown'){this.mesh.rotation.x+=dt*8;this.mesh.rotation.z+=dt*5;}
    else this.mesh.rotation.set(0,0,0);
  }
  grab(id,pos){
    if(this.isDead||this.holder||this.state==='climbing')return false;
    this.holder=id;this.state='held';this.collider.setSensor(true);this.rigid.setGravityScale(0,true);this.game.audioManager.playGrabEnemy();this.moveHeld(pos);return true;
  }
  moveHeld(pos){
    if(this.isDead||this.state!=='held')return;
    this.rigid.setTranslation({x:pos.x,y:.19,z:pos.z},true);this.rigid.setLinvel({x:0,y:0,z:0},true);
  }
  release(velocity,drop=false){
    if(this.state!=='held'||this.isDead)return;
    this.holder=null;this.state='thrown';this.thrownTime=0;this.collider.setSensor(false);this.rigid.setGravityScale(1,true);
    const v=velocity.clone().clampLength(0,3.3);
    this.rigid.setLinvel({x:drop?0:v.x,y:drop?0:Math.max(1.05,v.length()*.65),z:drop?0:v.z},true);
    if(!drop)this.game.audioManager.playThrowEnemy();
  }
  hit(velocity){
    if(this.isDead||this.state==='held'||this.state==='climbing')return;
    this.state='thrown';this.thrownTime=0;
    const v=velocity.clone().clampLength(0,3);
    this.rigid.setLinvel({x:v.x,y:.85,z:v.z},true);this.takeDamage(25);
  }
  takeDamage(amount){if(this.isDead)return;this.health-=Math.max(0,amount);if(this.health<=0)this.die();}
  die(){
    if(this.isDead)return;this.isDead=true;this.holder=null;
    this.game.enemiesKilled++;this.game.addScore(this.kind==='tank'?100:50);this.game.audioManager.playEnemyDeath();
    // Actual removal is deferred to manager update, outside Rapier event callbacks.
  }
  cleanup(){
    this.game.physicsWorld.removeBody(this);
    if(this.mesh){this.game.scene.remove(this.mesh);const materials=new Set(),geometries=new Set();this.mesh.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)materials.add(o.material);});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());this.mesh=null;}
  }
}
export class EnemyManager{
  constructor(game){this.game=game;this.enemies=[];this.spawned=0;this.total=0;this.spawnTimer=0;}
  async init(){}
  startWave(wave){this.reset();this.total=Math.min(70,5+(wave-1)*3);this.spawnInterval=Math.max(.42,1.45-(wave-1)*.09);this.game.audioManager.playWaveStart();this.game.uiManager.showToast('Dalga '+wave+' • '+this.total+' düşman');}
  beforePhysics(dt){
    this.spawnTimer-=dt;
    if(this.spawned<this.total&&this.enemies.length<24&&this.spawnTimer<=0){
      this.enemies.push(new Enemy(this.game.surfaceTracker.getRandomEdgeSpawnPosition(),this.game,this.game.currentWave,this.spawned));this.spawned++;this.spawnTimer=this.spawnInterval;
    }
    for(const e of this.enemies)e.beforePhysics(dt);
  }
  update(dt){
    for(const e of this.enemies)e.update(dt);
    for(const e of this.enemies)if(e.isDead)e.cleanup();
    this.enemies=this.enemies.filter(e=>!e.isDead);this.game.uiManager.updateEnemyCount(this.enemies.length);
  }
  nearest(position,radius=.14){
    let found=null,best=radius;
    for(const e of this.enemies){if(e.isDead||e.holder||e.state==='climbing')continue;const d=Math.hypot(e.position.x-position.x,e.position.z-position.z);if(d<best){best=d;found=e;}}
    return found;
  }
  swipe(position,velocity){let hits=0;for(const e of this.enemies){if(Math.hypot(e.position.x-position.x,e.position.z-position.z)<.19&&!e.isDead&&e.state!=='held'&&e.state!=='climbing'){e.hit(velocity);hits++;}}return hits;}
  isWaveComplete(){return this.total>0&&this.spawned===this.total&&this.enemies.length===0;}
  reset(){for(const e of this.enemies)e.cleanup();this.enemies=[];this.total=0;this.spawned=0;this.spawnTimer=0;}
}
