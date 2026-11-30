import * as THREE from 'three';

export class InputManager {
  constructor(game) {
    this.game = game;
    
    // Input state
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, down: false, rightDown: false };
    this.touches = [];
    
    // Hand interaction state
    this.leftHandGrabbed = false;
    this.rightHandGrabbed = false;
    this.grabbedEnemy = null;
    this.grabbedEnemyHand = null;
    this.grabStartPosition = new THREE.Vector3();
    this.grabStartEnemyPosition = new THREE.Vector3();
    
    // Touch/mouse for non-AR fallback
    this.isDragging = false;
    this.dragStart = new THREE.Vector2();
    this.dragCurrent = new THREE.Vector2();
    
    // Cooldowns
    this.lastThrowTime = 0;
    this.throwCooldown = 250; // ms: Reduced for better feel
    this.lastSwipeTime = 0;
    this.swipeCooldown = 400; // ms: Reduced for better responsiveness
    
    // Sensitivity
    this.mouseSensitivity = 0.002;
    this.touchSensitivity = 0.005;
    
    this.initEventListeners();
  }
  
  initEventListeners() {
    // Keyboard
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    
    // Mouse
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.mouse.rightDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.down = false;
      if (e.button === 2) this.mouse.rightDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    
    // Touch
    window.addEventListener('touchstart', (e) => {
      this.touches = Array.from(e.touches).map(t => ({ x: t.clientX, y: t.clientY }));
      if (this.touches.length === 1) {
        this.isDragging = true;
        this.dragStart.set(this.touches[0].x, this.touches[0].y);
        this.dragCurrent.set(this.touches[0].x, this.touches[0].y);
      }
    }, { passive: false });
    
    window.addEventListener('touchmove', (e) => {
      this.touches = Array.from(e.touches).map(t => ({ x: t.clientX, y: t.clientY }));
      if (this.touches.length === 1 && this.isDragging) {
        this.dragCurrent.set(this.touches[0].x, this.touches[0].y);
      }
    }, { passive: false });
    
    window.addEventListener('touchend', (e) => {
      this.touches = Array.from(e.touches).map(t => ({ x: t.clientX, y: t.clientY }));
      if (this.touches.length === 0) {
        this.isDragging = false;
      }
    });
    
    // Pointer lock for desktop
    const canvas = this.game.renderer?.domElement;
    if (canvas) {
      canvas.addEventListener('click', () => {
        if (document.pointerLockElement !== canvas) {
          canvas.requestPointerLock();
        }
      });
    }
  }
  
  update(deltaTime) {
    // Process hand tracking input
    this.processHandInput();
    
    // Process keyboard/mouse input (fallback for testing)
    this.processKeyboardInput(deltaTime);
    this.processMouseInput();
    
    // Update gesture cooldowns
    this.updateCooldowns(deltaTime);
  }
  
  processHandInput() {
    const handTracker = this.game.handTracker;
    if (!handTracker) return;
    
    // Left hand pinch = grab
    const leftPinch = handTracker.isPinching('left');
    const leftPinchStrength = handTracker.getPinchStrength('left');
    const leftPos = handTracker.getHandWorldPosition('left');
    
    if (leftPinch && !this.leftHandGrabbed) {
      // Try to grab an enemy
      const enemy = this.game.enemyManager.getEnemyAtPosition(leftPos, 0.15);
      if (enemy) {
        this.leftHandGrabbed = true;
        this.grabbedEnemy = enemy;
        this.grabbedEnemyHand = 'left';
        this.grabStartPosition.copy(leftPos);
        this.grabStartEnemyPosition.copy(enemy.position);
        enemy.isGrabbed = true;
        enemy.grabbedByHand = 'left';
      }
    } else if (!leftPinch && this.leftHandGrabbed) {
      // Release - throw if moved fast enough
      this.releaseEnemy('left', leftPos);
    }
    
    // Right hand pinch = grab
    const rightPinch = handTracker.isPinching('right');
    const rightPinchStrength = handTracker.getPinchStrength('right');
    const rightPos = handTracker.getHandWorldPosition('right');
    
    if (rightPinch && !this.rightHandGrabbed) {
      const enemy = this.game.enemyManager.getEnemyAtPosition(rightPos, 0.15);
      if (enemy) {
        this.rightHandGrabbed = true;
        this.grabbedEnemy = enemy;
        this.grabbedEnemyHand = 'right';
        this.grabStartPosition.copy(rightPos);
        this.grabStartEnemyPosition.copy(enemy.position);
        enemy.isGrabbed = true;
        enemy.grabbedByHand = 'right';
      }
    } else if (!rightPinch && this.rightHandGrabbed) {
      this.releaseEnemy('right', rightPos);
    }
    
    // Update grabbed enemy position
    if (this.leftHandGrabbed && this.grabbedEnemy && this.grabbedEnemyHand === 'left') {
      this.updateGrabbedEnemyPosition(leftPos);
    }
    if (this.rightHandGrabbed && this.grabbedEnemy && this.grabbedEnemyHand === 'right') {
      this.updateGrabbedEnemyPosition(rightPos);
    }
    
    // Swipe gesture (open palm moving fast)
    this.processSwipeGestures(handTracker);
    
    // Shield gesture
    if (handTracker.isShieldActive()) {
      this.game.castle.activateShield();
    } else {
      this.game.castle.deactivateShield();
    }
  }
  
  updateGrabbedEnemyPosition(handPos) {
    if (!this.grabbedEnemy) return;
    
    // Move enemy with hand
    this.grabbedEnemy.position.copy(handPos);
    this.grabbedEnemy.mesh.position.copy(handPos);
    
    // Update physics body
    if (this.grabbedEnemy.physicsBody) {
      this.grabbedEnemy.physicsBody.position.copy(handPos);
      this.grabbedEnemy.physicsBody.velocity.set(0, 0, 0);
    }
  }
  
  releaseEnemy(hand, handPos) {
    if (!this.grabbedEnemy || this.grabbedEnemyHand !== hand) return;
    
    const now = Date.now();
    if (now - this.lastThrowTime < this.throwCooldown) {
      // Just drop
      this.grabbedEnemy.isGrabbed = false;
      this.grabbedEnemy.grabbedByHand = null;
      this.grabbedEnemy = null;
      this.grabbedEnemyHand = null;
      if (hand === 'left') this.leftHandGrabbed = false;
      if (hand === 'right') this.rightHandGrabbed = false;
      return;
    }
    
    // Calculate throw velocity based on hand movement
    const handTracker = this.game.handTracker;
    let velocity = new THREE.Vector3();
    
    if (hand === 'left' && handTracker.leftHand) {
      // Use hand keypoint velocity
      const wrist = handTracker.handKeypoints.left[0];
      if (wrist && handTracker.prevLeftWrist) {
        velocity.subVectors(wrist, handTracker.prevLeftWrist).multiplyScalar(30); // Scale factor
      }
    } else if (hand === 'right' && handTracker.rightHand) {
      const wrist = handTracker.handKeypoints.right[0];
      if (wrist && handTracker.prevRightWrist) {
        velocity.subVectors(wrist, handTracker.prevRightWrist).multiplyScalar(30);
      }
    }
    
    // Apply throw
    if (velocity.length() > 2) {
      this.grabbedEnemy.throw(velocity);
      this.lastThrowTime = now;
    } else {
      // Just drop
      this.grabbedEnemy.isGrabbed = false;
    }
    
    this.grabbedEnemy.grabbedByHand = null;
    this.grabbedEnemy = null;
    this.grabbedEnemyHand = null;
    if (hand === 'left') this.leftHandGrabbed = false;
    if (hand === 'right') this.rightHandGrabbed = false;
  }
  
  processSwipeGestures(handTracker) {
    const now = Date.now();
    if (now - this.lastSwipeTime < this.swipeCooldown) return;
    
    // Left hand swipe
    if (handTracker.isOpenPalm('left') && handTracker.leftHand) {
      const wrist = handTracker.handKeypoints.left[0];
      if (wrist && handTracker.prevLeftWrist) {
        const velocity = new THREE.Vector3().subVectors(wrist, handTracker.prevLeftWrist);
        if (velocity.length() > 0.5) { // Fast swipe
          this.game.enemyManager.swipeEnemies(handTracker.handWorldPositions.left, velocity);
          this.lastSwipeTime = now;
        }
      }
    }
    
    // Right hand swipe
    if (handTracker.isOpenPalm('right') && handTracker.rightHand) {
      const wrist = handTracker.handKeypoints.right[0];
      if (wrist && handTracker.prevRightWrist) {
        const velocity = new THREE.Vector3().subVectors(wrist, handTracker.prevRightWrist);
        if (velocity.length() > 0.5) {
          this.game.enemyManager.swipeEnemies(handTracker.handWorldPositions.right, velocity);
          this.lastSwipeTime = now;
        }
      }
    }
  }
  
  processKeyboardInput(deltaTime) {
    // WASD for camera movement (testing)
    const speed = 2 * deltaTime;
    if (this.keys.has('KeyW')) this.game.camera.position.z -= speed;
    if (this.keys.has('KeyS')) this.game.camera.position.z += speed;
    if (this.keys.has('KeyA')) this.game.camera.position.x -= speed;
    if (this.keys.has('KeyD')) this.game.camera.position.x += speed;
    if (this.keys.has('KeyQ')) this.game.camera.position.y -= speed;
    if (this.keys.has('KeyE')) this.game.camera.position.y += speed;
    
    // Space to spawn test enemy
    if (this.keys.has('Space')) {
      this.keys.delete('Space');
      this.game.enemyManager.spawnTestEnemy();
    }
    
    // R to reset
    if (this.keys.has('KeyR')) {
      this.keys.delete('KeyR');
      this.game.resetGame();
    }
  }
  
  processMouseInput() {
    // Mouse click to grab/throw (testing without AR)
    if (this.mouse.down && !this.isDragging) {
      this.handleMouseClick();
    }
    
    // Drag to rotate camera
    if (this.mouse.rightDown) {
      // Handled by pointer lock
    }
  }
  
  handleMouseClick() {
    // Raycast from camera to find enemy
    const ndc = new THREE.Vector3(
      (this.mouse.x / window.innerWidth) * 2 - 1,
      -(this.mouse.y / window.innerHeight) * 2 + 1,
      0.5
    );
    ndc.unproject(this.game.camera);
    const ray = new THREE.Ray(this.game.camera.position, ndc.sub(this.game.camera.position).normalize());
    
    // Find intersected enemy
    const enemy = this.game.enemyManager.getEnemyAtRay(ray);
    if (enemy) {
      // Grab with mouse
      this.grabbedEnemy = enemy;
      this.grabbedEnemy.isGrabbed = true;
      this.isDragging = true;
      this.dragStart.set(this.mouse.x, this.mouse.y);
    }
  }
  
  updateCooldowns(deltaTime) {
    // Cooldowns are time-based, handled in methods
  }
  
  // Get input state for other systems
  isKeyPressed(key) {
    return this.keys.has(key);
  }
  
  getMousePosition() {
    return { x: this.mouse.x, y: this.mouse.y };
  }
  
  getMouseNDC() {
    return new THREE.Vector2(
      (this.mouse.x / window.innerWidth) * 2 - 1,
      -(this.mouse.y / window.innerHeight) * 2 + 1
    );
  }
  
  cleanup() {
    // Event listeners are on window, would need proper removal in production
    this.keys.clear();
    this.touches = [];
  }
}