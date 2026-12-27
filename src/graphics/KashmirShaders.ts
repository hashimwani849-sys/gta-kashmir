import * as THREE from 'three';

/**
 * Custom GLSL shaders & onBeforeCompile material enhancers for Kashmir World visuals:
 * - Dal Lake & Jhelum water shader with wind ripples, Fresnel reflections, shoreline foam & wake rings
 * - Foliage wind sway + instanced lakeside reed/grass tufts
 * - Gulmarg snow accumulation shader driven by weather state
 * - Wet-asphalt specular sheen for Kashmir rainstorms
 * - Lit interior window parallax glow for Srinagar buildings (dims during PDD blackouts)
 */

export interface KashmirShaderUniforms {
  uTime: { value: number };
  uSkyColor: { value: THREE.Color };
  uDeepColor: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uShikaraPos: { value: THREE.Vector3 };
  uSnowAmount: { value: number };
  uRainWet: { value: number };
  uWindowGlow: { value: number };
}

export function createKashmirShaderUniforms(): KashmirShaderUniforms {
  return {
    uTime: { value: 0 },
    uSkyColor: { value: new THREE.Color(0x93c5fd) },
    uDeepColor: { value: new THREE.Color(0x0c4a6e) },
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.38).normalize() },
    uShikaraPos: { value: new THREE.Vector3(1025, 0, -165) },
    uSnowAmount: { value: 0.38 },
    uRainWet: { value: 0.0 },
    uWindowGlow: { value: 0.65 },
  };
}

export function createDalLakeWaterMaterial(u: KashmirShaderUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: u.uTime,
      uSkyColor: u.uSkyColor,
      uDeepColor: u.uDeepColor,
      uSunDir: u.uSunDir,
      uShikaraPos: u.uShikaraPos,
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float swell = sin(wp.x * 0.14 + uTime * 1.4) * 0.045 + cos(wp.z * 0.18 - uTime * 1.1) * 0.04;
        wp.y += swell;
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSkyColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSunDir;
      uniform vec3 uShikaraPos;
      varying vec3 vWorld;
      varying vec2 vUv;

      void main() {
        // Two-octave wind-driven capillary ripples
        float w1 = sin(vWorld.x * 0.24 + uTime * 1.7) * cos(vWorld.z * 0.21 + uTime * 1.3);
        float w2 = sin((vWorld.x + vWorld.z) * 0.52 - uTime * 2.4) * 0.45;
        vec3 n = normalize(vec3((w1 + w2) * 0.13, 1.0, (w1 - w2) * 0.13) + vec3(1e-5));
        vec3 viewDir = normalize((cameraPosition - vWorld) + vec3(1e-5));
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.4);

        // Specular sun sparkle
        vec3 halfV = normalize(uSunDir + viewDir + vec3(1e-5));
        float spec = pow(max(dot(n, halfV), 0.0), 96.0);

        // Expanding Shikara wake rings near active boat/watercraft
        float dShikara = length(vWorld.xz - uShikaraPos.xz);
        float wakeMask = smoothstep(26.0, 2.0, dShikara);
        float wakeRing = max(0.0, sin(dShikara * 1.65 - uTime * 6.5)) * wakeMask * 0.45;

        // Shoreline & shallow-reed foam band near Jhelum banks and Dal ghats
        float bankRipple = smoothstep(0.06, 0.0, abs(vUv.x - 0.5) - 0.46) + smoothstep(0.06, 0.0, abs(vUv.y - 0.5) - 0.46);
        float foamNoise = 0.5 + 0.5 * sin(vWorld.x * 0.9 + uTime * 2.1) * cos(vWorld.z * 0.85 - uTime * 1.6);
        float foam = clamp(wakeRing + bankRipple * foamNoise * 0.35, 0.0, 0.72);

        // Subtle reflected warm saffron/mountain horizon tint
        vec3 col = mix(uDeepColor, uSkyColor * 1.08, clamp(fresnel * 0.88 + 0.12, 0.0, 1.0));
        col += vec3(1.0, 0.92, 0.74) * spec * 1.15;
        col = mix(col, vec3(0.92, 0.97, 1.0), foam * 0.65);

        gl_FragColor = vec4(col, 0.93 - bankRipple * 0.18);
      }
    `,
    transparent: true,
  });
}

export function applyWindSway(
  mat: THREE.MeshStandardMaterial,
  uTime: { value: number },
  amp = 0.22,
  key = 'kashmir-wind-v1'
) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader =
      `uniform float uTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float swayH = clamp(position.y * 0.38, 0.0, 1.5);
        transformed.x += sin(uTime * 1.85 + position.y * 0.7 + position.z * 0.4) * ${amp.toFixed(3)} * swayH;
        transformed.z += cos(uTime * 1.45 + position.x * 0.5) * ${(amp * 0.65).toFixed(3)} * swayH;
        `
      );
  };
}

export function applyGulmargSnowShader(
  mat: THREE.MeshStandardMaterial,
  uSnowAmount: { value: number }
) {
  mat.customProgramCacheKey = () => 'kashmir-gulmarg-snow-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSnowAmount = uSnowAmount;
    shader.vertexShader =
      `varying vec3 vWorldPosSnow;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #include <worldpos_vertex>
        vWorldPosSnow = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );
    shader.fragmentShader =
      `uniform float uSnowAmount;\nvarying vec3 vWorldPosSnow;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float elevSnow = smoothstep(22.0, 56.0, vWorldPosSnow.y);
        float snowLine = clamp(elevSnow + (uSnowAmount - 0.35) * 0.75, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), snowLine * 0.85);
        `
      );
  };
}

