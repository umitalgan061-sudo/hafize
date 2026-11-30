import * as THREE from 'three';
import { Physics } from '@react-three/rapier';

export class PhysicsWorld {
  constructor(game) {
    this.game = game;
    this.world = null;
    this.isPaused = false;
    this.fixedTimeStep = 1 / 60;
    this.maxSubSteps = 3;
    this.collisionBroadphase = 'sap';
    this.collisionFilterFlag = 1;
  }

  async init() {
    // Initialize Rapier physics world
    this.world = new Physics.World({
      gravity: new THREE.Vector3(0, -9.81, 0), // Earth gravity
      broadphase: this.collisionBroadphase,
    });

    // Configure collision groups
    this.world.setGroups(
      this.collisionFilterFlag, // group 1
      ~this.collisionFilterFlag & 0xFFFF, // mask
    );

    // Create ground plane
    this.createGround();

    // Create castle structure
    this.createCastleStructure();

    // Initialize collision events
    this.setupCollisionEvents();

    console.log('[PhysicsWorld] Initialized with Rapier physics engine.');
  }

  createGround() {
    // Create an invisible ground plane for the table surface
    const groundSize = 10;
    const groundMaterial = new THREE.MeshStandardMaterial({
      color: 0x111122,
      transparent: true,
      opacity: 0,
    });

    const groundGeometry = new THREE.PlaneGeometry(groundSize, groundSize);
    groundGeometry.rotateX(-Math.PI / 2);
    const groundMesh = new THREE.Mesh(groundGeometry, groundMaterial);
    groundMesh.receiveShadow = true;
    this.game.scene.add(groundMesh);

    // Add physics body
    const groundBody = this.world.collisionWorld.addCollider(
      this.world.createCollider(
        this.world.createHalfSpace(new THREE.Vector3(0, 1, 0), -0.01),
        { position: new THREE.Vector3(0, 0, 0) }
      )
    );

    this.groundBody = groundBody;
  }

