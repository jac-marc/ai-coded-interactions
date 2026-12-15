import * as THREE from "three";
import { createRng, hashCoords } from "./rng.js";

export const CORRIDOR_CONFIG = {
  sliceDepth: 1.0,
  behindSlices: 12,
  aheadSlices: 208,
  totalSlices: 220, // 220-unit active corridor window
  bladesPerSlice: 180, // 39,600 total grass instances
  maxTravel: 2400,
};

/**
 * Subtle organic ground contour along the corridor so banks frame a gentle hollow path.
 */
export function sampleGroundY(x, z) {
  const bankLift = Math.max(0, Math.abs(x) - 0.8) * 0.045;
  const wave =
    Math.sin(z * 0.11 + x * 0.37) * 0.045 +
    Math.cos(z * 0.23 - x * 0.41) * 0.025;
  return bankLift + wave;
}

/**
 * Samples lateral X position across the ~8.8-unit corridor:
 * denser short grass carpet down the center, lush tall banks on both sides.
 */
function sampleGrassX(rng) {
  if (rng() < 0.25) {
    return (rng() * 2 - 1) * 0.82;
  }
  const side = rng() < 0.5 ? -1 : 1;
  // Flanking banks concentrating around |x| ~ 0.9..3.0 and fading gently toward 4.5
  const bank = 0.78 + (rng() + rng()) * 1.42 + Math.pow(rng(), 2.2) * 1.0;
  return side * bank;
}

/**
 * Builds a 4-segment tapered curved grass blade BufferGeometry (base at y=0, tip at y=1).
 */
