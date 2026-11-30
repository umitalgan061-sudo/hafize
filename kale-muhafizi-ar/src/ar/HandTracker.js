import { Hands } from '@mediapipe/hands';
import { Camera } from '@mediapipe/camera_utils';
import * as THREE from 'three';

export class HandTracker {
  constructor(game) {
    this.game = game;
    this.hands = null;
    this.camera = null;
    this.isInitialized = false;
    this.isTracking = false;
    
    // Hand data
    this.handsData = [];
    this.leftHand = null;
    this.rightHand = null;
    
    // Gesture recognition
    this.gestures = {
      pinch: { left: false, right: false, leftStrength: 0, rightStrength: 0 },
      fist: { left: false, right: false },
      point: { left: false, right: false },
      openPalm: { left: false, right: false },
      shield: false
    };
    
    // 3D hand positions in world space
    this.handWorldPositions = {
      left: new THREE.Vector3(),
      right: new THREE.Vector3()
    };
    
    // Hand keypoints in world space
    this.handKeypoints = {
      left: [],
      right: []
    };
    
    // Smoothing
    this.smoothingFactor = 0.3;
    this.prevPositions = {
      left: new THREE.Vector3(),
      right: new THREE.Vector3()
    };
    
    // Camera calibration
    this.cameraIntrinsics = null;
    this.cameraExtrinsics = null;
  }
  
  async init() {
    // Initialize MediaPipe Hands
    this.hands = new Hands({
      locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
      }
    });
    
