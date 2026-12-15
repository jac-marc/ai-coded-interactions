import * as THREE from "three";
import { createRng } from "./rng.js";

/**
 * Extracts exact visual line bounding rects and text slices from a DOM heading
 * so the offscreen canvas rasterization matches the browser's exact layout.
 */
function collectVisualLines(element) {
  const lines = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();

  let node;
  while ((node = walker.nextNode())) {
    const text = node.textContent;
    if (!text || !text.trim()) continue;

    // Collect word end indices so wrapping never drops the trailing word
    const wordEnds = [];
    for (let i = 0; i < text.length; i++) {
      if (text[i] === " " && i > 0 && text[i - 1] !== " ") {
        wordEnds.push(i);
      }
    }
    if (text[text.length - 1] !== " ") {
      wordEnds.push(text.length);
    }

    let lineStart = 0;
    while (lineStart < text.length && text[lineStart] === " ") lineStart++;
    let prevEnd = lineStart;

    for (let w = 0; w < wordEnds.length; w++) {
      const end = wordEnds[w];
      if (end <= lineStart) continue;

      range.setStart(node, lineStart);
      range.setEnd(node, end);
      if (range.getClientRects().length > 1 && prevEnd > lineStart) {
        range.setStart(node, lineStart);
        range.setEnd(node, prevEnd);
        const rect = range.getBoundingClientRect();
        const slice = text.slice(lineStart, prevEnd).trim();
        if (slice && rect.width > 0) lines.push({ text: slice, rect });

        lineStart = prevEnd;
        while (lineStart < text.length && text[lineStart] === " ") lineStart++;
      }
      prevEnd = end;
    }

    if (prevEnd > lineStart) {
      range.setStart(node, lineStart);
      range.setEnd(node, prevEnd);
      const rect = range.getBoundingClientRect();
      const slice = text.slice(lineStart, prevEnd).trim();
      if (slice && rect.width > 0) lines.push({ text: slice, rect });
    }
  }

  // Fallback if word-boundary walk missed anything
  if (lines.length === 0) {
    const rect = element.getBoundingClientRect();
    const raw = element.innerText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const lineH = rect.height / Math.max(1, raw.length);
    raw.forEach((txt, idx) => {
      lines.push({
        text: txt,
        rect: new DOMRect(rect.left, rect.top + idx * lineH, rect.width, lineH),
      });
    });
  }

  return lines;
}

/**
 * Renders the hero title as crisp GPU points that stay stationary at rest and
 * dissolve into wind-blown desert sand grains when scrolling begins.
 */
export class SandTitle {
  constructor(width, height, pixelRatio) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = pixelRatio;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(0, this.width, this.height, 0, -1, 1);

