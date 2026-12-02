import { KaleMuhafiziAR } from '../main.js';
import * as THREE from 'three';

export class AssetLoader {
  constructor() {
    this.textures = new Map();
    this.models = new Map();
    this.audio = new Map();
    this.loadingPromises = [];
    this.loadedCount = 0;
    this.totalCount = 0;
    this.onProgress = null;
  }

  async init() {
    // Initialize loaders
    this.textureLoader = new THREE.TextureLoader();
    this.gltfLoader = null; // Would use GLTFLoader in production
    this.audioLoader = new THREE.AudioLoader();
    
    // Load essential assets
    await this.loadEssentialAssets();
  }

  async loadEssentialAssets() {
    const assets = [
      // Textures
      { type: 'texture', key: 'table_wood', url: 'textures/table_wood.jpg' },
      { type: 'texture', key: 'stone_wall', url: 'textures/stone_wall.jpg' },
      { type: 'texture', key: 'enemy_skin', url: 'textures/enemy_skin.jpg' },
      { type: 'texture', key: 'ground', url: 'textures/ground.jpg' },
      { type: 'texture', key: 'particle', url: 'textures/particle.png' },
      
      // Environment maps
      { type: 'texture', key: 'env_map', url: 'textures/env.hdr', isHDR: true }
    ];

    this.totalCount = assets.length;
    this.loadedCount = 0;

    // Create procedural textures as fallback
    this.createProceduralTextures();

    // In production, would load actual assets
    // For now, mark all as loaded
    this.loadedCount = this.totalCount;
    
    if (this.onProgress) {
      this.onProgress(1.0);
    }
  }

  createProceduralTextures() {
    // Table wood texture
    this.textures.set('table_wood', this.createWoodTexture());
    
    // Stone wall texture
    this.textures.set('stone_wall', this.createStoneTexture());
    
    // Enemy skin texture
    this.textures.set('enemy_skin', this.createEnemyTexture());
    
    // Ground texture
    this.textures.set('ground', this.createGroundTexture());
    
    // Particle texture
    this.textures.set('particle', this.createParticleTexture());
    
    // Environment map (simple gradient)
    this.textures.set('env_map', this.createEnvMap());
  }

  createWoodTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    
    // Base wood color
    const baseColor = '#8b7355';
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, 512, 512);
    
    // Wood grain lines
    ctx.strokeStyle = '#6b5b45';
    ctx.lineWidth = 1;
    
    for (let i = 0; i < 50; i++) {
      const y = Math.random() * 512;
      const variance = (Math.random() - 0.5) * 20;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x < 512; x += 10) {
        ctx.lineTo(x, y + Math.sin(x * 0.05) * variance);
      }
      ctx.stroke();
    }
    
    // Knots
    for (let i = 0; i < 5; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const radius = 10 + Math.random() * 20;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, '#5a4a35');
      gradient.addColorStop(1, '#6b5b45');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 4);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createStoneTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    
    // Base stone color
    ctx.fillStyle = '#7a6a50';
    ctx.fillRect(0, 0, 512, 512);
    
    // Stone noise
    for (let i = 0; i < 5000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const brightness = 0.8 + Math.random() * 0.4;
      ctx.fillStyle = `rgba(255,255,255,${0.05 * brightness})`;
      ctx.fillRect(x, y, 2, 2);
    }
    
    // Cracks
    ctx.strokeStyle = '#4a4a30';
    ctx.lineWidth = 1;
    for (let i = 0; i < 20; i++) {
      ctx.beginPath();
      ctx.moveTo(Math.random() * 512, Math.random() * 512);
      for (let j = 0; j < 10; j++) {
        ctx.lineTo(
          Math.min(512, Math.max(0, ctx.lineTo ? ctx.lineTo.x + (Math.random() - 0.5) * 30 : Math.random() * 512)),
          Math.min(512, Math.max(0, ctx.lineTo ? ctx.lineTo.y + (Math.random() - 0.5) * 30 : Math.random() * 512))
        );
      }
      ctx.stroke();
    }
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 2);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createEnemyTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    
    // Reddish enemy skin
    const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, '#cc4444');
    gradient.addColorStop(0.5, '#aa3333');
    gradient.addColorStop(1, '#882222');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    
    // Scales pattern
    ctx.fillStyle = '#992222';
    for (let y = 0; y < 256; y += 16) {
      for (let x = 0; x < 256; x += 16) {
        const offset = (y / 16) % 2 === 0 ? 0 : 8;
        ctx.beginPath();
        ctx.arc(x + offset, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createGroundTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    
    // Dark ground
    ctx.fillStyle = '#1a1a2e';
    ctx.fillRect(0, 0, 512, 512);
    
    // Subtle pattern
    ctx.fillStyle = '#2a2a3e';
    for (let i = 0; i < 1000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const size = 1 + Math.random() * 3;
      ctx.fillRect(x, y, size, size);
    }
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(10, 10);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createParticleTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    
    // Soft circle for particles
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createEnvMap() {
    // Simple gradient environment map
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    
    // Sky gradient
    const skyGradient = ctx.createLinearGradient(0, 0, 0, 64);
    skyGradient.addColorStop(0, '#0a0a12');
    skyGradient.addColorStop(0.5, '#1a1a2e');
    skyGradient.addColorStop(1, '#2a2a4e');
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, 256, 64);
    
    // Ground
    const groundGradient = ctx.createLinearGradient(0, 64, 0, 128);
    groundGradient.addColorStop(0, '#1a1a2e');
    groundGradient.addColorStop(1, '#0a0a12');
    ctx.fillStyle = groundGradient;
    ctx.fillRect(0, 64, 256, 64);
    
    // Sun
    ctx.fillStyle = '#ffffee';
    ctx.beginPath();
    ctx.arc(200, 30, 20, 0, Math.PI * 2);
    ctx.fill();
    
    const texture = new THREE.DataTexture(
      new Uint8Array(canvas.width * canvas.height * 4),
      canvas.width,
      canvas.height,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
      THREE.UVMapping,
      THREE.ClampToEdgeWrapping,
      THREE.ClampToEdgeWrapping,
      THREE.LinearFilter,
      THREE.LinearFilter,
      THREE.SRGBColorSpace
    );
    
    // Copy canvas data to texture
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    texture.image.data = imageData.data;
    texture.needsUpdate = true;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    
    return texture;
  }

  // Public loading methods
  async loadTexture(key, url) {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (texture) => {
          texture.colorSpace = THREE.SRGBColorSpace;
          this.textures.set(key, texture);
          this.onAssetLoaded();
          resolve(texture);
        },
        undefined,
        (error) => {
          this.onAssetLoaded();
          reject(error);
        }
      );
    });
  }

  async loadModel(key, url) {
    // Would use GLTFLoader in production
    return null;
  }

  async loadAudio(key, url) {
    return new Promise((resolve, reject) => {
      this.audioLoader.load(
        url,
        (buffer) => {
          this.audio.set(key, buffer);
          this.onAssetLoaded();
          resolve(buffer);
        },
        undefined,
        (error) => {
          this.onAssetLoaded();
          reject(error);
        }
      );
    });
  }

  onAssetLoaded() {
    this.loadedCount++;
    if (this.onProgress && this.totalCount > 0) {
      this.onProgress(this.loadedCount / this.totalCount);
    }
  }

  setProgressCallback(callback) {
    this.onProgress = callback;
  }

  getTexture(key) {
    return this.textures.get(key);
  }

  getModel(key) {
    return this.models.get(key);
  }

  getAudio(key) {
    return this.audio.get(key);
  }

  // Create materials using loaded textures
  createTableMaterial() {
    return new THREE.MeshStandardMaterial({
      map: this.getTexture('table_wood'),
      roughness: 0.8,
      metalness: 0.1
    });
  }

  createStoneMaterial() {
    return new THREE.MeshStandardMaterial({
      map: this.getTexture('stone_wall'),
      roughness: 0.9,
      metalness: 0.05
    });
  }

  createEnemyMaterial() {
    return new THREE.MeshStandardMaterial({
      map: this.getTexture('enemy_skin'),
      roughness: 0.7,
      metalness: 0.2
    });
  }

  createGroundMaterial() {
    return new THREE.MeshStandardMaterial({
      map: this.getTexture('ground'),
      roughness: 0.9,
      metalness: 0.0
    });
  }

  createParticleMaterial(color = 0xffffff) {
    return new THREE.SpriteMaterial({
      map: this.getTexture('particle'),
      color: color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
  }

  cleanup() {
    this.textures.forEach(texture => texture.dispose());
    this.textures.clear();
    this.models.clear();
    this.audio.clear();
  }
}