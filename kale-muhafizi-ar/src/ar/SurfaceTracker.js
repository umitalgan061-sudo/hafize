import * as THREE from 'three';
import { SelfieSegmentation } from '@mediapipe/selfie_segmentation';
import { Camera } from '@mediapipe/camera_utils';

export class SurfaceTracker {
  constructor(game) {
    this.game = game;
    this.segmentation = null;
    this.camera = null;
    this.isInitialized = false;
    this.isTracking = false;
    
    // Table plane in world space
    this.tablePlane = null;
    this.tableNormal = new THREE.Vector3(0, 1, 0); // Initial assumption; will be refined by calibration to represent the horizontal plane of the table
    this.tableCenter = new THREE.Vector3(0, 0, 0);
    this.tableBounds = { width: 1.5, height: 1.0 }; // meters
    
    // Camera pose estimation
    this.cameraPosition = new THREE.Vector3();
    this.cameraRotation = new THREE.Quaternion();
    this.cameraMatrix = new THREE.Matrix4();
    
    // Feature points for tracking
    this.featurePoints = [];
    this.prevFrameFeatures = [];
    
    // Kalman filter for smooth tracking
    this.positionFilter = new KalmanFilter3D();
    this.rotationFilter = new KalmanFilterQuaternion();
    
    // Calibration
    this.isCalibrated = false;
    this.calibrationFrames = 0;
    this.requiredCalibrationFrames = 30;
    this.calibrationSamples = [];
  }
  
