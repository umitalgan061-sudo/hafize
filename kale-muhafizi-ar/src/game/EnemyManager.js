import { KaleMuhafiziAR } from '../main.js';
import * as THREE from 'three';

// Enemy class - represents a single enemy unit
export class Enemy {
  constructor(spawnPosition, gameInstance) {
    this.game = gameInstance;
    this.position = spawnPosition.clone();
    this.velocity = new THREE.Vector3();
    this.health = 100;
    this.maxHealth = 100;
    this.speed = 0.5 + Math.random() * 0.3;
    this.damage = 10;
    this.attackRange = 0.5;
    this.attackCooldown = 0;
    this.isDead = false;
    this.isGrabbed = false;
    this.grabOffset = new THREE.Vector3();
    this.mesh = null;
    this.body = null;
    
    this.createMesh();
    this.createPhysicsBody();
  }

  createMesh() {
    const group = new THREE.Group();
    
    // Body
    const bodyGeo = new THREE.CapsuleGeometry(0.15, 0.4, 8, 16);
    const bodyMat = this.game.assetLoader ? 
      this.game.assetLoader.createEnemyMaterial() : 
      new THREE.MeshStandardMaterial({ color: 0xcc4444, roughness: 0.7, metalness: 0.2 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.35;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Head
    const headGeo = new THREE.SphereGeometry(0.12, 16, 16);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xaa3333, roughness: 0.6, metalness: 0.1 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 0.7;
    head.castShadow = true;
    group.add(head);

    // Eyes
    const eyeGeo = new THREE.SphereGeometry(0.03, 8, 8);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.04, 0.72, 0.1);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.04, 0.72, 0.1);
    group.add(leftEye);
    group.add(rightEye);

    // Arms
    const armGeo = new THREE.CapsuleGeometry(0.04, 0.25, 4, 8);
    const armMat = new THREE.MeshStandardMaterial({ color: 0xcc4444, roughness: 0.7, metalness: 0.2 });
    const leftArm = new THREE.Mesh(armGeo, armMat);
    leftArm.position.set(-0.2, 0.4, 0);
    leftArm.rotation.z = Math.PI / 4;
    leftArm.castShadow = true;
    group.add(leftArm);
    const rightArm = new THREE.Mesh(armGeo, armMat);
    rightArm.position.set(0.2, 0.4, 0);
    rightArm.rotation.z = -Math.PI / 4;
    rightArm.castShadow = true;
    group.add(rightArm);

    this.mesh = group;
    this.mesh.position.copy(this.position);
    this.game.scene.add(this.mesh);
    
    // Store reference for raycasting
    this.mesh.userData = { type: 'enemy', ref: this };
  }

  createPhysicsBody() {
    this.body = {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      radius: 0.2,
      mass: 1,
      restitution: 0.3,
      friction: 0.5,
      isStatic: false,
      userData: { type: 'enemy', ref: this }
    };
    
    this.body.position.copy(this.position);
    
    // Add to physics world
    if (this.game.physicsWorld && this.game.physicsWorld.addBody) {
      this.game.physicsWorld.addBody(this.body);
    }
  }

  update(deltaTime) {
    if (this.isDead) return;
    if (this.isGrabbed) return; // Controlled by player when grabbed

    // Move towards castle
    const castlePos = this.game.castle.getWorldPosition();
    const direction = new THREE.Vector3().subVectors(castlePos, this.position).normalize();
    
    // Apply movement
    this.velocity.addScaledVector(direction, this.speed * deltaTime);
    
    // Update position from physics body if available
    if (this.body && this.body.position) {
      this.position.copy(this.body.position);
    } else {
      this.position.addScaledVector(this.velocity, deltaTime);
    }
    
    this.velocity.multiplyScalar(0.95); // Damping

    // Update mesh position
    if (this.mesh) {
      this.mesh.position.copy(this.position);
      this.mesh.lookAt(castlePos.x, this.position.y, castlePos.z);
    }

    // Check attack range
    if (this.position.distanceTo(castlePos) < this.attackRange) {
      this.attackCastle(deltaTime);
    }

    // Update physics body
    if (this.body) {
      this.body.position.copy(this.position);
      this.body.velocity.copy(this.velocity);
    }

    // Attack cooldown
    if (this.attackCooldown > 0) {
      this.attackCooldown -= deltaTime;
    }
  }

  attackCastle(deltaTime) {
    if (this.attackCooldown <= 0) {
      this.attackCooldown = 1.5; // Attack every 1.5 seconds
      this.game.damageCastle(this.damage);
      this.game.audioManager.playEnemyHit();
    }
  }

  takeDamage(amount) {
    this.health = Math.max(0, this.health - amount);
    
    // Visual feedback
    if (this.mesh && this.mesh.children[0]) {
      this.mesh.children[0].material.emissive = new THREE.Color(0xff0000);
      this.mesh.children[0].material.emissiveIntensity = 0.5;
      setTimeout(() => {
        if (this.mesh && this.mesh.children[0]) {
          this.mesh.children[0].material.emissiveIntensity = 0;
        }
      }, 100);
    }

    this.game.audioManager.playEnemyHit();

    if (this.health <= 0) {
      this.die();
    }
  }

