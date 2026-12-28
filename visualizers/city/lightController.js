import * as THREE from "three";

/*
 * 近距離から陰影を作るPointLight。
 *
 * 強度は元の控えめな値に戻す。
 */
const defaultPointLights = [
  {
    radius: 12,
    height: 9,
    speed: 0.13,
    phase: 0,
    hueOffset: 0,
    intensityScale: 1,
  },
  {
    radius: 10,
    height: 14,
    speed: -0.09,
    phase: Math.PI / 2,
    hueOffset: 0.25,
    intensityScale: 1,
  },
  {
    radius: 15,
    height: 6,
    speed: 0.07,
    phase: Math.PI,
    hueOffset: 0.5,
    intensityScale: 1,
  },
  {
    radius: 8,
    height: 11,
    speed: -0.15,
    phase: Math.PI * 1.5,
    hueOffset: 0.75,
    intensityScale: 1,
  },
  {
    radius: 11,
    height: -7,
    speed: -0.11,
    phase: Math.PI * 0.25,
    hueOffset: 0.125,
    intensityScale: 1.15,
  },
  {
    radius: 14,
    height: -11,
    speed: 0.08,
    phase: Math.PI * 0.75,
    hueOffset: 0.375,
    intensityScale: 1.15,
  },
  {
    radius: 9,
    height: -5,
    speed: -0.16,
    phase: Math.PI * 1.25,
    hueOffset: 0.625,
    intensityScale: 1.15,
  },
  {
    radius: 13,
    height: -9,
    speed: 0.1,
    phase: Math.PI * 1.75,
    hueOffset: 0.875,
    intensityScale: 1.15,
  },
];

/*
 * 遠方からグリッド全体を照らすDirectionalLight。
 *
 * DirectionalLightは距離によって弱くならないので、
 * 光源を遠くに配置しても全体をはっきり照らせる。
 */
const defaultBackgroundLights = [
  {
    radius: 40,
    height: 35,
    speed: 0.035,
    phase: 0,
    hueOffset: 0,
    intensityScale: 1,
  },
  {
    radius: 45,
    height: 20,
    speed: -0.028,
    phase: Math.PI * 0.5,
    hueOffset: 0.25,
    intensityScale: 1,
  },
  {
    radius: 40,
    height: -30,
    speed: 0.031,
    phase: Math.PI,
    hueOffset: 0.5,
    intensityScale: 1,
  },
  {
    radius: 45,
    height: -18,
    speed: -0.025,
    phase: Math.PI * 1.5,
    hueOffset: 0.75,
    intensityScale: 1,
  },
];

/**
 * シーン内のライトを管理する。
 *
 * 担当:
 * - 環境光
 * - 近距離用PointLight
 * - 遠距離用DirectionalLight
 * - 上下からの照明
 * - ライトの周回
 * - 色相変化
 * - 明るさ変化
 */
export class LightController {
  #scene;

  /*
   * 四角柱の近くを照らし、
   * 局所的な陰影を作るライト。
   */
  #pointLights = [];

  /*
   * 遠くからグリッド全体を
   * カラフルに照らすライト。
   */
  #backgroundLights = [];

  /*
   * DirectionalLightが向く先。
   */
  #backgroundLightTargets = [];
  #ambientLight = null;
  constructor(scene, options = {}) {
    if (!(scene instanceof THREE.Scene)) {
      throw new TypeError("LightControllerにはTHREE.Sceneが必要です。");
    }

    this.#scene = scene;

    this.settings = {
      /*
       * 四角柱全体を最低限見えるようにする。
       *
       * 強くすると色付きライトの陰影が薄くなるため、
       * 元の控えめな値に戻す。
       */
      ambientIntensity: options.ambientIntensity ?? 0.08,

      /*
       * PointLightの生成時の強度。
       *
       * update()で上書きされるため、
       * 実際の明るさはpointIntensityBaseが中心。
       */
      pointLightIntensity: options.pointLightIntensity ?? 9000,

      /*
       * PointLightが届く距離。
       */
      pointLightDistance: options.pointLightDistance ?? 80,

      /*
       * PointLightの距離減衰。
       */
      pointLightDecay: options.pointLightDecay ?? 2,

      /*
       * 四角柱付近を照らすPointLightの基本強度。
       *
       * 元の強さに戻す。
       */
      pointIntensityBase: options.pointIntensityBase ?? 8500,

      /*
       * PointLightの明るさの揺れ幅。
       */
      pointIntensityRange: options.pointIntensityRange ?? 1800,

      /*
       * 遠方から全体を照らす
       * DirectionalLightの基本強度。
       *
       * 背景側の色を強くしたい場合は、
       * この値を大きくする。
       */
      backgroundIntensityBase: options.backgroundIntensityBase ?? 5,

      /*
       * 遠方ライトの明るさの揺れ幅。
       */
      backgroundIntensityRange: options.backgroundIntensityRange ?? 1.2,

      /*
       * 遠方ライトの彩度。
       */
      backgroundSaturation: options.backgroundSaturation ?? 1,

      /*
       * 遠方ライトの色の明度。
       */
      backgroundLightness: options.backgroundLightness ?? 0.58,

      /*
       * PointLightの色相変化速度。
       */
      pointColorSpeed: options.pointColorSpeed ?? 0.025,

      /*
       * 遠方ライトの色相変化速度。
       */
      backgroundColorSpeed: options.backgroundColorSpeed ?? 0.018,

      /*
       * PointLightの上下移動速度。
       */
      pointVerticalSpeed: options.pointVerticalSpeed ?? 0.17,

      /*
       * PointLightの上下移動幅。
       */
      pointVerticalRange: options.pointVerticalRange ?? 2.5,

      /*
       * 遠方ライトの上下移動速度。
       */
      backgroundVerticalSpeed: options.backgroundVerticalSpeed ?? 0.045,

      /*
       * 遠方ライトの上下移動幅。
       */
      backgroundVerticalRange: options.backgroundVerticalRange ?? 5,
      pointLights: (options.pointLights ?? defaultPointLights).map((item) => ({
        ...item,
      })),
      backgroundLights: (
        options.backgroundLights ?? defaultBackgroundLights
      ).map((item) => ({
        ...item,
      })),
    };

    this.#createLights();
  }

