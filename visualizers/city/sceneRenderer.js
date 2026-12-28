import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

/**
 * Three.jsのシーン描画と、
 * 画面全体のポストエフェクトを管理する。
 *
 * 現在のエフェクト:
 * - ブルーム
 * - コントラスト
 * - 彩度
 * - 明るさ
 * - トーンマッピング
 */
export class SceneRenderer {
  #container;
  #cameraController;
  #renderer;
  #composer;
  #resizeObserver;

  constructor(
    container,
    cameraController,
    {
      bloomStrength = 0.1,
      bloomRadius = 0.05,
      bloomThreshold = 0.2,

      contrast = 1.32,
      saturation = 1.45,
      brightness = -0.045,

      exposure = 0.82,

      /*
       * スマホGPU負荷対策。
       *
       * devicePixelRatioが3などの端末でも
       * 最大1.5倍までに制限する。
       */
      maxPixelRatio = 1.5,
    } = {},
  ) {
    if (!(container instanceof HTMLElement)) {
      throw new TypeError("SceneRendererにはHTML要素が必要です。");
    }

    this.#container = container;

    this.#cameraController = cameraController;

    this.scene = new THREE.Scene();

    this.scene.background = new THREE.Color(0x000000);

    /*
     * 通常のWebGLレンダラー。
     */
    this.#renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });

    /*
     * 高解像度スマホによる過剰描画を防ぐ。
     *
     * 例:
     * iPhone devicePixelRatio = 3
     *
     * 変更前:
     * 3倍解像度で描画
     *
     * 変更後:
     * 最大1.5倍まで
     */
    const pixelRatio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);

    this.#renderer.setPixelRatio(pixelRatio);

    /*
     * UnrealBloomPassでは
     * トーンマッピングを有効にする。
     */
    this.#renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.#renderer.toneMappingExposure = Math.max(
      0,
      finiteNumber(exposure, 1.05),
    );

    this.#renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.#container.append(this.#renderer.domElement);

    /*
     * ポストプロセスを管理するComposer。
     */
    this.#composer = new EffectComposer(this.#renderer);

    /*
     * 最初に通常のシーンを描画する。
     */
    const renderPass = new RenderPass(
      this.scene,
      this.#cameraController.camera3D,
    );

    this.#composer.addPass(renderPass);
    /*
     * ブルーム。
     *
     * strength:
     * 発光の強さ
     *
     * radius:
     * 光の広がり
     *
     * threshold:
     * どの明るさ以上を発光させるか
     */
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      Math.max(0, finiteNumber(bloomStrength, 1.35)),
      clamp01(bloomRadius),
      Math.max(0, finiteNumber(bloomThreshold, 0.45)),
    );

    this.#composer.addPass(bloomPass);

    /*
     * 画面全体の色調整。
     *
     * ブルーム後の映像に対して、
     * コントラスト・彩度・明るさを適用する。
     */
    const colorAdjustmentPass = new ShaderPass({
      uniforms: {
        tDiffuse: {
          value: null,
        },
        contrast: {
          value: Math.max(0, finiteNumber(contrast, 1.2)),
        },
        saturation: {
          value: Math.max(0, finiteNumber(saturation, 1.1)),
        },
        brightness: {
          value: finiteNumber(brightness, -0.015),
        },
      },
      vertexShader: `
        varying vec2 vUv;

        void main() {
          vUv = uv;

          gl_Position =
            projectionMatrix *
            modelViewMatrix *
            vec4(
              position,
              1.0
            );
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;

        uniform float contrast;
        uniform float saturation;
        uniform float brightness;

        varying vec2 vUv;

        void main() {
          vec4 sampledColor =
            texture2D(
              tDiffuse,
              vUv
            );

          vec3 color =
            sampledColor.rgb;

          /*
           * 明るさ調整。
           */
          color += brightness;

          /*
           * 彩度調整。
           */
          float luminance =
            dot(
              color,
              vec3(
                0.2126,
                0.7152,
                0.0722
              )
            );

          color =
            mix(
              vec3(luminance),
              color,
              saturation
            );

          /*
           * コントラスト調整。
           */
          color =
            (
              color -
              vec3(0.5)
            ) *
            contrast +
            vec3(0.5);

          /*
           * 負の値だけ除去。
           *
           * HDRの1以上は
           * 後段OutputPassへ渡す。
           */
          color =
            max(
              color,
              vec3(0.0)
            );

          gl_FragColor =
            vec4(
              color,
              sampledColor.a
            );
        }
      `,
    });

    this.#composer.addPass(colorAdjustmentPass);

    /*
     * 最後にトーンマッピングと
     * sRGB色空間変換を適用する。
     */
    const outputPass = new OutputPass();

    this.#composer.addPass(outputPass);

    /*
     * サイズ変更監視。
     */
    this.#resizeObserver = new ResizeObserver(() => this.resize());

    this.#resizeObserver.observe(this.#container);

    this.resize();
  }

  resize() {
    const width = Math.max(1, this.#container.clientWidth);

    const height = Math.max(1, this.#container.clientHeight);
    this.#cameraController.resize(width, height);
    this.#renderer.setSize(width, height, false);

    /*
     * Composer側にもサイズを反映する。
     */
    this.#composer.setSize(width, height);
  }

  render(deltaTime) {
    this.#composer.render(deltaTime);
  }

  destroy() {
    this.#resizeObserver.disconnect();
    for (const pass of this.#composer.passes) pass.dispose();
    this.#composer.dispose();
    this.#renderer.dispose();
    this.#renderer.forceContextLoss();
    this.#renderer.domElement.remove();
  }
}

function finiteNumber(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp01(value) {
  return Math.min(1, Math.max(0, finiteNumber(value, 0)));
}
