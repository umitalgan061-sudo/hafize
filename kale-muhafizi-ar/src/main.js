import * as THREE from 'three';
import {GameEngine} from './engine/GameEngine.js';
import {ARManager} from './ar/ARManager.js';
import {HandTracker} from './ar/HandTracker.js';
import {SurfaceTracker} from './ar/SurfaceTracker.js';
import {EnemyManager} from './game/EnemyManager.js';
import {Castle} from './game/Castle.js';
import {PhysicsWorld} from './physics/PhysicsWorld.js';
import {InputManager} from './input/InputManager.js';
import {UIManager} from './ui/UIManager.js';
import {AudioManager} from './audio/AudioManager.js';
const el=id=>document.getElementById(id);
export class KaleMuhafiziAR{
  constructor(){this.gameState='loading';this.currentWave=1;this.score=0;this.castleHealth=100;this.maxCastleHealth=100;this.handPower=100;this.maxHandPower=100;this.enemiesKilled=0;this.shield=false;this.mode='camera';this.events=new AbortController();this.generation=0;}
  async init(){
    try{
      this.renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance'});
      this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));this.renderer.setSize(innerWidth,innerHeight);
      this.renderer.setClearColor(0,0);this.renderer.domElement.style.pointerEvents='none';el('canvas-container').append(this.renderer.domElement);
      this.scene=new THREE.Scene();this.camera=new THREE.PerspectiveCamera(54,innerWidth/innerHeight,.01,30);
      this.camera.position.set(0,1.65,1.95);this.camera.lookAt(0,0,0);this.camera.updateMatrixWorld(true);
      this.scene.add(new THREE.HemisphereLight(0xffe9cb,0x46556b,2));
      const sun=new THREE.DirectionalLight(0xffe2b8,2.1);sun.position.set(2,4,2);this.scene.add(sun);
      this.arManager=new ARManager(this);await this.arManager.init();
      this.surfaceTracker=new SurfaceTracker(this);await this.surfaceTracker.init();
      this.physicsWorld=new PhysicsWorld(this);await this.physicsWorld.init();
      this.castle=new Castle(this);await this.castle.init();this.castle.mesh.visible=false;
      this.audioManager=new AudioManager(this);await this.audioManager.init();
      this.uiManager=new UIManager(this);await this.uiManager.init();
      this.enemyManager=new EnemyManager(this);await this.enemyManager.init();
      this.gameEngine=new GameEngine(this);await this.gameEngine.init();
      this.handTracker=new HandTracker(this);try{await this.handTracker.init();this.handAvailable=true;}catch{this.handAvailable=false;}
      this.inputManager=new InputManager(this);await this.inputManager.init();
      this.setupEvents();this.gameState='permission';el('loading').classList.add('hidden');
      this.lastFrame=performance.now();this.raf=requestAnimationFrame(t=>this.animate(t));
    }catch(error){this.showError('Oyun başlatılamadı: '+String(error?.message??error));}
  }
  setupEvents(){
    const signal=this.events.signal,bind=(id,fn)=>el(id).addEventListener('click',fn,{signal});
    bind('camera-allow-btn',()=>void this.requestCamera());
    bind('practice-btn',()=>this.practice());
    bind('restart-btn',()=>this.startGame());
    bind('menu-btn',()=>this.returnToMenu());
    bind('recalibrate-btn',()=>{if(this.mode==='camera'&&this.arManager.stream)this.beginCalibration();});
    bind('calibration-reset',()=>this.beginCalibration());
    bind('calibration-back',()=>this.returnToMenu());
    bind('game-menu-btn',()=>this.returnToMenu());
    window.addEventListener('pointerdown',e=>{
      if(this.gameState!=='calibrating'||e.target.closest('button,#calibration-panel'))return;
      this.selectCorner(e.clientX/innerWidth,e.clientY/innerHeight);
    },{signal});
    window.addEventListener('resize',()=>this.onResize(),{signal});
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){this.inputManager.reset();this.handTracker.stopTracking();this.audioManager.pauseAll();}
      else if(this.gameState==='playing'){this.lastFrame=performance.now();this.audioManager.resumeAll();if(this.handAvailable&&this.mode==='camera')this.handTracker.startTracking(this.arManager.videoElement);}
    },{signal});
    window.addEventListener('pagehide',()=>this.cleanup(),{signal,once:true});
  }
  async requestCamera(){
    if(this.gameState==='requesting')return;
    this.gameState='requesting';this.mode='camera';const epoch=++this.generation;
    el('camera-allow-btn').disabled=true;el('camera-status').textContent='Kamera açılıyor…';
    this.audioManager.resumeAll();
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Kamera için HTTPS ve desteklenen tarayıcı gerekli.');
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
      if(epoch!==this.generation){stream.getTracks().forEach(t=>t.stop());return;}
      await this.arManager.setVideoStream(stream);
      if(epoch!==this.generation){this.arManager.stop();return;}
      el('camera-prompt').style.display='none';this.beginCalibration();
    }catch(error){
      if(epoch!==this.generation)return;
      this.arManager.stop();this.gameState='permission';el('camera-status').textContent='Kamera açılamadı. İzni kontrol et veya kamerasız deneme seç. '+String(error?.name??'');
    }finally{el('camera-allow-btn').disabled=false;}
  }
  practice(){
    ++this.generation;this.mode='practice';this.arManager.stop();this.handTracker.stopTracking();this.audioManager.resumeAll();
    el('camera-prompt').style.display='none';document.body.classList.add('practice');
    this.surfaceTracker.calibrate([{x:.09,y:.26},{x:.91,y:.26},{x:.97,y:.81},{x:.03,y:.81}]);this.startGame();
  }
  beginCalibration(){
    this.gameState='calibrating';this.inputManager.reset();this.handTracker.stopTracking();this.enemyManager.reset();this.gameEngine.reset();
    this.surfaceTracker.reset();this.castle.mesh.visible=false;this.corners=[];
    el('hud').style.display='none';el('castle-health').style.display='none';el('game-tools').hidden=true;el('controls-help').style.display='none';
    el('game-over').classList.remove('visible');el('calibration-panel').hidden=false;el('calibration-marks').replaceChildren();
    el('calibration-instruction').textContent='1/4 • Masanın uzak sol köşesine dokun.';
  }
  selectCorner(x,y){
    if(this.corners.length>=4)return;
    this.corners.push({x,y});const mark=document.createElement('span');mark.textContent=String(this.corners.length);mark.style.left=(x*100)+'%';mark.style.top=(y*100)+'%';el('calibration-marks').append(mark);
    const labels=['uzak sağ','yakın sağ','yakın sol'];
    if(this.corners.length<4){el('calibration-instruction').textContent=(this.corners.length+1)+'/4 • Masanın '+labels[this.corners.length-1]+' köşesine dokun.';return;}
    if(!this.surfaceTracker.calibrate(this.corners)){
      el('calibration-instruction').textContent='Köşeler geçersiz. Tekrar seç.';this.corners=[];el('calibration-marks').replaceChildren();return;
    }
    this.startGame();
  }
  startGame(){
    if(!this.surfaceTracker.isCalibrated)return;
    this.inputManager.reset();this.enemyManager.reset();this.physicsWorld.reset();this.gameEngine.reset();this.castle.reset();
    this.score=0;this.enemiesKilled=0;this.castleHealth=100;this.handPower=100;this.castle.mesh.visible=true;
    this.gameState='playing';el('calibration-panel').hidden=true;el('calibration-marks').replaceChildren();el('game-over').classList.remove('visible');
    el('hud').style.display='flex';el('castle-health').style.display='block';el('game-tools').hidden=false;el('recalibrate-btn').hidden=this.mode!=='camera';
    el('controls-help').style.display='block';el('control-mode').textContent=this.mode==='camera'?'Kamera AR • telefonu sabit tut':'Kamerasız deneme';
    if(this.handAvailable&&this.mode==='camera')this.handTracker.startTracking(this.arManager.videoElement);
    this.uiManager.updateScore(0);this.uiManager.updateCastleHealth(100,100);this.uiManager.updateHandPower(100,100);this.gameEngine.startWave(1);this.lastFrame=performance.now();
  }
  animate(t){
    if(this.gameState==='disposed')return;
    this.raf=requestAnimationFrame(n=>this.animate(n));
    const dt=Math.min(.05,Math.max(0,(t-this.lastFrame)/1000));this.lastFrame=t;
    if(document.hidden)return;
    if(this.gameState==='playing'){
      this.handTracker.update();this.inputManager.update(dt);this.enemyManager.beforePhysics(dt);
      if(this.gameState==='playing'){
        this.physicsWorld.update(dt);this.enemyManager.update(dt);this.castle.update(dt);this.gameEngine.update(dt);
        this.handPower=Math.min(100,this.handPower+dt*(this.shield?2:7));this.uiManager.updateHandPower(this.handPower,100);
      }
    }
    this.renderer.render(this.scene,this.camera);
  }
  onResize(){
    this.renderer.setSize(innerWidth,innerHeight);this.camera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();
    if(this.gameState==='playing'&&this.mode==='camera')this.beginCalibration();
    else if(this.gameState==='calibrating')this.beginCalibration();
    else if(this.surfaceTracker.isCalibrated)this.surfaceTracker.applyProjection();
  }
  addScore(n){this.score+=n;this.uiManager.updateScore(this.score);}
  damageCastle(n){
    if(this.gameState!=='playing')return;
    this.castleHealth=Math.max(0,this.castleHealth-n*(this.shield?.2:1));
    this.castle.health=this.castleHealth;this.castle.updateVisualDamage();this.uiManager.updateCastleHealth(this.castleHealth,100);
    if(this.castleHealth<=0){this.gameState='gameOver';this.inputManager.reset();this.handTracker.stopTracking();this.audioManager.playGameOver();this.uiManager.showGameOver(this.score,this.currentWave);}
  }
  useHandPower(n){this.handPower=Math.max(0,this.handPower-n);return this.handPower>0;}
  returnToMenu(){
    ++this.generation;this.gameState='permission';this.inputManager.reset();this.handTracker.stopTracking();this.arManager.stop();this.enemyManager.reset();this.surfaceTracker.reset();this.castle.mesh.visible=false;document.body.classList.remove('practice');
    el('camera-prompt').style.display='block';el('camera-status').textContent='';el('hud').style.display='none';el('castle-health').style.display='none';el('game-tools').hidden=true;el('controls-help').style.display='none';el('calibration-panel').hidden=true;el('calibration-marks').replaceChildren();el('game-over').classList.remove('visible');
  }
  showError(message){el('loading').classList.add('hidden');el('camera-status').textContent=message;el('camera-allow-btn').disabled=true;el('practice-btn').disabled=true;}
  cleanup(){
    if(this.gameState==='disposed')return;
    this.gameState='disposed';++this.generation;cancelAnimationFrame(this.raf);this.events.abort();this.inputManager?.cleanup();this.handTracker?.cleanup();this.arManager?.cleanup();this.enemyManager?.reset();this.physicsWorld?.cleanup();this.audioManager?.cleanup();this.renderer?.dispose();
  }
}
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{window.game=new KaleMuhafiziAR();void window.game.init();},{once:true});
