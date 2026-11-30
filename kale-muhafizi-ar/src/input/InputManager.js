import { KaleMuhafiziAR } from '../main.js';

export class InputManager {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, down: false };
    this.touch = { x: 0, y: 0, active: false };
    this.gestures = {
      pinch: { active: false, startDistance: 0, currentDistance: 0 },
      rotate: { active: false, startAngle: 0, currentAngle: 0 }
    };
    this.handInputEnabled = true;
  }

  async init() {
    this.setupKeyboardListeners();
    this.setupMouseListeners();
    this.setupTouchListeners();
    this.setupHandTrackingListeners();
  }

  setupKeyboardListeners() {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code.toLowerCase());
      this.handleKeyDown(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code.toLowerCase());
    });
  }

  setupMouseListeners() {
    window.addEventListener('mousedown', (e) => {
      this.mouse.down = true;
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    });

    window.addEventListener('mouseup', (e) => {
      this.mouse.down = false;
    });

    window.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.handleWheel(e.deltaY);
    }, { passive: false });
  }

  setupTouchListeners() {
    window.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        this.touch.active = true;
        this.touch.x = e.touches[0].clientX;
        this.touch.y = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        // Pinch gesture
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        this.gestures.pinch.active = true;
        this.gestures.pinch.startDistance = Math.hypot(dx, dy);
      }
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (e.touches.length === 1 && this.touch.active) {
        this.touch.x = e.touches[0].clientX;
        this.touch.y = e.touches[0].clientY;
      } else if (e.touches.length === 2 && this.gestures.pinch.active) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        this.gestures.pinch.currentDistance = Math.hypot(dx, dy);
      }
    }, { passive: false });

    window.addEventListener('touchend', (e) => {
      if (e.touches.length === 0) {
        this.touch.active = false;
        this.gestures.pinch.active = false;
      }
    });
  }

  setupHandTrackingListeners() {
    // Listen for hand tracking events from HandTracker
    // This is handled via game.handTracker callbacks
  }

  handleKeyDown(code) {
    switch (code) {
      case 'KeyP':
        this.game.pauseGame();
        break;
      case 'KeyR':
        if (this.game.gameState === 'gameOver') {
          this.game.restartGame();
        }
        break;
      case 'Escape':
        if (this.game.gameState === 'playing') {
          this.game.pauseGame();
        } else if (this.game.gameState === 'paused') {
          this.game.resumeGame();
        }
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        // Quick weapon/spell selection
        this.game.uiManager.selectSpell(parseInt(code[5]) - 1);
        break;
    }
  }

  handleWheel(deltaY) {
    // Zoom camera or adjust something
    if (this.game.camera) {
      const zoomFactor = deltaY > 0 ? 1.1 : 0.9;
      this.game.camera.position.multiplyScalar(zoomFactor);
      this.game.camera.position.y = Math.max(0.5, Math.min(3, this.game.camera.position.y));
    }
  }

  update(deltaTime) {
    // Update hand-based input
    this.updateHandInput();
    
    // Process keyboard continuous input
    this.processKeyboardInput(deltaTime);
  }

  updateHandInput() {
    if (!this.handInputEnabled || !this.game.handTracker) return;

    const handTracker = this.game.handTracker;

    // Left hand - movement/navigation
    if (handTracker.isPointing('left')) {
      const tipPos = handTracker.getFingerTipPosition('left', 1); // Index finger
      if (tipPos) {
        // Raycast from finger tip to interact with game objects
        this.processFingerPoint('left', tipPos);
      }
    }

    // Right hand - combat/interaction
    if (handTracker.isPinching('right')) {
      const strength = handTracker.getPinchStrength('right');
      this.processPinchAction('right', strength);
    }

    if (handTracker.isFist('right')) {
      this.processFistAction('right');
    }

    if (handTracker.isOpenPalm('left')) {
      this.processShieldAction();
    }

    // Shield gesture (both hands)
    if (handTracker.isShieldActive()) {
      this.game.uiManager.showShieldEffect();
    }
  }

  processFingerPoint(handedness, tipPosition) {
    // Convert hand position to world raycast
    const camera = this.game.camera;
    if (!camera) return;

    const rayOrigin = camera.position.clone();
    const rayDirection = tipPosition.clone().sub(camera.position).normalize();
    
    // Check for enemy interaction
    const hit = this.game.physicsWorld.raycast(rayOrigin, rayDirection);
    if (hit && hit.body.userData.type === 'enemy') {
      hit.body.userData.ref.highlight();
    }
  }

  processPinchAction(handedness, strength) {
    // Pinch to grab/throw enemies
    const handPos = this.game.handTracker.getHandWorldPosition(handedness);
    if (!handPos) return;

    // Find nearby enemies
    const enemies = this.game.enemyManager.enemies;
    enemies.forEach(enemy => {
      if (enemy.mesh && handPos.distanceTo(enemy.mesh.position) < 0.3) {
        if (!enemy.isGrabbed) {
          enemy.grab(handPos, strength);
        }
      }
    });
  }

  processFistAction(handedness) {
    // Punch/smash action
    const handPos = this.game.handTracker.getHandWorldPosition(handedness);
    if (!handPos) return;

    // Damage enemies in radius
    const enemies = this.game.enemyManager.enemies;
    enemies.forEach(enemy => {
      if (enemy.mesh && handPos.distanceTo(enemy.mesh.position) < 0.4) {
        enemy.takeDamage(25);
        this.game.addScore(10);
      }
    });

    // Visual feedback
    this.game.uiManager.showPunchEffect(handPos);
  }

  processShieldAction() {
    // Activate shield around castle
    this.game.castle.activateShield();
  }

  processKeyboardInput(deltaTime) {
    // Continuous movement if needed
    const moveSpeed = 2 * deltaTime;
    
    if (this.keys.has('arrowup') || this.keys.has('keyw')) {
      // Move camera forward
    }
    if (this.keys.has('arrowdown') || this.keys.has('keys')) {
      // Move camera backward
    }
    if (this.keys.has('arrowleft') || this.keys.has('keya')) {
      // Move camera left
    }
    if (this.keys.has('arrowright') || this.keys.has('keyd')) {
      // Move camera right
    }
  }

  isKeyPressed(key) {
    return this.keys.has(key.toLowerCase());
  }

  getMousePosition() {
    return { x: this.mouse.x, y: this.mouse.y };
  }

  getTouchPosition() {
    return { x: this.touch.x, y: this.touch.y, active: this.touch.active };
  }

  getPinchScale() {
    if (!this.gestures.pinch.active || this.gestures.pinch.startDistance === 0) return 1;
    return this.gestures.pinch.currentDistance / this.gestures.pinch.startDistance;
  }

  cleanup() {
    this.keys.clear();
    this.handInputEnabled = false;
  }
}