import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** The current time, refreshed whenever the app returns to the foreground (e.g. after midnight). */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(new Date());
    });
    return () => sub.remove();
  }, []);
  return now;
}
