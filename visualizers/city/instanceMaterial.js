import * as THREE from "three";

// Keep Three's standard lighting, but allow a different emitted color and
// opacity per instance. A single material can then draw an entire layer.
export function createInstanceMaterial(geometry, capacity, options) {
  const emission = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  emission.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("instanceEmission", emission);

  const material = new THREE.MeshStandardMaterial(options);
  material.onBeforeCompile = (shader) => {
    skipUnlitSurfaces(shader);
    shader.vertexShader = `
      attribute vec4 instanceEmission;
      varying vec4 vEmission;
      ${shader.vertexShader}
    `.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vEmission = instanceEmission;
    `);
    shader.fragmentShader = `
      varying vec4 vEmission;
      ${shader.fragmentShader}
    `.replace("#include <emissivemap_fragment>", `
      totalEmissiveRadiance = vEmission.rgb;
      diffuseColor.a *= vEmission.a;
    `);
  };
  return { material, emission };
}

// Update just the occupied prefix. There may be several simulation steps
// before Three uploads a frame, so discard any superseded range first.
export function uploadInstances(attribute, count) {
  attribute.clearUpdateRanges();
  if (!count) return;
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

// City uses the unmodified Three.js standard BRDF, with neither shadows
// nor clearcoat. A light behind the surface or outside its range contributes
// zero, so skip evaluating its specular and diffuse terms.
export function skipUnlitSurfaces(shader) {
  const lighting = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
    "vec3 irradiance = dotNL * directLight.color;",
    `if (!directLight.visible || dotNL <= 0.0) return;
     vec3 irradiance = dotNL * directLight.color;`,
  );
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <lights_physical_pars_fragment>", lighting,
  );
}
