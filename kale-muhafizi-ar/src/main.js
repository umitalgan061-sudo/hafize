import * as THREE from 'three';
import { GameEngine } from './engine/GameEngine.js';
import { ARManager } from './ar/ARManager.js';
import { HandTracker } from './ar/HandTracker.js';
import { SurfaceTracker } from './ar/SurfaceTracker.js';
import { EnemyManager } from './game/EnemyManager.js';
import { Castle } from './game/Castle.js';
import { PhysicsWorld } from './physics/PhysicsWorld.js';
import { InputManager } from './input/InputManager.js';
import { UIManager } from './ui/UIManager.js';
import { AudioManager } from './audio/AudioManager.js';
import { AssetLoader } from './utils/AssetLoader.js';
import { TaskQueue } from './utils/TaskQueue.js'; // New dependency for automated tasks

class KaleMuhafiziAR {
  constructor() {
    this.canvas = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.clock = null;
    this.isRunning = false;
    this.isInitialized = false;
    
    // Core systems
    this.gameEngine = null;
    this.arManager = null;
    this.handTracker = null;
    this.surfaceTracker = null;
    this.enemyManager = null;
    this.castle = null;
    this.physicsWorld = null;
    this.inputManager = null;
    this.uiManager = null;
    this.audioManager = null;
    this.assetLoader = null;
    
    // Game state
    this.gameState = 'loading'; // loading, permission, playing, paused, gameOver
    this.currentWave = 1;
    this.score = 0;
    this.castleHealth = 100;
    this.maxCastleHealth = 100;
    this.enemiesKilled = 0;
    this.handPower = 100;
    this.maxHandPower = 100;
    this.handPowerRegenRate = 5; // per second
    
    // Performance
    this.lastFrameTime = 0;
    this.frameCount = 0;
    this.fps = 60;
  }
  
  async init() {
    try {
      this.showLoading(true);
      
      // Initialize core systems
      this.assetLoader = new AssetLoader();
      await this.assetLoader.init();
      
      this.audioManager = new AudioManager();
      await this.audioManager.init();
      
      this.uiManager = new UIManager(this);
      await this.uiManager.init();
      
      this.inputManager = new InputManager(this);
      await this.inputManager.init();
      
      // Initialize Three.js
      await this.initThreeJS();
      
      // Initialize AR systems
      this.arManager = new ARManager(this);
      await this.arManager.init();
      
      this.handTracker = new HandTracker(this);
      await this.handTracker.init();
      
      this.surfaceTracker = new SurfaceTracker(this);
      await this.surfaceTracker.init();
      
      // Initialize physics
      this.physicsWorld = new PhysicsWorld(this);
      await this.physicsWorld.init();
      
      // Initialize game objects
      this.castle = new Castle(this);
      await this.castle.init();
      
      this.enemyManager = new EnemyManager(this);
      await this.enemyManager.init();
      
      // Initialize game engine
      this.gameEngine = new GameEngine(this);
      await this.gameEngine.init();
      
      // Set up event listeners
      this.setupEventListeners();
      
      this.isInitialized = true;
      this.showLoading(false);
      
      // Request camera permission
      this.requestCameraPermission();
      
    } catch (error) {
      console.error('Initialization failed:', error);
      this.showError('Oyun başlatılamadı: ' + error.message);
    }
  }
  
