import { KaleMuhafiziAR } from '../main.js';

export class GameEngine {
  constructor(gameInstance) {
    this.game = gameInstance;
  }

  async init() {
    // GameEngine acts as a coordinator, not an initializer
    // All systems are initialized in main.js
    console.log('[GameEngine] Initialized as coordinator');
  }

  async startWave(waveNumber) {
    this.game.currentWave = waveNumber;
    await this.game.enemyManager.startWave(waveNumber);
    this.game.uiManager.updateWave(waveNumber);
  }

  update(deltaTime) {
    if (this.game.gameState !== 'playing') return;

    // Physics update is handled in main.js update loop
    // this.game.physicsWorld.update(deltaTime); // Called from main.js
    
    this.game.enemyManager.update(deltaTime);
    this.game.castle.update(deltaTime);
    this.game.inputManager.update(deltaTime);
    
    this.checkGameConditions();
  }
  
  checkGameConditions() {
    // Check for victory/loss conditions
    if (this.game.castleHealth <= 0) {
      this.game.gameOver();
      return;
    }
    if (this.game.enemyManager.isWaveComplete()) {
      this.startWave(this.game.currentWave + 1);
    }
  }
  
  reset() {
    this.game.enemyManager.reset();
    this.game.castle.reset();
    this.game.physicsWorld.reset();
  }
  
  // Hand interaction methods
  handleHandGrab(handData) {
    return this.game.enemyManager.tryGrabEnemy(handData);
  }
  
  handleHandThrow(handData, velocity) {
    return this.game.enemyManager.throwEnemy(handData, velocity);
  }
  
  handleHandSwipe(handData) {
    return this.game.enemyManager.swipeEnemies(handData);
  }
}