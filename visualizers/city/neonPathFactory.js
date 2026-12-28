import * as THREE from "three";

/**
 * 複数本のネオン経路を同時に管理する。
 *
 * 各経路は独立したランダムウォークを行い、
 * それぞれ最大maxSegments本まで保持する。
 *
 * volumeが0の場合でも更新は停止しない。
 * 線分長だけが0になり、同一点へ収束する。
 */
export function createNeonPath(config = {}) {
  const pathCount = Math.max(1, Math.floor(config.pathCount ?? 4));

  const maxSegments = Math.max(1, Math.floor(config.maxSegments ?? 300));

  const totalSegments = pathCount * maxSegments;

  const radius = Math.max(0.001, config.radius ?? 0.025);

  const glowRadius = Math.max(radius, config.glowRadius ?? radius * 3.4);

  const radialSegments = Math.max(3, Math.floor(config.radialSegments ?? 8));

  const minLength = Math.max(0, config.minLength ?? 0);

  const maxLength = Math.max(minLength, config.maxLength ?? 1.8);

  const bounds = normalizeBounds(config.bounds);

  const coreGeometry = new THREE.CylinderGeometry(
    radius,
    radius,
    1,
    radialSegments,
    1,
    false,
  );

  const glowGeometry = new THREE.CylinderGeometry(
    glowRadius,
    glowRadius,
    1,
    radialSegments,
    1,
    true,
  );

  const coreMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: config.coreOpacity ?? 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const glowMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: config.glowOpacity ?? 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Both faces add light and neither writes depth. Draw them together.
    forceSinglePass: true,
    toneMapped: false,
  });

  const coreMesh = new THREE.InstancedMesh(
    coreGeometry,
    coreMaterial,
    totalSegments,
  );

  const glowMesh = new THREE.InstancedMesh(
    glowGeometry,
    glowMaterial,
    totalSegments,
  );

  coreMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  // The core and halo have identical transforms and colors.
  glowMesh.instanceMatrix = coreMesh.instanceMatrix;
  coreMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(totalSegments * 3), 3);
  coreMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  glowMesh.instanceColor = coreMesh.instanceColor;

  coreMesh.frustumCulled = false;
  glowMesh.frustumCulled = false;

  glowMesh.renderOrder = 1;
  coreMesh.renderOrder = 2;

  const group = new THREE.Group();
  group.add(glowMesh, coreMesh);

  const dummy = new THREE.Object3D();

  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  const up = new THREE.Vector3(0, 1, 0);

  const direction = new THREE.Vector3();

  const midpoint = new THREE.Vector3();

  const color = new THREE.Color();

  const paths = Array.from(
    {
      length: pathCount,
    },
    (_, pathIndex) => ({
      currentPoint: randomPointInBounds(bounds),
      nextSegmentIndex: 0,
      segmentCount: 0,
      lastDirectionIndex: -1,
      hueOffset: pathIndex / pathCount,
    }),
  );

  coreMesh.count = glowMesh.count = 0;
  color.set(config.color ?? "#ffffff");
  for (let i = 0; i < totalSegments; i++) {
    coreMesh.setMatrixAt(i, hiddenMatrix);
    coreMesh.setColorAt(i, color);
  }

  const api = {
    maxSegments,
    pathCount,

    get segmentCount() {
      return paths.reduce((total, path) => total + path.segmentCount, 0);
    },

    get currentPoint() {
      return paths[0]?.currentPoint ?? null;
    },

    get currentPoints() {
      return paths.map((path) => path.currentPoint);
    },

    get bounds() {
      return {
        ...bounds,
      };
    },

    appendSegment({ volume = 0, elapsedTime = 0 } = {}) {
      const results = [];

      for (let pathIndex = 0; pathIndex < paths.length; pathIndex++) {
        results.push(
          appendSegmentToPath({
            path: paths[pathIndex],
            pathIndex,
            volume,
            elapsedTime,
          }),
        );
      }

      commitUpdates();

      return results;
    },
    appendSegmentAt(pathIndex, { volume = 0, elapsedTime = 0 } = {}) {
      const path = paths[pathIndex];

      if (!path) {
        return null;
      }

      const result = appendSegmentToPath({
        path,
        pathIndex,
        volume,
        elapsedTime,
      });

      commitUpdates();

      return result;
    },

    reset({ randomStart = true } = {}) {
      for (let i = 0; i < totalSegments; i++) {
        coreMesh.setMatrixAt(i, hiddenMatrix);
      }

      for (const path of paths) {
        path.nextSegmentIndex = 0;

        path.segmentCount = 0;

        path.lastDirectionIndex = -1;

        if (randomStart) {
          path.currentPoint.copy(randomPointInBounds(bounds));
        } else {
          path.currentPoint.set(
            clamp(0, bounds.minX, bounds.maxX),
            clamp(0, bounds.minY, bounds.maxY),
            clamp(0, bounds.minZ, bounds.maxZ),
          );
        }
      }

      coreMesh.count = glowMesh.count = 0;
      coreMesh.instanceMatrix.clearUpdateRanges();
      coreMesh.instanceMatrix.needsUpdate = true;
    },
  };

  group.userData.shapeApi = api;

  return {
    object3D: group,

    dispose() {
      coreMesh.dispose();
      glowMesh.dispose();
      coreGeometry.dispose();

      glowGeometry.dispose();

      coreMaterial.dispose();

      glowMaterial.dispose();
    },
  };

  function appendSegmentToPath({ path, pathIndex, volume, elapsedTime }) {
    const normalizedVolume = clamp01(volume);

    /*
     * 音量から移動量を作る。
     *
     * 以前は minLength が入っていたため、
     * 無音時でも最低長が発生していた。
     *
     * 今回は0〜maxLength。
     */
    const lengthCurve = Math.max(0.01, config.lengthCurve ?? 2);

    const curvedVolume = Math.pow(normalizedVolume, lengthCurve);

    const requestedLength = THREE.MathUtils.lerp(0, maxLength, curvedVolume);

    /*
     * 長さが0でも処理を続行する。
     *
     * 無音時:
     * start = end
     *
     * つまり点になる。
     */
    const availableDirections =
      requestedLength > 0.001
        ? getAvailableDirections({
            point: path.currentPoint,
            bounds,
            requestedLength,
            previousDirectionIndex: path.lastDirectionIndex,
          })
        : getAnyInwardDirections(path.currentPoint, bounds);

    const directionIndex = chooseDirectionIndex(availableDirections);

    path.lastDirectionIndex = directionIndex;
    setDirection(direction, directionIndex);

    const availableLength = getAvailableLength(
      path.currentPoint,
      directionIndex,
      bounds,
    );

    const length = Math.max(0, Math.min(requestedLength, availableLength));

    const start = path.currentPoint.clone();

    /*
     * length=0の場合、
     * endはstartと同じになる。
     */
    const end = path.currentPoint.clone().addScaledVector(direction, length);
    clampPointToBounds(end, bounds);

    midpoint.copy(start).add(end).multiplyScalar(0.5);

    dummy.position.copy(midpoint);

    /*
     * 長さ0の場合でも
     * matrixは更新する。
     */
    dummy.quaternion.setFromUnitVectors(up, direction);

    /*
     * CylinderGeometryなので
     * scale.yが長さになる。
     *
     * 0でも有効。
     */
    dummy.scale.set(1, length, 1);

    dummy.updateMatrix();

    // Keep one tick of all eight trails contiguous for a single buffer update.
    const instanceIndex = path.nextSegmentIndex * pathCount + pathIndex;
    coreMesh.count = glowMesh.count = Math.max(coreMesh.count, instanceIndex + 1);
    coreMesh.setMatrixAt(instanceIndex, dummy.matrix);
    coreMesh.instanceMatrix.addUpdateRange(instanceIndex * 16, 16);

    const hue =
      ((config.baseHue ?? 0.52) +
        path.hueOffset * (config.pathHueSpread ?? 0.22) +
        elapsedTime * (config.hueSpeed ?? 0.035) +
        normalizedVolume * (config.volumeHueRange ?? 0.12)) %
      1;

    color.setHSL(
      hue,

      config.saturation ?? 0.95,

      config.lightness ?? 0.62,
    );
    coreMesh.setColorAt(instanceIndex, color);
    coreMesh.instanceColor.addUpdateRange(instanceIndex * 3, 3);

    path.currentPoint.copy(end);

    path.nextSegmentIndex = (path.nextSegmentIndex + 1) % maxSegments;

    path.segmentCount = Math.min(path.segmentCount + 1, maxSegments);

    return {
      pathIndex,
      instanceIndex,
      start,
      end,
      length,
      direction: direction.clone(),
    };
  }

  function commitUpdates() {
    coreMesh.instanceMatrix.needsUpdate = true;
    coreMesh.instanceColor.needsUpdate = true;
  }
}
function getAvailableDirections({
  point,
  bounds,
  requestedLength,
  previousDirectionIndex,
}) {
  const directions = [];

  const opposite = previousDirectionIndex < 0 ? -1 : previousDirectionIndex ^ 1;

  for (let index = 0; index < 6; index++) {
    if (index === opposite) {
      continue;
    }

    if (getAvailableLength(point, index, bounds) >= requestedLength) {
      directions.push(index);
    }
  }

  if (
    directions.length === 0 &&
    opposite >= 0 &&
    getAvailableLength(point, opposite, bounds) >= requestedLength
  ) {
    directions.push(opposite);
  }

  return directions;
}