  async initThreeJS() {
    // Create renderer
    this.renderer = new THREE.WebGLRenderer({ 
      antialias: true, 
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    
    const container = document.getElementById('canvas-container');
    container.appendChild(this.renderer.domElement);
    
    // Create scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0a12);
    this.scene.fog = new THREE.FogExp2(0x0a0a12, 0.02);
    
    // Create camera
    this.camera = new THREE.PerspectiveCamera(
      70,
      window.innerWidth / window.innerHeight,
      0.01,
      100
    );
    this.camera.position.set(0, 1.5, 2);
    
    // Create clock
    this.clock = new THREE.Clock();
    
    // Add basic lighting
    this.setupLighting();
    
    // Handle resize
    window.addEventListener('resize', () => this.onResize());
  }
  
  setupLighting() {
    // Ambient light
    const ambientLight = new THREE.AmbientLight(0x404060, 0.5);
    this.scene.add(ambientLight);
    
    // Main directional light (sun)
    const sunLight = new THREE.DirectionalLight(0xffffee, 1.5);
    sunLight.position.set(5, 10, 5);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 0.1;
    sunLight.shadow.camera.far = 50;
    sunLight.shadow.camera.left = -10;
    sunLight.shadow.camera.right = 10;
    sunLight.shadow.camera.top = 10;
    sunLight.shadow.camera.bottom = -10;
    sunLight.shadow.bias = -0.001;
    this.scene.add(sunLight);
    
    // Fill light
    const fillLight = new THREE.DirectionalLight(0x88aaff, 0.3);
    fillLight.position.set(-5, 5, -5);
    this.scene.add(fillLight);
    
    // Rim light
    const rimLight = new THREE.DirectionalLight(0xffeeaa, 0.2);
    rimLight.position.set(0, -5, 0);
    this.scene.add(rimLight);
  }
  
  setupEventListeners() {
    // Window events
    window.addEventListener('beforeunload', () => this.cleanup());
    window.addEventListener('visibilitychange', () => this.onVisibilityChange());
    
    // UI events
    document.getElementById('camera-allow-btn').addEventListener('click', () => this.requestCameraPermission());
    document.getElementById('restart-btn').addEventListener('click', () => this.restartGame());
    document.getElementById('menu-btn').addEventListener('click', () => this.returnToMenu());
  }
  
  async requestCameraPermission() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { 
          facingMode: 'environment',
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
      
      this.arManager.setVideoStream(stream);
      document.getElementById('camera-prompt').style.display = 'none';
      this.startGame();
    } catch (error) {
      console.error('Camera permission denied:', error);
      this.uiManager.showToast('Kamera izni reddedildi. Oyun oynanamaz.', 'error');
    }
  }
  
  startGame() {
    this.gameState = 'playing';
    this.isRunning = true;
    
    // Show HUD
    document.getElementById('hud').style.display = 'flex';
    document.getElementById('castle-health').style.display = 'block';
    document.getElementById('controls-help').style.display = 'block';
    
    // Start first wave
    this.gameEngine.startWave(1);
    
    // Start render loop
    this.animate();
  }
  
  animate() {
    if (!this.isRunning) return;
    
    requestAnimationFrame(() => this.animate());
    
    const deltaTime = this.clock.getDelta();
    const elapsedTime = this.clock.getElapsedTime();
    
    // Update FPS counter
    this.frameCount++;
    if (elapsedTime - this.lastFrameTime >= 1) {
      this.fps = this.frameCount;
      this.frameCount = 0;
      this.lastFrameTime = elapsedTime;
    }
    
    // Update systems
    this.update(deltaTime, elapsedTime);
    
    // Render
    this.render();
  }
  
  update(deltaTime, elapsedTime) {
    if (this.gameState !== 'playing') return;
    
    // Update AR systems
    this.arManager.update(deltaTime);
    this.handTracker.update(deltaTime);
    this.surfaceTracker.update(deltaTime);
    
    // Update physics
    this.physicsWorld.update(deltaTime);
    
    // Update game objects
    this.castle.update(deltaTime);
    this.enemyManager.update(deltaTime);
    
    // Update game engine
    this.gameEngine.update(deltaTime);
    
    // Update input
    this.inputManager.update(deltaTime);
    
    // Update UI
    this.uiManager.update(deltaTime);
    
    // Regenerate hand power
    this.handPower = Math.min(this.maxHandPower, this.handPower + this.handPowerRegenRate * deltaTime);
  }
  
  render() {
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }
  
  onResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    
    if (this.camera) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    
    if (this.renderer) {
      this.renderer.setSize(width, height);
    }
  }
  
  onVisibilityChange() {
    if (document.hidden) {
      this.pauseGame();
    } else if (this.gameState === 'paused') {
      this.resumeGame();
    }
  }
  
  pauseGame() {
    if (this.gameState === 'playing') {
      this.gameState = 'paused';
      this.isRunning = false;
      this.audioManager.pauseAll();
      this.uiManager.showPauseOverlay();
    }
  }
  
  resumeGame() {
    if (this.gameState === 'paused') {
      this.gameState = 'playing';
      this.isRunning = true;
      this.audioManager.resumeAll();
      this.uiManager.hidePauseOverlay();
      this.animate();
    }
  }
  
  gameOver() {
    this.gameState = 'gameOver';
    this.isRunning = false;
    this.audioManager.stopAll();
    this.uiManager.showGameOver(this.score, this.currentWave);
  }
  
  restartGame() {
    // Reset game state
    this.currentWave = 1;
    this.score = 0;
    this.castleHealth = this.maxCastleHealth;
    this.enemiesKilled = 0;
    this.handPower = this.maxHandPower;
    
    // Reset systems
    this.enemyManager.reset();
    this.castle.reset();
    this.physicsWorld.reset();
    this.gameEngine.reset();
    
    // Hide game over screen
    document.getElementById('game-over').classList.remove('visible');
    
    // Start new game
    this.startGame();
  }
  
  returnToMenu() {
    this.gameState = 'permission';
    this.isRunning = false;
    document.getElementById('game-over').classList.remove('visible');
    document.getElementById('hud').style.display = 'none';
    document.getElementById('castle-health').style.display = 'none';
    document.getElementById('controls-help').style.display = 'none';
    document.getElementById('camera-prompt').style.display = 'block';
  }
  
  addScore(points) {
    this.score += points;
    this.uiManager.updateScore(this.score);
  }
  
  damageCastle(amount) {
    this.castleHealth = Math.max(0, this.castleHealth - amount);
    this.uiManager.updateCastleHealth(this.castleHealth, this.maxCastleHealth);
    
    if (this.castleHealth <= 0) {
      this.gameOver();
    }
  }
  
  useHandPower(amount) {
    this.handPower = Math.max(0, this.handPower - amount);
    this.uiManager.updateHandPower(this.handPower, this.maxHandPower);
    return this.handPower > 0;
  }
  
  showLoading(show) {
    const loading = document.getElementById('loading');
    if (show) {
      loading.classList.remove('hidden');
    } else {
      loading.classList.add('hidden');
    }
  }
  
  showError(message) {
    this.showLoading(false);
    alert(message); // Temporary, replace with proper error UI
  }
  
  cleanup() {
    this.isRunning = false;
    
    if (this.arManager) this.arManager.cleanup();
    if (this.handTracker) this.handTracker.cleanup();
    if (this.surfaceTracker) this.surfaceTracker.cleanup();
    if (this.physicsWorld) this.physicsWorld.cleanup();
    if (this.audioManager) this.audioManager.cleanup();
    if (this.assetLoader) this.assetLoader.cleanup();
    
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}

// Initialize game when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  window.game = new KaleMuhafiziAR();
  window.game.init();
});

export { KaleMuhafiziAR };