import { KaleMuhafiziAR } from '../main.js';
import * as THREE from 'three';

// Physics world integration point. Placeholder for a robust engine like Rapier.js.
// Current implementation uses basic sphere-sphere collision detection.

export class PhysicsWorld {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.bodies = [];
    // Gravity tuned for AR table interaction (less aggressive downward pull)
    this.gravity = new THREE.Vector3(0, -5.0, 0); 
    this.timeStep = 1 / 60;
    this.subSteps = 4; // Increased substeps for stability
    this.enabled = true;
  }

  async init() {
    // Initialize physics world
    // If using Rapier.js, would initialize world here
    console.log('PhysicsWorld initialized');
  }

  addBody(body) {
    this.bodies.push(body);
  }

  removeBody(body) {
    const index = this.bodies.indexOf(body);
    if (index > -1) {
      this.bodies.splice(index, 1);
    }
  }

  update(deltaTime) {
    if (!this.enabled) return;

    // Simple gravity and collision for all bodies
    this.bodies.forEach(body => {
      if (body.isStatic) return;

      // Apply gravity
      body.velocity.addScaledVector(this.gravity, deltaTime);
      
      // Update position
      body.position.addScaledVector(body.velocity, deltaTime);

      // Simple ground collision (table surface)
      const tableY = -0.5; // Table surface Y position
      if (body.position.y - body.radius < tableY) {
        body.position.y = tableY + body.radius;
        body.velocity.y = Math.max(0, body.velocity.y * body.restitution);
        body.velocity.x *= body.friction;
        body.velocity.z *= body.friction;
      }
    });

    // Body-body collision (simple sphere-sphere)
    for (let i = 0; i < this.bodies.length; i++) {
      for (let j = i + 1; j < this.bodies.length; j++) {
        this.checkCollision(this.bodies[i], this.bodies[j]);
      }
    }
  }

  checkCollision(bodyA, bodyB) {
    if (bodyA.isStatic && bodyB.isStatic) return;
    
    const distance = bodyA.position.distanceTo(bodyB.position);
    const minDistance = bodyA.radius + bodyB.radius;
    
    if (distance < minDistance && distance > 0) {
      // Collision detected - resolve
      const normal = new THREE.Vector3().subVectors(bodyA.position, bodyB.position).normalize();
      const overlap = minDistance - distance;
      
      // Separate bodies
      const totalMass = bodyA.mass + bodyB.mass;
      if (!bodyA.isStatic) {
        bodyA.position.addScaledVector(normal, overlap * (bodyB.mass / totalMass));
      }
      if (!bodyB.isStatic) {
        bodyB.position.addScaledVector(normal, -overlap * (bodyA.mass / totalMass));
      }
      
      // Resolve velocities (simple elastic collision)
      const relativeVelocity = new THREE.Vector3().subVectors(bodyA.velocity, bodyB.velocity);
      const velocityAlongNormal = relativeVelocity.dot(normal);
      
      if (velocityAlongNormal > 0) return; // Already separating
      
      const restitution = Math.min(bodyA.restitution, bodyB.restitution);
      const impulse = -(1 + restitution) * velocityAlongNormal;
      const impulsePerMass = impulse / totalMass;
      
      if (!bodyA.isStatic) {
        bodyA.velocity.addScaledVector(normal, impulsePerMass * bodyB.mass);
      }
      if (!bodyB.isStatic) {
        bodyB.velocity.addScaledVector(normal, -impulsePerMass * bodyA.mass);
      }
      
      // Trigger collision callbacks
      if (bodyA.onCollide) bodyA.onCollide(bodyB);
      if (bodyB.onCollide) bodyB.onCollide(bodyA);
    }
  }

  // Raycast from camera to world (for hand interaction)
  raycast(origin, direction, maxDistance = 10) {
    const ray = new THREE.Ray(origin, direction);
    let closestHit = null;
    let closestDistance = maxDistance;

    this.bodies.forEach(body => {
      if (body.mesh) {
        const intersection = new THREE.Vector3();
        if (ray.intersectSphere(body.mesh, intersection)) {
          const dist = origin.distanceTo(intersection);
          if (dist < closestDistance) {
            closestDistance = dist;
            closestHit = { body, point: intersection, distance: dist };
          }
        }
      }
    });

    return closestHit;
  }

  reset() {
    this.bodies = [];
  }

  cleanup() {
    this.bodies = [];
    this.enabled = false;
  }
}

// Physics body class for game objects
export class PhysicsBody {
  constructor(options = {}) {
    this.position = new THREE.Vector3(options.x || 0, options.y || 0, options.z || 0);
    this.velocity = new THREE.Vector3();
    this.mass = options.mass || 1;
    this.radius = options.radius || 0.1;
    this.restitution = options.restitution || 0.3;
    this.friction = options.friction || 0.5;
    this.isStatic = options.isStatic || false;
    this.mesh = options.mesh || null;
    this.userData = options.userData || {};
    this.onCollide = options.onCollide || null;
  }

  applyForce(force) {
    if (this.isStatic) return;
    const acceleration = new THREE.Vector3().copy(force).divideScalar(this.mass);
    this.velocity.add(acceleration);
  }

  applyImpulse(impulse) {
    if (this.isStatic) return;
    const deltaV = new THREE.Vector3().copy(impulse).divideScalar(this.mass);
    this.velocity.add(deltaV);
  }

  setPosition(x, y, z) {
    this.position.set(x, y, z);
  }

  getPosition() {
    return this.position.clone();
  }
}