export function applyWetAsphaltShader(
  mat: THREE.MeshStandardMaterial,
  uRainWet: { value: number },
  uTime: { value: number }
) {
  mat.customProgramCacheKey = () => 'kashmir-wet-asphalt-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRainWet = uRainWet;
    shader.uniforms.uTime = uTime;
    shader.vertexShader =
      `varying vec3 vRoadWorld;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #include <worldpos_vertex>
        vRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        `
      );
    shader.fragmentShader =
      `uniform float uRainWet;\nuniform float uTime;\nvarying vec3 vRoadWorld;\n` +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        float puddle = smoothstep(-0.15, 0.45, sin(vRoadWorld.x * 0.19) * cos(vRoadWorld.z * 0.21));
        roughnessFactor = mix(roughnessFactor, mix(0.28, 0.07, puddle), uRainWet);
        `
      );
  };
}

export function applyWindowParallaxGlowShader(
  mat: THREE.MeshStandardMaterial,
  uWindowGlow: { value: number }
) {
  mat.customProgramCacheKey = () => 'kashmir-window-parallax-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindowGlow = uWindowGlow;
    shader.vertexShader =
      `varying vec3 vBldgWorld;\nvarying vec3 vBldgNormal;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #include <worldpos_vertex>
        vBldgWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vBldgNormal = normalize(mat3(modelMatrix) * objectNormal);
        `
      );
    shader.fragmentShader =
      `uniform float uWindowGlow;\nvarying vec3 vBldgWorld;\nvarying vec3 vBldgNormal;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float sideFace = 1.0 - abs(vBldgNormal.y);
        float wx = step(0.42, fract((vBldgWorld.x + vBldgWorld.z) * 0.28));
        float wy = step(0.45, fract(vBldgWorld.y * 0.34));
        float winSeed = fract(sin(floor((vBldgWorld.x + vBldgWorld.z) * 0.28) * 12.98 + floor(vBldgWorld.y * 0.34) * 78.23) * 43758.5);
        float lit = wx * wy * step(0.48, winSeed) * sideFace * step(1.6, vBldgWorld.y);
        vec3 roomCol = mix(vec3(1.0, 0.72, 0.35), vec3(0.45, 0.85, 1.0), step(0.84, winSeed));
        totalEmissiveRadiance += roomCol * lit * uWindowGlow * 0.68;
        `
      );
  };
}
