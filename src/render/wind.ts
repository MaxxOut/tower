import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from 'three';

/**
 * Shared wind (like train_station, simpler): constant sway + gusts as waves running across the world.
 * Grass, plants and ivy share the same uniforms; strength depends on weather (`setWind`).
 */
export const windUniforms = {
  uWindTime: { value: 0 },
  /** Wind strength: ~0.5 clear … ~1.6 rain. */
  uWindStrength: { value: 0.5 },
};

let target = 0.5;

/** Once per frame: time and smooth strength transition toward the weather's. */
export function updateWind(time: number, dt: number): void {
  windUniforms.uWindTime.value = time;
  const s = windUniforms.uWindStrength;
  s.value += (target - s.value) * Math.min(1, dt * 0.8);
}

export function setWindStrength(strength: number): void {
  target = strength;
}

/** GLSL: offset of a point at height `h` above the root at world point `world` (wind blows diagonally). */
export const WIND_GLSL = /* glsl */ `
  uniform float uWindTime;
  uniform float uWindStrength;
  vec2 windOffset(vec3 world, float h) {
    vec2 dir = normalize(vec2(1.0, 0.45));
    // Gust is a wave running downwind: you can see the crests move across the grass.
    float wave = sin(dot(world.xz, dir) * 1.3 - uWindTime * 2.2);
    float gust = pow(0.5 + 0.5 * wave, 3.0) * uWindStrength;
    float sway = sin(uWindTime * 1.9 + world.x * 2.1 + world.z * 1.7) * (0.25 + 0.35 * uWindStrength);
    float jitter = cos(uWindTime * 1.3 + world.x * 1.3 - world.z * 2.3) * 0.15 * uWindStrength;
    vec2 side = vec2(-dir.y, dir.x);
    return (dir * (sway * 0.6 + gust * 1.4) + side * jitter) * h;
  }
`;

/**
 * Attach wind to a material (InstancedMesh or a regular mesh).
 * `fromY`: strength grows with height above the object's origin (plants); otherwise a uniform
 * flutter (ivy on a wall). `strength`: offset scale.
 */
export function windDriven(
  material: MeshStandardMaterial,
  { strength, fromY }: { strength: number; fromY: boolean },
): MeshStandardMaterial {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = `${WIND_GLSL}\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 windWorld = modelMatrix * mvPosition;
      float windH = ${fromY ? 'max(mvPosition.y, 0.0)' : '1.0'};
      windWorld.xz += windOffset(windWorld.xyz, windH * windH * ${strength.toFixed(4)} + windH * ${(strength * 0.3).toFixed(4)});
      mvPosition = viewMatrix * windWorld;
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => `wind-${strength}-${fromY}`;
  return material;
}
