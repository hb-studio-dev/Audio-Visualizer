import * as THREE from "three";

/**
 * アタックで伸びた柱を、
 * 実際のPointLightとして周囲へ発光させる。
 *
 * すべての柱にライトを持たせるのではなく、
 * 少数のライトを使い回すライトプール方式。
 */
export class PillarFlashLightController {
  #parent;
  #lights = [];
  #nextLightIndex = 0;

  constructor(
    parent,
    {
      maxLights = 12,
      color = "#ffffff",
      intensity = 2600,
      distance = 2.4,
      decay = 2,
      fadeDecay = 0.955,
      cutoff = 1,
      yRatio = 0,
    } = {},
  ) {
    if (!(parent instanceof THREE.Object3D)) {
      throw new TypeError(
        "PillarFlashLightControllerにはTHREE.Object3Dが必要です。",
      );
    }

    this.#parent = parent;

    this.settings = {
      maxLights: Math.max(1, Math.floor(maxLights)),
      color: new THREE.Color(color),
      intensity: Math.max(0, intensity),
      distance: Math.max(0, distance),
      decay: Math.max(0, decay),
      fadeDecay: clamp(fadeDecay, 0, 1),
      cutoff: Math.max(0, cutoff),

      /*
       * 柱の高さに対するライト位置。
       *
       * 0:
       * 柱の中央
       *
       * 0.5:
       * 柱の上端
       *
       * -0.5:
       * 柱の下端
       */
      yRatio: clamp(yRatio, -0.5, 0.5),
    };

    this.#createLights();
  }

  /**
   * 選ばれた柱の位置へライトを配置する。
   *
   * pillars:
   * [
   *   {
   *     index,
   *     x,
   *     z,
   *     height,
   *     strength
   *   }
   * ]
   */
  flash(pillars, { intensity, distance } = {}) {
    if (!Array.isArray(pillars) || pillars.length === 0) {
      return;
    }

    /*
     * 同じ柱が複数回抽選された場合は、
     * 最も高い情報だけを残す。
     */
    const uniquePillars = new Map();

    for (const pillar of pillars) {
      const current = uniquePillars.get(pillar.index);

      if (!current || pillar.height > current.height) {
        uniquePillars.set(pillar.index, pillar);
      }
    }

    /*
     * 高く伸びた柱を優先して
     * ライトへ割り当てる。
     */
    const selected = [...uniquePillars.values()]
      .sort((a, b) => b.height - a.height)
      .slice(0, this.settings.maxLights);

    const baseIntensity = Number.isFinite(intensity)
      ? Math.max(0, intensity)
      : this.settings.intensity;

    const lightDistance = Number.isFinite(distance)
      ? Math.max(0, distance)
      : this.settings.distance;

    for (const pillar of selected) {
      const light = this.#getNextLight();

      const strength = clamp(pillar.strength ?? 1, 0, 1);

      light.position.set(
        pillar.x,

        Number.isFinite(pillar.lightY)
          ? pillar.lightY
          : pillar.direction * pillar.height * 0.5,
        pillar.z,
      );

      light.color.copy(this.settings.color);

      light.distance = lightDistance;

      light.decay = this.settings.decay;

      light.intensity = baseIntensity * strength;
    }
  }

  /**
   * 毎フレーム、ライトを徐々に暗くする。
   */
  update({ deltaTime, decay } = {}) {
    const safeDeltaTime = Number.isFinite(deltaTime) ? deltaTime : 1 / 60;

    const safeDecay = clamp(
      Number.isFinite(decay) ? decay : this.settings.fadeDecay,
      0,
      1,
    );

    const frameAdjustedDecay = Math.pow(safeDecay, safeDeltaTime * 60);

    for (const light of this.#lights) {
      if (light.intensity <= 0) {
        continue;
      }

      light.intensity *= frameAdjustedDecay;

      if (light.intensity < this.settings.cutoff) {
        light.intensity = 0;
      }
    }
  }

  reset() {
    for (const light of this.#lights) {
      light.intensity = 0;
    }
  }

  destroy() {
    for (const light of this.#lights) {
      this.#parent.remove(light);
    }

    this.#lights.length = 0;
  }
  #createLights() {
    // Keep the shader's light count stable. Switching visibility at each
    // onset would compile new shader variants in the middle of playback.
    for (let i = 0; i < this.settings.maxLights; i++) {
      const light = new THREE.PointLight(
        this.settings.color,
        0,
        this.settings.distance,
        this.settings.decay,
      );

      /*
       * 影は有効にしない。
       * 多数の動的ライトで影を使うと
       * 描画負荷が非常に高くなる。
       */
      light.castShadow = false;

      this.#lights.push(light);
      this.#parent.add(light);
    }
  }
  #getNextLight() {
    const light = this.#lights[this.#nextLightIndex];

    this.#nextLightIndex = (this.#nextLightIndex + 1) % this.#lights.length;

    return light;
  }
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
