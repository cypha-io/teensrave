'use client';

import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import Image from 'next/image';

export default function AfrofutureHero() {
  const videoRef = useRef<HTMLVideoElement>(null);

  // Mobile browsers only autoplay videos that are muted as a DOM property; React sets the `muted`
  // attribute too late for iOS Safari, so set it here and start playback explicitly. If the browser
  // still refuses (e.g. Low Power Mode), try again on the first touch or scroll.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.defaultMuted = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    const play = () => video.play().catch(() => {});
    play();
    const retry = () => {
      if (video.paused) play();
    };
    const events = ['touchstart', 'scroll', 'click'] as const;
    events.forEach((event) => window.addEventListener(event, retry, { once: true, passive: true }));
    document.addEventListener('visibilitychange', retry);
    return () => {
      events.forEach((event) => window.removeEventListener(event, retry));
      document.removeEventListener('visibilitychange', retry);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 1 }}
      className="relative h-screen w-full overflow-hidden"
    >
      {/* Photo first (fast first paint), then the festival video plays over it. */}
      <Image
        src="/bg.jpg"
        alt=""
        fill
        priority
        sizes="100vw"
        className="absolute inset-0 h-full w-full object-cover object-top"
      />
      <video
        ref={videoRef}
        autoPlay
        loop
        muted
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        preload="auto"
        poster="/media/site/experience-poster.jpg"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
      >
        {/* 720p for tablets and desktops, a lighter 540p for phones; the browser picks one. */}
        <source src="/media/videos/experience-720.mp4" type="video/mp4" media="(min-width: 768px)" />
        <source src="/media/videos/experience-540.mp4" type="video/mp4" />
      </video>

      {/* Dark overlay */}
      <div className="absolute inset-0 bg-black/50" />
 
      {/* Main Content */}
      <div className="relative z-10 h-full flex items-center justify-center px-3 sm:px-4 md:px-6 lg:px-8">
        <div className="text-center max-w-6xl mx-auto w-full">

          {/* First Line - Uniting Our Stories */}
          <motion.h1
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.5, ease: "easeOut" }}
            className="text-3xl xs:text-4xl sm:text-5xl md:text-6xl lg:text-7xl xl:text-8xl 2xl:text-9xl font-black mb-4 sm:mb-6 text-white leading-tight uppercase stroke-1 sm:stroke-2"
            style={{
              color: 'var(--off-white)',
              WebkitTextStrokeWidth: '1px',
              textTransform: 'uppercase',
              whiteSpace: 'pre',
              marginTop: 0,
              marginBottom: '3px',
              fontWeight: 800,
              lineHeight: '.9',
              fontFamily: 'Impact, Haettenschweiler, Arial Narrow Bold, sans-serif',
            }}
          >
            Elevate Your Voice.
          </motion.h1>

          {/* Second Line - Igniting Our Future (Outline Only) */}
          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.8, ease: "easeOut" }}
            className="text-3xl xs:text-4xl sm:text-5xl md:text-6xl lg:text-7xl xl:text-8xl 2xl:text-9xl font-black leading-tight uppercase stroke-1 sm:stroke-2"
            style={{
              color: 'transparent',
              WebkitTextStrokeWidth: '1px',
              WebkitTextStroke: '1px var(--off-white)',
              textTransform: 'uppercase',
              whiteSpace: 'pre',
              marginTop: 0,
              marginBottom: '3px',
              fontWeight: 800,
              lineHeight: '.9',
              fontFamily: 'Impact, Haettenschweiler, Arial Narrow Bold, sans-serif',
            }}
          >
            Redefine the Culture.
          </motion.h2>

        </div>
      </div>
    </motion.div>
  );
}