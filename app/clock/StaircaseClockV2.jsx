'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Inter } from 'next/font/google';
import styles from './clock.module.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['900'],
  display: 'swap',
});

// Design-space constants matching Figma 1440x800 layout (node 406:2)
const REFERENCE_WIDTH = 1440;
const GLYPH_HEIGHT = 289;
const STEP_PITCH = 392;
const ARC_FRAC = 0.06;
const ARC_LEN = STEP_PITCH * ARC_FRAC;
const FLAT_LEN = STEP_PITCH - ARC_LEN;
const CORNER_RADIUS = (2 * ARC_LEN) / Math.PI;
const STEP_DIAG = FLAT_LEN + 2 * CORNER_RADIUS;
const PERIOD = 2 * STEP_PITCH;

const STEP_OFFSET_MIN = -8;
const STEP_OFFSET_MAX = 8;
const POOL_SIZE = STEP_OFFSET_MAX - STEP_OFFSET_MIN + 1;
const MOVE_FRACTION = 0.78;
const MOVE_MS = MOVE_FRACTION * 1000;

// Texture dimensions (power-of-two for crisp mipmapping and anisotropic filtering)
const PAIR_TEX_WIDTH = 1024;
const COLON_TEX_WIDTH = 512;
const TEX_HEIGHT = 512;
const CANVAS_FONT_PX = 365;
const GLYPH_CAP_PX = CANVAS_FONT_PX * 0.7263;
const PLANE_HEIGHT = (TEX_HEIGHT / GLYPH_CAP_PX) * GLYPH_HEIGHT;
const PX_TO_WORLD = PLANE_HEIGHT / TEX_HEIGHT;
const PAIR_PLANE_WIDTH = PAIR_TEX_WIDTH * PX_TO_WORLD;
const COLON_PLANE_WIDTH = COLON_TEX_WIDTH * PX_TO_WORLD;

const ROT_X_RAD = THREE.MathUtils.degToRad(45);
const ROT_Y_RAD = THREE.MathUtils.degToRad(29.6);

