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

// Texture dimensions (power-of-two for crisp mipmapping and anisotropic filtering)
const TEX_WIDTH = 2048;
const TEX_HEIGHT = 512;
const CANVAS_FONT_PX = 365;
const GLYPH_CAP_PX = CANVAS_FONT_PX * 0.7263;
const PLANE_HEIGHT = (TEX_HEIGHT / GLYPH_CAP_PX) * GLYPH_HEIGHT;
const PLANE_WIDTH = (TEX_WIDTH / TEX_HEIGHT) * PLANE_HEIGHT;

const ROT_X_RAD = THREE.MathUtils.degToRad(45);
const ROT_Y_RAD = THREE.MathUtils.degToRad(29.6);

const VERTEX_SHADER = /* glsl */ `
  uniform float uCenterArc;
  varying vec2 vUv;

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
    vec2 yz = evalStairCurve(s);
    vec3 bentPos = vec3(position.x, yz.x, yz.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(bentPos, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uTextColor;
  varying vec2 vUv;

  void main() {
    float alpha = texture2D(uMap, vUv).a;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uTextColor, alpha);
    #include <colorspace_fragment>
  }
`;

const pad2 = (n) => String(n).padStart(2, '0');

function formatTime(epochSeconds) {
  const date = new Date(epochSeconds * 1000);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function easeOutQuart(t) {
  const inv = 1 - t;
  return 1 - inv * inv * inv * inv;
}

function drawTimestampToCanvas(ctx, text, fontFamily) {
  ctx.clearRect(0, 0, TEX_WIDTH, TEX_HEIGHT);
  ctx.font = `900 ${CANVAS_FONT_PX}px ${fontFamily}`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';

  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = '0px';
  }

  const digitSlot = ctx.measureText('0').width - 0.045 * CANVAS_FONT_PX;
  const colonSlot = ctx.measureText(':').width - 0.055 * CANVAS_FONT_PX;

  const chars = text.split('');
  const slots = chars.map((ch) => (ch === ':' ? colonSlot : digitSlot));
  const totalWidth = slots.reduce((sum, w) => sum + w, 0);

  const sampleMetrics = ctx.measureText('00:00:00');
  const ascent = sampleMetrics.actualBoundingBoxAscent || CANVAS_FONT_PX * 0.727;
  const descent = sampleMetrics.actualBoundingBoxDescent || 0;
  const baselineY = TEX_HEIGHT / 2 + (ascent - descent) / 2;

  let cursorX = (TEX_WIDTH - totalWidth) / 2;
  for (let i = 0; i < chars.length; i += 1) {
    const slotW = slots[i];
    ctx.fillText(chars[i], cursorX + slotW / 2, baselineY);
    cursorX += slotW;
  }
}

function CameraZoomSync() {
  const { camera, size } = useThree();

  useEffect(() => {
    camera.zoom = size.width / REFERENCE_WIDTH;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  return null;
}

function CarpetStaircaseScene({ prefersReducedMotion, onSecondChange, onInvertedChange }) {
  const { gl, scene } = useThree();
  const [fontReadyVersion, setFontReadyVersion] = useState(0);
  const lastSecondRef = useRef(-1);
  const lastInvertedRef = useRef(null);

  const sharedColors = useMemo(
    () => ({
      text: new THREE.Color('#ffffff'),
      bgBlack: new THREE.Color('#000000'),
      bgWhite: new THREE.Color('#ffffff'),
    }),
    [],
  );

  const geometry = useMemo(
    () => new THREE.PlaneGeometry(PLANE_WIDTH, PLANE_HEIGHT, 1, 256),
    [],
  );

  const slots = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    return Array.from({ length: POOL_SIZE }, () => {
      const canvas = document.createElement('canvas');
      canvas.width = TEX_WIDTH;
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
          uTextColor: { value: sharedColors.text },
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
  }, [gl, sharedColors]);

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
    scene.background = sharedColors.bgBlack;
    return () => {
      geometry.dispose();
      slots.forEach((slot) => {
        slot.material.dispose();
        slot.texture.dispose();
      });
    };
  }, [geometry, slots, scene, sharedColors]);

  useFrame(() => {
    const nowMs = Date.now();
    const currentSecond = Math.floor(nowMs / 1000);
    const subSecond = (nowMs % 1000) / 1000;
    const moveProgress = prefersReducedMotion
      ? 1
      : easeOutQuart(clamp01(subSecond / MOVE_FRACTION));

    const isInverted = !prefersReducedMotion && currentSecond % 2 === 1;
    if (lastInvertedRef.current !== isInverted) {
      lastInvertedRef.current = isInverted;
      sharedColors.text.set(isInverted ? '#000000' : '#ffffff');
      scene.background = isInverted ? sharedColors.bgWhite : sharedColors.bgBlack;
      onInvertedChange(isInverted);
    }

    if (currentSecond !== lastSecondRef.current) {
      lastSecondRef.current = currentSecond;
      onSecondChange(formatTime(currentSecond));
    }

    for (let stepOffset = STEP_OFFSET_MIN; stepOffset <= STEP_OFFSET_MAX; stepOffset += 1) {
      const cardSecond = currentSecond - stepOffset;
      const slotIndex = ((cardSecond % POOL_SIZE) + POOL_SIZE) % POOL_SIZE;
      const slot = slots[slotIndex];

      const formatted = formatTime(cardSecond);
      if (
        slot.renderedText !== formatted ||
        slot.renderedFontVersion !== fontReadyVersion
      ) {
        slot.renderedText = formatted;
        slot.renderedFontVersion = fontReadyVersion;
        drawTimestampToCanvas(slot.ctx, formatted, inter.style.fontFamily);
        slot.texture.needsUpdate = true;
      }

      const arcS = (stepOffset - 1 + moveProgress) * STEP_PITCH;
      slot.material.uniforms.uCenterArc.value = arcS;
    }
  });

  return (
    <group rotation={[ROT_X_RAD, ROT_Y_RAD, 0]}>
      {slots.map((slot, index) => (
        <mesh
          key={index}
          geometry={geometry}
          material={slot.material}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}

export default function StaircaseClockV1({
  prefersReducedMotion,
  onSecondChange,
  onInvertedChange,
}) {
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
          <CameraZoomSync />
          <CarpetStaircaseScene
            prefersReducedMotion={prefersReducedMotion}
            onSecondChange={onSecondChange}
            onInvertedChange={onInvertedChange}
          />
        </Canvas>
      </div>
    </>
  );
}
