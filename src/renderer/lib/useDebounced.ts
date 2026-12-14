import { useEffect, useState } from 'react';

/** Restituisce `value` con un ritardo: utile per non interrogare i dati a ogni tasto premuto. */
export function useDebounced<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}
