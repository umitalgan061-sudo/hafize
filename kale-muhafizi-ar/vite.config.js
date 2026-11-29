import { defineConfig } from 'vite'

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          rapier: ['@dimforge/rapier3d-compat'],
          mediapipe: ['@mediapipe/hands', '@mediapipe/camera_utils', '@mediapipe/selfie_segmentation'],
          gsap: ['gsap']
        }
      }
    }
  },
  server: {
    port: 5173,
    host: true,
    https: false
  },
  optimizeDeps: {
    include: ['three', '@dimforge/rapier3d-compat', 'gsap']
  }
})