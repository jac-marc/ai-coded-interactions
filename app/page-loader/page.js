"use client"

import { useState } from 'react';
import PageLoader from '../../components/Pageloader';
import styles from './page-loader.module.css';

export default function PageLoaderPage() {
  const [loading, setLoading] = useState(true);

  const handleLoadingComplete = () => {
    setLoading(false);
  };

  return (
    <>
      {loading ? (
        <PageLoader onComplete={handleLoadingComplete} />
      ) : (
        <div className="fixed inset-0 w-full h-screen flex items-center overflow-hidden">
          <h1 className={styles.track}>
            <span className={styles.text}>PAGE LOADED</span>
            <span className={styles.text} aria-hidden="true">PAGE LOADED</span>
          </h1>
        </div>
      )}
    </>
  );
}