  async init() {
    // Initialize MediaPipe Selfie Segmentation for table detection
    this.segmentation = new SelfieSegmentation({
      locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/${file}`;
      }
    });
    
    this.segmentation.setOptions({
      modelSelection: 1, // Landscape model
      minDetectionConfidence: 0.5
    });
    
    this.segmentation.onResults((results) => this.onSegmentationResults(results));
    
    // Create table plane visualization (for debugging)
    this.createTableVisualization();
    
    this.isInitialized = true;
  }
  
  createTableVisualization() {
    // Visual representation of detected table
    const geometry = new THREE.PlaneGeometry(this.tableBounds.width, this.tableBounds.height);
    const material = new THREE.MeshBasicMaterial({
      color: 0x4a90d9,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.tableMesh = new THREE.Mesh(geometry, material);
    this.tableMesh.rotation.x = -Math.PI / 2;
    this.tableMesh.visible = false; // Hidden by default, enable for debug
    this.game.scene.add(this.tableMesh);
    
    // Table edges
    const edgesGeometry = new THREE.EdgesGeometry(geometry);
    const edgesMaterial = new THREE.LineBasicMaterial({ color: 0x4a90d9, transparent: true, opacity: 0.5 });
    this.tableEdges = new THREE.LineSegments(edgesGeometry, edgesMaterial);
    this.tableEdges.rotation.x = -Math.PI / 2;
    this.tableEdges.visible = false;
    this.game.scene.add(this.tableEdges);
  }
  
  async startTracking(videoElement) {
    if (this.camera) return;
    
    this.camera = new Camera(videoElement, {
      onFrame: async () => {
        await this.segmentation.send({ image: videoElement });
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
  
  onSegmentationResults(results) {
    if (!results.segmentationMask) return;
    
    // Process segmentation mask to find table surface
    // In a real implementation, this would use the segmentation mask
    // combined with depth estimation to find horizontal surfaces
    
    // For now, use a simplified approach: assume table is at a fixed position
    // relative to the camera when calibration is complete
    if (!this.isCalibrated) {
      this.attemptCalibration(results);
    } else {
      this.updateTablePose();
    }
  }
  
  attemptCalibration(results) {
    // Simplified calibration: assume table is detected after N frames
    // In production, this would analyze the segmentation mask for large horizontal surfaces
    this.calibrationFrames++;
    
    if (this.calibrationFrames >= this.requiredCalibrationFrames) {
      this.calibrateTable();
    }
  }
  
  calibrateTable() {
    // Set table at a comfortable position in front of the user
    // Table is 0.5m below camera, 0.5m forward
    this.tableCenter.set(0, -0.5, -0.5);
    this.tableNormal.set(0, 1, 0);
    
    // Update visualization
    this.tableMesh.position.copy(this.tableCenter);
    this.tableMesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      this.tableNormal
    );
    this.tableEdges.position.copy(this.tableCenter);
    this.tableEdges.quaternion.copy(this.tableMesh.quaternion);
    
    this.isCalibrated = true;
    this.calibrationFrames = 0;
    this.calibrationSamples = [];
    
    console.log('Table calibrated at:', this.tableCenter);
    
    // Notify game engine
    if (this.game.gameEngine) {
      this.game.gameEngine.onTableCalibrated(this.tableCenter, this.tableNormal, this.tableBounds);
    }
  }
  
  updateTablePose() {
    // In a full implementation, this would track camera motion
    // and update the table pose accordingly using visual-inertial odometry
    // For now, keep table fixed relative to world origin
    
    // Apply smoothing filter
    this.positionFilter.update(this.tableCenter);
    this.tableCenter.copy(this.positionFilter.getState());
  }
  
  // Convert camera-space coordinates to world-space on table plane
  cameraToWorld(cameraSpacePoint) {
    if (!this.isCalibrated) return cameraSpacePoint.clone();
    
    // Project point onto table plane
    // cameraSpacePoint is in normalized camera coordinates (-1 to 1)
    // We need to convert to world coordinates on the table plane
    
    const camera = this.game.camera;
    if (!camera) return cameraSpacePoint.clone();
    
    // Create a ray from camera through the point
    const ndc = new THREE.Vector3(
      cameraSpacePoint.x,
      cameraSpacePoint.y,
      0.5 // Near plane
    );
    
    ndc.unproject(camera);
    const ray = new THREE.Ray(camera.position, ndc.sub(camera.position).normalize());
    
    // Intersect with table plane
    const plane = new THREE.Plane(this.tableNormal, -this.tableNormal.dot(this.tableCenter));
    const intersection = new THREE.Vector3();
    ray.intersectPlane(plane, intersection);
    
    return intersection;
  }
  
  // Get world position on table from screen coordinates
  screenToTableWorld(screenX, screenY) {
    const camera = this.game.camera;
    if (!camera || !this.isCalibrated) return null;
    
    const ndc = new THREE.Vector3(
      (screenX / window.innerWidth) * 2 - 1,
      -(screenY / window.innerHeight) * 2 + 1,
      0.5
    );
    
    ndc.unproject(camera);
    const ray = new THREE.Ray(camera.position, ndc.sub(camera.position).normalize());
    
    const plane = new THREE.Plane(this.tableNormal, -this.tableNormal.dot(this.tableCenter));
    const intersection = new THREE.Vector3();
    ray.intersectPlane(plane, intersection);
    
    // Clamp to table bounds
    const local = intersection.clone().sub(this.tableCenter);
    const halfWidth = this.tableBounds.width / 2;
    const halfHeight = this.tableBounds.height / 2;
    
    // Project onto table axes
    const tableRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.tableMesh.quaternion);
    const tableForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tableMesh.quaternion);
    
    const x = local.dot(tableRight);
    const z = local.dot(tableForward);
    
    const clampedX = THREE.MathUtils.clamp(x, -halfWidth, halfWidth);
    const clampedZ = THREE.MathUtils.clamp(z, -halfHeight, halfHeight);
    
    return this.tableCenter.clone()
      .add(tableRight.multiplyScalar(clampedX))
      .add(tableForward.multiplyScalar(clampedZ));
  }
  
  // Check if a world position is on the table
  isOnTable(worldPosition, tolerance = 0.05) {
    if (!this.isCalibrated) return false;
    
    const plane = new THREE.Plane(this.tableNormal, -this.tableNormal.dot(this.tableCenter));
    const distance = Math.abs(plane.distanceToPoint(worldPosition));
    
    if (distance > tolerance) return false;
    
    // Check bounds
    const local = worldPosition.clone().sub(this.tableCenter);
    const tableRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.tableMesh.quaternion);
    const tableForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tableMesh.quaternion);
    
    const x = Math.abs(local.dot(tableRight));
    const z = Math.abs(local.dot(tableForward));
    
    return x <= this.tableBounds.width / 2 && z <= this.tableBounds.height / 2;
  }
  
  // Get random spawn position on table edge
  getRandomEdgeSpawnPosition() {
    if (!this.isCalibrated) return new THREE.Vector3(0, 0, -1);
    
    const edge = Math.floor(Math.random() * 4);
    const halfWidth = this.tableBounds.width / 2;
    const halfHeight = this.tableBounds.height / 2;
    const margin = 0.1;
    
    const tableRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.tableMesh.quaternion);
    const tableForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tableMesh.quaternion);
    
    let pos;
    switch (edge) {
      case 0: // Front edge (closest to player)
        pos = this.tableCenter.clone()
          .add(tableForward.multiplyScalar(halfHeight + margin))
          .add(tableRight.multiplyScalar(THREE.MathUtils.randFloat(-halfWidth, halfWidth)));
        break;
      case 1: // Back edge
        pos = this.tableCenter.clone()
          .add(tableForward.multiplyScalar(-halfHeight - margin))
          .add(tableRight.multiplyScalar(THREE.MathUtils.randFloat(-halfWidth, halfWidth)));
        break;
      case 2: // Left edge
        pos = this.tableCenter.clone()
          .add(tableRight.multiplyScalar(-halfWidth - margin))
          .add(tableForward.multiplyScalar(THREE.MathUtils.randFloat(-halfHeight, halfHeight)));
        break;
      case 3: // Right edge
        pos = this.tableCenter.clone()
          .add(tableRight.multiplyScalar(halfWidth + margin))
          .add(tableForward.multiplyScalar(THREE.MathUtils.randFloat(-halfHeight, halfHeight)));
        break;
    }
    
    return pos;
  }
  
  // Get castle position (center of table, back edge)
  getCastlePosition() {
    if (!this.isCalibrated) return new THREE.Vector3(0, 0, -0.8);
    
    const halfHeight = this.tableBounds.height / 2;
    const tableForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tableMesh.quaternion);
    
    return this.tableCenter.clone()
      .add(tableForward.multiplyScalar(-halfHeight + 0.15));
  }
  
  update(deltaTime) {
    // Update camera pose from Three.js camera
    if (this.game.camera) {
      this.cameraPosition.copy(this.game.camera.position);
      this.cameraRotation.copy(this.game.camera.quaternion);
      this.cameraMatrix.compose(this.cameraPosition, this.cameraRotation, new THREE.Vector3(1, 1, 1));
    }
  }
  
  // Debug visualization toggle
  setDebugVisible(visible) {
    if (this.tableMesh) this.tableMesh.visible = visible;
    if (this.tableEdges) this.tableEdges.visible = visible;
  }
  
  cleanup() {
    this.stopTracking();
    if (this.segmentation) {
      this.segmentation.close();
      this.segmentation = null;
    }
    if (this.tableMesh) {
      this.game.scene.remove(this.tableMesh);
      this.tableMesh.geometry.dispose();
      this.tableMesh.material.dispose();
    }
    if (this.tableEdges) {
      this.game.scene.remove(this.tableEdges);
      this.tableEdges.geometry.dispose();
      this.tableEdges.material.dispose();
    }
    this.isInitialized = false;
  }
}

// Simple Kalman filter for 3D position smoothing
class KalmanFilter3D {
  constructor() {
    this.state = new THREE.Vector3();
    this.covariance = new THREE.Matrix3().identity();
    this.processNoise = 0.01;
    this.measurementNoise = 0.1;
    this.initialized = false;
  }
  
  update(measurement) {
    if (!this.initialized) {
      this.state.copy(measurement);
      this.initialized = true;
      return;
    }
    
    // Predict
    // (simplified - no motion model)
    
    // Update
    const innovation = measurement.clone().sub(this.state);
    const kalmanGain = this.covariance.clone().multiplyScalar(1 / (1 + this.measurementNoise));
    this.state.add(innovation.clone().multiplyScalar(kalmanGain.determinant()));
  }
  
  getState() {
    return this.state.clone();
  }
}

// Simple Kalman filter for quaternion smoothing
class KalmanFilterQuaternion {
  constructor() {
    this.state = new THREE.Quaternion();
    this.initialized = false;
  }
  
  update(measurement) {
    if (!this.initialized) {
      this.state.copy(measurement);
      this.initialized = true;
    } else {
      // Slerp for quaternion smoothing
      this.state.slerp(measurement, 0.3);
    }
  }
  
  getState() {
    return this.state.clone();
  }
}