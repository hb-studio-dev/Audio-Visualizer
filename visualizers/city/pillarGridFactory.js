import * as THREE from "three";
import { skipUnlitSurfaces, uploadInstances } from "./instanceMaterial.js";
import { PillarFlashLightController } from "./pillarFlashLightController.js?v=city-v2";

/**
 * 四角柱グリッド
 *
 * 柱は中心Y=0から
 * 上または下へ伸びる。
 */
export function createPillarGrid(config) {
  const columns = config.columns ?? 32;

  const rows = config.rows ?? 32;

  const cellWidth = config.cellWidth ?? 0.8;

  const cellDepth = config.cellDepth ?? 0.8;

  const spacing = config.spacing ?? 1.05;

  const minHeight = config.minHeight ?? 0.05;

  const baseHeight = config.baseHeight ?? 0.05;

  const count = columns * rows;

  const geometry = new THREE.BoxGeometry(
    cellWidth,
    1,
    cellDepth,
  );

  const material = new THREE.MeshStandardMaterial({
    color: config.color ?? "#010101",
    roughness: config.roughness ?? 0.25,
    metalness: config.metalness ?? 0.15,
    emissive: new THREE.Color(config.emissive ?? "#000000"),
    emissiveIntensity: config.emissiveIntensity ?? 0,
    transparent: config.transparent ?? false,
    opacity: config.opacity ?? 1,
  });

  // Store X/Z once. Only the signed height changes frame to frame.
  const signedHeight = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  signedHeight.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("signedHeight", signedHeight);
  material.onBeforeCompile = (shader) => {
    skipUnlitSurfaces(shader);
    shader.vertexShader = `attribute float signedHeight;
      ${shader.vertexShader}`.replace("#include <beginnormal_vertex>", `
        // Rebuild the same transform for both normals and positions, including
        // the flat caps of pillars at rest. Moving only vertices changes lighting.
        mat4 pillarTransform = instanceMatrix;
        pillarTransform[1][1] = abs(signedHeight);
        pillarTransform[3][1] = signedHeight * 0.5;
        #define instanceMatrix pillarTransform
        #include <beginnormal_vertex>
      `);
  };
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;

  const flashGeometry = new THREE.BoxGeometry(
    cellWidth * 1.015,
    1.015,

    cellDepth * 1.015,
  );

  const flashMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: config.flashOpacity ?? 1,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const flashMesh = new THREE.InstancedMesh(
    flashGeometry,
    flashMaterial,
    count,
  );

  flashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  flashMesh.frustumCulled = false;

  flashMesh.renderOrder = 2;

  const group = new THREE.Group();
  group.add(mesh, flashMesh);

  /*
   * 周囲照明用PointLight
   */
  const pillarLights = new PillarFlashLightController(
    group,

    {
      maxLights: config.pillarLightCount ?? 12,
      color: config.pillarLightColor ?? "#ffffff",
      intensity: config.pillarLightIntensity ?? 2600,
      distance: config.pillarLightDistance ?? 2.4,
      decay: config.pillarLightDecay ?? 2,
      fadeDecay: config.pillarLightFadeDecay ?? 0.955,
      cutoff: config.pillarLightCutoff ?? 1,
    },
  );

  const heights = new Float32Array(count);

  /*
   * 柱の方向
   *
   * 1  = 上方向
   * -1 = 下方向
   */
  const directions = new Float32Array(count);

  const flashes = new Float32Array(count);

  flashMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  flashMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  flashMesh.count = 0;
  flashMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  const transforms = mesh.instanceMatrix.array;

  const startX = -((columns - 1) * spacing) / 2;

  const startZ = -((rows - 1) * spacing) / 2;

  function indexToXZ(index) {
    const xIndex = index % columns;

    const zIndex = Math.floor(index / columns);

    return {
      x: startX + xIndex * spacing,
      z: startZ + zIndex * spacing,
    };
  }

  function updatePillarAt(index) {
    signedHeight.array[index] = directions[index] * Math.max(minHeight, heights[index]);
  }

  // A black additive flash with depthWrite off contributes nothing.
  // Keep the remaining flashes in their original draw order.
  function commitFlashes() {
    let n = 0;
    for (let i = 0; i < count; i++) {
      if (flashes[i] <= 0) continue;
      const brightness = 0.02 + Math.pow(Math.min(1, flashes[i]), 2.5) * 0.98;
      flashMesh.instanceColor.setXYZ(n, brightness, brightness, brightness);
      const transform = flashMesh.instanceMatrix.array;
      transform[n * 16 + 5] = Math.abs(signedHeight.array[i]);
      transform[n * 16 + 12] = transforms[i * 16 + 12];
      transform[n * 16 + 13] = signedHeight.array[i] * 0.5;
      transform[n * 16 + 14] = transforms[i * 16 + 14];
      n++;
    }
    flashMesh.count = n;
    uploadInstances(flashMesh.instanceMatrix, n);
    uploadInstances(flashMesh.instanceColor, n);
  }

  /*
   * 初期状態
   */
  for (let i = 0; i < count; i++) {
    heights[i] = baseHeight;

    /*
     * 柱ごとの方向
     */
    directions[i] = Math.random() < 0.5 ? 1 : -1;

    const { x, z } = indexToXZ(i);
    transforms[i * 16 + 12] = x;
    transforms[i * 16 + 14] = z;
    updatePillarAt(i);
  }

  signedHeight.needsUpdate = true;

  const api = {
    count,
    columns,
    rows,
    minHeight,
    baseHeight,
    commitFlashes,

    getHeight(index) {
      if (index < 0 || index >= count) {
        return 0;
      }

      return heights[index];
    },
    setHeight(index, value) {
      if (index < 0 || index >= count) {
        return;
      }

      heights[index] = Math.max(minHeight, finiteNumber(value, minHeight));

      updatePillarAt(index);

      signedHeight.needsUpdate = true;
    },
    addHeight(index, value) {
      if (index < 0 || index >= count) {
        return;
      }

      heights[index] = Math.max(
        minHeight,
        heights[index] + finiteNumber(value, 0),
      );

      updatePillarAt(index);

      signedHeight.needsUpdate = true;
    },

    decayHeights({
      deltaTime,

      decay = 0.99,
    } = {}) {
      const safeDeltaTime = Number.isFinite(deltaTime) ? deltaTime : 1 / 60;

      const frameDecay = Math.pow(
        clamp(finiteNumber(decay, 0.99), 0, 1),

        safeDeltaTime * 60,
      );

      for (let i = 0; i < count; i++) {
        const height = Math.max(0, heights[i] - minHeight);

        heights[i] = minHeight + height * frameDecay;

        updatePillarAt(i);
      }

      signedHeight.needsUpdate = true;
    },

    burstRandom({
      count: burstCount = 64,

      height = 4,

      scatter = 0.5,

      flash = 1,
      lightIntensity,
      lightDistance,
    } = {}) {
      const actualCount = Math.min(
        Math.max(0, Math.floor(finiteNumber(burstCount, 0))),
        count,
      );

      const selectedPillars = [];

      for (let i = 0; i < actualCount; i++) {
        const index = Math.floor(Math.random() * count);

        /*
         * 発生時に方向決定
         */
        directions[index] = Math.random() < 0.5 ? 1 : -1;

        const randomHeight = height * (1 - scatter + Math.random() * scatter);

        heights[index] = Math.max(heights[index], randomHeight);

        flashes[index] = Math.max(flashes[index], flash);

        const { x, z } = indexToXZ(index);

        const pillarHeight = heights[index];

        const direction = directions[index] || 1;

        /*
         * フラッシュ位置
         *
         * 0:
         *   中央
         *
         * 0.5:
         *   柱中心
         *
         * 1:
         *   柱端
         */
        const flashPositionType = Math.floor(Math.random() * 3);

        let lightY = 0;

        if (flashPositionType === 1) {
          // 柱の中心
          lightY = direction * pillarHeight * 0.5;
        }

        if (flashPositionType === 2) {
          // 柱の端
          lightY = direction * pillarHeight;
        }

        selectedPillars.push({
          index,
          x,
          z,
          height: pillarHeight,
          direction,
          lightY,
          strength: flash,
        });

        updatePillarAt(index);
      }

      pillarLights.flash(
        selectedPillars,

        {
          intensity: lightIntensity,
          distance: lightDistance,
        },
      );

      signedHeight.needsUpdate = true;

      return selectedPillars;
    },
    getFlash(index) {
      if (index < 0 || index >= count) {
        return 0;
      }

      return flashes[index];
    },
    setFlash(index, value) {
      if (index < 0 || index >= count) {
        return;
      }

      flashes[index] = clamp(finiteNumber(value, 0), 0, 1);
    },

    decayFlashes({
      deltaTime,

      decay = 0.97,
      lightDecay,
    } = {}) {
      const safeDeltaTime = Number.isFinite(deltaTime) ? deltaTime : 1 / 60;

      const frameDecay = Math.pow(
        clamp(
          finiteNumber(decay, 0.97),
          0,
          1,
        ),

        safeDeltaTime * 60,
      );

      for (let i = 0; i < count; i++) {
        if (flashes[i] <= 0) {
          continue;
        }

        flashes[i] *= frameDecay;

        if (flashes[i] < 0.001) {
          flashes[i] = 0;
        }
      }

      /*
       * PointLight減衰
       */
      pillarLights.update({
        deltaTime,
        decay: Number.isFinite(lightDecay) ? lightDecay : undefined,
      });
    },

    resetHeights() {
      for (let i = 0; i < count; i++) {
        heights[i] = baseHeight;

        updatePillarAt(i);
      }

      signedHeight.needsUpdate = true;
    },

    resetFlashes() {
      flashes.fill(0);
      flashMesh.count = 0;
      pillarLights.reset();
    },
  };

  group.userData.shapeApi = api;

  return {
    object3D: group,
    dispose() {
      pillarLights.destroy();
      mesh.dispose();
      flashMesh.dispose();
      geometry.dispose();
      flashGeometry.dispose();
      material.dispose();
      flashMaterial.dispose();
    },
  };
}

function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.min(
    maximum,

    Math.max(
      minimum,
      value,
    ),
  );
}
