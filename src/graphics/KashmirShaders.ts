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
    uSkyColor: { value: new THREE.Color(0xf28b78) },
    uDeepColor: { value: new THREE.Color(0x0b3954) },
    uSunDir: { value: new THREE.Vector3(-0.62, 0.22, -0.75).normalize() },
    uShikaraPos: { value: new THREE.Vector3(1025, 0, -165) },
    uSnowAmount: { value: 0.38 },
    uRainWet: { value: 0.0 },
    uWindowGlow: { value: 0.82 },
  };
}

/**
 * Iconic GTA: Vice City sunset sky dome (warm peach/gold horizon -> coral-pink -> twilight violet/navy zenith + solar disc)
 */
export function createViceSunsetSkyMaterial(uSunDir: { value: THREE.Vector3 }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir,
      uSunsetAmount: { value: 1.0 },
      uNightAmount: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uSunsetAmount;
      uniform float uNightAmount;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir + vec3(1e-5));
        float h = clamp(d.y, -0.2, 1.0);

        // Daylight sky
        vec3 dayHoriz = vec3(0.70, 0.85, 0.96);
        vec3 dayZenith = vec3(0.24, 0.54, 0.86);
        vec3 dayCol = mix(dayHoriz, dayZenith, smoothstep(0.0, 0.68, h));

        // Vice City Kashmir Sunset sky
        vec3 sunHoriz = vec3(1.0, 0.66, 0.36);
        vec3 sunPink = vec3(0.88, 0.35, 0.56);
        vec3 sunPurple = vec3(0.32, 0.21, 0.48);
        vec3 sunZenith = vec3(0.09, 0.14, 0.32);
        vec3 sunsetCol = mix(sunHoriz, sunPink, smoothstep(-0.02, 0.16, h));
        sunsetCol = mix(sunsetCol, sunPurple, smoothstep(0.14, 0.38, h));
        sunsetCol = mix(sunsetCol, sunZenith, smoothstep(0.36, 0.78, h));

        // Night sky
        vec3 nightCol = mix(vec3(0.05, 0.08, 0.18), vec3(0.02, 0.03, 0.08), smoothstep(0.0, 0.6, h));

        vec3 col = mix(dayCol, sunsetCol, uSunsetAmount);
        col = mix(col, nightCol, uNightAmount);

        // Glowing setting sun orb & atmospheric haze halo
        float sunDot = max(dot(d, normalize(uSunDir + vec3(1e-5))), 0.0);
        float sunHalo = pow(max(0.0001, sunDot), 10.0) * 0.45;
        float sunDisc = smoothstep(0.9965, 0.999, sunDot);
        col += vec3(1.0, 0.72, 0.35) * sunHalo * (1.0 - uNightAmount * 0.85);
        col = mix(col, vec3(1.0, 0.92, 0.76), sunDisc * (1.0 - uNightAmount));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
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

        // Specular sun sparkle (crisp shimmer without large white flare)
        vec3 halfV = normalize(uSunDir + viewDir + vec3(1e-5));
        float spec = pow(max(dot(n, halfV), 0.0), 140.0);

        // Subtle expanding Shikara wake rings near active boat/watercraft
        float dShikara = length(vWorld.xz - uShikaraPos.xz);
        float wakeMask = smoothstep(20.0, 2.5, dShikara);
        float wakeRing = max(0.0, sin(dShikara * 1.45 - uTime * 5.8)) * wakeMask * 0.16;

        // Subtle organic Dal Lake caustic shimmer without UV seam bands
        float shimmerNoise = max(0.0, sin(vWorld.x * 0.35 + uTime * 1.6) * cos(vWorld.z * 0.32 - uTime * 1.2));
        float foam = clamp(wakeRing + shimmerNoise * 0.07, 0.0, 0.45);

        // Reflected sky, Zabarwan horizon tint & specular sunlight
        vec3 col = mix(uDeepColor, uSkyColor * 1.06, clamp(fresnel * 0.85 + 0.14, 0.0, 1.0));
        col += vec3(1.0, 0.92, 0.74) * spec * 0.65;
        col = mix(col, vec3(0.92, 0.97, 1.0), foam * 0.45);

        gl_FragColor = vec4(col, 0.94);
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
