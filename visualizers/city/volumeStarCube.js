import { createStarCubeField } from "./starCubeFieldFactory.js?v=city-v2";

export default {
  create: () => createStarCubeField({

    // サイズ
    sizeMin: 0.005,
    sizeMax: 0.1,

    // 音量によるサイズ変化
    volumeSizeEffectMin: 0.1,
    volumeSizeEffectMax: 0.5,

    // 速度
    speedMin: 0.01,
    speedMax: 0.07,

    // 音量による速度変化
    volumeSpeedEffectMin: 0.05,
    volumeSpeedEffectMax: 100,

    // 発光変化
    volumeGlowEffectMin: 0.01,
    volumeGlowEffectMax: 0.1,

    // 色変化速度
    colorSpeed: 0.01,
    colorSaturation: 0.9,
    colorLightnessMin: 0.05,
    colorLightnessMax: 0.9,
  }),

  update({ shape, audio, deltaTime, elapsedTime, camera }) {
    const volume = Math.min(1, Math.max(0, audio.volume ?? 0));

    /*
     * 一定間隔で生成
     */
    shape.spawn();

    shape.update({
      camera,
      deltaTime,
      volume,
      elapsedTime,
    });
  },
};
