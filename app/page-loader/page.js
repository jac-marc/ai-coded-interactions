"use client"

import { useEffect, useState } from 'react';
import { Space_Grotesk } from 'next/font/google';
import PageLoader from '../../components/Pageloader';
import styles from './page-loader.module.css';

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: '400',
  style: 'normal',
  display: 'swap',
});

export default function PageLoaderPage() {
  const [loading, setLoading] = useState(true);
  const [exiting, setExiting] = useState(false);
  const [cycle, setCycle] = useState(0);

  const handleLoadingComplete = () => {
    setLoading(false);
  };

  const handleContinue = () => {
    if (exiting) return;
    setExiting(true);
  };

  useEffect(() => {
    if (!exiting) return;

    const timer = setTimeout(() => {
      setExiting(false);
      setCycle((prev) => prev + 1);
      setLoading(true);
    }, 500);

    return () => clearTimeout(timer);
  }, [exiting]);

  return (
    <>
      {loading ? (
        <PageLoader key={cycle} onComplete={handleLoadingComplete} />
      ) : (
        <div
          className={`fixed inset-0 w-full h-screen flex items-center overflow-hidden transition-opacity duration-500 ease-in-out ${
            exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <h1 className={styles.track}>
            <span className={styles.text}>PAGE LOADED</span>
            <span className={styles.text} aria-hidden="true">PAGE LOADED</span>
          </h1>

          <button
            type="button"
            onClick={handleContinue}
            disabled={exiting}
            className={`${spaceGrotesk.className} absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 bg-black text-white border border-white px-8 py-4 text-lg tracking-wider uppercase cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white`}
          >
            CONTINUE
          </button>
        </div>
      )}
    </>
  );
}