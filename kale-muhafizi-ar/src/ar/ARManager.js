import * as THREE from 'three';

export class ARManager {
  constructor(game) {
    this.game = game;
    this.videoElement = null;
    this.videoTexture = null;
    this.videoMesh = null;
    this.stream = null;
    this.isInitialized = false;
    this.frameCount = 0;
    this.lastProcessTime = 0;
    
    // Camera calibration data
    this.cameraIntrinsics = null;
    this.cameraExtrinsics = {
      position: new THREE.Vector3(),
      rotation: new THREE.Quaternion()
    };
    
    // Frame data for computer vision
    this.currentFrame = null;
    this.frameWidth = 640;
    this.frameHeight = 480;
  }
  
  async init() {
    // Create video element for camera feed
    this.videoElement = document.createElement('video');
    this.videoElement.setAttribute('playsinline', '');
    this.videoElement.setAttribute('autoplay', '');
    this.videoElement.setAttribute('muted', '');
    this.videoElement.style.display = 'none';
    this.videoElement.width = this.frameWidth;
    this.videoElement.height = this.frameHeight;
    document.body.appendChild(this.videoElement);
    
    // Create video texture for Three.js background
    this.videoTexture = new THREE.VideoTexture(this.videoElement);
    this.videoTexture.colorSpace = THREE.SRGBColorSpace;
    this.videoTexture.minFilter = THREE.LinearFilter;
    this.videoTexture.magFilter = THREE.LinearFilter;
    this.videoTexture.generateMipmaps = false;
    
    // Create fullscreen quad for video background
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.MeshBasicMaterial({
      map: this.videoTexture,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });
    this.videoMesh = new THREE.Mesh(geometry, material);
    this.videoMesh.renderOrder = -1;
    this.videoMesh.frustumCulled = false;
    
    // Add to scene as background
    this.game.scene.add(this.videoMesh);
    
    this.isInitialized = true;
  }
  
  setVideoStream(stream) {
    this.stream = stream;
    this.videoElement.srcObject = stream;
    this.videoElement.play().catch(err => {
      console.warn('Video play failed:', err);
    });
    
    // Wait for video metadata to get actual dimensions
    await new Promise(resolve => {
      this.videoElement.onloadedmetadata = () => {
        this.frameWidth = this.videoElement.videoWidth;
        this.frameHeight = this.videoElement.videoHeight;
        this.estimateCameraIntrinsics();
        resolve();
      };
    });
    
    // Notify HandTracker and SurfaceTracker to start tracking
    if (this.game.handTracker) {
      await this.game.handTracker.startTracking(this.videoElement);
    }
    if (this.game.surfaceTracker) {
      await this.game.surfaceTracker.startTracking(this.videoElement);
    }
  }
  
  estimateCameraIntrinsics() {
    // Estimate camera intrinsics from video dimensions and typical FOV
    // For mobile cameras, typical horizontal FOV is ~60-70 degrees
    const fovDeg = 65; // degrees
    const fovRad = THREE.MathUtils.degToRad(fovDeg);
    const focalLength = (this.frameWidth / 2) / Math.tan(fovRad / 2);
    
    this.cameraIntrinsics = {
      fx: focalLength,
      fy: focalLength,
      cx: this.frameWidth / 2,
      cy: this.frameHeight / 2,
      width: this.frameWidth,
      height: this.frameHeight
    };
    
    console.log('[ARManager] Estimated camera intrinsics:', this.cameraIntrinsics);
  }
  
  getCameraIntrinsics() {
    return this.cameraIntrinsics;
  }
  
  getVideoElement() {
    return this.videoElement;
  }
  
  getVideoTexture() {
    return this.videoTexture;
  }
  
  update(deltaTime) {
    if (!this.videoElement || this.videoElement.readyState < 2) return;
    
    this.frameCount++;
    
    // Update camera extrinsics from Three.js camera
    if (this.game.camera) {
      this.cameraExtrinsics.position.copy(this.game.camera.position);
      this.cameraExtrinsics.rotation.copy(this.game.camera.quaternion);
    }
    
    // Update video mesh to follow camera
    if (this.videoMesh && this.game.camera) {
      const near = this.game.camera.near;
      const fov = THREE.MathUtils.degToRad(this.game.camera.fov);
      const aspect = this.game.camera.aspect;
      const height = 2 * Math.tan(fov / 2) * near;
      const width = height * aspect;
      
      this.videoMesh.scale.set(width, height, 1);
      this.videoMesh.position.set(0, 0, -near);
      this.videoMesh.quaternion.copy(this.game.camera.quaternion);
      this.videoMesh.updateMatrixWorld(true);
    }
  }
  
  // Get current camera pose for computer vision
  getCameraPose() {
    return {
      position: this.cameraExtrinsics.position.clone(),
      rotation: this.cameraExtrinsics.rotation.clone(),
      viewMatrix: new THREE.Matrix4().makeRotationFromQuaternion(this.cameraExtrinsics.rotation).premultiply(
        new THREE.Matrix4().makeTranslation(
          -this.cameraExtrinsics.position.x,
          -this.cameraExtrinsics.position.y,
          -this.cameraExtrinsics.position.z
        )
      ),
      projectionMatrix: this.game.camera.projectionMatrix.clone()
    };
  }
  
  cleanup() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    
    if (this.videoElement) {
      this.videoElement.srcObject = null;
      this.videoElement.remove();
      this.videoElement = null;
    }
    
    if (this.videoMesh) {
      this.game.scene.remove(this.videoMesh);
      this.videoMesh.geometry.dispose();
      this.videoMesh.material.dispose();
      this.videoMesh = null;
    }
    
    if (this.videoTexture) {
      this.videoTexture.dispose();
      this.videoTexture = null;
    }
    
    this.isInitialized = false;
  }
}