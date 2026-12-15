import * as THREE from "three";
import { createRng } from "./rng.js";

const PARTICLE_COUNT = 640;
const PARTICLE_SPAN_Z = 104;
const PARTICLE_FRONT_Z = 8;

/**
 * Soft out-of-focus atmospheric motes drifting through the corridor volume,
 * wrapping seamlessly around the camera Z range on the GPU.
 */
export class ParticleField {
  constructor(scene, particleTexture, sharedUniforms) {
    const rng = createRng(7391);
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const colors = new Float32Array(PARTICLE_COUNT * 3);
    const sizes = new Float32Array(PARTICLE_COUNT);
    const alphas = new Float32Array(PARTICLE_COUNT);
    const phases = new Float32Array(PARTICLE_COUNT * 3);

    const palette = [
      new THREE.Color(0xffe3b3), // warm firefly amber-cream
      new THREE.Color(0xb8d4ff), // luminous lunar blue
      new THREE.Color(0xf2ccff), // glowing soft orchid
      new THREE.Color(0xcdfae2), // bioluminescent dew mint
    ];

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      // Spread across corridor + surrounding dark margin
      const x = (rng() * 2 - 1) * 5.6;
      const y = 0.18 + Math.pow(rng(), 0.85) * 3.6;
      const z = rng() * PARTICLE_SPAN_Z;

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      const size = 0.06 + Math.pow(rng(), 1.55) * 0.36;
      sizes[i] = size;

      // Larger bokeh discs stay softer while smaller firefly motes glow crisper
      const sizeNorm = (size - 0.06) / 0.36;
      const alpha = THREE.MathUtils.lerp(0.44, 0.09, sizeNorm * 0.68 + rng() * 0.32);
      alphas[i] = THREE.MathUtils.clamp(alpha, 0.07, 0.44);

      phases[i * 3] = rng() * Math.PI * 2;
      phases[i * 3 + 1] = rng() * Math.PI * 2;
      phases[i * 3 + 2] = 0.55 + rng() * 0.9;

      const col = palette[Math.floor(rng() * palette.length)];
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 3));

    this.uniforms = {
      uTime: sharedUniforms.uTime,
      uDriftScale: sharedUniforms.uWindStrength,
      uCameraZ: { value: 0 },
      uFade: { value: 0 },
      uCursorLightPos: { value: new THREE.Vector3(-1.1, 2.6, -10) },
      uEmberLightPos: { value: new THREE.Vector3(1.4, 2.4, -24) },
    };

    const material = new THREE.PointsMaterial({
      size: 1.0,
      map: particleTexture,
      vertexColors: true,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    material.customProgramCacheKey = () => "dreamscape-particles-v2";

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uDriftScale = this.uniforms.uDriftScale;
      shader.uniforms.uCameraZ = this.uniforms.uCameraZ;
      shader.uniforms.uFade = this.uniforms.uFade;
      shader.uniforms.uCursorLightPos = this.uniforms.uCursorLightPos;
      shader.uniforms.uEmberLightPos = this.uniforms.uEmberLightPos;

      shader.vertexShader =
        `uniform float uTime;
        uniform float uDriftScale;
        uniform float uCameraZ;
        uniform float uFade;
        uniform vec3 uCursorLightPos;
        uniform vec3 uEmberLightPos;
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 aPhase;
        varying float vParticleAlpha;
        varying float vGlowIntensity;\n` + shader.vertexShader;

      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float spanZ = ${PARTICLE_SPAN_Z.toFixed(1)};
        float frontZ = ${PARTICLE_FRONT_Z.toFixed(1)};
        float worldZ = uCameraZ + frontZ - mod( uCameraZ + frontZ - transformed.z, spanZ );
        float driftT = uTime * aPhase.z * uDriftScale;
        transformed.x += sin( driftT * 0.42 + aPhase.x ) * 0.45 + cos( driftT * 0.19 + aPhase.y ) * 0.22;
        transformed.y += sin( driftT * 0.35 + aPhase.y ) * 0.26 + cos( driftT * 0.62 + aPhase.x ) * 0.12;
        transformed.z = worldZ + sin( driftT * 0.28 + aPhase.x + aPhase.y ) * 0.65;`
      );

      shader.vertexShader = shader.vertexShader.replace(
        "#include <logdepthbuf_vertex>",
        `vec3 pWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        float dCursorSq = dot( pWorldPos - uCursorLightPos, pWorldPos - uCursorLightPos );
        float dEmberSq = dot( pWorldPos - uEmberLightPos, pWorldPos - uEmberLightPos );
        float cursorProx = exp( -dCursorSq / 14.0 );
        float emberProx = exp( -dEmberSq / 18.0 );
        float pulse = 0.72 + 0.28 * sin( uTime * 1.7 + aPhase.x * 3.1 + aPhase.y );
        vGlowIntensity = pulse * ( 1.0 + cursorProx * 1.95 + emberProx * 1.2 );

        gl_PointSize = clamp( gl_PointSize * aSize * ( 1.0 + 0.38 * cursorProx + 0.18 * emberProx ), 1.0, 112.0 );
        float nearFade = smoothstep( 0.55, 2.8, -mvPosition.z );
        float relZ = transformed.z - uCameraZ;
        float wrapFade = smoothstep( -95.0, -76.0, relZ ) * ( 1.0 - smoothstep( 2.5, 8.0, relZ ) );
        vParticleAlpha = aAlpha * ( 1.1 + 0.65 * cursorProx + 0.35 * emberProx ) * nearFade * wrapFade * uFade;
        #include <logdepthbuf_vertex>`
      );

      shader.fragmentShader =
        `varying float vParticleAlpha;\nvarying float vGlowIntensity;\n` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 pUv = gl_PointCoord - vec2( 0.5 );
        float pRad = length( pUv ) * 2.0;
        float glowCore = exp( -pRad * pRad * 9.5 );
        float glowHalo = exp( -pRad * pRad * 2.4 );
        diffuseColor.rgb *= ( 1.45 + 1.85 * glowCore + 0.65 * glowHalo ) * vGlowIntensity;
        diffuseColor.a *= vParticleAlpha;`
      );
    };

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  update(cameraZ, fadeProgress, cursorLightPos, emberLightPos) {
    this.uniforms.uCameraZ.value = cameraZ;
    this.uniforms.uFade.value = fadeProgress;
    if (cursorLightPos) this.uniforms.uCursorLightPos.value.copy(cursorLightPos);
    if (emberLightPos) this.uniforms.uEmberLightPos.value.copy(emberLightPos);
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

const STREAK_COUNT = 110;
const STREAK_SPAN_Z = 76;
const STREAK_FRONT_Z = 4;

/**
 * Barely-visible gossamer dust streaks that elongate gently with forward scroll speed.
 */
export class DustStreaks {
  constructor(scene) {
    const rng = createRng(9917);
    const basePositions = new Float32Array(STREAK_COUNT * 2 * 3);
    const ends = new Float32Array(STREAK_COUNT * 2);
    const seeds = new Float32Array(STREAK_COUNT * 2);

    for (let i = 0; i < STREAK_COUNT; i++) {
      const side = rng() < 0.5 ? -1 : 1;
      const x = side * (0.9 + rng() * 3.8);
      const y = 0.45 + rng() * 2.85;
      const z = rng() * STREAK_SPAN_Z;
      const seed = rng() * Math.PI * 2;

      for (let v = 0; v < 2; v++) {
        const idx = (i * 2 + v) * 3;
        basePositions[idx] = x;
        basePositions[idx + 1] = y;
        basePositions[idx + 2] = z;
        ends[i * 2 + v] = v; // 0 = head, 1 = trailing tail
        seeds[i * 2 + v] = seed;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(basePositions, 3));
    geometry.setAttribute("aTail", new THREE.BufferAttribute(ends, 1));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

    this.uniforms = {
      uCameraZ: { value: 0 },
      uSpeedNorm: { value: 0 },
      uFade: { value: 0 },
      uFogDensity: { value: 0.023 },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uCameraZ;
        uniform float uSpeedNorm;
        uniform float uFade;
        uniform float uFogDensity;
        attribute float aTail;
        attribute float aSeed;
        varying float vAlpha;

        void main() {
          float spanZ = ${STREAK_SPAN_Z.toFixed(1)};
          float frontZ = ${STREAK_FRONT_Z.toFixed(1)};
          float worldZ = uCameraZ + frontZ - mod( uCameraZ + frontZ - position.z, spanZ );
          float streakLen = 0.04 + uSpeedNorm * 0.95;
          vec3 pos = vec3( position.x, position.y, worldZ + aTail * streakLen );
          vec4 mvPosition = modelViewMatrix * vec4( pos, 1.0 );
          gl_Position = projectionMatrix * mvPosition;

          float depth = -mvPosition.z;
          float fogFactor = exp( - ( uFogDensity * depth ) * ( uFogDensity * depth ) );
          float nearFade = smoothstep( 0.8, 3.2, depth );
          float pulse = 0.65 + 0.35 * sin( aSeed + worldZ * 0.1 );
          vAlpha = ( 1.0 - aTail ) * uSpeedNorm * 0.13 * fogFactor * nearFade * pulse * uFade;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;

        void main() {
          if ( vAlpha <= 0.001 ) discard;
          gl_FragColor = vec4( 0.78, 0.87, 1.0, vAlpha );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.lines = new THREE.LineSegments(geometry, material);
    this.lines.frustumCulled = false;
    scene.add(this.lines);
  }

  update(cameraZ, speedNorm, fadeProgress, fogDensity) {
    this.uniforms.uCameraZ.value = cameraZ;
    this.uniforms.uSpeedNorm.value = speedNorm;
    this.uniforms.uFade.value = fadeProgress;
    this.uniforms.uFogDensity.value = fogDensity;
  }

  dispose() {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}
