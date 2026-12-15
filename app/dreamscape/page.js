"use client";

import { useEffect, useRef } from "react";
import styles from "./dreamscape.module.css";
import { mountDreamscape } from "./src/main";

export default function DreamscapePage() {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const titleRef = useRef(null);
  const hintRef = useRef(null);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";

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
      cleanup();
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, []);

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
    </main>
  );
}