function buildGrassGeometry() {
  const segments = 4;
  const baseWidth = 0.088;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const widthScale = 1 - 0.68 * Math.pow(t, 1.55);
    const halfW = (baseWidth * widthScale) * 0.5;
    const y = t;
    const archZ = -0.15 * t * t;

    // Slight forward + upward normal so blades catch overhead & traveling point lights
    const ny = 0.38 + 0.34 * t;
    const nz = 0.92;
    const invLen = 1 / Math.hypot(ny, nz);

    positions.push(-halfW, y, archZ, halfW, y, archZ);
    normals.push(0, ny * invLen, nz * invLen, 0, ny * invLen, nz * invLen);
    uvs.push(0, t, 1, t);

    if (i < segments) {
      const row = i * 2;
      indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * Creates grass material with world-anchored GPU wind sway injected via onBeforeCompile.
 */
function createGrassMaterial(grassTexture, sharedUniforms) {
  const material = new THREE.MeshStandardMaterial({
    map: grassTexture,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
    alphaTest: 0.32,
  });

  material.customProgramCacheKey = () => "dreamscape-grass-wind-v2";

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;

    shader.vertexShader =
      `uniform float uTime;\nuniform float uWindStrength;\nvarying float vBladeHeight;\n` +
      shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vBladeHeight = uv.y;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        mvPosition = batchingMatrix * mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        vec3 instRoot = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
        float instHeight = length( instanceMatrix[1].xyz );
      #else
        vec3 instRoot = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        float instHeight = 1.0;
      #endif
      float windWave = sin( uTime * 1.45 + instRoot.x * 0.72 + instRoot.z * 0.28 )
                     + sin( uTime * 2.75 + instRoot.x * 1.55 - instRoot.z * 0.62 ) * 0.35;
      float bend = pow( vBladeHeight, 1.65 );
      float heightFactor = smoothstep( 0.16, 1.15, instHeight );
      float heightScale = mix( 0.18, 1.15, pow( heightFactor, 1.35 ) );
      float sideExposure = mix( 0.26, 1.15, smoothstep( 0.38, 1.6, abs( instRoot.x ) ) );
      float swayAmt = windWave * bend * 0.115 * heightScale * sideExposure * uWindStrength;
      mvPosition.x += swayAmt * 0.88;
      mvPosition.z += swayAmt * 0.42;
      mvPosition.y -= abs( swayAmt ) * 0.16 * bend;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`
    );

    shader.fragmentShader = `varying float vBladeHeight;\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * ( 0.015 + 0.068 * pow( vBladeHeight, 2.0 ) );`
    );
  };

  return material;
}

const FLOWER_SPECIES = [
  {
    id: "daisy",
    textureKey: "slender",
    baseHeight: 0.62,
    slotsPerSlice: 4,
    petalCount: 10,
    petalLength: 0.145,
    petalWidth: 0.04,
    petalPitch: 0.2,
    petalCup: 0.008,
    petalArch: 0.014,
    petalDroop: 0.014,
    centerRadius: 0.036,
    stemBend: 0.035,
    stemLean: 0.048,
    bloomTilt: 0.44,
    scaleRange: [0.72, 1.3],
    stemStretchRange: [0.5, 1.95],
    centerColor: 0xe6ad2c,
    palette: [0xf7f9ff, 0xeef3ff, 0xfff8ef, 0xfcf2f7],
  },
  {
    id: "cosmos",
    textureKey: "cosmos",
    baseHeight: 0.84,
    slotsPerSlice: 4,
    petalCount: 6,
    petalLength: 0.172,
    petalWidth: 0.114,
    petalPitch: 0.26,
    petalCup: 0.014,
    petalArch: 0.018,
    petalDroop: 0.018,
    centerRadius: 0.032,
    stemBend: 0.048,
    stemLean: 0.068,
    bloomTilt: 0.48,
    scaleRange: [0.74, 1.32],
    stemStretchRange: [0.52, 1.9],
    centerColor: 0xe6b83e,
    palette: [0xf7b9d2, 0xf295bd, 0xfad7e6, 0xe879a8, 0xfbeaf0],
  },
  {
    id: "buttercup",
    textureKey: "cupped",
    baseHeight: 0.48,
    slotsPerSlice: 4,
    petalCount: 5,
    petalLength: 0.106,
    petalWidth: 0.094,
    petalPitch: 0.58,
    petalCup: 0.022,
    petalArch: 0.014,
    petalDroop: 0.0,
    centerRadius: 0.024,
    stemBend: 0.03,
    stemLean: 0.04,
    bloomTilt: 0.36,
    scaleRange: [0.72, 1.28],
    stemStretchRange: [0.5, 2.0],
    centerColor: 0xc97e10,
    palette: [0xffd84d, 0xf7be26, 0xffe885, 0xf5a623],
  },
  {
    id: "violet",
    textureKey: "cupped",
    baseHeight: 0.56,
    slotsPerSlice: 4,
    petalCount: 6,
    petalLength: 0.132,
    petalWidth: 0.088,
    petalPitch: 0.36,
    petalCup: 0.016,
    petalArch: 0.015,
    petalDroop: 0.008,
    centerRadius: 0.026,
    stemBend: 0.038,
    stemLean: 0.052,
    bloomTilt: 0.54,
    scaleRange: [0.74, 1.28],
    stemStretchRange: [0.5, 1.92],
    centerColor: 0xe3de8f,
    palette: [0xb99af7, 0x9f7ae8, 0xcab6ff, 0x9687f7, 0xd49be8],
  },
  {
    id: "forgetmenot",
    textureKey: "star",
    baseHeight: 0.44,
    slotsPerSlice: 4,
    petalCount: 5,
    petalLength: 0.098,
    petalWidth: 0.072,
    petalPitch: 0.24,
    petalCup: 0.009,
    petalArch: 0.012,
    petalDroop: 0.006,
    centerRadius: 0.024,
    stemBend: 0.032,
    stemLean: 0.045,
    bloomTilt: 0.5,
    scaleRange: [0.7, 1.26],
    stemStretchRange: [0.48, 1.95],
    centerColor: 0xf7d24f,
    palette: [0x7eb8ff, 0x99ccff, 0x67a3f5, 0xb5daff],
  },
  {
    id: "campion",
    textureKey: "star",
    baseHeight: 0.68,
    slotsPerSlice: 4,
    petalCount: 7,
    petalLength: 0.145,
    petalWidth: 0.068,
    petalPitch: 0.18,
    petalCup: 0.006,
    petalArch: 0.016,
    petalDroop: 0.022,
    centerRadius: 0.028,
    stemBend: 0.042,
    stemLean: 0.058,
    bloomTilt: 0.46,
    scaleRange: [0.74, 1.28],
    stemStretchRange: [0.52, 1.9],
    centerColor: 0xd4df8b,
    palette: [0xf2f7f4, 0xdff5ea, 0xebe6ff, 0xffe8f0],
  },
  {
    id: "cornflower",
    textureKey: "fringed",
    baseHeight: 0.72,
    slotsPerSlice: 3,
    petalCount: 8,
    petalLength: 0.142,
    petalWidth: 0.082,
    petalPitch: 0.32,
    petalCup: 0.012,
    petalArch: 0.015,
    petalDroop: 0.01,
    innerRing: {
      count: 6,
      lengthMul: 0.66,
      widthMul: 0.72,
      pitch: 0.72,
      lift: 0.01,
    },
    centerRadius: 0.028,
    stemBend: 0.04,
    stemLean: 0.054,
    bloomTilt: 0.44,
    scaleRange: [0.76, 1.28],
    stemStretchRange: [0.54, 1.88],
    centerColor: 0x261d42,
    palette: [0x5e82f7, 0x7394ff, 0x4b68db, 0xa86cf0, 0xd45b9b],
  },
  {
    id: "zinnia",
    textureKey: "slender",
    baseHeight: 0.66,
    slotsPerSlice: 3,
    petalCount: 10,
    petalLength: 0.138,
    petalWidth: 0.062,
    petalPitch: 0.18,
    petalCup: 0.01,
    petalArch: 0.014,
    petalDroop: 0.01,
    innerRing: {
      count: 8,
      lengthMul: 0.68,
      widthMul: 0.76,
      pitch: 0.56,
      lift: 0.012,
    },
    centerRadius: 0.032,
    stemBend: 0.036,
    stemLean: 0.048,
    bloomTilt: 0.4,
    scaleRange: [0.76, 1.3],
    stemStretchRange: [0.54, 1.86],
    centerColor: 0xc45e1f,
    palette: [0xffad7a, 0xff8d73, 0xffc78e, 0xf7796b],
  },
  {
    id: "poppy",
    textureKey: "cupped",
    baseHeight: 0.76,
    slotsPerSlice: 3,
    petalCount: 5,
    petalLength: 0.18,
    petalWidth: 0.162,
    petalPitch: 0.52,
    petalCup: 0.032,
    petalArch: 0.024,
    petalDroop: 0.004,
    centerRadius: 0.038,
    stemBend: 0.044,
    stemLean: 0.06,
    bloomTilt: 0.4,
    scaleRange: [0.8, 1.32],
    stemStretchRange: [0.56, 1.85],
    centerColor: 0x1e1318,
    palette: [0xdb2638, 0xc71a2d, 0xe8423f, 0xd4224f],
  },
];

/**
 * Builds a single merged botanical flower BufferGeometry for one species:
 * curved stem + receptacle + center dome + radial cupped petals.
 * Uses vertex attributes `aPart` (0=stem, 0.5=center, 1=petal) and `aFlex` (wind flex weight).
 */
function buildFlowerGeometry(spec) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const parts = [];
  const flexes = [];
  const indices = [];

  const colorTmp = new THREE.Color();
  const stemBaseCol = new THREE.Color(0x1f3a20);
  const stemTopCol = new THREE.Color(0x3a6133);
  const centerCol = new THREE.Color(spec.centerColor);

  const pushVertex = (x, y, z, nx, ny, nz, u, v, r, g, b, part, flex) => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    uvs.push(u, v);
    colors.push(r, g, b);
    parts.push(part);
    flexes.push(flex);
    return idx;
  };

  const stemCurveAt = (t) => ({
    x: Math.sin(t * Math.PI * 0.85) * spec.stemBend,
    y: t * spec.baseHeight,
    z: (1 - Math.cos(t * Math.PI * 0.5)) * spec.stemLean,
  });

  // 1. Curved stem (3 vertical segments, 5 radial sides)
  const stemRows = 3;
  const stemSides = 5;
  const stemStartIdx = positions.length / 3;
  for (let row = 0; row <= stemRows; row++) {
    const t = row / stemRows;
    const pt = stemCurveAt(t);
    const radius = THREE.MathUtils.lerp(0.013, 0.007, t);
    colorTmp.copy(stemBaseCol).lerp(stemTopCol, t);

    for (let s = 0; s <= stemSides; s++) {
      const ang = (s / stemSides) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      pushVertex(
        pt.x + ca * radius,
        pt.y,
        pt.z + sa * radius,
        ca,
        0.15,
        sa,
        0.5,
        0.4,
        colorTmp.r,
        colorTmp.g,
        colorTmp.b,
        0.0,
        t
      );
    }
  }
  const ringStride = stemSides + 1;
  for (let row = 0; row < stemRows; row++) {
    for (let s = 0; s < stemSides; s++) {
      const a = stemStartIdx + row * ringStride + s;
      const b = a + 1;
      const c = a + ringStride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  // Bloom anchor & tilt matrix (tilted gently forward so blooms greet the camera)
  const topPt = stemCurveAt(1.0);
  const headQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(spec.bloomTilt, 0, -spec.stemBend * 1.6)
  );
  const vTmp = new THREE.Vector3();

  const pushHeadVertex = (lx, ly, lz, u, v, r, g, b, part, flex) => {
    vTmp.set(lx, ly, lz).applyQuaternion(headQuat);
    return pushVertex(
      topPt.x + vTmp.x,
      topPt.y + vTmp.y,
      topPt.z + vTmp.z,
      0,
      1,
      0,
      u,
      v,
      r,
      g,
      b,
      part,
      flex
    );
  };

  // 2. Small sepal cup under bloom
  const sepalSides = 6;
  const sepalStart = positions.length / 3;
  for (let row = 0; row <= 1; row++) {
    const r = row === 0 ? 0.008 : spec.centerRadius * 0.92;
    const ly = row === 0 ? -0.025 : 0.0;
    for (let s = 0; s <= sepalSides; s++) {
      const ang = (s / sepalSides) * Math.PI * 2;
      pushHeadVertex(
        Math.cos(ang) * r,
        ly,
        Math.sin(ang) * r,
        0.5,
        0.4,
        stemTopCol.r,
        stemTopCol.g,
        stemTopCol.b,
        0.0,
        1.0
      );
    }
  }
  for (let s = 0; s < sepalSides; s++) {
    const a = sepalStart + s;
    const b = a + 1;
    const c = a + sepalSides + 1;
    const d = c + 1;
    indices.push(a, b, c, b, d, c);
  }

  // 3. Domed flower center disc
  const cRings = 2;
  const cSegs = 6;
  const cStart = positions.length / 3;
  for (let rIdx = 0; rIdx <= cRings; rIdx++) {
    const phi = (rIdx / cRings) * (Math.PI * 0.5);
    const ringR = Math.sin(phi) * spec.centerRadius;
    const ly = Math.cos(phi) * spec.centerRadius * 0.45 + 0.004;
    const shade = 0.8 + 0.25 * (1 - rIdx / cRings);
    for (let s = 0; s <= cSegs; s++) {
      const theta = (s / cSegs) * Math.PI * 2;
      pushHeadVertex(
        Math.cos(theta) * ringR,
        ly,
        Math.sin(theta) * ringR,
        0.5,
        0.4,
        Math.min(1, centerCol.r * shade),
        Math.min(1, centerCol.g * shade),
        Math.min(1, centerCol.b * shade),
        0.5,
        1.0
      );
    }
  }
  for (let rIdx = 0; rIdx < cRings; rIdx++) {
    for (let s = 0; s < cSegs; s++) {
      const a = cStart + rIdx * (cSegs + 1) + s;
      const b = a + 1;
      const c = a + cSegs + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // 4. Radial curved petals (single or double layered ring)
  const pCols = 2;
  const pRows = 3;
  const startOffset = spec.centerRadius * 0.65;

  const addPetalRing = (count, length, width, pitch, lift, angleOffset) => {
    for (let p = 0; p < count; p++) {
      const pAngle = (p / count) * Math.PI * 2 + angleOffset + (p % 2) * 0.05;
      const cosA = Math.cos(pAngle);
      const sinA = Math.sin(pAngle);
      // Alternate tiny vertical layer offset so wide overlapping petals don't z-fight
      const layerY = lift + (p % 2 === 0 ? 0.002 : 0.006);
      const pStart = positions.length / 3;

      for (let row = 0; row <= pRows; row++) {
        const v = row / pRows;
        const radial = startOffset + v * length;
        const pitchY = v * length * Math.tan(pitch);
        const archY = Math.sin(v * Math.PI) * spec.petalArch - v * v * spec.petalDroop;
        const petalShade = 0.8 + 0.2 * Math.pow(v, 0.55);

        for (let col = 0; col <= pCols; col++) {
          const u = col / pCols;
          const lateral =
            (u - 0.5) *
            width *
            (0.45 + 0.55 * Math.sin(Math.min(1, v * 0.9) * Math.PI * 0.75 + 0.35));
          const cupY = Math.pow(u - 0.5, 2) * 4 * spec.petalCup * (0.4 + 0.6 * v);

          const lx = cosA * radial - sinA * lateral;
          const lz = sinA * radial + cosA * lateral;
          const ly = layerY + pitchY + archY + cupY;

          pushHeadVertex(
            lx,
            ly,
            lz,
            u,
            v,
            petalShade,
            petalShade,
            petalShade,
            1.0,
            1.0 + v * 0.35
          );
        }
      }

      const pStride = pCols + 1;
      for (let row = 0; row < pRows; row++) {
        for (let col = 0; col < pCols; col++) {
          const a = pStart + row * pStride + col;
          const b = a + 1;
          const c = a + pStride;
          const d = c + 1;
          indices.push(a, b, c, b, d, c);
        }
      }
    }
  };

  addPetalRing(
    spec.petalCount,
    spec.petalLength,
    spec.petalWidth,
    spec.petalPitch,
    0,
    0
  );

  if (spec.innerRing) {
    addPetalRing(
      spec.innerRing.count,
      spec.petalLength * spec.innerRing.lengthMul,
      spec.petalWidth * spec.innerRing.widthMul,
      spec.innerRing.pitch,
      spec.innerRing.lift,
      Math.PI / spec.innerRing.count
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("aPart", new THREE.Float32BufferAttribute(parts, 1));
  geometry.setAttribute("aFlex", new THREE.Float32BufferAttribute(flexes, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Creates a flower material sharing one compiled shader program across all 9 species.
 */
function createFlowerMaterial(petalTexture, sharedUniforms, baseHeight) {
  const material = new THREE.MeshStandardMaterial({
    map: petalTexture,
    vertexColors: true,
    roughness: 0.7,
    metalness: 0.02,
    side: THREE.DoubleSide,
    alphaTest: 0.28,
  });

  material.customProgramCacheKey = () => "dreamscape-flower-wind-v3";

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
    shader.uniforms.uBaseHeight = { value: baseHeight };

    shader.vertexShader =
      `uniform float uTime;\nuniform float uWindStrength;\nuniform float uBaseHeight;\nattribute float aPart;\nattribute float aFlex;\nattribute float aStemStretch;\nvarying float vPart;\n` +
      shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
      vPart = aPart;
      #if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
        if ( aPart < 0.75 ) {
          vColor.xyz = color.xyz;
        }
      #endif`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      transformed.y += min( aFlex, 1.0 ) * uBaseHeight * ( aStemStretch - 1.0 );`
    );

    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        mvPosition = batchingMatrix * mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
        vec3 instRoot = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
        float instScaleY = length( instanceMatrix[1].xyz );
      #else
        vec3 instRoot = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        float instScaleY = 1.0;
      #endif
      float phase = instRoot.x * 0.52 + instRoot.z * 0.29;
      float gustWave = 0.5 + 0.5 * sin( uTime * 0.95 - instRoot.x * 0.44 - instRoot.z * 0.21 );
      float gustStrength = pow( gustWave, 1.75 );
      float effectiveH = instScaleY * aStemStretch;
      float stemHeightClamped = clamp( effectiveH, 0.35, 1.45 );
      float natFreq = mix( 4.6, 2.9, ( stemHeightClamped - 0.35 ) / 1.1 );

      float springMain = sin( uTime * natFreq + phase * 3.7 ) * ( 0.30 + 0.70 * gustStrength );
      float springCross = sin( uTime * ( natFreq * 1.37 ) + phase * 5.3 + 1.1 ) * 0.24 * ( 0.35 + 0.65 * gustStrength );

      float forwardPush = 0.25 + 0.85 * gustStrength + springMain * 0.55;
      float flexBase = clamp( aFlex, 0.0, 1.0 );
      float petalExtra = max( aFlex - 1.0, 0.0 );

      float stemBend = pow( flexBase, 2.35 ) * 0.044 * stemHeightClamped * uWindStrength;
      float dispX = ( forwardPush * 0.88 - springCross * 0.42 ) * stemBend;
      float dispZ = ( forwardPush * 0.42 + springCross * 0.88 ) * stemBend;

      float arcDip = ( dispX * dispX + dispZ * dispZ ) / max( stemHeightClamped, 0.35 ) * 0.35;
      float flutter = sin( uTime * 7.4 + instRoot.x * 3.7 + transformed.x * 16.0 ) * 0.0085 * petalExtra * ( 0.3 + 0.7 * gustStrength ) * uWindStrength;

      mvPosition.x += dispX;
      mvPosition.z += dispZ;
      mvPosition.y += flutter - arcDip;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`
    );

    shader.fragmentShader = `varying float vPart;\n` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#ifdef USE_MAP
        if ( vPart > 0.75 ) {
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          diffuseColor *= sampledDiffuseColor;
        }
      #endif`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      float glowAmt = vPart > 0.75 ? 0.115 : ( vPart > 0.25 ? 0.045 : 0.012 );
      totalEmissiveRadiance += diffuseColor.rgb * glowAmt;`
    );
  };

  return material;
}

function modPositive(n, m) {
  return ((n % m) + m) % m;
}

/**
 * Manages instanced grass and 5 flower species with deterministic ring-buffer slice recycling.
 */
export class FloraField {
  constructor(scene, textures, sharedUniforms) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.totalSlices = CORRIDOR_CONFIG.totalSlices;
    this.bladesPerSlice = CORRIDOR_CONFIG.bladesPerSlice;
    this.residentSlices = new Int32Array(this.totalSlices);
    this.residentSlices.fill(Number.MIN_SAFE_INTEGER);

    // Scratch objects allocated once to ensure zero per-frame allocations
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._lastCameraSlice = Number.MIN_SAFE_INTEGER;

    // Grass InstancedMesh (39,600 blades)
    const grassCount = this.totalSlices * this.bladesPerSlice;
    const grassGeometry = buildGrassGeometry();
    const grassMaterial = createGrassMaterial(textures.grass, sharedUniforms);
    this.grassMesh = new THREE.InstancedMesh(grassGeometry, grassMaterial, grassCount);
    this.grassMesh.frustumCulled = false;
    this.grassMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Initialize instanceColor buffer before first render
    this._color.setHex(0x2d5e31);
    for (let i = 0; i < grassCount; i++) {
      this.grassMesh.setColorAt(i, this._color);
    }
    this.grassMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.grassMesh);

    // 9 Flower Species InstancedMeshes (clustered side banks with independent stem stretch)
    this.flowerLayers = FLOWER_SPECIES.map((spec, speciesIdx) => {
      const geo = buildFlowerGeometry(spec);
      const totalSlots = this.totalSlices * spec.slotsPerSlice;
      const stemStretches = new Float32Array(totalSlots);
      stemStretches.fill(1.0);
      const stemStretchAttr = new THREE.InstancedBufferAttribute(stemStretches, 1);
      stemStretchAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("aStemStretch", stemStretchAttr);

      const mat = createFlowerMaterial(
        textures.petals[spec.textureKey],
        sharedUniforms,
        spec.baseHeight
      );
      const mesh = new THREE.InstancedMesh(geo, mat, totalSlots);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

      this._color.setHex(spec.palette[0]);
      for (let i = 0; i < totalSlots; i++) {
        mesh.setColorAt(i, this._color);
      }
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);

      return { spec, speciesIdx, mesh, stemStretchAttr };
    });

    // Initial full population around z = 0; clear queued ranges since initial upload sends whole buffer
    this.update(0);
    this.grassMesh.instanceMatrix.clearUpdateRanges();
    this.grassMesh.instanceColor.clearUpdateRanges();
    for (const { mesh, stemStretchAttr } of this.flowerLayers) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceColor.clearUpdateRanges();
      stemStretchAttr.clearUpdateRanges();
    }
  }

  _populateSlice(sliceIndex, slotSlice) {
    const zStart = -sliceIndex * CORRIDOR_CONFIG.sliceDepth;
    const grassRng = createRng(hashCoords(sliceIndex, 137, 911));
    const grassBaseIdx = slotSlice * this.bladesPerSlice;

    for (let i = 0; i < this.bladesPerSlice; i++) {
      const x = sampleGrassX(grassRng);
      const z = zStart - grassRng() * CORRIDOR_CONFIG.sliceDepth;
      const y = sampleGroundY(x, z) - 0.02;

      const absX = Math.abs(x);
      // Center path: lush shorter & finer grass; side banks: tall sweeping blades
      const sideBlend = THREE.MathUtils.smoothstep(absX, 0.55, 1.55);
      const height = THREE.MathUtils.lerp(
        0.16 + Math.pow(grassRng(), 1.2) * 0.22,
        0.48 + Math.pow(grassRng(), 1.1) * 0.84,
        sideBlend
      );
      const width = THREE.MathUtils.lerp(
        0.54 + grassRng() * 0.34,
        0.78 + grassRng() * 0.66,
        sideBlend
      );

      this._dummy.position.set(x, y, z);
      this._dummy.rotation.set(
        (grassRng() - 0.5) * THREE.MathUtils.lerp(0.16, 0.3, sideBlend),
        grassRng() * Math.PI * 2,
        (grassRng() - 0.5) * THREE.MathUtils.lerp(0.14, 0.24, sideBlend)
      );
      this._dummy.scale.set(width, height, width);
      this._dummy.updateMatrix();
      this.grassMesh.setMatrixAt(grassBaseIdx + i, this._dummy.matrix);

      // Deep greens with subtle yellow-green & cool teal-emerald variation
      const hueRoll = grassRng();
      const hue =
        hueRoll < 0.16
          ? 0.22 + grassRng() * 0.055 // warm yellow-green
          : 0.31 + grassRng() * 0.085; // deep emerald / nocturnal pine
      const sat = 0.44 + grassRng() * 0.28;
      const lit = 0.26 + grassRng() * 0.18 + sideBlend * 0.08;
      this._color.setHSL(hue, sat, lit, THREE.SRGBColorSpace);
      this.grassMesh.setColorAt(grassBaseIdx + i, this._color);
    }

    this.grassMesh.instanceMatrix.addUpdateRange(grassBaseIdx * 16, this.bladesPerSlice * 16);
    this.grassMesh.instanceColor.addUpdateRange(grassBaseIdx * 3, this.bladesPerSlice * 3);

    // Populate clustered wildflowers along both flanking sides
    for (let f = 0; f < this.flowerLayers.length; f++) {
      const { spec, speciesIdx, mesh, stemStretchAttr } = this.flowerLayers[f];
      const fRng = createRng(hashCoords(sliceIndex, speciesIdx + 17, 4099));
      const slotBase = slotSlice * spec.slotsPerSlice;

      // Natural corridor-wide meadow drift so clusters surge & breathe across distance
      const driftWave = 0.5 + 0.5 * Math.sin(sliceIndex * 0.28 + speciesIdx * 1.15);
      const clusterRoll = fRng() + driftWave * 0.16;

      let activeCount = 0;
      if (spec.slotsPerSlice === 3) {
        if (clusterRoll > 0.34) {
          if (clusterRoll < 0.56) activeCount = 1;
          else if (clusterRoll < 0.86) activeCount = 2;
          else activeCount = 3;
        }
      } else {
        if (clusterRoll > 0.22) {
          if (clusterRoll < 0.38) activeCount = 1;
          else if (clusterRoll < 0.62) activeCount = 2;
          else if (clusterRoll < 0.88) activeCount = 3;
          else activeCount = 4;
        }
      }

      // Anchor primary cluster on one bank, and optionally split 4-slot slices across both sides
      const primarySide = fRng() < 0.5 ? -1 : 1;
      const splitBothSides = activeCount >= 3 && fRng() < 0.45;
      const primaryAnchorX = primarySide * (0.9 + Math.pow(fRng(), 0.92) * 2.5);
      const primaryAnchorZ = zStart - fRng() * CORRIDOR_CONFIG.sliceDepth;
      const secondaryAnchorX = -primarySide * (0.9 + Math.pow(fRng(), 0.92) * 2.5);
      const secondaryAnchorZ = zStart - fRng() * CORRIDOR_CONFIG.sliceDepth;

      for (let j = 0; j < spec.slotsPerSlice; j++) {
        const instanceIdx = slotBase + j;
        if (j >= activeCount) {
          this._dummy.position.set(0, -10, zStart);
          this._dummy.rotation.set(0, 0, 0);
          this._dummy.scale.set(0, 0, 0);
          this._dummy.updateMatrix();
          mesh.setMatrixAt(instanceIdx, this._dummy.matrix);
          stemStretchAttr.array[instanceIdx] = 1.0;
          continue;
        }

        const useSecondary = splitBothSides && j % 2 === 1;
        const side = useSecondary ? -primarySide : primarySide;
        const anchorX = useSecondary ? secondaryAnchorX : primaryAnchorX;
        const anchorZ = useSecondary ? secondaryAnchorZ : primaryAnchorZ;

        // Tight organic cluster spread around bank anchor
        const rawX = anchorX + (fRng() - 0.5) * 0.78;
        const x =
          Math.abs(rawX) < 0.82 ? side * (0.84 + fRng() * 0.36) : rawX;
        const z = anchorZ + (fRng() - 0.5) * 0.82;
        const y = sampleGroundY(x, z) - 0.01;

        const flowerScale = THREE.MathUtils.lerp(
          spec.scaleRange[0],
          spec.scaleRange[1],
          fRng()
        );
        const stemStretch = THREE.MathUtils.lerp(
          spec.stemStretchRange[0],
          spec.stemStretchRange[1],
          Math.pow(fRng(), 0.92)
        );

        const yaw = fRng() * Math.PI * 2;
        this._dummy.position.set(x, y, z);
        this._dummy.rotation.set((fRng() - 0.5) * 0.18, yaw, (fRng() - 0.5) * 0.18);
        this._dummy.scale.setScalar(flowerScale);
        this._dummy.updateMatrix();
        mesh.setMatrixAt(instanceIdx, this._dummy.matrix);
        stemStretchAttr.array[instanceIdx] = stemStretch;

        const paletteHex = spec.palette[Math.floor(fRng() * spec.palette.length)];
        this._color.setHex(paletteHex);
        this._color.offsetHSL(
          (fRng() - 0.5) * 0.035,
          (fRng() - 0.5) * 0.08,
          (fRng() - 0.5) * 0.06
        );
        const brightness = 0.86 + fRng() * 0.24;
        this._color.multiplyScalar(brightness);
        mesh.setColorAt(instanceIdx, this._color);
      }

      mesh.instanceMatrix.addUpdateRange(slotBase * 16, spec.slotsPerSlice * 16);
      mesh.instanceColor.addUpdateRange(slotBase * 3, spec.slotsPerSlice * 3);
      stemStretchAttr.addUpdateRange(slotBase, spec.slotsPerSlice);
    }

    this.residentSlices[slotSlice] = sliceIndex;
  }

  /**
   * Checks active corridor slices relative to camera Z and recycles any stale slices
   * behind camera or deep beyond fog ahead.
   */
  update(cameraZ) {
    const cameraSlice = Math.floor(-cameraZ / CORRIDOR_CONFIG.sliceDepth);
    if (cameraSlice === this._lastCameraSlice) return;
    this._lastCameraSlice = cameraSlice;

    const minSlice = cameraSlice - CORRIDOR_CONFIG.behindSlices;
    const maxSlice = minSlice + this.totalSlices - 1;
    let updatedAny = false;

    for (let s = minSlice; s <= maxSlice; s++) {
      const slot = modPositive(s, this.totalSlices);
      if (this.residentSlices[slot] !== s) {
        this._populateSlice(s, slot);
        updatedAny = true;
      }
    }

    if (updatedAny) {
      this.grassMesh.instanceMatrix.needsUpdate = true;
      this.grassMesh.instanceColor.needsUpdate = true;
      for (let i = 0; i < this.flowerLayers.length; i++) {
        const { mesh, stemStretchAttr } = this.flowerLayers[i];
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        stemStretchAttr.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.grassMesh.geometry.dispose();
    this.grassMesh.material.dispose();
    this.grassMesh.dispose();
    for (const { mesh } of this.flowerLayers) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}
