import { createNeonPath } from "./neonPathFactory.js?v=city-v2";

const pillarGridBounds = {
  minX: -3.3,
  maxX: 3.3,
  minY: -2,
  maxY: 2,
  minZ: -3.3,
  maxZ: 3.3,
};

export default {
  create: () => createNeonPath({

    /*
     * 独立したネオン経路数
     */
    pathCount: 8,

    /*
     * 1経路あたりの最大セグメント数
     */
    maxSegments: 60,
    radius: 0.01,
    glowRadius: 0.025,
    radialSegments: 5,

    /*
     * 長さはshape側でvolumeを利用して制御
     */
    minLength: 0.0,
    maxLength: 1.5,
    bounds: pillarGridBounds,
    color: "#57f6ff",
    coreOpacity: 1,
    glowOpacity: 0.12,
    baseHue: 0.52,

    /*
     * 経路ごとの色相差
     */
    pathHueSpread: 0.8,
    hueSpeed: 0.025,
    volumeHueRange: 0.1,
    saturation: 0.95,
    lightness: 0.62,
  }),

  update({ shape, audio, state, deltaTime, elapsedTime }) {
    const volume = Number.isFinite(audio.volume)
      ? Math.min(1, Math.max(0, audio.volume))
      : 0;

    state.appendTimer ??= 0;

    state.appendTimer += deltaTime;

    /*
     * 更新間隔は固定。
     *
     * 音量が小さくても、
     * 必ず経路更新を行う。
     *
     * これにより無音時は
     * 移動量0の点へ収束できる。
     */
    const appendInterval = 0.04;

    while (state.appendTimer >= appendInterval) {
      shape.appendSegment({
        volume,
        elapsedTime,
      });

      state.appendTimer -= appendInterval;
    }
  },
};