  /**
   * 毎フレーム、各ライトの
   * 位置・色・強度を更新する。
   */
  update(elapsedTime) {
    this.#updatePointLights(elapsedTime);

    this.#updateBackgroundLights(elapsedTime);
  }

  destroy() {
    if (this.#ambientLight) {
      this.#scene.remove(this.#ambientLight);

      this.#ambientLight = null;
    }

    for (const light of this.#pointLights) {
      this.#scene.remove(light);

      light.dispose();
    }

    for (const light of this.#backgroundLights) {
      this.#scene.remove(light);

      light.dispose();
    }

    for (const target of this.#backgroundLightTargets) {
      this.#scene.remove(target);
    }

    this.#pointLights.length = 0;
    this.#backgroundLights.length = 0;
    this.#backgroundLightTargets.length = 0;
  }
  #updatePointLights(elapsedTime) {
    const {
      pointIntensityBase,
      pointIntensityRange,
      pointColorSpeed,
      pointVerticalSpeed,
      pointVerticalRange,
    } = this.settings;

    for (const [index, light] of this.#pointLights.entries()) {
      const {
        radius,
        height,
        speed,
        phase,
        hueOffset,
        intensityScale = 1,
      } = light.userData.motion;

      const angle = elapsedTime * speed + phase;

      const x = Math.cos(angle) * radius;

      const z = Math.sin(angle) * radius;

      const y =
        height +
        Math.sin(elapsedTime * pointVerticalSpeed + index * 1.7) *
          pointVerticalRange;
      light.position.set(x, y, z);

      const hue = positiveModulo(elapsedTime * pointColorSpeed + hueOffset, 1);
      light.color.setHSL(hue, 0.88, 0.62);

      const intensityWave =
        pointIntensityBase +
        Math.sin(elapsedTime * 0.31 + index * 0.83) * pointIntensityRange;

      light.intensity = Math.max(0, intensityWave * intensityScale);
    }
  }
  #updateBackgroundLights(elapsedTime) {
    const {
      backgroundIntensityBase,
      backgroundIntensityRange,
      backgroundSaturation,
      backgroundLightness,
      backgroundColorSpeed,
      backgroundVerticalSpeed,
      backgroundVerticalRange,
    } = this.settings;

    for (const [index, light] of this.#backgroundLights.entries()) {
      const {
        radius,
        height,
        speed,
        phase,
        hueOffset,
        intensityScale = 1,
      } = light.userData.motion;

      const angle = elapsedTime * speed + phase;

      /*
       * 光源は遠方を周回する。
       *
       * DirectionalLightなので、
       * 距離によって光が弱くなることはない。
       */
      const x = Math.cos(angle) * radius;

      const z = Math.sin(angle) * radius;

      const y =
        height +
        Math.sin(elapsedTime * backgroundVerticalSpeed + index * 1.9) *
          backgroundVerticalRange;
      light.position.set(x, y, z);

      /*
       * ターゲットは原点にあるため、
       * 常にグリッド中央へ向かって照らす。
       */
      light.target.updateMatrixWorld();

      const hue = positiveModulo(
        elapsedTime * backgroundColorSpeed + hueOffset,
        1,
      );
      light.color.setHSL(hue, backgroundSaturation, backgroundLightness);

      const intensityWave =
        backgroundIntensityBase +
        Math.sin(elapsedTime * 0.19 + index * 1.13) * backgroundIntensityRange;

      light.intensity = Math.max(0, intensityWave * intensityScale);
    }
  }
  #createLights() {
    this.#ambientLight = new THREE.AmbientLight(
      0xffffff,
      this.settings.ambientIntensity,
    );

    this.#scene.add(this.#ambientLight);

    this.#createPointLights();
    this.#createBackgroundLights();
  }
  #createPointLights() {
    for (const motion of this.settings.pointLights) {
      const light = new THREE.PointLight(
        0xffffff,
        this.settings.pointLightIntensity,
        this.settings.pointLightDistance,
        this.settings.pointLightDecay,
      );
      light.position.set(0, motion.height, 0);

      light.userData.motion = {
        ...motion,
      };

      this.#pointLights.push(light);

      this.#scene.add(light);
    }
  }
  #createBackgroundLights() {
    for (const motion of this.settings.backgroundLights) {
      const light = new THREE.DirectionalLight(
        0xffffff,
        this.settings.backgroundIntensityBase,
      );

      /*
       * DirectionalLightは
       * positionからtargetへ向かって照らす。
       */
      light.position.set(0, motion.height, 0);

      const target = new THREE.Object3D();
      target.position.set(0, 0, 0);

      this.#scene.add(target);

      light.target = target;

      light.userData.motion = {
        ...motion,
      };

      this.#backgroundLights.push(light);

      this.#backgroundLightTargets.push(target);

      this.#scene.add(light);
    }
  }
}

function positiveModulo(value, divisor) {
  return ((value % divisor) + divisor) % divisor;
}
