import { KaleMuhafiziAR } from '../main.js';

export class AudioManager {
  constructor(gameInstance) {
    this.game = gameInstance;
    this.audioContext = null;
    this.sounds = new Map();
    this.music = null;
    this.masterVolume = 1.0;
    this.sfxVolume = 0.8;
    this.musicVolume = 0.5;
    this.muted = false;
    this.enabled = true;
  }

  async init() {
    try {
      this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      
      // Create master gain nodes
      this.masterGain = this.audioContext.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.audioContext.destination);

      this.sfxGain = this.audioContext.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.audioContext.createGain();
      this.musicGain.gain.value = this.musicVolume;
      this.musicGain.connect(this.masterGain);

      // Load all sound effects
      await this.loadSounds();
      
      console.log('AudioManager initialized');
    } catch (error) {
      console.warn('Audio initialization failed:', error);
      this.enabled = false;
    }
  }

  async loadSounds() {
    const soundList = [
      // UI sounds
      { name: 'button_click', url: 'sounds/ui/button_click.mp3' },
      { name: 'toast_pop', url: 'sounds/ui/toast_pop.mp3' },
      { name: 'wave_start', url: 'sounds/ui/wave_start.mp3' },
      { name: 'wave_complete', url: 'sounds/ui/wave_complete.mp3' },
      { name: 'game_over', url: 'sounds/ui/game_over.mp3' },
      
      // Combat sounds
      { name: 'punch_hit', url: 'sounds/combat/punch_hit.mp3' },
      { name: 'enemy_hit', url: 'sounds/combat/enemy_hit.mp3' },
      { name: 'enemy_death', url: 'sounds/combat/enemy_death.mp3' },
      { name: 'castle_hit', url: 'sounds/combat/castle_hit.mp3' },
      { name: 'grab_enemy', url: 'sounds/combat/grab_enemy.mp3' },
      { name: 'throw_enemy', url: 'sounds/combat/throw_enemy.mp3' },
      { name: 'enemy_collision', url: 'sounds/combat/enemy_collision.mp3' },
      
      // Magic/ability sounds
      { name: 'shield_activate', url: 'sounds/magic/shield_activate.mp3' },
      { name: 'spell_cast', url: 'sounds/magic/spell_cast.mp3' },
      { name: 'power_recharge', url: 'sounds/magic/power_recharge.mp3' },
      
      // Ambience
      { name: 'ambience_table', url: 'sounds/ambience/table_ambience.mp3' }
    ];

    // Generate procedural sounds as fallback
    this.generateProceduralSounds();

    // In production, would load actual audio files
    // For now, procedural sounds are used
  }

  generateProceduralSounds() {
    // Generate simple procedural sounds using Web Audio API
    this.sounds.set('button_click', () => this.playTone(800, 0.1, 'square', 0.3));
    this.sounds.set('toast_pop', () => this.playTone(600, 0.15, 'sine', 0.2));
    this.sounds.set('wave_start', () => this.playSequence([440, 554, 659], 0.15));
    this.sounds.set('wave_complete', () => this.playSequence([659, 554, 440], 0.2));
    this.sounds.set('game_over', () => this.playSequence([330, 294, 262], 0.3));
    
    this.sounds.set('punch_hit', () => this.playNoise(0.1, 200, 0.4));
    this.sounds.set('enemy_hit', () => this.playTone(200, 0.1, 'sawtooth', 0.3));
    this.sounds.set('enemy_death', () => this.playSequence([300, 200, 150], 0.1, 'sawtooth'));
    this.sounds.set('castle_hit', () => this.playTone(150, 0.3, 'sine', 0.5));
    this.sounds.set('grab_enemy', () => this.playTone(500, 0.05, 'square', 0.2));
    this.sounds.set('throw_enemy', () => this.playTone(400, 0.1, 'triangle', 0.3));
    this.sounds.set('enemy_collision', () => this.playNoise(0.05, 300, 0.3));
    
    this.sounds.set('shield_activate', () => this.playSequence([523, 659, 784], 0.1, 'sine'));
    this.sounds.set('spell_cast', () => this.playTone(800, 0.2, 'sine', 0.25));
    this.sounds.set('power_recharge', () => this.playTone(1000, 0.3, 'sine', 0.15));
  }

  playTone(frequency, duration, type = 'sine', volume = 1.0) {
    if (!this.enabled || !this.audioContext) return;
    
    const oscillator = this.audioContext.createOscillator();
    const gainNode = this.audioContext.createGain();
    
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    
    gainNode.gain.value = volume * this.sfxGain.gain.value;
    gainNode.gain.setValueAtTime(volume * this.sfxGain.gain.value, this.audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, this.audioContext.currentTime + duration);
    
    oscillator.connect(gainNode);
    gainNode.connect(this.sfxGain);
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + duration);
  }

  playSequence(frequencies, noteDuration, type = 'sine', volume = 1.0) {
    frequencies.forEach((freq, i) => {
      setTimeout(() => this.playTone(freq, noteDuration, type, volume), i * noteDuration * 1000);
    });
  }

  playNoise(duration, frequency = 1000, volume = 1.0) {
    if (!this.enabled || !this.audioContext) return;
    
    const bufferSize = this.audioContext.sampleRate * duration;
    const buffer = this.audioContext.createBuffer(1, bufferSize, this.audioContext.sampleRate);
    const data = buffer.getChannelData(0);
    
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.1));
    }
    
    const source = this.audioContext.createBufferSource();
    const gainNode = this.audioContext.createGain();
    const filter = this.audioContext.createBiquadFilter();
    
    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = frequency;
    
    gainNode.gain.value = volume * this.sfxGain.gain.value;
    gainNode.gain.setValueAtTime(volume * this.sfxGain.gain.value, this.audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.001, this.audioContext.currentTime + duration);
    
    source.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.sfxGain);
    
    source.start();
  }

  // Public sound effect methods
  playSFX(name) {
    const sound = this.sounds.get(name);
    if (sound) {
      sound();
    }
  }

  playButtonClick() { this.playSFX('button_click'); }
  playToastPop() { this.playSFX('toast_pop'); }
  playWaveStart() { this.playSFX('wave_start'); }
  playWaveComplete() { this.playSFX('wave_complete'); }
  playGameOver() { this.playSFX('game_over'); }
  
  playPunchHit() { this.playSFX('punch_hit'); }
  playEnemyHit() { this.playSFX('enemy_hit'); }
  playEnemyDeath() { this.playSFX('enemy_death'); }
  playCastleHit() { this.playSFX('castle_hit'); }
  playGrabEnemy() { this.playSFX('grab_enemy'); }
  playThrowEnemy() { this.playSFX('throw_enemy'); }
  playEnemyCollision() { this.playSFX('enemy_collision'); }
  
  playShieldActivate() { this.playSFX('shield_activate'); }
  playSpellCast() { this.playSFX('spell_cast'); }
  playPowerRecharge() { this.playSFX('power_recharge'); }

  // Music control
  playMusic(name, loop = true) {
    if (!this.enabled || !this.audioContext) return;
    
    // Stop current music
    this.stopMusic();
    
    // For procedural music, create a simple loop
    if (name === 'ambience') {
      this.startAmbienceLoop();
    }
  }

  startAmbienceLoop() {
    // Simple ambient hum
    const playAmbience = () => {
      if (!this.enabled || this.muted) return;
      
      this.playTone(110, 2, 'sine', 0.05);
      this.playTone(165, 2, 'sine', 0.03);
      this.playTone(220, 2, 'sine', 0.02);
      
      // Schedule next
      setTimeout(playAmbience, 2000);
    };
    
    playAmbience();
  }

  stopMusic() {
    // Would stop actual music source
  }

  pauseAll() {
    if (this.audioContext) {
      this.audioContext.suspend();
    }
  }

  resumeAll() {
    if (this.audioContext) {
      this.audioContext.resume();
    }
  }

  stopAll() {
    if (this.audioContext) {
      // Stop all oscillators/sources
      this.stopMusic();
    }
  }

  setMasterVolume(volume) {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain) {
      this.masterGain.gain.value = this.masterVolume;
    }
  }

  setSFXVolume(volume) {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
    if (this.sfxGain) {
      this.sfxGain.gain.value = this.sfxVolume;
    }
  }

  setMusicVolume(volume) {
    this.musicVolume = Math.max(0, Math.min(1, volume));
    if (this.musicGain) {
      this.musicGain.gain.value = this.musicVolume;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
    }
  }

  cleanup() {
    this.stopAll();
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
    this.sounds.clear();
    this.enabled = false;
  }
}