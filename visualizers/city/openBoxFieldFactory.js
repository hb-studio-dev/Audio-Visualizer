import * as THREE from "three";
import { createInstanceMaterial, uploadInstances } from "./instanceMaterial.js";

/**
 * 上面と底面を持たない、
 * 側面だけの四角柱群を管理する。
 *
 * - アタック時に一定確率で生成
 * - 1回のアタックで複数個生成
 * - X・Y・Z位置をランダムに決定
 * - 消え方は2種類
 *   1) 高さが徐々に0になって消える
 *   2) 次のアタックで消える
 */
export function createOpenBoxField(config = {}) {
  const maxBoxes = Math.max(1, Math.floor(config.maxBoxes ?? 64));

  const bounds = normalizeBounds(config.bounds);

  const planeGeometry = new THREE.PlaneGeometry(1, 1);

  const { material, emission } = createInstanceMaterial(planeGeometry, maxBoxes * 4, {
    color: config.color ?? "#ff3030",
    roughness: config.roughness ?? 0.18,
    metalness: config.metalness ?? 0.7,
    transparent: config.transparent ?? false,
    opacity: config.opacity ?? 1,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(planeGeometry, material, maxBoxes * 4);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  mesh.count = 0;
  const glow = new THREE.Color(config.emissive ?? "#440000");
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const entries = [];
  let spawnSerial = 0;

  for (let index = 0; index < maxBoxes; index++) {
    const entry = {
      index,
      active: false,
      spawnId: -1,
      emissiveIntensity: 0,

      /*
       * 四角柱の底面位置。
       */
      x: 0,
      y: 0,
      z: 0,
      size: 1,
      height: 1,
      currentHeight: 1,
      vanishMode: "shrink",
      shrinkSpeed: 1,
      baseEmissiveIntensity: config.emissiveIntensity ?? 0.45,
    };

    entries.push(entry);
  }

  const api = {
    maxBoxes,

    get activeCount() {
      let count = 0;

      for (const entry of entries) {
        if (entry.active) {
          count += 1;
        }
      }

      return count;
    },

    triggerBurst({ responseStrength = 1 } = {}) {
      /*
       * 次のアタックで消える設定の
       * 既存図形を先に消す。
       */
      clearNextAttackEntries();

      const spawnProbability = clamp01(config.spawnProbability ?? 0.35);

      if (Math.random() > spawnProbability) {
        return {
          spawned: false,
          count: 0,
        };
      }

      const countMin = Math.max(0, Math.floor(config.countMin ?? 3));

      const countMax = Math.max(countMin, Math.floor(config.countMax ?? 8));

      const spawnCount = randomIntInclusive(countMin, countMax);

      const results = [];

      for (let i = 0; i < spawnCount; i += 1) {
        const entry = acquireEntry();

        const sizeMin = Math.max(0.05, config.sizeMin ?? 0.3);

        const sizeMax = Math.max(sizeMin, config.sizeMax ?? 1.2);

        const heightMin = Math.max(0.05, config.heightMin ?? 0.8);

        const heightMax = Math.max(heightMin, config.heightMax ?? 3.2);

        const size = randomBetween(sizeMin, sizeMax);

        const heightScale = THREE.MathUtils.lerp(
          0.7,
          1.35,
          clamp01(responseStrength),
        );

        const height = randomBetween(heightMin, heightMax) * heightScale;

        const halfSize = size / 2;

        /*
         * 四角柱全体がbounds内へ
         * 収まるようにX/Zを決定する。
         */
        const x = randomBetweenSafe(
          bounds.minX + halfSize,

          bounds.maxX - halfSize,

          (bounds.minX + bounds.maxX) / 2,
        );

        const z = randomBetweenSafe(
          bounds.minZ + halfSize,

          bounds.maxZ - halfSize,

          (bounds.minZ + bounds.maxZ) / 2,
        );

        /*
         * 四角柱の底面位置を
         * 指定範囲内でランダムにする。
         */
        const positionYMin = finiteNumber(config.positionYMin, -2.5);

        const positionYMax = finiteNumber(config.positionYMax, 2.5);

        const y = randomBetween(
          Math.min(positionYMin, positionYMax),
          Math.max(positionYMin, positionYMax),
        );

        const vanishOnNextAttackChance = clamp01(
          config.vanishOnNextAttackChance ?? 0.5,
        );

        const vanishMode =
          Math.random() < vanishOnNextAttackChance ? "nextAttack" : "shrink";

        const shrinkDurationMin = Math.max(
          0.05,
          config.shrinkDurationMin ?? 0.8,
        );

        const shrinkDurationMax = Math.max(
          shrinkDurationMin,
          config.shrinkDurationMax ?? 2.3,
        );

        const shrinkDuration = randomBetween(
          shrinkDurationMin,
          shrinkDurationMax,
        );

        const shrinkSpeed = height / Math.max(0.0001, shrinkDuration);
        activateEntry(entry, {
          x,
          y,
          z,
          size,
          height,
          vanishMode,
          shrinkSpeed,
          responseStrength,
        });

        results.push(entry);
      }

      return {
        spawned: true,
        count: results.length,
      };
    },

    updateBoxes({ deltaTime = 1 / 60 } = {}) {
      const safeDeltaTime = Number.isFinite(deltaTime)
        ? Math.max(0, deltaTime)
        : 1 / 60;

      for (const entry of entries) {
        if (!entry.active) {
          continue;
        }

        if (entry.vanishMode === "shrink") {
          entry.currentHeight = Math.max(
            0,

            entry.currentHeight - entry.shrinkSpeed * safeDeltaTime,
          );

          if (entry.currentHeight <= 0.001) {
            deactivateEntry(entry);

            continue;
          }

          const ratio = clamp01(
            entry.currentHeight / Math.max(0.0001, entry.height),
          );

          entry.emissiveIntensity =
            entry.baseEmissiveIntensity * (0.18 + ratio * 0.82);
        }
      }
    },

    // Pack the live walls after both shrink and attack have been applied.
    commit() {
      mesh.count = 0;
      for (const entry of entries) {
        if (entry.active) applyEntryTransform(entry);
      }
      uploadInstances(mesh.instanceMatrix, mesh.count);
      uploadInstances(emission, mesh.count);
    },

    resetBoxes() {
      mesh.count = 0;
      for (const entry of entries) {
        deactivateEntry(entry);
      }
    },
  };

  mesh.userData.shapeApi = api;

  return {
    object3D: mesh,
    dispose() {
      mesh.dispose();
      planeGeometry.dispose();
      material.dispose();
    },
  };

  function clearNextAttackEntries() {
    for (const entry of entries) {
      if (entry.active && entry.vanishMode === "nextAttack") {
        deactivateEntry(entry);
      }
    }
  }

  function acquireEntry() {
    for (const entry of entries) {
      if (!entry.active) {
        return entry;
      }
    }

    /*
     * 空きがなければ、
     * 最も古い図形を再利用する。
     */
    let oldest = entries[0];

    for (const entry of entries) {
      if (entry.spawnId < oldest.spawnId) {
        oldest = entry;
      }
    }

    return oldest;
  }

  function activateEntry(
    entry,
    {
      x,
      y,
      z,
      size,
      height,
      vanishMode,
      shrinkSpeed,
      responseStrength,
    },
  ) {
    entry.active = true;

    entry.spawnId = spawnSerial;

    spawnSerial += 1;

    entry.x = x;
    entry.y = y;
    entry.z = z;

    entry.size = size;

    entry.height = height;

    entry.currentHeight = height;

    entry.vanishMode = vanishMode;

    entry.shrinkSpeed = shrinkSpeed;

    entry.baseEmissiveIntensity =
      (config.emissiveIntensity ?? 0.45) *
      THREE.MathUtils.lerp(0.8, 1.3, clamp01(responseStrength));

    entry.emissiveIntensity = entry.baseEmissiveIntensity;
  }

  function deactivateEntry(entry) {
    entry.active = false;

    entry.spawnId = -1;
  }

  function applyEntryTransform({ x, y, z, size, currentHeight, emissiveIntensity }) {
    const height = Math.max(0.001, currentHeight);
    const mid = y + height / 2;
    const half = size / 2;

    // Preserve the original front, back, left and right planes (no caps).
    addWall(x, mid, z + half, size, height, 0, emissiveIntensity);
    addWall(x, mid, z - half, size, height, Math.PI, emissiveIntensity);
    addWall(x - half, mid, z, size, height, Math.PI / 2, emissiveIntensity);
    addWall(x + half, mid, z, size, height, -Math.PI / 2, emissiveIntensity);
  }

  function addWall(x, y, z, width, height, angle, intensity) {
    const i = mesh.count++;
    matrix.makeRotationY(angle).scale(scale.set(width, height, 1)).setPosition(x, y, z);
    mesh.setMatrixAt(i, matrix);
    emission.setXYZW(i, glow.r * intensity, glow.g * intensity, glow.b * intensity, 1);
  }
}

function normalizeBounds(bounds) {
  const fallback = {
    minX: -4.7,
    maxX: 4.7,
    minZ: -4.7,
    maxZ: 4.7,
  };

  if (!bounds || typeof bounds !== "object") {
    return fallback;
  }

  const minX = finiteNumber(bounds.minX, fallback.minX);

  const maxX = finiteNumber(bounds.maxX, fallback.maxX);

  const minZ = finiteNumber(bounds.minZ, fallback.minZ);

  const maxZ = finiteNumber(bounds.maxZ, fallback.maxZ);

  return {
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
  };
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * minがmaxを超えてしまった場合は、
 * fallbackを返す。
 *
 * 図形サイズがboundsより大きい場合の
 * 座標破綻を防ぐ。
 */
function randomBetweenSafe(min, max, fallback) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    return fallback;
  }

  return randomBetween(min, max);
}

function randomIntInclusive(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value) {
  return Math.min(1, Math.max(0, Number(value) || 0));
}
