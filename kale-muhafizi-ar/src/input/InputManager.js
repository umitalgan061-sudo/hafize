import * as THREE from 'three';
import { TaskQueue } from '../utils/TaskQueue.js';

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
    
    // Persistent task queue for input processing
    this.taskQueue = new TaskQueue('input-manager', {
      maxConcurrent: 3,
      retryAttempts: 2,
      retryDelay: 50,
      priorityLevels: 4
    });
    
    // Auto-recovery state
    this.trackingLostTime = 0;
    this.trackingLostThreshold = 2000; // ms
    this.lastValidHandData = { left: null, right: null };
    this.recoveryAttempts = 0;
    this.maxRecoveryAttempts = 3;
    
    // Quality control
    this.inputQualityMetrics = {
      handTrackingConfidence: 1.0,
      frameDrops: 0,
      lastFrameTime: 0,
      gestureAccuracy: 1.0
    };
    
    // Input buffering for smoothing
    this.inputBuffer = {
      handPositions: { left: [], right: [] },
      maxBufferSize: 5,
      pinchStrengthHistory: { left: [], right: [] }
    };
    
    // Gesture recognition state
    this.gestureState = {
      left: { type: 'none', startTime: 0, startPos: new THREE.Vector3(), confidence: 0 },
      right: { type: 'none', startTime: 0, startPos: new THREE.Vector3(), confidence: 0 }
    };
    
    // Event listener references for cleanup
    this.eventListeners = new Map();
    
    this.initEventListeners();
  }
  
  async init() {
    // Initialize task queue
    await this.taskQueue.init();
    
    // Register input processing tasks
    this.taskQueue.registerTask('process-hand-input', this.processHandInput.bind(this), {
      priority: 1, // Highest priority
      timeout: 16 // ~60fps
    });
    
    this.taskQueue.registerTask('process-keyboard-input', this.processKeyboardInput.bind(this), {
      priority: 2,
      timeout: 32
    });
    
    this.taskQueue.registerTask('process-mouse-input', this.processMouseInput.bind(this), {
      priority: 2,
      timeout: 32
    });
    
    this.taskQueue.registerTask('update-cooldowns', this.updateCooldowns.bind(this), {
      priority: 3,
      timeout: 100
    });
    
    this.taskQueue.registerTask('quality-check', this.performQualityCheck.bind(this), {
      priority: 4,
      timeout: 1000
    });
    
    this.taskQueue.registerTask('auto-recovery', this.checkAutoRecovery.bind(this), {
      priority: 4,
      timeout: 5000
    });
    
    console.log('[InputManager] Initialized with persistent task queue and auto-recovery');
  }
  
  initEventListeners() {
    // Keyboard
    const keydownHandler = (e) => this.keys.add(e.code);
    const keyupHandler = (e) => this.keys.delete(e.code);
    window.addEventListener('keydown', keydownHandler);
    window.addEventListener('keyup', keyupHandler);
    this.eventListeners.set('keydown', keydownHandler);
    this.eventListeners.set('keyup', keyupHandler);
    
    // Mouse
    const mousemoveHandler = (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
    };
    const mousedownHandler = (e) => {
      if (e.button === 0) this.mouse.down = true;
      if (e.button === 2) this.mouse.rightDown = true;
    };
    const mouseupHandler = (e) => {
      if (e.button === 0) this.mouse.down = false;
      if (e.button === 2) this.mouse.rightDown = false;
    };
    const contextmenuHandler = (e) => e.preventDefault();
    
    window.addEventListener('mousemove', mousemoveHandler);
    window.addEventListener('mousedown', mousedownHandler);
    window.addEventListener('mouseup', mouseupHandler);
    window.addEventListener('contextmenu', contextmenuHandler);
    
    this.eventListeners.set('mousemove', mousemoveHandler);
    this.eventListeners.set('mousedown', mousedownHandler);
    this.eventListeners.set('mouseup', mouseupHandler);
    this.eventListeners.set('contextmenu', contextmenuHandler);
    
    // Touch
    const touchstartHandler = (e) => {
      this.touches = Array.from(e.touches).map(t => ({ x: t.clientX, y: t.clientY }));
      if (this.touches.length === 1) {
        this.isDragging = true;
        this.dragStart.set(this.touches[0].x, this.touches[0].y);
        this.dragCurrent.set(this.touches[0].x, this.touches[0].y);
      }
    };
    const touchmoveHandler = (e) => {
      this.touches = Array.from(e.touches).map(t => ({ x: t.clientX, y: t.clientY }));
      if (this.touches.length === 1 && this.isDragging) {
        this.dragCurrent.set(this.touches[0].x, this.touches[0].y);
      }
    };
    const touchendHandler = (e) => {
      this.touches = Array.from(e.touches).map(t => ({ x: t.clientX, y: t.clientY }));
      if (this.touches.length === 0) {
        this.isDragging = false;
      }
    };
    
    window.addEventListener('touchstart', touchstartHandler, { passive: false });
    window.addEventListener('touchmove', touchmoveHandler, { passive: false });
    window.addEventListener('touchend', touchendHandler);
    
    this.eventListeners.set('touchstart', touchstartHandler);
    this.eventListeners.set('touchmove', touchmoveHandler);
    this.eventListeners.set('touchend', touchendHandler);
    
    // Pointer lock for desktop
    const canvas = this.game.renderer?.domElement;
    if (canvas) {
      const clickHandler = () => {
        if (document.pointerLockElement !== canvas) {
          canvas.requestPointerLock();
        }
      };
      canvas.addEventListener('click', clickHandler);
      this.eventListeners.set('canvas-click', { element: canvas, handler: clickHandler });
    }
    
    // Pointer lock change
    const pointerLockChangeHandler = () => {
      if (document.pointerLockElement === canvas) {
        this.onPointerLockAcquired();
      } else {
        this.onPointerLockReleased();
      }
    };
    document.addEventListener('pointerlockchange', pointerLockChangeHandler);
    this.eventListeners.set('pointerlockchange', pointerLockChangeHandler);
  }
  
  onPointerLockAcquired() {
    console.log('[InputManager] Pointer lock acquired');
    this.game.uiManager?.showToast('Mouse captured - Press ESC to release', 'info', 2000);
  }
  
  onPointerLockReleased() {
    console.log('[InputManager] Pointer lock released');
  }
  
  async update(deltaTime) {
    const startTime = performance.now();
    
    // Process all input tasks through queue
    await this.taskQueue.processAll({ deltaTime });
    
    // Update quality metrics
    this.inputQualityMetrics.lastFrameTime = performance.now() - startTime;
    if (this.inputQualityMetrics.lastFrameTime > 16.67) {
      this.inputQualityMetrics.frameDrops++;
    }
  }
  
  async processHandInput(deltaTime) {
    const handTracker = this.game.handTracker;
    if (!handTracker) return;
    
    // Check tracking quality
    const hasLeftHand = handTracker.leftHand !== undefined;
    const hasRightHand = handTracker.rightHand !== undefined;
    
    if (!hasLeftHand && !hasRightHand) {
      this.trackingLostTime += deltaTime * 1000;
      if (this.trackingLostTime > this.trackingLostThreshold) {
        await this.triggerAutoRecovery();
      }
    } else {
      this.trackingLostTime = 0;
      this.recoveryAttempts = 0;
      
      // Store valid hand data for recovery
      if (hasLeftHand) {
        this.lastValidHandData.left = {
          position: handTracker.getHandWorldPosition('left'),
          pinchStrength: handTracker.getPinchStrength('left'),
          isPinching: handTracker.isPinching('left'),
          isOpenPalm: handTracker.isOpenPalm('left'),
          timestamp: Date.now()
        };
      }
      if (hasRightHand) {
        this.lastValidHandData.right = {
          position: handTracker.getHandWorldPosition('right'),
          pinchStrength: handTracker.getPinchStrength('right'),
          isPinching: handTracker.isPinching('right'),
          isOpenPalm: handTracker.isOpenPalm('right'),
          timestamp: Date.now()
        };
      }
    }
    
    // Process left hand
    await this.processHand('left', handTracker, deltaTime);
    
    // Process right hand
    await this.processHand('right', handTracker, deltaTime);
    
    // Process swipe gestures
    this.processSwipeGestures(handTracker);
    
    // Process shield gesture
    this.processShieldGesture(handTracker);
  }
  
  async processHand(hand, handTracker, deltaTime) {
    const isLeft = hand === 'left';
    const pinch = handTracker.isPinching(hand);
    const pinchStrength = handTracker.getPinchStrength(hand);
    const handPos = handTracker.getHandWorldPosition(hand);
    const handVelocity = handTracker.getHandVelocity(hand);
    
    // Buffer position for smoothing
    this.bufferHandPosition(hand, handPos);
    this.bufferPinchStrength(hand, pinchStrength);
    
    // Get smoothed values
    const smoothedPos = this.getSmoothedPosition(hand);
    const smoothedPinchStrength = this.getSmoothedPinchStrength(hand);
    
    // Update gesture recognition
    this.updateGestureState(hand, pinch, smoothedPinchStrength, smoothedPos, handVelocity);
    
    // Grab logic with hysteresis
    const grabThreshold = 0.7;
    const releaseThreshold = 0.4;
    const isGrabbing = isLeft ? this.leftHandGrabbed : this.rightHandGrabbed;
    
    if (smoothedPinchStrength > grabThreshold && !isGrabbing) {
      // Try to grab an enemy
      const enemy = this.game.enemyManager.getEnemyAtPosition(smoothedPos, 0.15);
      if (enemy) {
        await this.grabEnemy(hand, enemy, smoothedPos);
      }
    } else if (smoothedPinchStrength < releaseThreshold && isGrabbing) {
      // Release - throw if moved fast enough
      await this.releaseEnemy(hand, smoothedPos, handVelocity);
    }
    
    // Update grabbed enemy position
    if (isGrabbing && this.grabbedEnemy && this.grabbedEnemyHand === hand) {
      this.updateGrabbedEnemyPosition(smoothedPos);
    }
  }
  
  async grabEnemy(hand, enemy, handPos) {
    if (hand === 'left') this.leftHandGrabbed = true;
    if (hand === 'right') this.rightHandGrabbed = true;
    
    this.grabbedEnemy = enemy;
    this.grabbedEnemyHand = hand;
    this.grabStartPosition.copy(handPos);
    this.grabStartEnemyPosition.copy(enemy.position);
    enemy.isGrabbed = true;
    enemy.grabbedByHand = hand;
    
    // Notify game engine
    if (this.game.gameEngine) {
      await this.game.gameEngine.handleHandGrab({
        hand,
        enemyId: enemy.id,
        position: handPos.clone(),
        timestamp: Date.now()
      });
    }
    
    // Haptic feedback if available
    this.triggerHapticFeedback(hand, 'grab');
    
    console.log(`[InputManager] ${hand} hand grabbed enemy ${enemy.id}`);
  }
  
  async releaseEnemy(hand, handPos, handVelocity) {
    if (!this.grabbedEnemy || this.grabbedEnemyHand !== hand) return;
    
    const now = Date.now();
    if (now - this.lastThrowTime < this.throwCooldown) {
      // Just drop
      this.dropEnemy(hand);
      return;
    }
    
    // Calculate throw velocity based on hand movement
    let velocity = new THREE.Vector3();
    
    if (handVelocity && handVelocity.length() > 0.01) {
      velocity.copy(handVelocity).multiplyScalar(30); // Scale factor
    } else {
      // Fallback: use position delta
      const handTracker = this.game.handTracker;
      if (hand === 'left' && handTracker.prevLeftWrist) {
        const wrist = handTracker.handKeypoints.left[0];
        if (wrist) {
          velocity.subVectors(wrist, handTracker.prevLeftWrist).multiplyScalar(30);
        }
      } else if (hand === 'right' && handTracker.prevRightWrist) {
        const wrist = handTracker.handKeypoints.right[0];
        if (wrist) {
          velocity.subVectors(wrist, handTracker.prevRightWrist).multiplyScalar(30);
        }
      }
    }
    
    // Apply throw if velocity is significant
    if (velocity.length() > 2) {
      this.grabbedEnemy.throw(velocity);
      this.lastThrowTime = now;
      
      // Notify game engine
      if (this.game.gameEngine) {
        await this.game.gameEngine.handleHandThrow({
          hand,
          enemyId: this.grabbedEnemy.id,
          velocity: velocity.clone(),
          position: handPos.clone(),
          timestamp: now
        });
      }
      
      this.triggerHapticFeedback(hand, 'throw');
      console.log(`[InputManager] ${hand} hand threw enemy with velocity`, velocity);
    } else {
      // Just drop
      this.dropEnemy(hand);
    }
    
    this.grabbedEnemy.grabbedByHand = null;
    this.grabbedEnemy = null;
    this.grabbedEnemyHand = null;
    if (hand === 'left') this.leftHandGrabbed = false;
    if (hand === 'right') this.rightHandGrabbed = false;
  }
  
  dropEnemy(hand) {
    if (this.grabbedEnemy) {
      this.grabbedEnemy.isGrabbed = false;
      this.grabbedEnemy.grabbedByHand = null;
      this.grabbedEnemy = null;
      this.grabbedEnemyHand = null;
    }
    if (hand === 'left') this.leftHandGrabbed = false;
    if (hand === 'right') this.rightHandGrabbed = false;
  }
  
  updateGrabbedEnemyPosition(handPos) {
    if (!this.grabbedEnemy) return;
    
    // Move enemy with hand
    this.grabbedEnemy.position.copy(handPos);
    this.grabbedEnemy.mesh?.position.copy(handPos);
    
    // Update physics body
    if (this.grabbedEnemy.physicsBody) {
      this.grabbedEnemy.physicsBody.position.copy(handPos);
      this.grabbedEnemy.physicsBody.velocity.set(0, 0, 0);
    }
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
          
          if (this.game.gameEngine) {
            this.game.gameEngine.handleHandSwipe({
              hand: 'left',
              position: handTracker.handWorldPositions.left.clone(),
              velocity: velocity.clone(),
              timestamp: now
            });
          }
          
          this.triggerHapticFeedback('left', 'swipe');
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
          
          if (this.game.gameEngine) {
            this.game.gameEngine.handleHandSwipe({
              hand: 'right',
              position: handTracker.handWorldPositions.right.clone(),
              velocity: velocity.clone(),
              timestamp: now
            });
          }
          
          this.triggerHapticFeedback('right', 'swipe');
        }
      }
    }
  }
  
  processShieldGesture(handTracker) {
    const shieldActive = handTracker.isShieldActive();
    
    if (shieldActive) {
      this.game.castle.activateShield();
      this.inputQualityMetrics.gestureAccuracy = Math.min(1.0, this.inputQualityMetrics.gestureAccuracy + 0.01);
    } else {
      this.game.castle.deactivateShield();
    }
  }
  
  updateGestureState(hand, pinch, pinchStrength, position, velocity) {
    const state = this.gestureState[hand];
    const now = Date.now();
    
    // Detect gesture transitions
    if (pinch && state.type === 'none') {
      state.type = 'pinch';
      state.startTime = now;
      state.startPos.copy(position);
      state.confidence = pinchStrength;
    } else if (!pinch && state.type === 'pinch') {
      const duration = now - state.startTime;
      const distance = position.distanceTo(state.startPos);
      
      if (duration < 300 && distance < 0.05) {
        // Tap gesture
        state.type = 'tap';
        this.handleTapGesture(hand, position);
      } else if (duration > 500 && distance > 0.1) {
        // Drag gesture completed
        state.type = 'drag';
      }
      
      state.type = 'none';
      state.confidence = 0;
    } else if (state.type === 'pinch') {
      state.confidence = Math.max(state.confidence, pinchStrength);
    }
  }
  
  handleTapGesture(hand, position) {
    // Tap on empty space - could be used for casting spells, etc.
    console.log(`[InputManager] ${hand} hand tap at`, position);
    
    // Check if tapping on UI element
    const ndc = new THREE.Vector3(
      (position.x / window.innerWidth) * 2 - 1,
      -(position.y / window.innerHeight) * 2 + 1,
      0.5
    );
    // Could raycast to UI here
  }
  
  bufferHandPosition(hand, position) {
    const buffer = this.inputBuffer.handPositions[hand];
    buffer.push(position.clone());
    if (buffer.length > this.inputBuffer.maxBufferSize) {
      buffer.shift();
    }
  }
  
  bufferPinchStrength(hand, strength) {
    const buffer = this.inputBuffer.pinchStrengthHistory[hand];
    buffer.push(strength);
    if (buffer.length > this.inputBuffer.maxBufferSize) {
      buffer.shift();
    }
  }
  
  getSmoothedPosition(hand) {
    const buffer = this.inputBuffer.handPositions[hand];
    if (buffer.length === 0) return new THREE.Vector3();
    
    const result = new THREE.Vector3();
    for (const pos of buffer) {
      result.add(pos);
    }
    result.divideScalar(buffer.length);
    return result;
  }
  
  getSmoothedPinchStrength(hand) {
    const buffer = this.inputBuffer.pinchStrengthHistory[hand];
    if (buffer.length === 0) return 0;
    
    let sum = 0;
    for (const val of buffer) {
      sum += val;
    }
    return sum / buffer.length;
  }
  
  triggerHapticFeedback(hand, type) {
    // Trigger haptic feedback on supported devices
    if (navigator.xr && this.game.xrSession) {
      const inputSource = this.game.xrSession.inputSources.find(
        s => s.handedness === hand && s.gamepad?.hapticActuators?.length > 0
      );
      if (inputSource) {
        const actuator = inputSource.gamepad.hapticActuators[0];
        const intensity = type === 'grab' ? 0.5 : type === 'throw' ? 0.8 : 0.3;
        const duration = type === 'grab' ? 50 : type === 'throw' ? 100 : 30;
        actuator.pulse(intensity, duration).catch(() => {});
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
    
    // Number keys for debug
    if (this.keys.has('Digit1')) {
      this.keys.delete('Digit1');
      this.game.castle.activateShield();
      setTimeout(() => this.game.castle.deactivateShield(), 3000);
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
  
  async performQualityCheck() {
    // Check hand tracking confidence
    const handTracker = this.game.handTracker;
    if (handTracker) {
      let totalConfidence = 0;
      let handCount = 0;
      
      if (handTracker.leftHand) {
        totalConfidence += handTracker.getPinchStrength('left') || 0;
        handCount++;
      }
      if (handTracker.rightHand) {
        totalConfidence += handTracker.getPinchStrength('right') || 0;
        handCount++;
      }
      
      this.inputQualityMetrics.handTrackingConfidence = handCount > 0 
        ? totalConfidence / handCount 
        : 0;
    }
    
    // Adjust processing based on quality
    if (this.inputQualityMetrics.handTrackingConfidence < 0.3) {
      console.warn('[InputManager] Low hand tracking confidence:', this.inputQualityMetrics.handTrackingConfidence);
      // Could trigger re-calibration or fallback to mouse input
    }
    
    // Report metrics
    if (this.game.uiManager && this.inputQualityMetrics.frameDrops > 10) {
      this.game.uiManager.showToast(`Input lag detected: ${this.inputQualityMetrics.frameDrops} frame drops`, 'warning');
      this.inputQualityMetrics.frameDrops = 0;
    }
  }
  
  async checkAutoRecovery() {
    if (this.trackingLostTime > this.trackingLostThreshold) {
      if (this.recoveryAttempts < this.maxRecoveryAttempts) {
        this.recoveryAttempts++;
        console.log(`[InputManager] Attempting auto-recovery (${this.recoveryAttempts}/${this.maxRecoveryAttempts})`);
        
        // Try to reinitialize hand tracker
        if (this.game.handTracker) {
          try {
            await this.game.handTracker.stopTracking();
            await this.game.handTracker.startTracking(this.game.arManager.getVideoElement());
            console.log('[InputManager] Hand tracker restarted successfully');
            this.trackingLostTime = 0;
            this.recoveryAttempts = 0;
          } catch (error) {
            console.error('[InputManager] Auto-recovery failed:', error);
          }
        }
      } else {
        console.error('[InputManager] Max recovery attempts reached. Falling back to mouse/keyboard input.');
        this.enableFallbackInput();
      }
    }
  }
  
  enableFallbackInput() {
    // Enable mouse/keyboard as primary input
    this.game.uiManager?.showToast('Hand tracking lost. Using mouse/keyboard controls.', 'warning', 5000);
    this.fallbackMode = true;
  }
  
  async triggerAutoRecovery() {
    // Schedule recovery task
    this.taskQueue.addTask('auto-recovery', { urgent: true });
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
  
  getInputQualityMetrics() {
    return { ...this.inputQualityMetrics };
  }
  
  getGestureState(hand) {
    return { ...this.gestureState[hand] };
  }
  
  isFallbackMode() {
    return this.fallbackMode === true;
  }
  
  // Serialization for persistence
  serialize() {
    return {
      keys: Array.from(this.keys),
      mouse: { ...this.mouse },
      leftHandGrabbed: this.leftHandGrabbed,
      rightHandGrabbed: this.rightHandGrabbed,
      throwCooldown: this.throwCooldown,
      swipeCooldown: this.swipeCooldown,
      inputQualityMetrics: { ...this.inputQualityMetrics },
      fallbackMode: this.fallbackMode
    };
  }
  
  deserialize(data) {
    if (data.keys) this.keys = new Set(data.keys);
    if (data.mouse) this.mouse = { ...this.mouse, ...data.mouse };
    this.leftHandGrabbed = data.leftHandGrabbed || false;
    this.rightHandGrabbed = data.rightHandGrabbed || false;
    this.throwCooldown = data.throwCooldown || 250;
    this.swipeCooldown = data.swipeCooldown || 400;
    if (data.inputQualityMetrics) this.inputQualityMetrics = { ...this.inputQualityMetrics, ...data.inputQualityMetrics };
    this.fallbackMode = data.fallbackMode || false;
  }
  
  cleanup() {
    // Remove all event listeners
    for (const [name, listener] of this.eventListeners) {
      if (name === 'canvas-click' && listener.element) {
        listener.element.removeEventListener('click', listener.handler);
      } else if (typeof listener === 'function') {
        window.removeEventListener(name, listener);
      }
    }
    this.eventListeners.clear();
    
    // Clear input state
    this.keys.clear();
    this.touches = [];
    
    // Cleanup task queue
    this.taskQueue.cleanup();
    
    // Reset hand state
    this.leftHandGrabbed = false;
    this.rightHandGrabbed = false;
    this.grabbedEnemy = null;
    this.grabbedEnemyHand = null;
    this.isDragging = false;
    
    console.log('[InputManager] Cleaned up');
  }
}