import { createPillarGrid } from "./pillarGridFactory.js?v=city-v2";

export default {
  create: () => createPillarGrid({
    columns: 40,
    rows: 40,
    cellWidth: 0.1,
    cellDepth: 0.1,
    spacing: 0.15,
    minHeight: 0,
    baseHeight: 0,
    color: "#101010",
    roughness: 0.18,
    metalness: 0.65,
    emissive: "#000000",
    emissiveIntensity: 0,
    flashOpacity: 1,
    pillarLightCount: 8,
    pillarLightColor: "#ffffff",
    pillarLightIntensity: 800,
    pillarLightDistance: 2.6,
    pillarLightDecay: 2,
    pillarLightFadeDecay: 0.4,
    pillarLightYRatio: 0,
  }),

  update({ shape, audio, deltaTime }) {
    const volume = Number.isFinite(audio.volume)
      ? Math.min(1, Math.max(0, audio.volume))
      : 0;

    const lowAttack = Number.isFinite(audio.lowAttack)
      ? Math.min(1, Math.max(0, audio.lowAttack))
      : 0;

    shape.decayHeights({
      deltaTime,
      decay: 0.99,
    });

    shape.decayFlashes({
      deltaTime,

      /*
       * 内部のエネルギー値。
       * 最後の尾を残すため、
       * 極端には小さくしない。
       */
      decay: 0.93,

      /*
       * 周囲を照らすPointLightは
       * より速く暗くする。
       */
      lightDecay: 0.82,
      cutoff: 0.0005,
    });

    /*
     * アタック判定そのものは
     * AudioAnalyserが行う。
     */
    if (audio.lowAttackTriggered) {
      /*
       * ビジュアライザーでは、
       * 解析済みの強度を表示へ変換するだけ。
       */
      const responseStrength = Math.max(volume, lowAttack * 0.75);

      const pillarCount = Math.max(
        1,
        Math.floor(shape.columns * shape.rows * responseStrength * 0.01),
      );

      shape.burstRandom({
        count: pillarCount,
        height: 0.8 + responseStrength * 4,
        scatter: 0.3,
        flash: 1,
        lightIntensity: 1000,
        lightDistance: 2.6,
      });
    }
    shape.commitFlashes();
  },
};