const VERTEX_SHADER = /* glsl */ `
  uniform float uCenterArc;
  varying vec2 vUv;
  varying float vArcS;

  const float STEP_PITCH = ${STEP_PITCH.toFixed(4)};
  const float ARC_LEN = ${ARC_LEN.toFixed(4)};
  const float FLAT_LEN = ${FLAT_LEN.toFixed(4)};
  const float RADIUS = ${CORNER_RADIUS.toFixed(4)};
  const float STEP_DIAG = ${STEP_DIAG.toFixed(4)};
  const float PERIOD = ${PERIOD.toFixed(4)};
  const float HALF_PI = 1.57079632679;

  vec2 evalStairCurve(float s) {
    float k = floor(s / PERIOD);
    float u = s - k * PERIOD;
    float y = 0.0;
    float z = 0.0;

    if (u < FLAT_LEN * 0.5) {
      y = u;
      z = 0.0;
    } else if (u < FLAT_LEN * 0.5 + ARC_LEN) {
      float th = HALF_PI * (u - FLAT_LEN * 0.5) / ARC_LEN;
      y = FLAT_LEN * 0.5 + RADIUS * sin(th);
      z = -RADIUS * (1.0 - cos(th));
    } else if (u < FLAT_LEN * 0.5 + ARC_LEN + FLAT_LEN) {
      float d = u - (FLAT_LEN * 0.5 + ARC_LEN);
      y = FLAT_LEN * 0.5 + RADIUS;
      z = -RADIUS - d;
    } else if (u < FLAT_LEN * 0.5 + 2.0 * ARC_LEN + FLAT_LEN) {
      float ph = HALF_PI * (u - (FLAT_LEN * 0.5 + ARC_LEN + FLAT_LEN)) / ARC_LEN;
      y = FLAT_LEN * 0.5 + RADIUS + RADIUS * (1.0 - cos(ph));
      z = -RADIUS - FLAT_LEN - RADIUS * sin(ph);
    } else {
      float d = u - (FLAT_LEN * 0.5 + 2.0 * ARC_LEN + FLAT_LEN);
      y = FLAT_LEN * 0.5 + 2.0 * RADIUS + d;
      z = -(2.0 * RADIUS + FLAT_LEN);
    }

    return vec2(y + k * STEP_DIAG, z - k * STEP_DIAG);
  }

  void main() {
    vUv = uv;
    float s = uCenterArc + position.y;
    vArcS = s;
    vec2 yz = evalStairCurve(s);
    vec3 bentPos = vec3(position.x, yz.x, yz.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(bentPos, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uHighlightColor;
  varying vec2 vUv;
  varying float vArcS;

  const float HALF_STEP = ${(STEP_PITCH * 0.5).toFixed(4)};

  void main() {
    float alpha = texture2D(uMap, vUv).a;
    if (alpha < 0.01) discard;
    float inMiddleRiser = 1.0 - smoothstep(HALF_STEP - 0.75, HALF_STEP + 0.75, abs(vArcS));
    vec3 color = mix(vec3(1.0), uHighlightColor, inMiddleRiser);
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const pad2 = (n) => String(n).padStart(2, '0');

function formatTime(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeColumnLayout(fontFamily) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `900 ${CANVAS_FONT_PX}px ${fontFamily}`;
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = '0px';
  }

  const digitSlot = ctx.measureText('0').width - 0.045 * CANVAS_FONT_PX;
  const colonSlot = ctx.measureText(':').width - 0.055 * CANVAS_FONT_PX;
  const pairWidth = digitSlot * 2;
  const totalWidth = pairWidth * 3 + colonSlot * 2;
  const xHH = (-totalWidth / 2 + pairWidth / 2) * PX_TO_WORLD;
  const xC1 = (-totalWidth / 2 + pairWidth + colonSlot / 2) * PX_TO_WORLD;
  const xC2 = -xC1;
  const xSS = -xHH;

  return { digitSlot, xHH, xC1, xMM: 0, xC2, xSS };
}

function drawPairToCanvas(ctx, text, fontFamily, digitSlot) {
  ctx.clearRect(0, 0, PAIR_TEX_WIDTH, TEX_HEIGHT);
  ctx.font = `900 ${CANVAS_FONT_PX}px ${fontFamily}`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';

  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = '0px';
  }

  const sampleMetrics = ctx.measureText('00');
  const ascent = sampleMetrics.actualBoundingBoxAscent || CANVAS_FONT_PX * 0.727;
  const descent = sampleMetrics.actualBoundingBoxDescent || 0;
  const baselineY = TEX_HEIGHT / 2 + (ascent - descent) / 2;

  const startX = PAIR_TEX_WIDTH / 2 - digitSlot;
  ctx.fillText(text[0], startX + digitSlot / 2, baselineY);
  ctx.fillText(text[1], startX + digitSlot * 1.5, baselineY);
}

function drawColonToCanvas(ctx, fontFamily) {
  ctx.clearRect(0, 0, COLON_TEX_WIDTH, TEX_HEIGHT);
  ctx.font = `900 ${CANVAS_FONT_PX}px ${fontFamily}`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';

  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = '0px';
  }

  const sampleMetrics = ctx.measureText('00');
  const ascent = sampleMetrics.actualBoundingBoxAscent || CANVAS_FONT_PX * 0.727;
  const descent = sampleMetrics.actualBoundingBoxDescent || 0;
  const baselineY = TEX_HEIGHT / 2 + (ascent - descent) / 2;

  ctx.fillText(':', COLON_TEX_WIDTH / 2, baselineY);
}

const HIGHLIGHT_COLOR = new THREE.Color('#C55151');

function createSlotPool(maxAniso, texWidth) {
  return Array.from({ length: POOL_SIZE }, () => {
    const canvas = document.createElement('canvas');
    canvas.width = texWidth;
    canvas.height = TEX_HEIGHT;
    const ctx = canvas.getContext('2d');

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = maxAniso;

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture },
        uCenterArc: { value: 0 },
        uHighlightColor: { value: HIGHLIGHT_COLOR },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    return {
      canvas,
      ctx,
      texture,
      material,
      renderedText: '',
      renderedFontVersion: -1,
    };
  });
}

function CameraZoomSync() {
  const { camera, size } = useThree();

  useEffect(() => {
    camera.zoom = size.width / REFERENCE_WIDTH;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  return null;
}

function SplitCarpetStaircaseScene({ prefersReducedMotion, onSecondChange }) {
  const { gl } = useThree();
  const [fontReadyVersion, setFontReadyVersion] = useState(0);
  const lastSecondRef = useRef(-1);

  const pairGeometry = useMemo(
    () => new THREE.PlaneGeometry(PAIR_PLANE_WIDTH, PLANE_HEIGHT, 1, 256),
    [],
  );

  const colonGeometry = useMemo(
    () => new THREE.PlaneGeometry(COLON_PLANE_WIDTH, PLANE_HEIGHT, 1, 256),
    [],
  );

  const layout = useMemo(
    () => computeColumnLayout(inter.style.fontFamily),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fontReadyVersion],
  );

  const pools = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();

    const colonCanvas = document.createElement('canvas');
    colonCanvas.width = COLON_TEX_WIDTH;
    colonCanvas.height = TEX_HEIGHT;
    const colonCtx = colonCanvas.getContext('2d');
    const colonTexture = new THREE.CanvasTexture(colonCanvas);
    colonTexture.colorSpace = THREE.SRGBColorSpace;
    colonTexture.minFilter = THREE.LinearMipmapLinearFilter;
    colonTexture.magFilter = THREE.LinearFilter;
    colonTexture.anisotropy = maxAniso;

    const colonMaterials = Array.from({ length: POOL_SIZE }, (_, idx) => {
      const stepOffset = STEP_OFFSET_MIN + idx;
      return new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: colonTexture },
          uCenterArc: { value: stepOffset * STEP_PITCH },
          uHighlightColor: { value: HIGHLIGHT_COLOR },
        },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    });

    return {
      hours: createSlotPool(maxAniso, PAIR_TEX_WIDTH),
      minutes: createSlotPool(maxAniso, PAIR_TEX_WIDTH),
      seconds: createSlotPool(maxAniso, PAIR_TEX_WIDTH),
      colonCtx,
      colonTexture,
      colonMaterials,
    };
  }, [gl]);

  useEffect(() => {
    drawColonToCanvas(pools.colonCtx, inter.style.fontFamily);
    pools.colonTexture.needsUpdate = true;
  }, [pools, fontReadyVersion]);

  useEffect(() => {
    let active = true;
    const loadInter = async () => {
      try {
        await document.fonts.load(`900 ${CANVAS_FONT_PX}px ${inter.style.fontFamily}`);
        await document.fonts.ready;
      } catch {
        // Fallback still renders if FontFaceSet check fails
      }
      if (active) {
        setFontReadyVersion((v) => v + 1);
      }
    };
    loadInter();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      pairGeometry.dispose();
      colonGeometry.dispose();
      [pools.hours, pools.minutes, pools.seconds].forEach((pool) => {
        pool.forEach((slot) => {
          slot.material.dispose();
          slot.texture.dispose();
        });
      });
      pools.colonMaterials.forEach((mat) => mat.dispose());
      pools.colonTexture.dispose();
    };
  }, [pairGeometry, colonGeometry, pools]);

  useFrame(() => {
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const ms = nowDate.getMilliseconds();
    const currentSec = nowDate.getSeconds();
    const currentMin = nowDate.getMinutes();

    const epochSec = Math.floor(nowMs / 1000);
    if (epochSec !== lastSecondRef.current) {
      lastSecondRef.current = epochSec;
      onSecondChange(formatTime(nowDate));
    }

    const secMoveProgress = prefersReducedMotion
      ? 1
      : easeInOutCubic(clamp01(ms / MOVE_MS));

    // Minutes advance only during the roll from :59 -> :00
    const isMinuteRoll = currentSec === 0 && ms < MOVE_MS;
    const minMoveProgress = prefersReducedMotion || !isMinuteRoll
      ? 1
      : easeInOutCubic(clamp01(ms / MOVE_MS));

    // Hours advance only during the roll from :59:59 -> :00:00
    const isHourRoll = currentMin === 0 && currentSec === 0 && ms < MOVE_MS;
    const hourMoveProgress = prefersReducedMotion || !isHourRoll
      ? 1
      : easeInOutCubic(clamp01(ms / MOVE_MS));

    const tzOffsetMs = nowDate.getTimezoneOffset() * 60000;
    const localMs = nowMs - tzOffsetMs;
    const totalLocalSec = Math.floor(localMs / 1000);
    const totalLocalMin = Math.floor(localMs / 60000);
    const totalLocalHour = Math.floor(localMs / 3600000);

    for (let stepOffset = STEP_OFFSET_MIN; stepOffset <= STEP_OFFSET_MAX; stepOffset += 1) {
      // Seconds column
      const secId = totalLocalSec - stepOffset;
      const secSlot = pools.seconds[((secId % POOL_SIZE) + POOL_SIZE) % POOL_SIZE];
      const secDate = new Date((epochSec - stepOffset) * 1000);
      const secText = pad2(secDate.getSeconds());
      if (secSlot.renderedText !== secText || secSlot.renderedFontVersion !== fontReadyVersion) {
        secSlot.renderedText = secText;
        secSlot.renderedFontVersion = fontReadyVersion;
        drawPairToCanvas(secSlot.ctx, secText, inter.style.fontFamily, layout.digitSlot);
        secSlot.texture.needsUpdate = true;
      }
      secSlot.material.uniforms.uCenterArc.value = (stepOffset - 1 + secMoveProgress) * STEP_PITCH;

      // Minutes column
      const minId = totalLocalMin - stepOffset;
      const minSlot = pools.minutes[((minId % POOL_SIZE) + POOL_SIZE) % POOL_SIZE];
      const minDate = new Date((epochSec - stepOffset * 60) * 1000);
      const minText = pad2(minDate.getMinutes());
      if (minSlot.renderedText !== minText || minSlot.renderedFontVersion !== fontReadyVersion) {
        minSlot.renderedText = minText;
        minSlot.renderedFontVersion = fontReadyVersion;
        drawPairToCanvas(minSlot.ctx, minText, inter.style.fontFamily, layout.digitSlot);
        minSlot.texture.needsUpdate = true;
      }
      minSlot.material.uniforms.uCenterArc.value = (stepOffset - 1 + minMoveProgress) * STEP_PITCH;

      // Hours column
      const hourId = totalLocalHour - stepOffset;
      const hourSlot = pools.hours[((hourId % POOL_SIZE) + POOL_SIZE) % POOL_SIZE];
      const hourDate = new Date((epochSec - stepOffset * 3600) * 1000);
      const hourText = pad2(hourDate.getHours());
      if (hourSlot.renderedText !== hourText || hourSlot.renderedFontVersion !== fontReadyVersion) {
        hourSlot.renderedText = hourText;
        hourSlot.renderedFontVersion = fontReadyVersion;
        drawPairToCanvas(hourSlot.ctx, hourText, inter.style.fontFamily, layout.digitSlot);
        hourSlot.texture.needsUpdate = true;
      }
      hourSlot.material.uniforms.uCenterArc.value = (stepOffset - 1 + hourMoveProgress) * STEP_PITCH;
    }
  });

  return (
    <group rotation={[ROT_X_RAD, ROT_Y_RAD, 0]}>
      <group position={[layout.xHH, 0, 0]}>
        {pools.hours.map((slot, index) => (
          <mesh key={index} geometry={pairGeometry} material={slot.material} frustumCulled={false} />
        ))}
      </group>

      <group position={[layout.xC1, 0, 0]}>
        {pools.colonMaterials.map((mat, index) => (
          <mesh key={index} geometry={colonGeometry} material={mat} frustumCulled={false} />
        ))}
      </group>

      <group position={[layout.xMM, 0, 0]}>
        {pools.minutes.map((slot, index) => (
          <mesh key={index} geometry={pairGeometry} material={slot.material} frustumCulled={false} />
        ))}
      </group>

      <group position={[layout.xC2, 0, 0]}>
        {pools.colonMaterials.map((mat, index) => (
          <mesh key={index} geometry={colonGeometry} material={mat} frustumCulled={false} />
        ))}
      </group>

      <group position={[layout.xSS, 0, 0]}>
        {pools.seconds.map((slot, index) => (
          <mesh key={index} geometry={pairGeometry} material={slot.material} frustumCulled={false} />
        ))}
      </group>
    </group>
  );
}

export default function StaircaseClockV2({ prefersReducedMotion, onSecondChange }) {
  return (
    <>
      <span className={`${styles.fontPreload} ${inter.className}`} aria-hidden="true">
        0123456789:
      </span>
      <div className={styles.canvasHost} aria-hidden="true">
        <Canvas
          orthographic
          dpr={[1, 2]}
          camera={{ position: [0, 0, 5000], near: 100, far: 14000, zoom: 1 }}
          gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        >
          <color attach="background" args={['#000000']} />
          <CameraZoomSync />
          <SplitCarpetStaircaseScene
            prefersReducedMotion={prefersReducedMotion}
            onSecondChange={onSecondChange}
          />
        </Canvas>
      </div>
    </>
  );
}
