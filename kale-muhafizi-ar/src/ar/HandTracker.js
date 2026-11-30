import * as THREE from 'three';
import { Hands } from '@mediapipe/hands';
import { Camera } from '@mediapipe/camera_utils';

export class HandTracker {
  constructor(game) {
    this.game = game;
    this.hands = null;
    this.camera = null;
    this.isInitialized = false;
    this.isTracking = false;
    this.videoElement = null;
    
    // Hand landmarks (21 per hand)
    this.handKeypoints = {
      left: null,
      right: null
    };
    
    // World-space hand positions
    this.handWorldPositions = {
      left: new THREE.Vector3(),
      right: new THREE.Vector3()
    };
    
    // Previous positions for velocity calculation
    this.prevLeftWrist = new THREE.Vector3();
    this.prevRightWrist = new THREE.Vector3();
    
    // Handedness
    this.handedness = { left: 'Left', right: 'Right' };
    
    // Pinch detection
    this.pinchThreshold = 0.05; // Distance threshold for pinch
    this.isPinching = { left: false, right: false };
    this.pinchStrength = { left: 0, right: 0 };
    
    // Open palm detection
    this.isOpenPalm = { left: false, right: false };
    
    // Shield gesture
    this.isShieldGesture = false;
    
    // Smoothing
    this.positionSmoothing = 0.3;
    
    // Debug visualization
    this.handMeshes = { left: null, right: null };
    this.debugMode = false;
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
      minTrackingConfidence: 0.7,
      selfieMode: true
    });
    
    this.hands.onResults((results) => this.onHandResults(results));
    
    // Create debug visualization
    this.createDebugVisualization();
    
    this.isInitialized = true;
    console.log('[HandTracker] Initialized with MediaPipe Hands.');
  }
  
  createDebugVisualization() {
    const jointGeometry = new THREE.SphereGeometry(0.015, 8, 8);
    const jointMaterial = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
    const boneMaterial = new THREE.LineBasicMaterial({ color: 0x00ffff });
    
    for (const hand of ['left', 'right']) {
      const group = new THREE.Group();
      
      // Create 21 joint spheres
      for (let i = 0; i < 21; i++) {
        const sphere = new THREE.Mesh(jointGeometry, jointMaterial);
        sphere.userData = { jointIndex: i };
        group.add(sphere);
      }
      
      // Create bones (lines connecting joints)
      const bones = [
        [0, 1, 2, 3, 4], // Thumb
        [0, 5, 6, 7, 8], // Index
        [0, 9, 10, 11, 12], // Middle
        [0, 13, 14, 15, 16], // Ring
        [0, 17, 18, 19, 20] // Pinky
      ];
      
      for (const bone of bones) {
        const points = bone.map(() => new THREE.Vector3(0, 0, 0));
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const line = new THREE.Line(geometry, boneMaterial);
        line.userData = { boneIndices: bone };
        group.add(line);
      }
      
      this.handMeshes[hand] = group;
      this.game.scene.add(group);
    }
  }
  
  async startTracking(videoElement) {
    if (this.camera) return;
    
    this.videoElement = videoElement;
    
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
    // Store previous wrist positions for velocity calculation
    if (this.handKeypoints.left) {
      this.prevLeftWrist.copy(this.handWorldPositions.left);
    }
    if (this.handKeypoints.right) {
      this.prevRightWrist.copy(this.handWorldPositions.right);
    }
    
    // Clear keypoints
    this.handKeypoints.left = null;
    this.handKeypoints.right = null;
    this.isPinching.left = false;
    this.isPinching.right = false;
    this.pinchStrength.left = 0;
    this.pinchStrength.right = 0;
    this.isOpenPalm.left = false;
    this.isOpenPalm.right = false;
    this.isShieldGesture = false;
    
    if (!results.multiHandLandmarks || !results.multiHandedness) {
      this.updateDebugVisualization();
      return;
    }
    
    // Process each detected hand
    for (let i = 0; i < results.multiHandLandmarks.length; i++) {
      const landmarks = results.multiHandLandmarks[i];
      const handedness = results.multiHandedness[i]?.label || 'Right';
      
      // Determine left/right based on handedness
      const handLabel = handedness.toLowerCase() === 'left' ? 'left' : 'right';
      
      // Convert normalized landmarks to world coordinates
      const worldKeypoints = this.normalizedToWorld(landmarks);
      this.handKeypoints[handLabel] = worldKeypoints;
      
      // Calculate pinch (thumb tip to index tip distance)
      const thumbTip = worldKeypoints[4];
      const indexTip = worldKeypoints[8];
      const pinchDistance = thumbTip.distanceTo(indexTip);
      this.pinchStrength[handLabel] = 1 - Math.min(pinchDistance / this.pinchThreshold, 1);
      this.isPinching[handLabel] = pinchDistance < this.pinchThreshold;
      
      // Calculate open palm (all fingers extended)
      this.isOpenPalm[handLabel] = this.detectOpenPalm(worldKeypoints);
      
      // Calculate hand center (wrist)
      const wrist = worldKeypoints[0];
      this.handWorldPositions[handLabel].lerp(wrist, this.positionSmoothing);
    }
    
    // Detect shield gesture (both hands open, palms facing each other)
    this.isShieldGesture = this.isOpenPalm.left && this.isOpenPalm.right &&
      this.handWorldPositions.left.distanceTo(this.handWorldPositions.right) < 0.3;
    
    this.updateDebugVisualization();
  }
  
  normalizedToWorld(landmarks) {
    const worldPoints = [];
    const camera = this.game.camera;
    const surfaceTracker = this.game.surfaceTracker;
    
    if (!camera || !surfaceTracker || !surfaceTracker.isCalibrated) {
      // Fallback: use normalized coordinates
      for (const lm of landmarks) {
        worldPoints.push(new THREE.Vector3(
          (lm.x - 0.5) * 2,
          -(lm.y - 0.5) * 2,
          -lm.z * 2
        ));
      }
      return worldPoints;
    }
    
    // Convert to world space using surface tracker's table plane
    for (const lm of landmarks) {
      // Create ray from camera through landmark
      const ndc = new THREE.Vector3(
        (lm.x - 0.5) * 2,
        -(lm.y - 0.5) * 2,
        0.5
      );
      ndc.unproject(camera);
      const ray = new THREE.Ray(camera.position, ndc.sub(camera.position).normalize());
      
      // Intersect with table plane
      const plane = new THREE.Plane(
        surfaceTracker.tableNormal,
        -surfaceTracker.tableNormal.dot(surfaceTracker.tableCenter)
      );
      
      const intersection = new THREE.Vector3();
      ray.intersectPlane(plane, intersection);
      
      // Adjust Z based on landmark depth
      intersection.z += lm.z * 0.1;
      
      worldPoints.push(intersection);
    }
    
    return worldPoints;
  }
  
  detectOpenPalm(keypoints) {
    if (!keypoints || keypoints.length < 21) return false;
    
    const wrist = keypoints[0];
    const fingertips = [4, 8, 12, 16, 20]; // Thumb, Index, Middle, Ring, Pinky tips
    const pipJoints = [3, 7, 11, 15, 19]; // PIP joints
    
    // Check if all fingertips are further from wrist than PIP joints
    let extendedCount = 0;
    for (let i = 0; i < 5; i++) {
      const tipDist = wrist.distanceTo(keypoints[fingertips[i]]);
      const pipDist = wrist.distanceTo(keypoints[pipJoints[i]]);
      if (tipDist > pipDist * 1.1) extendedCount++;
    }
    
    // Also check thumb orientation (should point sideways)
    const thumbTip = keypoints[4];
    const thumbIP = keypoints[3];
    const thumbMCP = keypoints[2];
    const thumbExtended = wrist.distanceTo(thumbTip) > wrist.distanceTo(thumbMCP) * 1.2;
    
    return extendedCount >= 4 && thumbExtended;
  }
  
  updateDebugVisualization() {
    if (!this.debugMode) {
      this.handMeshes.left.visible = false;
      this.handMeshes.right.visible = false;
      return;
    }
    
    for (const hand of ['left', 'right']) {
      const keypoints = this.handKeypoints[hand];
      const meshGroup = this.handMeshes[hand];
      
      if (!keypoints || !meshGroup) {
        meshGroup.visible = false;
        continue;
      }
      
      meshGroup.visible = true;
      
      // Update joint positions
      for (let i = 0; i < 21; i++) {
        const sphere = meshGroup.children[i];
        if (sphere && sphere.isMesh) {
          sphere.position.copy(keypoints[i]);
        }
      }
      
      // Update bone lines
      const bones = [
        [0, 1, 2, 3, 4],
        [0, 5, 6, 7, 8],
        [0, 9, 10, 11, 12],
        [0, 13, 14, 15, 16],
        [0, 17, 18, 19, 20]
      ];
      
      let lineIndex = 21; // After 21 spheres
      for (const bone of bones) {
        const line = meshGroup.children[lineIndex++];
        if (line && line.isLine) {
          const positions = bone.map(i => keypoints[i]);
          line.geometry.setFromPoints(positions);
          line.geometry.attributes.position.needsUpdate = true;
        }
      }
    }
  }
  
  // Public API
  
  isPinching(hand) {
    return this.isPinching[hand] || false;
  }
  
  getPinchStrength(hand) {
    return this.pinchStrength[hand] || 0;
  }
  
  getHandWorldPosition(hand) {
    return this.handWorldPositions[hand]?.clone() || new THREE.Vector3();
  }
  
  getHandKeypoints(hand) {
    return this.handKeypoints[hand];
  }
  
  isShieldActive() {
    return this.isShieldGesture;
  }
  
  getHandVelocity(hand) {
    if (hand === 'left') {
      return this.prevLeftWrist ? this.handWorldPositions.left.clone().sub(this.prevLeftWrist) : new THREE.Vector3();
    } else {
      return this.prevRightWrist ? this.handWorldPositions.right.clone().sub(this.prevRightWrist) : new THREE.Vector3();
    }
  }
  
  setDebugMode(enabled) {
    this.debugMode = enabled;
    this.handMeshes.left.visible = enabled;
    this.handMeshes.right.visible = enabled;
  }
  
  update(deltaTime) {
    // Main update loop - results come from MediaPipe callback
  }
  
  cleanup() {
    this.stopTracking();
    if (this.hands) {
      this.hands.close();
      this.hands = null;
    }
    if (this.handMeshes.left) {
      this.game.scene.remove(this.handMeshes.left);
      this.handMeshes.left.children.forEach(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
    }
    if (this.handMeshes.right) {
      this.game.scene.remove(this.handMeshes.right);
      this.handMeshes.right.children.forEach(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
    }
    this.isInitialized = false;
  }
}