    this.geometry = new THREE.BufferGeometry();
    this.uniforms = {
      uTime: { value: 0 },
      uIntroAlpha: { value: 0 },
      uIntroLift: { value: 8 },
      uDissolve: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uSampleStep: { value: 0.5 },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntroAlpha;
        uniform float uIntroLift;
        uniform float uDissolve;
        uniform float uPixelRatio;
        uniform float uSampleStep;

        attribute vec2 aNorm;
        attribute float aAlpha;
        attribute vec3 aSeed;

        varying float vAlpha;
        varying float vFlight;

        float hash21( vec2 p ) {
          p = fract( p * vec2( 123.34, 456.21 ) );
          p += dot( p, p + 45.32 );
          return fract( p.x * p.y );
        }

        float valueNoise( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          float a = hash21( i );
          float b = hash21( i + vec2( 1.0, 0.0 ) );
          float c = hash21( i + vec2( 0.0, 1.0 ) );
          float d = hash21( i + vec2( 1.0, 1.0 ) );
          return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
        }

        void main() {
          // Multi-scale patch erosion so gusts lift ragged pockets across different letters
          float n1 = valueNoise( aNorm * vec2( 6.0, 3.8 ) + vec2( 1.3, 0.7 ) );
          float n2 = valueNoise( aNorm * vec2( 15.0, 9.5 ) ) * 0.45;
          float nPatch = valueNoise( aNorm * vec2( 3.2, 2.2 ) + vec2( 5.4, 2.9 ) );
          float noiseMix = clamp( ( n1 + n2 ) * 0.68, 0.0, 1.0 );

          float tStart = noiseMix * 0.24 + nPatch * 0.14 + ( 1.0 - aNorm.x ) * 0.06 + aSeed.x * 0.05;
          tStart = clamp( tStart * 0.85, 0.0, 0.42 );

          float flight = clamp( ( uDissolve - tStart ) / 0.58, 0.0, 1.0 );
          vFlight = flight;

          vec3 pos = position;
          pos.y -= uIntroLift;

          if ( flight > 0.0 ) {
            // Spatially varying gust angles + per-grain scatter so letters blow in diverse directions
            float regionAngle = ( valueNoise( aNorm * vec2( 4.6, 3.2 ) + vec2( 7.1, 2.3 ) ) - 0.5 ) * 5.6;
            float microAngle = ( valueNoise( aNorm * vec2( 12.0, 8.0 ) + vec2( 3.9, 6.2 ) ) - 0.5 ) * 1.9;
            float grainAngle = ( aSeed.y - 0.5 ) * 2.1;
            float gustAngle = 0.22 + regionAngle + microAngle * 0.55 + grainAngle * 0.45;

            vec2 gustDir = vec2( cos( gustAngle ), sin( gustAngle ) );
            float speedScale = 260.0 + aSeed.z * 380.0;
            float gust = pow( flight, 1.38 );

            // Curved vortex / curl drift along flight path
            float curlPhase = aSeed.x * 6.2831 + aNorm.x * 4.5 + aNorm.y * 3.4;
            float curlAmp = smoothstep( 0.0, 0.25, flight ) * ( 0.4 + 0.6 * flight );
            float curlSpin = uTime * ( 2.2 + aSeed.y * 2.0 ) + curlPhase;
            vec2 perpDir = vec2( -gustDir.y, gustDir.x );
            vec2 turbulence =
              perpDir * sin( curlSpin ) * ( 36.0 + aSeed.z * 48.0 ) * curlAmp +
              gustDir * cos( curlSpin * 0.7 ) * 22.0 * curlAmp;

            pos.xy += gustDir * ( gust * speedScale ) + turbulence;
          }

          gl_Position = projectionMatrix * modelViewMatrix * vec4( pos, 1.0 );

          float baseSize = max( 1.0, 1.15 * uSampleStep * uPixelRatio );
          float sandSize = max(
            1.0,
            mix( 1.15 * uSampleStep, 0.5 + aSeed.z * 1.6, smoothstep( 0.0, 0.22, flight ) ) * uPixelRatio
          );
          gl_PointSize = mix( baseSize, sandSize, step( 0.001, flight ) );

          // Keep grains visible far into their flight; fade gently only at the tail
          float flightFade = 1.0 - smoothstep( 0.68, 1.0, flight );
          vAlpha = aAlpha * uIntroAlpha * flightFade;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vFlight;

        void main() {
          if ( vAlpha <= 0.004 ) discard;

          // Stationary glyphs stay razor-crisp square pixels; detached grains round into sand motes
          vec2 p = gl_PointCoord - vec2( 0.5 );
          float dist = length( p ) * 2.0;
          float roundMask = 1.0 - smoothstep( 0.35, 1.0, dist );
          float shapeAlpha = mix( 1.0, roundMask, smoothstep( 0.0, 0.16, vFlight ) );

          float finalAlpha = vAlpha * shapeAlpha;
          if ( finalAlpha <= 0.004 ) discard;

          vec3 pureWhite = vec3( 1.0 );
          vec3 desertSand = vec3( 0.93, 0.85, 0.72 );
          vec3 col = mix( pureWhite, desertSand, smoothstep( 0.04, 0.6, vFlight ) );

          gl_FragColor = vec4( col, finalAlpha );
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.scene.add(this.points);

    this._ready = false;
    this._introStarted = false;
    this._introElapsed = 0;
    this._dissolving = false;
    this._dissolveProgress = 0;
    this._completed = false;
  }

  /**
   * Waits for webfont readiness, samples pixels from the DOM title box, and uploads buffers.
   */
  async buildFromElement(titleEl, isDisposed) {
    if (!titleEl) return false;

    try {
      const cs = window.getComputedStyle(titleEl);
      await Promise.race([
        document.fonts.load(`${cs.fontWeight || "400"} ${cs.fontSize} "Forum"`),
        new Promise((resolve) => window.setTimeout(resolve, 1400)),
      ]);
      await document.fonts.ready;
    } catch {
      // Proceed cleanly with available font metrics
    }

    if (isDisposed?.()) return false;

    this.rebuildParticles(titleEl);
    this._ready = true;
    return true;
  }

  rebuildParticles(titleEl) {
    if (!titleEl || this._dissolving || this._completed) return;

    const cs = window.getComputedStyle(titleEl);
    const titleRect = titleEl.getBoundingClientRect();
    if (titleRect.width <= 0 || titleRect.height <= 0) return;

    const lines = collectVisualLines(titleEl);
    const pad = 12;
    const sampleScale = 2;
    const cssW = Math.ceil(titleRect.width + pad * 2);
    const cssH = Math.ceil(titleRect.height + pad * 2);
    const canvasW = cssW * sampleScale;
    const canvasH = cssH * sampleScale;

    const canvas = document.createElement("canvas");
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.scale(sampleScale, sampleScale);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ("letterSpacing" in ctx && cs.letterSpacing && cs.letterSpacing !== "normal") {
      ctx.letterSpacing = cs.letterSpacing;
    }
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    for (const { text, rect } of lines) {
      const m = ctx.measureText(text);
      const localCenterX = rect.left - titleRect.left + rect.width * 0.5 + pad;
      const localBaselineY =
        rect.top -
        titleRect.top +
        (rect.height + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * 0.5 +
        pad;
      ctx.fillText(text, localCenterX, localBaselineY);
    }

    const imgData = ctx.getImageData(0, 0, canvasW, canvasH).data;

    // Count sub-pixel lit points and adapt stride only on extreme 4K+ surfaces
    let litCount = 0;
    for (let i = 3; i < imgData.length; i += 4) {
      if (imgData[i] > 18) litCount++;
    }
    const stride = litCount > 125000 ? 2 : 1;
    this.uniforms.uSampleStep.value = stride / sampleScale;

    const positions = [];
    const norms = [];
    const alphas = [];
    const seeds = [];
    const rng = createRng(48271);

    for (let y = 0; y < canvasH; y += stride) {
      for (let x = 0; x < canvasW; x += stride) {
        const a = imgData[(y * canvasW + x) * 4 + 3];
        if (a <= 18) continue;

        const cssX = (x + 0.5) / sampleScale;
        const cssY = (y + 0.5) / sampleScale;
        const screenX = titleRect.left - pad + cssX;
        const screenY = titleRect.top - pad + cssY;

        positions.push(screenX, this.height - screenY, 0);
        norms.push(
          THREE.MathUtils.clamp((cssX - pad) / Math.max(1, titleRect.width), 0, 1),
          THREE.MathUtils.clamp(1 - (cssY - pad) / Math.max(1, titleRect.height), 0, 1)
        );
        alphas.push(a / 255);
        seeds.push(rng(), rng(), rng());
      }
    }

    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.setAttribute("aNorm", new THREE.Float32BufferAttribute(norms, 2));
    this.geometry.setAttribute("aAlpha", new THREE.Float32BufferAttribute(alphas, 1));
    this.geometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 3));
    this.geometry.computeBoundingSphere();

    if (this._introStarted && !this._completed) {
      this.points.visible = true;
    }
  }

  startFadeIn() {
    if (this._introStarted || this._completed) return;
    this._introStarted = true;
    if (this._ready) {
      this.points.visible = true;
    }
  }

  triggerDissolve() {
    if (this._completed || this._dissolving) return;
    this._dissolving = true;
    if (this._ready) {
      this.points.visible = true;
      // Ensure dissolve works immediately even if triggered slightly mid-fade-in
      if (this.uniforms.uIntroAlpha.value < 0.05) {
        this._completed = true;
        this.points.visible = false;
      }
    } else {
      this._completed = true;
    }
  }

  resize(width, height, pixelRatio, titleEl) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = pixelRatio;
    this.uniforms.uPixelRatio.value = pixelRatio;

    this.camera.right = this.width;
    this.camera.top = this.height;
    this.camera.updateProjectionMatrix();

    if (this._ready && !this._dissolving && !this._completed) {
      this.rebuildParticles(titleEl);
    }
  }

