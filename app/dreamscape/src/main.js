import * as THREE from "three";
import {
  createGrassTexture,
  createParticleTexture,
  createPetalTexture,
} from "./textures.js";
import { CORRIDOR_CONFIG, FloraField } from "./flora.js";
import { DustStreaks, ParticleField } from "./particles.js";
import { ScrollController } from "./controls.js";
import { SandTitle } from "./sandTitle.js";

const FADE_DURATION = 1.6;
const TARGET_EXPOSURE = 1.22;
const TARGET_FOG_DENSITY = 0.021;
const BASE_FOV = 55;
const MAX_FOV_BOOST = 5;
const BASE_CAMERA_Y = 1.38;

/**
 * Mounts the Dreamscape WebGL experience onto the provided canvas and returns
 * a StrictMode-safe synchronous cleanup function.
 */
export function mountDreamscape(canvas, hintEl, containerEl, hintStyles = {}) {
  if (!canvas) return () => {};

  let disposed = false;
  let rafId = 0;

  const visibleClass = hintStyles.visibleClass ?? "is-visible";
  const hiddenClass = hintStyles.hiddenClass ?? "is-hidden";
  const titleEl = hintStyles.titleEl ?? null;
  let hintRevealed = false;

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = motionQuery.matches;
  const handleMotionChange = (e) => {
    reducedMotion = e.matches;
  };
  motionQuery.addEventListener("change", handleMotionChange);

  const getSize = () => ({
    width: containerEl?.clientWidth || window.innerWidth,
    height: containerEl?.clientHeight || window.innerHeight,
  });

  const { width: initW, height: initH } = getSize();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(initW, initH);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const fog = new THREE.FogExp2(0x000000, 0.14);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(BASE_FOV, initW / Math.max(1, initH), 0.1, 240);
  camera.position.set(0, BASE_CAMERA_Y, 0);
  camera.lookAt(0, 0.78, -12);

  // Soft nocturnal lighting: cool dim sky + near-black ground + 2 traveling point highlights
  const hemiLight = new THREE.HemisphereLight(0x6d92cf, 0x090c10, 1.55);
  scene.add(hemiLight);

  const lunarLight = new THREE.PointLight(0x9fbaff, 72, 36, 2);
  lunarLight.position.set(-1.1, 2.6, -10);
  scene.add(lunarLight);

  const emberLight = new THREE.PointLight(0xffcb96, 105, 42, 2);
  emberLight.position.set(1.4, 2.4, -24);
  scene.add(emberLight);

  const textures = {
    grass: createGrassTexture(),
    petals: {
      slender: createPetalTexture("slender"),
      cosmos: createPetalTexture("cosmos"),
      cupped: createPetalTexture("cupped"),
      star: createPetalTexture("star"),
      fringed: createPetalTexture("fringed"),
      heart: createPetalTexture("heart"),
      bell: createPetalTexture("bell"),
    },
    particle: createParticleTexture(),
  };

  const sharedUniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: reducedMotion ? 0.25 : 1.0 },
  };

  const flora = new FloraField(scene, textures, sharedUniforms);
  const particles = new ParticleField(scene, textures.particle, sharedUniforms);
  const streaks = new DustStreaks(scene);
  const sandTitle = new SandTitle(initW, initH, renderer.getPixelRatio());
  sandTitle.buildFromElement(titleEl, () => disposed);

  const hideHint = () => {
    hintRevealed = true;
    sandTitle.triggerDissolve();
    if (hintEl) {
      hintEl.classList.remove(visibleClass);
      hintEl.classList.add(hiddenClass);
    }
  };

  const controls = new ScrollController(canvas, {
    maxTravel: CORRIDOR_CONFIG.maxTravel,
    onFirstInteract: hideHint,
  });

  const pointerNdc = { x: 0, y: -0.15, active: false };
  const rayVec = new THREE.Vector3();
  const targetLightOffset = new THREE.Vector3(-1.1, 2.6, -10);
  const currentLightOffset = new THREE.Vector3(-1.1, 2.6, -10);

  const handlePointerMove = (event) => {
    if (event.pointerType === "touch") return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNdc.x = THREE.MathUtils.clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    pointerNdc.y = THREE.MathUtils.clamp(-((event.clientY - rect.top) / rect.height) * 2 + 1, -1, 1);
    pointerNdc.active = true;
  };
  window.addEventListener("pointermove", handlePointerMove, { passive: true });

  const handleResize = () => {
    if (disposed) return;
    const { width, height } = getSize();
    if (width <= 0 || height <= 0) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const pr = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(width, height);
    sandTitle.resize(width, height, pr, titleEl);
  };
  window.addEventListener("resize", handleResize);

  let resizeObserver = null;
  if (containerEl && typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(containerEl);
  }

  let elapsed = 0;
  let fadeElapsed = 0;
  let lastTimestamp = performance.now();
  let lastFov = BASE_FOV;

  const handleVisibility = () => {
    if (!document.hidden) {
      lastTimestamp = performance.now();
    }
  };
  document.addEventListener("visibilitychange", handleVisibility);

  const animate = (now) => {
    if (disposed) return;
    rafId = window.requestAnimationFrame(animate);

    const rawDelta = (now - lastTimestamp) * 0.001;
    lastTimestamp = now;
    const dt = Math.min(Math.max(rawDelta, 0), 0.05);

    const motionScale = reducedMotion ? 0.25 : 1.0;
    sharedUniforms.uWindStrength.value = motionScale;

    elapsed += dt;
    fadeElapsed = Math.min(fadeElapsed + dt, FADE_DURATION);

    if (!hintRevealed && fadeElapsed >= FADE_DURATION && !controls._hasInteracted) {
      hintRevealed = true;
      sandTitle.startFadeIn();
      hintEl?.classList.add(visibleClass);
    }

    const fadeT = fadeElapsed / FADE_DURATION;
    const fadeEase = 1 - Math.pow(1 - fadeT, 3);
    const fogEase = 1 - Math.pow(1 - fadeT, 2);

    renderer.toneMappingExposure = TARGET_EXPOSURE * fadeEase;
    fog.density = THREE.MathUtils.lerp(0.14, TARGET_FOG_DENSITY, fogEase);
    sharedUniforms.uTime.value = elapsed;

    const { travel, speedNorm } = controls.update(dt);
    const baseZ = -travel;

    const idleX =
      (Math.sin(elapsed * 0.42) * 0.065 + Math.sin(elapsed * 0.17) * 0.03) *
      motionScale;
    const idleY = Math.sin(elapsed * 0.65) * 0.026 * motionScale;
    const walkBobY = Math.sin(travel * 1.15) * 0.026 * speedNorm * motionScale;
    const walkBobX = Math.cos(travel * 0.575) * 0.03 * speedNorm * motionScale;
    const camRoll =
      (Math.cos(elapsed * 0.37) * 0.005 +
        Math.sin(travel * 0.575) * 0.008 * speedNorm) *
      motionScale;

    camera.position.set(idleX + walkBobX, BASE_CAMERA_Y + idleY + walkBobY, baseZ);
    camera.lookAt(idleX * 0.35, 0.78 + walkBobY * 0.4, baseZ - 12);
    camera.rotateZ(camRoll);

    const targetFov = BASE_FOV + MAX_FOV_BOOST * speedNorm * motionScale;
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6.0 * dt));
    if (Math.abs(camera.fov - lastFov) > 0.001) {
      camera.updateProjectionMatrix();
      lastFov = camera.fov;
    }

    if (pointerNdc.active) {
      camera.updateMatrixWorld();
      rayVec.set(pointerNdc.x, pointerNdc.y, 0.5).unproject(camera).sub(camera.position).normalize();
      const planeHitT = rayVec.y < -0.025 ? (0.45 - camera.position.y) / rayVec.y : 20.0;
      const dist = THREE.MathUtils.clamp(planeHitT, 3.2, 20.0);
      targetLightOffset.set(
        THREE.MathUtils.clamp(rayVec.x * dist, -4.5, 4.5),
        THREE.MathUtils.clamp(camera.position.y + rayVec.y * dist + 1.25, 1.55, 2.75),
        rayVec.z * dist
      );
    } else {
      targetLightOffset.set(
        Math.sin(elapsed * 0.29) * 1.9,
        2.55 + Math.cos(elapsed * 0.41) * 0.35,
        -9.5 + Math.sin(elapsed * 0.22) * 4.0
      );
    }
    const lightDamp = 1 - Math.exp(-10.0 * dt);
    currentLightOffset.lerp(targetLightOffset, lightDamp);
    lunarLight.position.set(
      THREE.MathUtils.clamp(camera.position.x + currentLightOffset.x, -4.5, 4.5),
      currentLightOffset.y,
      camera.position.z + currentLightOffset.z
    );

    emberLight.position.set(
      Math.cos(elapsed * 0.24) * 2.2,
      2.35 + Math.sin(elapsed * 0.36) * 0.3,
      baseZ - 23.0 + Math.cos(elapsed * 0.17) * 5.5
    );

    flora.update(baseZ, dt, motionScale);
    particles.update(baseZ, fadeEase, lunarLight.position, emberLight.position);
    streaks.update(baseZ, speedNorm * motionScale, fadeEase, fog.density);
    sandTitle.update(dt, elapsed, speedNorm, reducedMotion);

    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    sandTitle.render(renderer);
  };

  rafId = window.requestAnimationFrame(() => {
    if (disposed) return;
    renderer.compile(scene, camera);

    lastTimestamp = performance.now();
    rafId = window.requestAnimationFrame(animate);
  });

  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    motionQuery.removeEventListener("change", handleMotionChange);
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("resize", handleResize);
    resizeObserver?.disconnect();
    document.removeEventListener("visibilitychange", handleVisibility);
    controls.dispose();
    flora.dispose();
    particles.dispose();
    streaks.dispose();
    sandTitle.dispose();
    textures.grass.dispose();
    textures.petals.slender.dispose();
    textures.petals.cosmos.dispose();
    textures.petals.cupped.dispose();
    textures.petals.star.dispose();
    textures.petals.fringed.dispose();
    textures.petals.heart.dispose();
    textures.petals.bell.dispose();
    textures.particle.dispose();
    renderer.dispose();
  };
}
