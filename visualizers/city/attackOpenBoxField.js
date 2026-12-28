import { createOpenBoxField } from "./openBoxFieldFactory.js";

const fieldBounds = {
  minX: -3.5,
  maxX: 3.5,
  minZ: -3.5,
  maxZ: 3.5,
};

export default {
  create: () => createOpenBoxField({

    /*
     * 同時に保持できる最大数。
     */
    maxBoxes: 72,
    bounds: fieldBounds,

    /*
     * 1アタックごとの出現確率。
     */
    spawnProbability: 0.1,

    /*
     * 1回のアタックで生成する数。
     */
    countMin: 3,
    countMax: 8,

    /*
     * 正方形の辺の長さ。
     */
    sizeMin: 3,
    sizeMax: 6,

    /*
     * 高さ。
     */
    heightMin: 0.0002,
    heightMax: 0.8,

    /**
     * 表示される高さ
     */
    positionYMin: -4,
    positionYMax: 4,

    /*
     * 「次のアタックで消える」型になる確率。
     * 残りは「徐々に高さ0」型。
     */
    vanishOnNextAttackChance: 0.45,

    /*
     * 高さ0になるまでの時間。
     */
    shrinkDurationMin: 0.8,
    shrinkDurationMax: 2.4,

    /*
     * 見た目
     */
    color: "#ff0000",
    emissive: "#ff0000",
    emissiveIntensity: 0.01,
    roughness: 0.9,
    metalness: 0.0,
    transparent: false,
    opacity: 1,
  }),

  update({ shape, audio, deltaTime }) {
    const volume = Number.isFinite(audio.volume)
      ? Math.min(1, Math.max(0, audio.volume))
      : 0;

    const lowAttack = Number.isFinite(audio.lowAttack)
      ? Math.min(1, Math.max(0, audio.lowAttack))
      : 0;

    shape.updateBoxes({
      deltaTime,
    });

    if (audio.lowAttackTriggered !== true) {
      return;
    }

    const responseStrength = Math.max(volume, lowAttack * 0.75);

    shape.triggerBurst({
      responseStrength,
    });
  },
};
