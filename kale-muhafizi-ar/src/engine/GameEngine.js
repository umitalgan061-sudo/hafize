import { KaleMuhafiziAR } from '../main.js';
import { EnemyManager } from '../game/EnemyManager.js';
import { Castle } from '../game/Castle.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { InputManager } from '../input/InputManager.js';
import { UIManager } from '../ui/UIManager.js';
import { AudioManager } from '../audio/AudioManager.js';
import { AssetLoader } from '../utils/AssetLoader.js';
import { ARManager } from '../ar/ARManager.js';

export class GameEngine {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.enemies = null;
    this.castle = null;
    this.physics = null;
    this.input = null;
    this.ui = null;
    this.audio = null;
    this.assets = null;
  }

  async init() {
    this.castle = new Castle(this.game);
    this.enemies = new EnemyManager(this.game);
    this.physics = new PhysicsWorld(this.game);
    this.input = new InputManager(this.game);
    this.ui = new UIManager(this.game);
    this.audio = new AudioManager(this.game);
    this.assets = new AssetLoader();
    
    await this.assets.init();
    await this.audio.init();
    // Other initializations handled in main.js
  }

  async startWave(waveNumber) {
    this.game.currentWave = waveNumber;
    await this.enemies.startWave(waveNumber);
    this.game.uiManager.updateWave(waveNumber);
  }

  update(deltaTime) {
    if (this.game.gameState !== 'playing') return;

    this.physics.update(deltaTime);
    this.enemies.update(deltaTime);
    this.castle.update(deltaTime);
    this.input.update(deltaTime);
    
    this.checkGameConditions();
  }
  
  checkGameConditions() {
    // Check for victory/loss conditions
    if (this.game.castleHealth <= 0) {
      this.game.gameOver();
      return;
    }
    if (this.enemies.isWaveComplete()) {
      this.game.gameEngine.startWave(this.game.currentWave + 1);
    }
  }
  
  reset() {
    this.castle.reset();
    this.enemies.reset();
    this.physics.reset();
  }
}