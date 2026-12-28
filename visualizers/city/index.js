import { CameraController } from "./cameraController.js";
import { LightController } from "./lightController.js";
import { SceneRenderer } from "./sceneRenderer.js";
import pillars from "./attackPillarGrid.js";
import neon from "./volumeNeonPath.js";
import boxes from "./attackOpenBoxField.js";
import stars from "./volumeStarCube.js";

// City shares the application's analysis and animation loop.
export function createVisualizer(mount) {
  const camera = new CameraController({ speed: 0.3 });
  const renderer = new SceneRenderer(mount, camera);
  const lights = new LightController(renderer.scene);
  const layers = [];
  let elapsedTime = 0;

  function dispose() {
    for (const layer of layers) layer.dispose();
    lights.destroy();
    renderer.destroy();
  }

  try {
    for (const definition of [pillars, neon, boxes, stars]) {
      const { object3D, dispose } = definition.create();
      renderer.scene.add(object3D);
      layers.push({
        shape: object3D.userData.shapeApi,
        state: {},
        update: definition.update,
        dispose,
      });
    }
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    update(audio, deltaTime) {
      elapsedTime += deltaTime;
      camera.update(elapsedTime, deltaTime, audio.attackTriggered);
      lights.update(elapsedTime);
      for (const { shape, state, update } of layers) {
        update({ shape, state, audio, deltaTime, elapsedTime });
      }
      renderer.render(deltaTime);
    },
    dispose,
  };
}
