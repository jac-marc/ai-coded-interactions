import * as THREE from "three";

/**
 * Generates a vertical grass blade gradient texture with fine fibrous veins
 * and a softly feathered tapered botanical silhouette.
 */
export function createGrassTexture() {
  const width = 128;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const img = ctx.createImageData(width, height);
  const data = img.data;

  for (let y = 0; y < height; y++) {
    // flipY=true: y=0 maps to v=1 (tip), y=height maps to v=0 (base)
    const t = 1 - y / (height - 1);
    const halfWidth = 0.46 * Math.pow(Math.max(0.001, 1 - t), 0.48);

    // Botanical luminance gradient: shadowed base -> luminous soft tip
    const baseLum = 0.38 + 0.62 * Math.pow(t, 0.72);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const dist = Math.abs(u - 0.5);

      const edgeFeather = 0.055 * (1 - t * 0.45);
      const tipFade = t > 0.94 ? Math.max(0, 1 - (t - 0.94) / 0.06) : 1;
      const alphaRaw =
        Math.max(0, Math.min(1, (halfWidth - dist) / edgeFeather + 0.5)) * tipFade;

      // Subtle central midrib + fine parallel blade fibers
      const midrib = Math.exp(-Math.pow((u - 0.5) * 14, 2)) * 0.12;
      const fiber = Math.sin(u * Math.PI * 16) * 0.035;
      const lum = Math.min(1, Math.max(0.14, baseLum + midrib + fiber));

      // Slight cool-olive tint toward root, clean pale sage at tip so instanceColor pops
      const r = Math.round(Math.min(255, lum * (215 + 38 * t)));
      const g = Math.round(Math.min(255, lum * (232 + 23 * t)));
      const b = Math.round(Math.min(255, lum * (205 + 32 * t)));
      const a = Math.round(alphaRaw * 255);

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Generates organic veined petal textures ('slender', 'cosmos', 'cupped', 'star', 'fringed', 'heart', or 'bell').
 */
export function createPetalTexture(variant = "cupped") {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    // t=0 at petal base (y=size-1), t=1 at outer tip (y=0)
    const t = 1 - y / (size - 1);

    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const dx = (u - 0.5) * 2; // [-1, 1]
      const absDx = Math.abs(dx);

      let maxW = 0.45;
      let topCurve = 0.96;

      if (variant === "slender") {
        // Long narrow daisy / zinnia ray petal
        maxW = 0.14 + 0.34 * Math.sin(Math.pow(t, 0.7) * Math.PI);
        topCurve = 0.96 - 0.08 * Math.pow(absDx / Math.max(0.1, maxW), 2);
      } else if (variant === "cosmos") {
        // Broad fan petal with soft 3-lobe cosmos scallop at the top
        maxW = 0.14 + 0.72 * Math.pow(Math.sin(Math.min(1, t * 0.92) * Math.PI * 0.72), 0.78);
        const scallop = 0.032 * Math.cos(dx * Math.PI * 3.2);
        topCurve = 0.93 + scallop - 0.09 * dx * dx;
      } else if (variant === "star") {
        // Pointed lanceolate star petal (forget-me-not / campion)
        maxW = 0.14 + 0.52 * Math.sin(Math.pow(t, 0.52) * Math.PI);
        topCurve = 0.98 - 0.36 * Math.pow(absDx / Math.max(0.12, maxW), 1.4);
      } else if (variant === "fringed") {
        // Deeply serrated / notched fan petal (cornflower / ragged robin / marigold)
        maxW = 0.12 + 0.74 * Math.pow(Math.min(1, t * 1.05), 0.65);
        const teeth = 0.085 * Math.sin(dx * Math.PI * 7.5);
        topCurve = 0.9 + teeth - 0.12 * dx * dx;
      } else if (variant === "heart") {
        // Heart-notched wild clover / cherry petal
        maxW = 0.15 + 0.72 * Math.pow(Math.sin(Math.min(1, t * 0.94) * Math.PI * 0.74), 0.76);
        const cleft = 0.13 * Math.exp(-dx * dx * 18);
        topCurve = 0.96 - cleft - 0.11 * dx * dx;
      } else if (variant === "bell") {
        // Flared nodding bellflower lobe
        maxW = 0.22 + 0.66 * Math.pow(t, 0.55);
        topCurve = 0.96 - 0.22 * dx * dx;
      } else {
        // Rounded velvety cupped petal (buttercup / violet / poppy)
        maxW = 0.18 + 0.70 * Math.sin(Math.pow(Math.min(1, t * 0.95), 0.72) * Math.PI * 0.85);
        topCurve = 0.96 - 0.14 * dx * dx;
      }

      const edgeDistX = maxW - absDx;
      const edgeDistY = topCurve - t;
      const baseMask = Math.min(1, Math.max(0, (t - 0.015) / 0.05));
      const sideMask = Math.min(1, Math.max(0, edgeDistX / 0.085 + 0.5));
      const tipMask = Math.min(1, Math.max(0, edgeDistY / 0.065 + 0.5));
      const alpha = baseMask * sideMask * tipMask;

      // Delicate radial veins & soft translucent outer edge brightening
      const angle = Math.atan2(dx, Math.max(0.08, t));
      const veins = Math.sin(angle * 22) * 0.035 * Math.sin(t * Math.PI);
      const throatShade = 0.78 + 0.22 * Math.pow(t, 0.55);
      const rimGlow = Math.max(0, 1 - Math.min(edgeDistX, edgeDistY) * 6) * 0.06;
      const val = Math.min(1, Math.max(0.65, throatShade + veins + rimGlow));
      const c = Math.round(val * 255);

      const idx = (y * size + x) * 4;
      data[idx] = c;
      data[idx + 1] = c;
      data[idx + 2] = c;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Generates a soft blurred circular bokeh texture for atmospheric particles.
 */
export function createParticleTexture() {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.14, "rgba(255, 255, 255, 0.86)");
  grad.addColorStop(0.38, "rgba(255, 255, 255, 0.36)");
  grad.addColorStop(0.72, "rgba(255, 255, 255, 0.08)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Generates an elongated faint streak sprite for subtle forward-motion dust cues.
 */
export function createStreakTexture() {
  const width = 64;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const img = ctx.createImageData(width, height);
  const data = img.data;

  for (let y = 0; y < height; y++) {
    const ny = (y / (height - 1)) * 2 - 1;
    const wy = Math.exp(-ny * ny * 5.2);
    for (let x = 0; x < width; x++) {
      const nx = (x / (width - 1)) * 2 - 1;
      const wx = Math.exp(-nx * nx * 12.0);
      const a = Math.round(wx * wy * 255);
      const idx = (y * width + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
