import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {mapQuad,validQuad} from '../ar/SurfaceTracker.js';
import {PhysicsWorld} from '../physics/PhysicsWorld.js';
import {Enemy,EnemyManager} from '../game/EnemyManager.js';
import {GameEngine} from '../engine/GameEngine.js';
const quad=[{x:.1,y:.2},{x:.8,y:.25},{x:.95,y:.85},{x:.05,y:.8}];
test('calibration projects four perspective corners exactly and rejects crossed or flat quads',()=>{
  assert.ok(validQuad(quad));
  for(const [i,[u,v]] of [[0,0],[1,0],[1,1],[0,1]].entries()){
    const p=mapQuad(quad,u,v);assert.ok(Math.abs(p.x-quad[i].x)<1e-8);assert.ok(Math.abs(p.y-quad[i].y)<1e-8);
  }
  assert.equal(validQuad([quad[0],quad[2],quad[1],quad[3]]),false);
  assert.equal(validQuad([quad[0],quad[0],quad[0],quad[0]]),false);
});
function fixture(){
 const noop=()=>{};const g={scene:new THREE.Scene(),currentWave:1,gameState:'playing',score:0,enemiesKilled:0,castleHealth:100,
 surfaceTracker:{tableBounds:{width:1.5,height:1},getRandomEdgeSpawnPosition:()=>new THREE.Vector3(.75,-.15,0)},
 audioManager:new Proxy({},{get:()=>noop}),uiManager:new Proxy({},{get:()=>noop}),addScore(n){this.score+=n;},damageCastle(n){this.castleHealth-=n;}};
 g.physicsWorld=new PhysicsWorld(g);g.enemyManager=new EnemyManager(g);g.gameEngine=new GameEngine(g);return g;
}
test('Rapier enemy climbs, walks, grabs, releases and collides with finite positions',async()=>{
 const g=fixture();await g.physicsWorld.init();
 try{
  const e=new Enemy(new THREE.Vector3(.75,-.15,0),g);
  for(let i=0;i<60;i++){e.beforePhysics(1/60);g.physicsWorld.update(1/60);e.update(1/60);}
  assert.equal(e.state,'walking');assert.ok(e.position.x<.75);assert.ok(e.position.y>-.1);
  assert.equal(e.grab('hand',new THREE.Vector3(.4,0,0)),true);assert.equal(e.state,'held');
  assert.equal(e.grab('other',new THREE.Vector3()),false);
  e.moveHeld(new THREE.Vector3(.1,0,.1));assert.equal(e.rigid.translation().x.toFixed(2),'0.10');
  e.release(new THREE.Vector3(2,0,0));assert.equal(e.state,'thrown');assert.equal(e.holder,null);assert.ok(e.rigid.linvel().y>0);
  for(let i=0;i<30;i++){e.beforePhysics(1/60);g.physicsWorld.update(1/60);e.update(1/60);}
  assert.ok(Number.isFinite(e.position.x));e.cleanup();assert.equal(g.physicsWorld.bodies.size,0);
 }finally{g.physicsWorld.cleanup();}
});
test('thrown enemy contact damages another enemy in actual Rapier simulation',async()=>{
 const g=fixture();await g.physicsWorld.init();
 try{
  const a=new Enemy(new THREE.Vector3(-.3,0,0),g),b=new Enemy(new THREE.Vector3(.05,0,0),g);
  for(const e of [a,b]){e.state='thrown';e.collider.setSensor(false);e.rigid.setGravityScale(0,true);}
  a.rigid.setLinvel({x:3,y:0,z:0},true);b.rigid.setLinvel({x:0,y:0,z:0},true);
  for(let i=0;i<12;i++)g.physicsWorld.update(1/60);
  assert.ok(b.health<65,'impact damaged target');a.cleanup();b.cleanup();
 }finally{g.physicsWorld.cleanup();}
});
test('finite wave spawns exact count and awards completion bonus once',async()=>{
 const g=fixture();await g.physicsWorld.init();
 try{
  g.gameEngine.startWave(1);assert.equal(g.enemyManager.isWaveComplete(),false);
  for(let i=0;i<5;i++){g.enemyManager.spawnTimer=0;g.enemyManager.beforePhysics(.01);g.enemyManager.enemies.forEach(e=>e.die());g.enemyManager.update(.01);}
  assert.equal(g.enemyManager.spawned,5);assert.equal(g.enemyManager.isWaveComplete(),true);
  const score=g.score;g.gameEngine.update(.1);g.gameEngine.update(.1);assert.equal(g.score,score+100);
  g.gameEngine.update(3);assert.equal(g.currentWave,2);assert.equal(g.enemyManager.spawned,0);
 }finally{g.enemyManager.reset();g.physicsWorld.cleanup();}
});
