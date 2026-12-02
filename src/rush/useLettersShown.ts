import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEY, type GameStorage } from '@/persistence/storage.ts';

/**
 * Whether today's letters have been shown (Antoine, 28 November 2026), and a
 * way to mark them shown. Read from the save, and read again when another tab
 * saves or the page comes back from the back-forward cache, so another tab's
 * Play takes this tab's start away, for the letters it has already shown.
 */
export function useLettersShown(
  storage: GameStorage,
  dayIndex: number,
): readonly [boolean, () => void] {
  const [shown, setShown] = useState(() => storage.lettersShown(dayIndex));
  useEffect(() => {
    const reread = () => setShown(storage.lettersShown(dayIndex));
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) reread();
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) reread();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  }, [storage, dayIndex]);
  const mark = useCallback(() => {
    storage.markLettersShown(dayIndex);
    setShown(true);
  }, [storage, dayIndex]);
  return [shown, mark] as const;
}
