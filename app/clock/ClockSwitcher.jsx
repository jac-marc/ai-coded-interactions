'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Space_Grotesk } from 'next/font/google';
import StaircaseClockV1 from './StaircaseClockV1';
import StaircaseClockV2 from './StaircaseClockV2';
import styles from './clock.module.css';

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['400'],
  display: 'swap',
});

export default function ClockSwitcher() {
  const stageRef = useRef(null);
  const [version, setVersion] = useState('V1');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [accessibleTime, setAccessibleTime] = useState('');

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setPrefersReducedMotion(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const handleInvertedChange = useCallback((isInverted) => {
    if (stageRef.current) {
      stageRef.current.dataset.clockInverted = isInverted ? 'true' : 'false';
    }
  }, []);

  const handleSelectVersion = (nextVersion) => {
    if (nextVersion !== 'V1' && stageRef.current) {
      stageRef.current.dataset.clockInverted = 'false';
    }
    setVersion(nextVersion);
  };

  return (
    <main
      ref={stageRef}
      data-clock-inverted="false"
      className={styles.stage}
      aria-label={`3D staircase real-time clock ${version}`}
    >
      <div className={styles.navScrim} aria-hidden="true" />
      <div className={styles.srOnly} aria-live="off">
        {accessibleTime}
      </div>

      {version === 'V1' ? (
        <StaircaseClockV1
          key="V1"
          prefersReducedMotion={prefersReducedMotion}
          onSecondChange={setAccessibleTime}
          onInvertedChange={handleInvertedChange}
        />
      ) : (
        <StaircaseClockV2
          key="V2"
          prefersReducedMotion={prefersReducedMotion}
          onSecondChange={setAccessibleTime}
        />
      )}

      <div className={styles.controls} role="group" aria-label="Clock version">
        <button
          type="button"
          onClick={() => handleSelectVersion('V1')}
          aria-pressed={version === 'V1'}
          className={`${styles.controlButton} ${version === 'V1' ? styles.controlButtonActive : ''} ${spaceGrotesk.className}`}
        >
          V1
        </button>
        <button
          type="button"
          onClick={() => handleSelectVersion('V2')}
          aria-pressed={version === 'V2'}
          className={`${styles.controlButton} ${version === 'V2' ? styles.controlButtonActive : ''} ${spaceGrotesk.className}`}
        >
          V2
        </button>
      </div>
    </main>
  );
}
