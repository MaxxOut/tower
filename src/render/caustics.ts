import { Color, type MeshLambertMaterial, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three';

/**
 * Caustics: moving light glints on the seabed and the underwater part of the slab.
 * Procedural in the shader (after "Tileable Water Caustic" by Dave Hoskins), no textures.
 * Appended to a stock material at the end of the shader: normal lighting, then water depth and glints on top.
 * Computed only under water (above it the glints are zero anyway).
 */
export const causticUniforms = {
  uCausticTime: { value: 0 },
  /** Glint strength: 0 = off (night or setting), ~1 = clear day. */
  uCausticStrength: { value: 1 },
  /** Water body color: underwater parts fade into it with depth (otherwise the seabed looks "above" the water). */
  uDeepColor: { value: new Color('#5E9A9C') },
};

/** Water level: no glints are drawn above it. */
const WATER_Y = '0.0';

const GLSL = /* glsl */ `
  uniform float uCausticTime;
  uniform float uCausticStrength;
  uniform vec3 uDeepColor;
  varying vec3 vCausticPos;

  float causticPattern(vec2 uv, float time) {
    vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
    vec2 i = p;
    float c = 1.0;
    const float inten = 0.005;
    for (int n = 0; n < 4; n++) {
      float t = time * (1.0 - (3.5 / float(n + 1)));
      i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
      c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
    }
    c /= 4.0;
    c = 1.17 - pow(c, 1.4);
    return pow(abs(c), 8.0);
  }
`;

export function addCaustics(material: MeshStandardMaterial | MeshLambertMaterial, scale = 0.5): void {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, causticUniforms);
    shader.vertexShader = `varying vec3 vCausticPos;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vCausticPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );
    // First the water "eats" color with depth, then glints go on top (otherwise they drown in the depth).
    shader.fragmentShader = `${GLSL}
${shader.fragmentShader}`.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
      {
        float under = step(vCausticPos.y, ${WATER_Y} - 0.02);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uDeepColor, clamp(-vCausticPos.y * 0.45, 0.0, 0.5) * under);
        float edgeFade = 1.0 - smoothstep(5.0, 10.0, length(vCausticPos.xz));
        float k = uCausticStrength * under * edgeFade;
        if (k > 0.001) {
          // On vertical walls the pattern also varies with height, otherwise it stretches into stripes.
          vec2 uv = vCausticPos.xz + vCausticPos.y * vec2(0.8, 0.5);
          float c = causticPattern(uv * ${scale.toFixed(3)}, uCausticTime * 0.5);
          c += causticPattern(uv * ${(scale * 1.7).toFixed(3)} + 3.1, uCausticTime * 0.37) * 0.5;
          gl_FragColor.rgb += vec3(0.85, 1.0, 1.0) * min(c, 1.5) * 0.45 * k;
        }
      }`,
    );
  };
  // Different onBeforeCompile with the same code share a program; the key marks "with caustics".
  material.customProgramCacheKey = () => `caustics-${scale}`;
}