  update(dt, elapsed, speedNorm, reducedMotion) {
    if (!this._ready || this._completed) return;

    this.uniforms.uTime.value = elapsed;

    if (this._introStarted && !this._dissolving) {
      const dur = reducedMotion ? 0.25 : 1.2;
      this._introElapsed = Math.min(this._introElapsed + dt, dur);
      const t = this._introElapsed / dur;
      const ease = 1 - Math.pow(1 - t, 3);
      this.uniforms.uIntroAlpha.value = ease;
      this.uniforms.uIntroLift.value = reducedMotion ? 0 : (1 - ease) * 8;
      this.points.visible = true;
    }

    if (this._dissolving) {
      if (reducedMotion) {
        this.uniforms.uIntroAlpha.value = Math.max(0, this.uniforms.uIntroAlpha.value - dt * 4);
        if (this.uniforms.uIntroAlpha.value <= 0.001) {
          this._completed = true;
          this.points.visible = false;
        }
        return;
      }

      // Option A: extended ~3.4s flight so blown sand lingers visibly before fading
      const rate = 0.29 + speedNorm * 0.18;
      this._dissolveProgress = Math.min(1, this._dissolveProgress + dt * rate);
      this.uniforms.uDissolve.value = this._dissolveProgress;

      if (this._dissolveProgress >= 1) {
        this._completed = true;
        this.points.visible = false;
      }
    }
  }

  render(renderer) {
    if (!this.points.visible || this._completed) return;
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