  createCastleStructure() {
    // Create the castle walls and towers using physics bodies
    const wallHeight = 2;
    const wallThickness = 0.3;
    const wallColor = 0x8b4513;

    // Main castle wall (back of table)
    const wallGeometry = new THREE.BoxGeometry(this.game.tableBounds.width + 1, wallHeight, wallThickness);
    const wallMaterial = new THREE.MeshStandardMaterial({ color: wallColor });
    const wallMesh = new THREE.Mesh(wallGeometry, wallMaterial);
    wallMesh.position.set(0, wallHeight / 2, -(this.game.tableBounds.height / 2 + wallThickness / 2 + 0.1));
    wallMesh.receiveShadow = true;
    wallMesh.castShadow = true;
    this.game.scene.add(wallMesh);

    // Add physics body for the wall
    const wallBody = this.world.collisionWorld.addCollider(
      this.world.createCollider(
        this.world.createBox(new THREE.Vector3(1, 1, 1), new THREE.Vector3(this.game.tableBounds.width / 2 + 0.5, wallHeight / 2, wallThickness / 2)),
        { position: new THREE.Vector3(0, wallHeight / 2, -(this.game.tableBounds.height / 2 + wallThickness / 2 + 0.1)) }
      )
    );
    this.wallBody = wallBody;

    // Left tower
    const leftTowerGeometry = new THREE.BoxGeometry(wallThickness, wallHeight * 2, wallThickness);
    const leftTowerMesh = new THREE.Mesh(leftTowerGeometry, wallMaterial);
    leftTowerMesh.position.set(-(this.game.tableBounds.width / 2 + wallThickness / 2 + 0.1), wallHeight * 2, 0);
    leftTowerMesh.receiveShadow = true;
    leftTowerMesh.castShadow = true;
    this.game.scene.add(leftTowerMesh);

    const leftTowerBody = this.world.collisionWorld.addCollider(
      this.world.createCollider(
        this.world.createBox(new THREE.Vector3(1, 1, 1), new THREE.Vector3(wallThickness / 2, wallHeight, wallThickness / 2)),
        { position: new THREE.Vector3(-(this.game.tableBounds.width / 2 + wallThickness / 2 + 0.1), wallHeight, 0) }
      )
    );

    // Right tower
    const rightTowerMesh = new THREE.Mesh(leftTowerGeometry, wallMaterial);
    rightTowerMesh.position.set(this.game.tableBounds.width / 2 + wallThickness / 2 + 0.1, wallHeight * 2, 0);
    rightTowerMesh.receiveShadow = true;
    rightTowerMesh.castShadow = true;
    this.game.scene.add(rightTowerMesh);

    const rightTowerBody = this.world.collisionWorld.addCollider(
      this.world.createCollider(
        this.world.createBox(new THREE.Vector3(1, 1, 1), new THREE.Vector3(wallThickness / 2, wallHeight, wallThickness / 2)),
        { position: new THREE.Vector3(this.game.tableBounds.width / 2 + wallThickness / 2 + 0.1, wallHeight, 0) }
      )
    );

    // Add a few decorative pillars
    for (let i = 0; i < 4; i++) {
      const pillarGeometry = new THREE.CylinderGeometry(0.15, 0.15, 1, 8);
      const pillarMaterial = new THREE.MeshStandardMaterial({ color: 0xcd853f });
      const pillarMesh = new THREE.Mesh(pillarGeometry, pillarMaterial);
      pillarMesh.position.set(
        (Math.random() - 0.5) * (this.game.tableBounds.width - 1),
        0.5,
        (Math.random() - 0.5) * (this.game.tableBounds.height - 1) + 0.5
      );
      pillarMesh.castShadow = true;
      this.game.scene.add(pillarMesh);

      const pillarBody = this.world.collisionWorld.addCollider(
        this.world.createCollider(
          this.world.createCylinder(0.15, 0.15, 1, 8),
          { position: new THREE.Vector3((Math.random() - 0.5) * (this.game.tableBounds.width - 1), 0.5, (Math.random() - 0.5) * (this.game.tableBounds.height - 1) + 0.5) }
        )
      );
    }

    // Create table surface physics
    const tableSurfaceGeometry = new THREE.PlaneGeometry(this.game.tableBounds.width, this.game.tableBounds.height);
    const tableSurfaceMaterial = new THREE.MeshStandardMaterial({
      color: 0x8b6e45,
      transparent: true,
      opacity: 0.8,
    });
    const tableSurfaceMesh = new THREE.Mesh(tableSurfaceGeometry, tableSurfaceMaterial);
    tableSurfaceMesh.rotateX(-Math.PI / 2);
    tableSurfaceMesh.position.set(0, 0.01, 0);
    tableSurfaceMesh.receiveShadow = true;
    this.game.scene.add(tableSurfaceMesh);

    // Add table as collider
    const tableBody = this.world.collisionWorld.addCollider(
      this.world.createCollider(
        this.world.createBox(new THREE.Vector3(1, 1, 1), new THREE.Vector3(this.game.tableBounds.width / 2, 0.01, this.game.tableBounds.height / 2)),
        { position: new THREE.Vector3(0, 0.01, 0), rotation: new THREE.Euler(-Math.PI / 2, 0, 0) }
      )
    );

    this.tableBody = tableBody;
  }

  setupCollisionEvents() {
    // Subscribe to collision events
    this.world.addEventListener('collide', (event) => {
      this.handleCollision(event);
    });
  }

  handleCollision(event) {
    const { bodyA, bodyB } = event;

    // Enemy-projectile collisions
    if (bodyA.userData?.type === 'projectile' && bodyB.userData?.type === 'enemy') {
      this.onProjectileHitEnemy(bodyA, bodyB);
    } else if (bodyB.userData?.type === 'projectile' && bodyA.userData?.type === 'enemy') {
      this.onProjectileHitEnemy(bodyB, bodyA);
    }

    // Enemy-castle wall collisions
    if (bodyA.userData?.type === 'enemy' && bodyB.userData?.type === 'castleWall') {
      this.onEnemyHitCastleWall(bodyA);
    } else if (bodyB.userData?.type === 'enemy' && bodyA.userData?.type === 'castleWall') {
      this.onEnemyHitCastleWall(bodyB);
    }

    // Enemy-table boundary
    if ((bodyA.userData?.type === 'enemy' && this.tableBody === bodyB) ||
        (bodyB.userData?.type === 'enemy' && this.tableBody === bodyA)) {
      this.onEnemyTableBoundary(bodyA.userData?.type === 'enemy' ? bodyA : bodyB);
    }
  }