    this.hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.7
    });
    
    this.hands.onResults((results) => this.onHandResults(results));
    
    this.isInitialized = true;
  }
  
  async startTracking(videoElement) {
    if (this.camera) return;
    
    // Get camera intrinsics from ARManager
    if (this.game.arManager) {
      this.cameraIntrinsics = this.game.arManager.getCameraIntrinsics() || { width: 640, height: 480, fx: 500, fy: 500, cx: 320, cy: 240 };
    }
    
    this.camera = new Camera(videoElement, {
      onFrame: async () => {
        await this.hands.send({ image: videoElement });
      },
      width: 640,
      height: 480
    });
    
    await this.camera.start();
    this.isTracking = true;
  }
  
  stopTracking() {
    if (this.camera) {
      this.camera.stop();
      this.camera = null;
      this.isTracking = false;
    }
  }
  
  onHandResults(results) {
    this.handsData = results.multiHandLandmarks || [];
    this.handedness = results.multiHandedness || [];
    
    // Reset hand data
    this.leftHand = null;
    this.rightHand = null;
    
    // Process each detected hand
    for (let i = 0; i < this.handsData.length; i++) {
      const landmarks = this.handsData[i];
      const handedness = this.handedness[i];
      
      if (!landmarks || landmarks.length !== 21) continue;
      
      const isLeft = handedness.label === 'Left';
      const handData = {
        landmarks: landmarks,
        handedness: handedness.label,
        confidence: handedness.score,
        keypoints3D: this.convertTo3D(landmarks)
      };
      
      if (isLeft) {
        this.leftHand = handData;
      } else {
        this.rightHand = handData;
      }
    }
    
    // Recognize gestures
    this.recognizeGestures();
    
    // Update world positions
    this.updateWorldPositions();
  }
  
  convertTo3D(landmarks) {
    // Convert normalized 2D landmarks to 3D camera-space coordinates
    // Using camera intrinsics for proper projection
    const keypoints3D = [];
    const intrinsics = this.cameraIntrinsics || { fx: 500, fy: 500, cx: 320, cy: 240 };
    
    for (const lm of landmarks) {
      // Convert from normalized [0,1] to pixel coordinates
      const px = lm.x * intrinsics.width;
      const py = lm.y * intrinsics.height;
      
      // Convert to camera space (z is relative depth from MediaPipe)
      // MediaPipe z is in meters relative to wrist
      const x = (px - intrinsics.cx) / intrinsics.fx;
      const y = -(py - intrinsics.cy) / intrinsics.fy; // Flip Y
      const z = lm.z; // Relative depth
      
      keypoints3D.push({
        x: x,
        y: y,
        z: z,
        visibility: lm.visibility || 1
      });
    }
    return keypoints3D;
  }
  
  recognizeGestures() {
    // Left hand gestures
    if (this.leftHand) {
      this.gestures.pinch.left = this.detectPinch(this.leftHand.landmarks);
      this.gestures.pinch.leftStrength = this.calculatePinchStrength(this.leftHand.landmarks);
      this.gestures.fist.left = this.detectFist(this.leftHand.landmarks);
      this.gestures.point.left = this.detectPoint(this.leftHand.landmarks);
      this.gestures.openPalm.left = this.detectOpenPalm(this.leftHand.landmarks);
    } else {
      this.gestures.pinch.left = false;
      this.gestures.pinch.leftStrength = 0;
      this.gestures.fist.left = false;
      this.gestures.point.left = false;
      this.gestures.openPalm.left = false;
    }
    
    // Right hand gestures
    if (this.rightHand) {
      this.gestures.pinch.right = this.detectPinch(this.rightHand.landmarks);
      this.gestures.pinch.rightStrength = this.calculatePinchStrength(this.rightHand.landmarks);
      this.gestures.fist.right = this.detectFist(this.rightHand.landmarks);
      this.gestures.point.right = this.detectPoint(this.rightHand.landmarks);
      this.gestures.openPalm.right = this.detectOpenPalm(this.rightHand.landmarks);
    } else {
      this.gestures.pinch.right = false;
      this.gestures.pinch.rightStrength = 0;
      this.gestures.fist.right = false;
      this.gestures.point.right = false;
      this.gestures.openPalm.right = false;
    }
    
    // Shield gesture (both hands open, close together)
    this.gestures.shield = this.detectShield();
  }
  
  detectPinch(landmarks) {
    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];
    const dist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
    return dist < 0.05;
  }
  
  calculatePinchStrength(landmarks) {
    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];
    const dist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
    return Math.max(0, 1 - dist / 0.08);
  }
  
  detectFist(landmarks) {
    const fingertips = [8, 12, 16, 20];
    const palmCenter = landmarks[9];
    
    let closedCount = 0;
    for (const tipIdx of fingertips) {
      const tip = landmarks[tipIdx];
      const dist = Math.hypot(tip.x - palmCenter.x, tip.y - palmCenter.y);
      if (dist < 0.15) closedCount++;
    }
    return closedCount >= 3;
  }
  
  detectPoint(landmarks) {
    const indexTip = landmarks[8];
    const indexMCP = landmarks[5];
    const middleTip = landmarks[12];
    const ringTip = landmarks[16];
    const pinkyTip = landmarks[20];
    
    const indexExtended = indexTip.y < indexMCP.y - 0.05;
    const othersCurled = (
      middleTip.y > landmarks[9].y &&
      ringTip.y > landmarks[13].y &&
      pinkyTip.y > landmarks[17].y
    );
    
    return indexExtended && othersCurled;
  }
  
  detectOpenPalm(landmarks) {
    const fingertips = [8, 12, 16, 20];
    const mcps = [5, 9, 13, 17];
    
    let extendedCount = 0;
    for (let i = 0; i < fingertips.length; i++) {
      if (landmarks[fingertips[i]].y < landmarks[mcps[i]].y - 0.02) {
        extendedCount++;
      }
    }
    return extendedCount >= 3;
  }
  
  detectShield() {
    if (!this.leftHand || !this.rightHand) return false;
    
    if (!this.gestures.openPalm.left || !this.gestures.openPalm.right) return false;
    
    const leftWrist = this.leftHand.landmarks[0];
    const rightWrist = this.rightHand.landmarks[0];
    const dist = Math.hypot(leftWrist.x - rightWrist.x, leftWrist.y - rightWrist.y);
    
    return dist < 0.15;
  }
  
  updateWorldPositions() {
    // Convert hand positions from camera space to world space using SurfaceTracker
    if (this.leftHand) {
      const wrist = this.leftHand.keypoints3D[0];
      const cameraSpacePos = new THREE.Vector3(wrist.x, wrist.y, wrist.z);
      
      // Use SurfaceTracker to convert to world space
      let worldPos;
      if (this.game.surfaceTracker && this.game.surfaceTracker.isCalibrated) {
        worldPos = this.game.surfaceTracker.cameraToWorld(cameraSpacePos);
      } else {
        // Fallback: use camera-relative position
        worldPos = cameraSpacePos.clone().applyQuaternion(this.game.camera.quaternion).add(this.game.camera.position);
      }
      
      // Apply smoothing
      this.prevPositions.left.lerp(worldPos, this.smoothingFactor);
      this.handWorldPositions.left.copy(this.prevPositions.left);
      
      // Store keypoints in world space
      this.handKeypoints.left = this.leftHand.keypoints3D.map(kp => {
        const camPos = new THREE.Vector3(kp.x, kp.y, kp.z);
        if (this.game.surfaceTracker && this.game.surfaceTracker.isCalibrated) {
          return this.game.surfaceTracker.cameraToWorld(camPos);
        }
        return camPos.clone().applyQuaternion(this.game.camera.quaternion).add(this.game.camera.position);
      });
    }
    
    if (this.rightHand) {
      const wrist = this.rightHand.keypoints3D[0];
      const cameraSpacePos = new THREE.Vector3(wrist.x, wrist.y, wrist.z);
      
      let worldPos;
      if (this.game.surfaceTracker && this.game.surfaceTracker.isCalibrated) {
        worldPos = this.game.surfaceTracker.cameraToWorld(cameraSpacePos);
      } else {
        worldPos = cameraSpacePos.clone().applyQuaternion(this.game.camera.quaternion).add(this.game.camera.position);
      }
      
      this.prevPositions.right.lerp(worldPos, this.smoothingFactor);
      this.handWorldPositions.right.copy(this.prevPositions.right);
      
      this.handKeypoints.right = this.rightHand.keypoints3D.map(kp => {
        const camPos = new THREE.Vector3(kp.x, kp.y, kp.z);
        if (this.game.surfaceTracker && this.game.surfaceTracker.isCalibrated) {
          return this.game.surfaceTracker.cameraToWorld(camPos);
        }
        return camPos.clone().applyQuaternion(this.game.camera.quaternion).add(this.game.camera.position);
      });
    }
  }
  
  getHandWorldPosition(handedness) {
    return this.handWorldPositions[handedness]?.clone() || new THREE.Vector3();
  }
  
  getFingerTipPosition(handedness, fingerIndex) {
    const tipIndices = [4, 8, 12, 16, 20];
    const idx = tipIndices[fingerIndex];
    
    if (handedness === 'left' && this.leftHand) {
      return this.handKeypoints.left[idx]?.clone() || null;
    }
    if (handedness === 'right' && this.rightHand) {
      return this.handKeypoints.right[idx]?.clone() || null;
    }
    return null;
  }
  
  isPinching(handedness) {
    return this.gestures.pinch[handedness];
  }
  
  getPinchStrength(handedness) {
    return this.gestures.pinch[handedness + 'Strength'] || 0;
  }
  
  isFist(handedness) {
    return this.gestures.fist[handedness];
  }
  
  isPointing(handedness) {
    return this.gestures.point[handedness];
  }
  
  isOpenPalm(handedness) {
    return this.gestures.openPalm[handedness];
  }
  
  isShieldActive() {
    return this.gestures.shield;
  }
  
  update(deltaTime) {
    // Update gesture cooldowns, etc.
  }
  
  cleanup() {
    this.stopTracking();
    if (this.hands) {
      this.hands.close();
      this.hands = null;
    }
    this.isInitialized = false;
  }
}