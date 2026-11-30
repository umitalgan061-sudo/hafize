import { KaleMuhafiziAR } from '../main.js';

export class EnemyManager {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.enemies = [];
    this.currentWave = 1;
    this.waveProgress = 0;
    this.enemiesPerWave = 5;
  }

  async init() {}

  async startWave(waveNumber) {
    this.currentWave = waveNumber;
    this.waveProgress = 0;
    this.enemies = [];
    await this.spawnEnemies(this.enemiesPerWave);
  }

  async spawnEnemies(count) {
    // Use SurfaceTracker to get valid spawn positions
    const arManager = this.game.arManager;
    const surfaceTracker = this.game.surfaceTracker;
    
    for (let i = 0; i < count; i++) {
      const spawnPos = surfaceTracker.getRandomEdgeSpawnPosition();
      const newEnemy = new Enemy(spawnPos, this.game); // Enemy class assumed to exist in a new file
      this.enemies.push(newEnemy);
    }
    this.game.uiManager.updateEnemyCount(this.enemies.length);
  }

  update(deltaTime) {
    // Update all enemies (movement, AI)
    this.enemies.forEach(enemy => enemy.update(deltaTime));
    
    // Check if wave is complete
    if (this.enemies.length === 0 && this.currentWave > 0) {
      this.game.uiManager.showWaveComplete();
    }
    this.waveProgress++;
  }

  isWaveComplete() {
    return this.enemies.length === 0 && this.currentWave > 0;
  }

  reset() {
    this.enemies = [];
    this.currentWave = 1;
    this.waveProgress = 0;
  }
}