import * as THREE from "three";

export function createStarCubeField(config = {}) {
  const group = new THREE.Group();

  const maxCubes = config.maxCubes ?? 1200;

  const cubes = [];

  const geometry = new THREE.BoxGeometry(1, 1, 1);

  for (let i = 0; i < maxCubes; i++) {
    const material = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: "#ffffff",
      emissiveIntensity: 1,
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 1,
    });

    const mesh = new THREE.Mesh(geometry, material);

    mesh.visible = false;

    group.add(mesh);

    cubes.push({
      mesh,
      active: false,
      y: 0,
      speed: 0,
      driftX: 0,
      driftZ: 0,
      baseSize: 1,
      sizeVolume: 1,
      volumeSpeedFactor: 1,
      volumeSizeFactor: 1,
      volumeGlowFactor: 1,

      /*
       * 色は全体時間軸を基準にする。
       * 個体差は微小な位相差のみ。
       */
      colorPhase: random(-1, 1),
      volumeWavePhase: Math.random() * Math.PI * 2,
      life: 0,
      maxLife: 10,
    });
  }

  const api = {
    spawn({ volume = 0 } = {}) {
      const cube = cubes.find((c) => !c.active);

      if (!cube) {
        return;
      }

      cube.active = true;

      cube.y = config.minY ?? -8;

      /*
       * 基本速度
       */
      cube.speed = random(config.speedMin ?? 0.3, config.speedMax ?? 1.5);

      /*
       * 音量による速度影響
       */
      cube.volumeSpeedFactor = random(
        config.volumeSpeedEffectMin ?? 0.2,
        config.volumeSpeedEffectMax ?? 2,
      );

      /*
       * 横方向漂い
       */
      cube.driftX = random(-0.25, 0.25);

      cube.driftZ = random(-0.25, 0.25);

      /*
       * サイズ
       */
      cube.baseSize = random(config.sizeMin ?? 0.05, config.sizeMax ?? 0.3);

      cube.sizeVolume = random(
        config.volumeSizeEffectMin ?? 0.2,
        config.volumeSizeEffectMax ?? 2.5,
      );

      cube.volumeSizeFactor = random(0.5, 1.5);

      /*
       * 発光
       */
      cube.volumeGlowFactor = random(
        config.volumeGlowEffectMin ?? 0.3,
        config.volumeGlowEffectMax ?? 2,
      );

      cube.life = 0;

      cube.maxLife = random(config.lifeMin ?? 8, config.lifeMax ?? 16);

      cube.mesh.visible = true;

      cube.mesh.material.opacity = 1;

      cube.mesh.position.set(
        random(config.minX ?? -5, config.maxX ?? 5),
        cube.y,

        random(config.minZ ?? -5, config.maxZ ?? 5),
      );

      cube.mesh.scale.setScalar(cube.baseSize);
    },

    update({ deltaTime, volume, elapsedTime }) {
      /*
       * 全星共通の色時間
       */
      const colorTime = elapsedTime * (config.colorSpeed ?? 0.01);

      for (const cube of cubes) {
        if (!cube.active) {
          continue;
        }

        cube.life += deltaTime;

        /*
         * 音量変化の個体差
         */
        const volumeWave =
          (Math.sin(elapsedTime * 0.2 + cube.volumeWavePhase) + 1) * 0.5;

        /*
         * サイズ
         */
        const size =
          cube.baseSize *
          (1 +
            volume *
              cube.sizeVolume *
              cube.volumeSizeFactor *
              THREE.MathUtils.lerp(0.5, 1.8, volumeWave));

        cube.mesh.scale.setScalar(size);

        /*
         * 速度
         */
        const speed =
          cube.speed *
          (1 +
            volume *
              cube.volumeSpeedFactor *
              THREE.MathUtils.lerp(0.5, 1.8, volumeWave));

        cube.y += speed * deltaTime;

        cube.mesh.position.y = cube.y;

        cube.mesh.position.x += cube.driftX * deltaTime;

        cube.mesh.position.z += cube.driftZ * deltaTime;

        /*
         * 色
         *
         * 全体で同じ時間軸
         * + 微小な個体差
         */
        const hue = (colorTime + cube.colorPhase) % 1;

        /*
         * 明度もゆっくり変化
         * 黒〜白まで含む
         */
        const lightness = THREE.MathUtils.lerp(
          config.colorLightnessMin ?? 0.15,

          config.colorLightnessMax ?? 0.85,

          (Math.sin(colorTime * Math.PI * 2) + 1) * 0.5,
        );

        cube.mesh.material.color.setHSL(
          hue,
          config.colorSaturation ?? 0.9,
          lightness,
        );

        cube.mesh.material.emissive.setHSL(
          hue,
          config.colorSaturation ?? 0.9,
          lightness * 0.8,
        );

        /*
         * 発光
         */
        cube.mesh.material.emissiveIntensity =
          0.5 + volume * cube.volumeGlowFactor;

        /*
         * 消滅フェード
         */
        if (cube.life > cube.maxLife * 0.75) {
          const fade =
            1 - (cube.life - cube.maxLife * 0.75) / (cube.maxLife * 0.25);

          cube.mesh.material.opacity = Math.max(0, fade);
        }

        if (cube.y > (config.maxY ?? 8) || cube.life > cube.maxLife) {
          cube.active = false;

          cube.mesh.visible = false;
        }
      }
    },

    reset() {
      for (const cube of cubes) {
        cube.active = false;

        cube.mesh.visible = false;
      }
    },
  };

  group.userData.shapeApi = api;

  return {
    object3D: group,

    dispose() {
      geometry.dispose();

      for (const cube of cubes) {
        cube.mesh.material.dispose();
      }
    },
  };
}

function random(a, b) {
  return a + Math.random() * (b - a);
}
