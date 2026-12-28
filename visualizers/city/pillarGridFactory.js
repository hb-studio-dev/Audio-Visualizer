import * as THREE from "three";
import { PillarFlashLightController } from "./pillarFlashLightController.js";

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

  const mesh = new THREE.InstancedMesh(
    geometry,
    material,
    count,
  );

  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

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

  const dummy = new THREE.Object3D();

  const flashColor = new THREE.Color();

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
  function applyMatrixAt(index) {
    const { x, z } = indexToXZ(index);

    const height = Math.max(minHeight, heights[index]);

    const direction = directions[index] || 1;

    /*
     * BoxGeometryは中心基準。
     *
     * 上方向:
     *   position.y = height / 2
     *
     * 下方向:
     *   position.y = -height / 2
     */
    dummy.position.set(
      x,

      (direction * height) / 2,
      z,
    );

    dummy.scale.set(
      1,
      height,
      1,
    );
    dummy.rotation.set(0, 0, 0);

    dummy.updateMatrix();

    mesh.setMatrixAt(
      index,
      dummy.matrix,
    );

    flashMesh.setMatrixAt(
      index,
      dummy.matrix,
    );
  }

  function applyFlashAt(index) {
    const flashEnergy = clamp(flashes[index], 0, 1);

    if (flashEnergy <= 0) {
      flashColor.setRGB(0, 0, 0);
      flashMesh.setColorAt(index, flashColor);

      return;
    }

    const brightness = 0.02 + Math.pow(flashEnergy, 2.5) * 0.98;
    flashColor.setRGB(brightness, brightness, brightness);
    flashMesh.setColorAt(index, flashColor);
  }

  function updatePillarAt(index) {
    applyMatrixAt(index);
  }

  function commitGeometryUpdates() {
    mesh.instanceMatrix.needsUpdate = true;

    flashMesh.instanceMatrix.needsUpdate = true;
  }

  function commitFlashUpdates() {
    if (flashMesh.instanceColor) {
      flashMesh.instanceColor.needsUpdate = true;
    }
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

    flashes[i] = 0;

    updatePillarAt(i);

    applyFlashAt(i);
  }

  commitGeometryUpdates();

  commitFlashUpdates();

  const api = {
    count,
    columns,
    rows,
    minHeight,
    baseHeight,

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

      commitGeometryUpdates();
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

      commitGeometryUpdates();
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

      commitGeometryUpdates();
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

        applyFlashAt(index);
      }

      pillarLights.flash(
        selectedPillars,

        {
          intensity: lightIntensity,
          distance: lightDistance,
        },
      );

      commitGeometryUpdates();

      commitFlashUpdates();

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

      applyFlashAt(index);

      commitFlashUpdates();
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

      let changed = false;

      for (let i = 0; i < count; i++) {
        if (flashes[i] <= 0) {
          continue;
        }

        flashes[i] *= frameDecay;

        if (flashes[i] < 0.001) {
          flashes[i] = 0;
        }

        applyFlashAt(i);

        changed = true;
      }

      if (changed) {
        commitFlashUpdates();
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

      commitGeometryUpdates();
    },

    resetFlashes() {
      for (let i = 0; i < count; i++) {
        flashes[i] = 0;

        applyFlashAt(i);
      }

      pillarLights.reset();

      commitFlashUpdates();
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
