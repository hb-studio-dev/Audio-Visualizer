import * as THREE from "three";
import { createInstanceMaterial, uploadInstances } from "./instanceMaterial.js";

export function createStarCubeField(config = {}) {
  const maxCubes = config.maxCubes ?? 1200;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const { material, emission } = createInstanceMaterial(geometry, maxCubes, {
    roughness: 0.1,
    metalness: 0.2,
    transparent: true,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, maxCubes);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxCubes * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  // Cull each cube before packing, rather than culling the whole batch.
  mesh.frustumCulled = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);

  const cubes = Array.from({ length: maxCubes }, () => ({
    active: false,
    position: new THREE.Vector3(),
    colorPhase: random(-1, 1),
    volumeWavePhase: Math.random() * Math.PI * 2,
  }));
  const visible = [];
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();

  mesh.userData.shapeApi = {
    spawn() {
      const cube = cubes.find((c) => !c.active);
      if (!cube) return;
      cube.active = true;
      cube.speed = random(config.speedMin ?? 0.3, config.speedMax ?? 1.5);
      cube.volumeSpeedFactor = random(config.volumeSpeedEffectMin ?? 0.2, config.volumeSpeedEffectMax ?? 2);
      cube.driftX = random(-0.25, 0.25);
      cube.driftZ = random(-0.25, 0.25);
      cube.baseSize = random(config.sizeMin ?? 0.05, config.sizeMax ?? 0.3);
      cube.sizeVolume = random(config.volumeSizeEffectMin ?? 0.2, config.volumeSizeEffectMax ?? 2.5);
      cube.volumeSizeFactor = random(0.5, 1.5);
      cube.volumeGlowFactor = random(config.volumeGlowEffectMin ?? 0.3, config.volumeGlowEffectMax ?? 2);
      cube.life = 0;
      cube.maxLife = random(config.lifeMin ?? 8, config.lifeMax ?? 16);
      cube.position.set(
        random(config.minX ?? -5, config.maxX ?? 5),
        config.minY ?? -8,
        random(config.minZ ?? -5, config.maxZ ?? 5),
      );
    },

    update({ deltaTime, volume, elapsedTime, camera }) {
      const colorTime = elapsedTime * (config.colorSpeed ?? 0.01);
      const saturation = config.colorSaturation ?? 0.9;
      const lightness = THREE.MathUtils.lerp(
        config.colorLightnessMin ?? 0.15,
        config.colorLightnessMax ?? 0.85,
        (Math.sin(colorTime * Math.PI * 2) + 1) * 0.5,
      );

      camera.updateMatrixWorld();
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      const p = projection.elements;
      visible.length = 0;
      for (const cube of cubes) {
        if (!cube.active) continue;
        cube.life += deltaTime;
        const wave = (Math.sin(elapsedTime * 0.2 + cube.volumeWavePhase) + 1) * 0.5;
        const factor = THREE.MathUtils.lerp(0.5, 1.8, wave);
        const speed = cube.speed * (1 + volume * cube.volumeSpeedFactor * factor);
        const pos = cube.position;
        pos.y += speed * deltaTime;
        pos.x += cube.driftX * deltaTime;
        pos.z += cube.driftZ * deltaTime;
        if (pos.y > (config.maxY ?? 8) || cube.life > cube.maxLife) {
          cube.active = false;
          continue;
        }
        cube.size = cube.baseSize * (1 + volume * cube.sizeVolume * cube.volumeSizeFactor * factor);
        sphere.center.copy(pos);
        sphere.radius = cube.size * Math.sqrt(3) / 2;
        if (!frustum.intersectsSphere(sphere)) continue;
        cube.depth = p[2] * pos.x + p[6] * pos.y + p[10] * pos.z + p[14];
        visible.push(cube);
      }

      // Match the back-to-front order of the original transparent meshes.
      visible.sort((a, b) => b.depth - a.depth);
      for (let i = 0; i < visible.length; i++) {
        const cube = visible[i];
        const size = cube.size;
        mesh.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(cube.position));
        const hue = (colorTime + cube.colorPhase) % 1;
        mesh.setColorAt(i, color.setHSL(hue, saturation, lightness));
        color.setHSL(hue, saturation, lightness * 0.8)
          .multiplyScalar(0.5 + volume * cube.volumeGlowFactor);
        const opacity = Math.min(1, 4 * (1 - cube.life / cube.maxLife));
        emission.setXYZW(i, color.r, color.g, color.b, opacity);
      }
      mesh.count = visible.length;
      uploadInstances(mesh.instanceMatrix, mesh.count);
      uploadInstances(mesh.instanceColor, mesh.count);
      uploadInstances(emission, mesh.count);
    },

    reset() {
      for (const cube of cubes) cube.active = false;
      mesh.count = 0;
    },
  };

  return {
    object3D: mesh,
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

function random(a, b) {
  return a + Math.random() * (b - a);
}
