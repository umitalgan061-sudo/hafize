import * as THREE from 'three';

export class Castle {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.mesh = null;
    this.health = 100;
    this.maxHealth = 100;
    this.towers = [];
    this.wallSegments = [];
  }

  async init() {
    this.createCastleMesh();
  }

  createCastleMesh() {
    const group = new THREE.Group();
    const castleHeight = 0.6;
    const castleWidth = 0.4;
    const castleDepth = 0.3;

    // Main castle body
    const bodyGeo = new THREE.BoxGeometry(castleWidth, castleHeight, castleDepth);
    const bodyMat = new THREE.MeshStandardMaterial({ 
      color: 0x8b7355, 
      roughness: 0.8,
      metalness: 0.1 
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = castleHeight / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Four corner towers
    const towerPositions = [
      [castleWidth/2, 0, castleDepth/2],
      [-castleWidth/2, 0, castleDepth/2],
      [castleWidth/2, 0, -castleDepth/2],
      [-castleWidth/2, 0, -castleDepth/2]
    ];

    towerPositions.forEach(pos => {
      const towerGeo = new THREE.CylinderGeometry(0.05, 0.06, castleHeight + 0.1, 8);
      const towerMat = new THREE.MeshStandardMaterial({ 
        color: 0x6b5b45, 
        roughness: 0.7,
        metalness: 0.1 
      });
      const tower = new THREE.Mesh(towerGeo, towerMat);
      tower.position.set(pos[0], castleHeight/2 + 0.05, pos[2]);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);
      this.towers.push(tower);
    });

    // Battlements
    const battlementGeo = new THREE.BoxGeometry(castleWidth + 0.1, 0.05, castleDepth + 0.1);
    const battlementMat = new THREE.MeshStandardMaterial({ color: 0x7a6a50 });
    const battlements = new THREE.Mesh(battlementGeo, battlementMat);
    battlements.position.y = castleHeight + 0.025;
    battlements.castShadow = true;
    group.add(battlements);

    // Keep the castle miniature relative to the 1.5 × 1 metre arena.
    group.scale.setScalar(.75);
    const shieldGeo = new THREE.SphereGeometry(.29,24,12,0,Math.PI*2,0,Math.PI/2);
    this.shieldMesh = new THREE.Mesh(shieldGeo,new THREE.MeshBasicMaterial({color:0x54c8ff,transparent:true,opacity:.23,wireframe:true,depthWrite:false}));
    this.shieldMesh.visible=false; group.add(this.shieldMesh);
    this.mesh = group;
    this.game.scene.add(this.mesh);
  }

  update(deltaTime) {
    // Castle can have animations, tower rotations, etc.
    this.towers.forEach((tower, i) => {
      tower.rotation.y += deltaTime * 0.1 * (i % 2 === 0 ? 1 : -1);
    });
  }

  setShield(active){if(this.shieldMesh)this.shieldMesh.visible=Boolean(active);}

  takeDamage(amount) {
    this.health = Math.max(0, this.health - amount);
    this.updateVisualDamage();
    return this.health <= 0;
  }

  updateVisualDamage() {
    const healthRatio = this.health / this.maxHealth;
    // Visual feedback: change material color or add cracks
    if (this.mesh && this.mesh.children[0]) {
      const bodyMat = this.mesh.children[0].material;
      bodyMat.color.setHSL(0.08, 0.3, 0.4 * healthRatio + 0.15);
    }
  }

  reset() {
    this.health = this.maxHealth;
    this.setShield(false);
    if (this.mesh && this.mesh.children[0]) {
      this.mesh.children[0].material.color.set(0x8b7355);
    }
  }

  getWorldPosition() {
    return this.mesh ? this.mesh.position.clone() : new THREE.Vector3();
  }

  getBounds() {
    // Return approximate collision bounds
    return {
      width: 0.5,
      height: 0.6,
      depth: 0.4
    };
  }
}