'use client';

import { useEffect, type RefObject } from 'react';

import { createHomeParallax } from '@/lib/parallax';

export function useHomeParallax(
  stageRef: RefObject<HTMLElement | null>,
  refreshKey?: string | number,
) {
  useEffect(() => {
    if (!stageRef.current) return;

    const controller = createHomeParallax();
    controller.mount();
    return () => controller.unmount();
  }, [stageRef, refreshKey]);
}