function getAnyInwardDirections(point, bounds) {
  const directions = [];

  for (let index = 0; index < 6; index++) {
    if (getAvailableLength(point, index, bounds) > 0.001) {
      directions.push(index);
    }
  }

  /*
   * 境界上でも最低1方向返す。
   */
  return directions.length > 0 ? directions : [0];
}

function chooseDirectionIndex(candidates) {
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function getAvailableLength(point, directionIndex, bounds) {
  switch (directionIndex) {
    case 0:
      return Math.max(0, bounds.maxX - point.x);

    case 1:
      return Math.max(0, point.x - bounds.minX);

    case 2:
      return Math.max(0, bounds.maxY - point.y);

    case 3:
      return Math.max(0, point.y - bounds.minY);

    case 4:
      return Math.max(0, bounds.maxZ - point.z);

    case 5:
    default:
      return Math.max(0, point.z - bounds.minZ);
  }
}

function setDirection(target, index) {
  switch (index) {
    case 0:
      target.set(1, 0, 0);
      break;

    case 1:
      target.set(-1, 0, 0);
      break;

    case 2:
      target.set(0, 1, 0);
      break;

    case 3:
      target.set(0, -1, 0);
      break;

    case 4:
      target.set(0, 0, 1);
      break;

    case 5:
    default:
      target.set(0, 0, -1);
      break;
  }
}

function normalizeBounds(configuredBounds) {
  const fallback = {
    minX: -9.35,
    maxX: 9.35,
    minY: -3,
    maxY: 3,
    minZ: -9.35,
    maxZ: 9.35,
  };

  if (!configuredBounds || typeof configuredBounds !== "object") {
    return fallback;
  }

  const minX = finiteNumber(configuredBounds.minX, fallback.minX);

  const maxX = finiteNumber(configuredBounds.maxX, fallback.maxX);

  const minY = finiteNumber(configuredBounds.minY, fallback.minY);

  const maxY = finiteNumber(configuredBounds.maxY, fallback.maxY);

  const minZ = finiteNumber(configuredBounds.minZ, fallback.minZ);

  const maxZ = finiteNumber(configuredBounds.maxZ, fallback.maxZ);

  return {
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minY: Math.min(minY, maxY),
    maxY: Math.max(minY, maxY),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
  };
}

function randomPointInBounds(bounds) {
  return new THREE.Vector3(
    randomBetween(bounds.minX, bounds.maxX),
    randomBetween(bounds.minY, bounds.maxY),
    randomBetween(bounds.minZ, bounds.maxZ),
  );
}

function clampPointToBounds(point, bounds) {
  point.set(
    clamp(point.x, bounds.minX, bounds.maxX),
    clamp(point.y, bounds.minY, bounds.maxY),
    clamp(point.z, bounds.minZ, bounds.maxZ),
  );
}

function randomBetween(minimum, maximum) {
  return minimum + Math.random() * (maximum - minimum);
}

function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value) {
  return clamp(Number(value) || 0, 0, 1);
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
