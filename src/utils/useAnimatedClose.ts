import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Keeps a dialog mounted long enough to play its closing animation.
 *
 * The parent still owns the open flag. `requestClose` starts the exit, then
 * calls the real onClose after the animation, so the dialog fades and shrinks
 * instead of vanishing. Pair it with the `animate-out` classes in index.css.
 * Users who ask for reduced motion get an instant close.
 */
export function useAnimatedClose(onClose: () => void, durationMs = 150) {
  const [isClosing, setIsClosing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const requestClose = useCallback(() => {
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduceMotion) {
      onCloseRef.current();
      return;
    }

    setIsClosing((already) => {
      if (already) return already;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setIsClosing(false);
        onCloseRef.current();
      }, durationMs);
      return true;
    });
  }, [durationMs]);

  return { isClosing, requestClose };
}
