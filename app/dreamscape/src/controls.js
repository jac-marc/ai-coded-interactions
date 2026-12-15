import * as THREE from "three";

/**
 * Intercepts wheel, touch-drag, and keyboard navigation to advance smoothly
 * along the corridor without native page scrollbars or scroll jumps.
 */
export class ScrollController {
  constructor(targetElement, { maxTravel, onFirstInteract } = {}) {
    this.element = targetElement;
    this.maxTravel = maxTravel ?? 2400;
    this.onFirstInteract = onFirstInteract;

    this.targetTravel = 0;
    this.currentTravel = 0;
    this.smoothedSpeed = 0;
    this._touchMomentum = 0;

    this._hasInteracted = false;
    this._touchActive = false;
    this._lastTouchY = 0;
    this._lastTouchTime = 0;

    this._onWheel = this._onWheel.bind(this);
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);

    window.addEventListener("wheel", this._onWheel, { passive: false });
    targetElement.addEventListener("touchstart", this._onTouchStart, { passive: false });
    window.addEventListener("touchmove", this._onTouchMove, { passive: false });
    window.addEventListener("touchend", this._onTouchEnd);
    window.addEventListener("touchcancel", this._onTouchEnd);
    window.addEventListener("keydown", this._onKeyDown);
  }

  _notifyInteract() {
    if (!this._hasInteracted) {
      this._hasInteracted = true;
      this.onFirstInteract?.();
    }
  }

  _addTravel(deltaUnits) {
    this.targetTravel = THREE.MathUtils.clamp(this.targetTravel + deltaUnits, 0, this.maxTravel);
  }

  _onWheel(event) {
    event.preventDefault();
    this._notifyInteract();

    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
      delta *= 18;
    } else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
      delta *= window.innerHeight * 0.75;
    }

    const clamped = THREE.MathUtils.clamp(delta, -140, 140);
    const sensitivity = 0.0185;
    this._touchMomentum = 0;
    this._addTravel(clamped * sensitivity);
  }

  _onTouchStart(event) {
    if (event.touches.length === 0) return;
    event.preventDefault();
    this._notifyInteract();
    this._touchActive = true;
    this._touchMomentum = 0;
    this._lastTouchY = event.touches[0].clientY;
    this._lastTouchTime = performance.now();
  }

  _onTouchMove(event) {
    if (!this._touchActive || event.touches.length === 0) return;
    event.preventDefault();

    const now = performance.now();
    const y = event.touches[0].clientY;
    const dy = this._lastTouchY - y; // swipe up -> advance forward
    const dtMs = Math.max(4, now - this._lastTouchTime);

    const clampedDy = THREE.MathUtils.clamp(dy, -120, 120);
    const step = clampedDy * 0.042;
    this._addTravel(step);
    this._touchMomentum = THREE.MathUtils.clamp((step / dtMs) * 16.67, -1.8, 1.8);

    this._lastTouchY = y;
    this._lastTouchTime = now;
  }

  _onTouchEnd() {
    this._touchActive = false;
  }

  _onKeyDown(event) {
    let step = 0;
    if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === " ") {
      step = event.key === "PageDown" ? 6.0 : 2.2;
    } else if (event.key === "ArrowUp" || event.key === "PageUp") {
      step = event.key === "PageUp" ? -6.0 : -2.2;
    }
    if (step !== 0) {
      event.preventDefault();
      this._notifyInteract();
      this._addTravel(step);
    }
  }

  /**
   * Advances damped travel position and returns { travel, speedNorm }.
   */
  update(dt) {
    if (!this._touchActive && Math.abs(this._touchMomentum) > 0.001) {
      this._addTravel(this._touchMomentum * (dt * 60));
      this._touchMomentum *= Math.exp(-4.5 * dt);
    }

    const prevTravel = this.currentTravel;
    // Frame-rate-independent exponential smoothing (~0.08 at 60 fps)
    const damp = 1 - Math.exp(-5.0 * dt);
    this.currentTravel += (this.targetTravel - this.currentTravel) * damp;

    const rawSpeed = Math.abs(this.currentTravel - prevTravel) / Math.max(dt, 0.0005);
    const speedBlend = 1 - Math.exp(-7.5 * dt);
    this.smoothedSpeed += (rawSpeed - this.smoothedSpeed) * speedBlend;

    const speedNorm = THREE.MathUtils.clamp(this.smoothedSpeed / 14.0, 0, 1);
    return { travel: this.currentTravel, speedNorm };
  }

  dispose() {
    window.removeEventListener("wheel", this._onWheel);
    this.element.removeEventListener("touchstart", this._onTouchStart);
    window.removeEventListener("touchmove", this._onTouchMove);
    window.removeEventListener("touchend", this._onTouchEnd);
    window.removeEventListener("touchcancel", this._onTouchEnd);
    window.removeEventListener("keydown", this._onKeyDown);
  }
}
