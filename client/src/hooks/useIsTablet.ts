import { useEffect, useState } from 'react';

const TABLET_QUERY = '(min-width: 900px) and (min-height: 600px)';

/**
 * Detects iPad / tablet & desktop viewports while strictly keeping
 * all phone screens (including large landscape phones like 932×430) on the phone layout.
 */
export function useIsTablet(): boolean {
  const [isTablet, setIsTablet] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(TABLET_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(TABLET_QUERY);
    const onChange = (e: MediaQueryListEvent) => setIsTablet(e.matches);
    setIsTablet(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return isTablet;
}
