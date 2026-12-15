"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./dreamscape.module.css";
import { mountDreamscape } from "./src/main";

const TARGET_AUDIO_VOLUME = 0.75;

function VolumeOnIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function VolumeMutedIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

export default function DreamscapePage() {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const titleRef = useRef(null);
  const hintRef = useRef(null);
  const audioRef = useRef(null);
  const audioBtnRef = useRef(null);

  const [muted, setMuted] = useState(false);
  const [awaitingGesture, setAwaitingGesture] = useState(false);
  const userLockedMuteRef = useRef(false);
  const needsUnlockRef = useRef(false);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";

    const audio = audioRef.current;
    let active = true;

    const removeUnlockListeners = () => {
      window.removeEventListener("pointerdown", unlockAudio, { capture: true });
      window.removeEventListener("click", unlockAudio, { capture: true });
      window.removeEventListener("touchstart", unlockAudio, { capture: true });
      window.removeEventListener("keydown", unlockAudio, { capture: true });
      window.removeEventListener("wheel", unlockAudio, { capture: true });
    };

    const startAudioNow = () => {
      if (!audio || userLockedMuteRef.current) return Promise.resolve();
      audio.muted = false;
      try {
        audio.volume = TARGET_AUDIO_VOLUME;
      } catch {
        // Ignore read-only volume on iOS Safari
      }
      return audio.play();
    };

    const attemptPlay = () => {
      if (!active || !audio || userLockedMuteRef.current) return;
      startAudioNow()
        .then(() => {
          if (!active) return;
          needsUnlockRef.current = false;
          setAwaitingGesture(false);
          removeUnlockListeners();
        })
        .catch((err) => {
          if (!active) return;
          if (err?.name === "NotAllowedError") {
            needsUnlockRef.current = true;
            setAwaitingGesture(true);
          }
        });
    };

    const unlockAudio = (event) => {
      if (!active || !audio || !needsUnlockRef.current || userLockedMuteRef.current) {
        return;
      }
      if (audioBtnRef.current?.contains(event.target)) {
        return;
      }
      attemptPlay();
    };

    const handleCanPlay = () => {
      if (!active || !audio || userLockedMuteRef.current) return;
      if (audio.paused && !needsUnlockRef.current) {
        attemptPlay();
      }
    };

    const handlePlaying = () => {
      if (!active) return;
      needsUnlockRef.current = false;
      setAwaitingGesture(false);
      removeUnlockListeners();
    };

    if (audio) {
      attemptPlay();
      audio.addEventListener("canplay", handleCanPlay);
      audio.addEventListener("playing", handlePlaying);
      window.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
      window.addEventListener("click", unlockAudio, { capture: true, passive: true });
      window.addEventListener("touchstart", unlockAudio, { capture: true, passive: true });
      window.addEventListener("keydown", unlockAudio, { capture: true });
      window.addEventListener("wheel", unlockAudio, { capture: true, passive: true });
    }

    const cleanup = mountDreamscape(
      canvasRef.current,
      hintRef.current,
      containerRef.current,
      {
        titleEl: titleRef.current,
        visibleClass: styles.isVisible,
        hiddenClass: styles.isHidden,
      }
    );

    return () => {
      active = false;
      removeUnlockListeners();
      if (audio) {
        audio.removeEventListener("canplay", handleCanPlay);
        audio.removeEventListener("playing", handlePlaying);
        audio.pause();
      }
      cleanup();
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, []);

  const toggleMute = () => {
    const audio = audioRef.current;
    if (!audio) return;

    // If audio is unmuted in UI but paused due to browser autoplay block, start playing instead of muting
    if (!muted && audio.paused) {
      userLockedMuteRef.current = false;
      needsUnlockRef.current = false;
      audio.muted = false;
      try {
        audio.volume = TARGET_AUDIO_VOLUME;
      } catch {
        // Ignore read-only volume on iOS Safari
      }
      audio
        .play()
        .then(() => setAwaitingGesture(false))
        .catch(() => {});
      return;
    }

    needsUnlockRef.current = false;
    setAwaitingGesture(false);
    const nextMuted = !muted;
    userLockedMuteRef.current = nextMuted;
    audio.muted = nextMuted;
    setMuted(nextMuted);

    if (!nextMuted) {
      try {
        audio.volume = TARGET_AUDIO_VOLUME;
      } catch {
        // Ignore read-only volume on iOS Safari
      }
      if (audio.paused) {
        audio.play().catch(() => {});
      }
    }
  };

  return (
    <main ref={containerRef} className={styles.viewport}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        aria-label="Interactive midnight meadow corridor"
      />
      <div className={styles.vignette} aria-hidden="true" />
      <div className={styles.cinematicBlur} aria-hidden="true" />
      <div ref={hintRef} className={styles.heroOverlay}>
        <h1 ref={titleRef} className={styles.heroTitle}>
          PUT YOUR MIND
          <br />
          AT EASE
        </h1>
        <p className={styles.heroSubtitle}>SCROLL TO BEGIN</p>
      </div>
      <audio ref={audioRef} src="/dreamscape/audio" loop preload="auto" />
      <button
        ref={audioBtnRef}
        type="button"
        className={`${styles.audioToggle} ${awaitingGesture && !muted ? styles.audioAwaiting : ""}`}
        onClick={toggleMute}
        aria-label={
          muted
            ? "Unmute ambient audio"
            : awaitingGesture
              ? "Click to start ambient audio"
              : "Mute ambient audio"
        }
        aria-pressed={muted}
        title={
          muted
            ? "Unmute audio"
            : awaitingGesture
              ? "Click anywhere to start audio"
              : "Mute audio"
        }
      >
        {muted ? <VolumeMutedIcon /> : <VolumeOnIcon />}
      </button>
    </main>
  );
}
