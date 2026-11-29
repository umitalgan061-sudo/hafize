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
  }
  
  async init() {
    // Create video element for camera feed
    this.videoElement = document.createElement('video');
    this.videoElement.setAttribute('playsinline', '');
    this.videoElement.setAttribute('autoplay', '');
    this.videoElement.setAttribute('muted', '');
    this.videoElement.style.display = 'none';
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
    
    // Add to scene as background (will be positioned in front of camera)
    this.game.scene.add(this.videoMesh);
    
    this.isInitialized = true;
  }
  
  setVideoStream(stream) {
    this.stream = stream;
    this.videoElement.srcObject = stream;
    this.videoElement.play().catch(err => {
      console.warn('Video play failed:', err);
    });
  }
  
  update(deltaTime) {
    if (!this.videoElement || this.videoElement.readyState < 2) return;
    
    this.frameCount++;
    
    // Update video mesh to follow camera
    if (this.videoMesh && this.game.camera) {
      // Position the video quad at the near plane of the camera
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
  
  getVideoElement() {
    return this.videoElement;
  }
  
  getVideoTexture() {
    return this.videoTexture;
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