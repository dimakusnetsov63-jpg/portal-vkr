"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Keeps a real horizontally-scrollable container and a slim "fake" scrollbar
 * track in sync, and keeps the fake track's inner width matching the real
 * content width so its thumb stays proportionally sized.
 */
export function useHorizontalScrollSync(mounted = true) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const fakeRef = useRef<HTMLDivElement>(null);
  const [innerWidth, setInnerWidth] = useState(0);

  useEffect(() => {
    const real = scrollRef.current;
    const fake = fakeRef.current;
    if (!mounted || !real || !fake) return;
    let lock = false;
    const onRealScroll = () => {
      if (lock) return;
      lock = true;
      fake.scrollLeft = real.scrollLeft;
      lock = false;
    };
    const onFakeScroll = () => {
      if (lock) return;
      lock = true;
      real.scrollLeft = fake.scrollLeft;
      lock = false;
    };
    real.addEventListener("scroll", onRealScroll);
    fake.addEventListener("scroll", onFakeScroll);

    // The width can change after render too (font load, resized sidebar, columns).
    const measure = () => setInnerWidth(real.scrollWidth);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(real);
    if (real.firstElementChild) observer?.observe(real.firstElementChild);
    if (!observer) {
      measure();
      window.addEventListener("resize", measure);
    }
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", measure);
      real.removeEventListener("scroll", onRealScroll);
      fake.removeEventListener("scroll", onFakeScroll);
    };
  }, [mounted]);

  return { scrollRef, fakeRef, innerWidth };
}