  onProjectileHitEnemy(projectileBody, enemyBody) {
    // Damage enemy
    const enemy = enemyBody.userData?.owner;
    if (enemy) {
      enemy.health -= 25;
      enemyBody.userData?.onHealthChange(enemy.health);

      // Visual effect
      if (enemy.mesh) {
        enemy.mesh.material.emissiveIntensity = 0.5;
        setTimeout(() => {
          enemy.mesh.material.emissiveIntensity = 0;
        }, 100);
      }

      // Destroy projectile
      projectileBody.userData?.destroy?.();

      // Check enemy death
      if (enemy.health <= 0) {
        this.onEnemyDefeated(enemy);
      }
    }
  }

  onEnemyHitCastleWall(enemyBody) {
    // Small damage to castle wall
    this.game.castle.takeWallDamage(1);

    // Enemy bounces back slightly
    const velocity = enemyBody.velocity.clone();
    enemyBody.velocity.velocity.set(
      velocity.x * 0.8,
      velocity.y * 0.5,
      velocity.z * 0.8
    );
  }

  onEnemyTableBoundary(enemy) {
    // Enemy fell off table - reduce castle health or just remove
    this.game.castle.takeDamage(10);
    enemy.position.set(
      Math.random() * 2 - 1,
      0.5,
      Math.random() * 2 - 1
    );
    enemy.velocity.set(0, 0, 0);
  }

  onEnemyDefeated(enemy) {
    this.game.enemiesKilled++;
    this.game.score += enemy.points || 10;
    this.game.uiManager.updateScore(this.game.score);

    // Remove enemy from scene
    if (enemy.mesh) {
      this.game.scene.remove(enemy.mesh);
    }
    if (enemy.body) {
      this.world.collisionWorld.removeCollider(enemy.body);
    }

    // Spawn replacement if wave not complete
    if (!this.game.enemyManager.isWaveComplete()) {
      this.game.enemyManager.spawnEnemy();
    }
  }

  update(deltaTime) {
    if (this.isPaused || this.game.gameState !== 'playing') return;

    // Step the physics simulation
    this.world.step(this.fixedTimeStep, deltaTime, this.maxSubSteps);

    // Sync meshes with physics bodies
    this.syncBodies();

    // Update castle physics
    this.game.castle.syncPhysics();
  }

  syncBodies() {
    // Sync all dynamic bodies with their meshes
    // This is a simplified version - in production, track all bodies
    const objects = this.game.scene.children;

    for (const object of objects) {
      if (object.userData?.physicsBody) {
        const body = object.userData.physicsBody;
        object.position.copy(body.position);
        object.quaternion.copy(body.quaternion);
      }
    }
  }

  // Apply force at position (for explosions, throws, etc.)
  applyForce(position, force, options = {}) {
    const { radius = 1, power = 1 } = options;
    const affectedBodies = this.world.sphereQuery(
      new THREE.Vector3(position.x, position.y, position.z),
      radius
    );

    for (const body of affectedBodies) {
      if (body.userData?.type !== 'static') {
        const direction = new THREE.Vector3()
          .subVectors(body.position, new THREE.Vector3(position.x, position.y, position.z))
          .normalize();
        const forceVector = direction.multiplyScalar(power * 10);
        body.applyForce(forceVector, body.position);
      }
    }
  }

  reset() {
    // Remove all dynamic colliders except ground and table
    this.world.collisionWorld.colliders.forEach((collider, index) => {
      if (collider.userData?.type !== 'ground' && collider.userData?.type !== 'table') {
        this.world.collisionWorld.removeCollider(collider);
      }
    });

    // Reset scene objects
    this.game.scene.children.forEach((child) => {
      if (child.userData?.type === 'dynamic' || child.userData?.type === 'projectile') {
        this.game.scene.remove(child);
      }
    });

    // Recreate basic structures
    this.createCastleStructure();
    console.log('[PhysicsWorld] Reset.');
  }

  cleanup() {
    if (this.world) {
      this.world.clear();
    }
  }
}