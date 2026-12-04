'use client';

import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import Image from 'next/image';

export default function AfrofutureHero() {
  const videoRef = useRef<HTMLVideoElement>(null);

  // Mobile browsers only autoplay muted videos, and iOS Safari also won't start one that isn't
  // visible yet. React sets `muted` too late for iOS, so set it here, then keep trying to play:
  // when the video has data, when it scrolls into view, for the first few seconds after load,
  // and on the first tap. Low Power Mode can still block it; the photo underneath then shows.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.defaultMuted = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');

    const play = () => {
      if (video.paused) video.play().catch(() => {});
    };
    play();

    const mediaEvents = ['loadedmetadata', 'loadeddata', 'canplay'] as const;
    mediaEvents.forEach((event) => video.addEventListener(event, play));
    const userEvents = ['touchend', 'click', 'scroll'] as const;
    userEvents.forEach((event) => window.addEventListener(event, play, { passive: true }));
    document.addEventListener('visibilitychange', play);
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && play());
    observer.observe(video);
    let tries = 0;
    const timer = setInterval(() => {
      play();
      if (!video.paused || ++tries >= 20) clearInterval(timer);
    }, 500);

    const cleanUp = () => {
      clearInterval(timer);
      observer.disconnect();
      mediaEvents.forEach((event) => video.removeEventListener(event, play));
      userEvents.forEach((event) => window.removeEventListener(event, play));
      document.removeEventListener('visibilitychange', play);
    };
    // Once it is playing, the listeners are no longer needed.
    video.addEventListener('playing', cleanUp, { once: true });
    return cleanUp;
  }, []);

  return (
    // No fade-in on the wrapper: iOS won't autoplay a video inside an invisible (opacity 0) element.
    <div className="relative h-screen w-full overflow-hidden">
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
        tabIndex={-1}
        className="hero-video pointer-events-none absolute inset-0 h-full w-full object-cover"
      >
        {/* Full 720p everywhere: phones crop the landscape clip hardest, so they need every pixel. */}
        <source src="/media/videos/experience-720.mp4" type="video/mp4" />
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
    </div>
  );
}