  die() {
    this.isDead = true;
    this.game.enemiesKilled++;
    this.game.addScore(50);
    this.game.audioManager.playEnemyDeath();
    
    // Death animation
    this.animateDeath();
  }

  animateDeath() {
    const startTime = Date.now();
    const duration = 500;
    
    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      if (this.mesh) {
        this.mesh.scale.setScalar(1 - progress);
        this.mesh.rotation.z = progress * Math.PI / 2;
        this.mesh.position.y = this.position.y - progress * 0.3;
      }
      
      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        this.cleanup();
      }
    };
    
    animate();
  }

  grab(grabPosition, strength) {
    this.isGrabbed = true;
    this.grabOffset.copy(this.position).sub(grabPosition);
    this.game.audioManager.playGrabEnemy();
    
    // Visual feedback
    if (this.mesh) {
      this.mesh.children.forEach(child => {
        if (child.material) {
          child.material.emissive = new THREE.Color(0x4a90d9);
          child.material.emissiveIntensity = 0.3;
        }
      });
    }
  }

  release(throwVelocity) {
    this.isGrabbed = false;
    this.velocity.copy(throwVelocity).multiplyScalar(5);
    this.game.audioManager.playThrowEnemy();
    
    // Clear visual feedback
    if (this.mesh) {
      this.mesh.children.forEach(child => {
        if (child.material) {
          child.material.emissiveIntensity = 0;
        }
      });
    }
  }

  cleanup() {
    if (this.mesh) {
      this.game.scene.remove(this.mesh);
      this.mesh.traverse(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
      this.mesh = null;
    }
    
    if (this.body && this.game.physicsWorld && this.game.physicsWorld.removeBody) {
      this.game.physicsWorld.removeBody(this.body);
    }
  }
}

// EnemyManager - manages waves and enemy spawning
export class EnemyManager {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.enemies = [];
    this.currentWave = 1;
    this.waveProgress = 0;
    this.enemiesPerWave = 5;
    this.spawnTimer = 0;
    this.spawnInterval = 2.0;
  }

  async init() {}

  async startWave(waveNumber) {
    this.currentWave = waveNumber;
    this.waveProgress = 0;
    this.enemies = [];
    this.enemiesPerWave = 5 + (waveNumber - 1) * 2; // More enemies each wave
    this.spawnTimer = 0;
    this.spawnInterval = Math.max(0.5, 2.0 - (waveNumber - 1) * 0.15);
    
    this.game.audioManager.playWaveStart();
    this.game.uiManager.showToast(`Dalga ${waveNumber} başladı! ${this.enemiesPerWave} düşman`, 'info');
  }

  async spawnEnemies(count) {
    const surfaceTracker = this.game.surfaceTracker;
    
    for (let i = 0; i < count; i++) {
      const spawnPos = surfaceTracker.getRandomEdgeSpawnPosition();
      const newEnemy = new Enemy(spawnPos, this.game);
      this.enemies.push(newEnemy);
    }
    this.game.uiManager.updateEnemyCount(this.enemies.length);
  }

  update(deltaTime) {
    // Spawn enemies over time
    if (this.enemies.length < this.enemiesPerWave && this.spawnTimer <= 0) {
      const spawnPos = this.game.surfaceTracker.getRandomEdgeSpawnPosition();
      const newEnemy = new Enemy(spawnPos, this.game);
      this.enemies.push(newEnemy);
      this.game.uiManager.updateEnemyCount(this.enemies.length);
      this.spawnTimer = this.spawnInterval;
    }
    this.spawnTimer -= deltaTime;

    // Update all enemies
    this.enemies.forEach(enemy => enemy.update(deltaTime));
    
    // Remove dead enemies
    const initialLength = this.enemies.length;
    this.enemies = this.enemies.filter(enemy => !enemy.isDead);
    
    // Check if wave is complete
    if (this.enemies.length === 0 && this.currentWave > 0 && initialLength > 0) {
      this.onWaveComplete();
    }
  }

  onWaveComplete() {
    this.game.audioManager.playWaveComplete();
    this.game.uiManager.showWaveComplete();
    this.game.addScore(100 * this.currentWave); // Bonus for completing wave
    
    // Auto-start next wave after delay
    setTimeout(() => {
      if (this.game.gameState === 'playing') {
        this.game.gameEngine.startWave(this.currentWave + 1);
      }
    }, 3000);
  }

  isWaveComplete() {
    return this.enemies.length === 0 && this.currentWave > 0;
  }

  reset() {
    // Clean up all enemies
    this.enemies.forEach(enemy => enemy.cleanup());
    this.enemies = [];
    this.currentWave = 1;
    this.waveProgress = 0;
    this.spawnTimer = 0;
  }
}