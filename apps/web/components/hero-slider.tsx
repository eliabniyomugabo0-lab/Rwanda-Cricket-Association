'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { cn } from '@rca/shared';

/**
 * Full-bleed background slider for marketing surfaces (landing hero).
 *
 * Cross-fades through the supplied `/images/...` assets every 6 seconds.
 * Decorative only (`aria-hidden`); the foreground content carries the
 * meaning. Respects the page as-is — no controls by design.
 */
export function HeroSlider({
  images,
  showControls = true,
  intervalMs = 6000,
  sizes = '100vw',
}: {
  images: string[];
  showControls?: boolean;
  intervalMs?: number;
  sizes?: string;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (images.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => {
      // Don't rotate (repaint full-screen photos) while the tab is hidden.
      if (document.hidden) return;
      setIndex((current) => (current + 1) % images.length);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [images.length, intervalMs]);

  return (
    <div className="absolute inset-0 overflow-hidden">
      {images.map((src, i) => (
        <Image
          key={src}
          src={src}
          alt=""
          fill
          preload={i === 0}
          fetchPriority={i === 0 ? 'high' : 'low'}
          sizes={sizes}
          className={cn(
            'object-cover transition-opacity duration-[1600ms] ease-in-out',
            i === index ? 'opacity-100' : 'opacity-0',
          )}
        />
      ))}
      {showControls && images.length > 1 && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 gap-2">
          {images.map((src, i) => (
            <button
              key={src}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Show photo ${i + 1}`}
              aria-current={i === index || undefined}
              className="flex h-11 w-11 items-center justify-center"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-2 rounded-full transition-all duration-300',
                  i === index ? 'w-6 bg-white' : 'w-2 bg-white/40 hover:bg-white/70',
                )}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
