import { useCallback, useRef, useState } from "react";

/**
 * React state whose latest value can be read at once: `set` updates a ref
 * before React renders, so keys arriving faster than renders (key repeat, a
 * burst of input) each see the previous key's effect.
 */
export function useLatest<T>(
  initial: T | (() => T),
): [T, (next: T | ((prev: T) => T)) => T, () => T] {
  const [value, setValue] = useState(initial);
  const ref = useRef(value);
  const set = useCallback((next: T | ((prev: T) => T)) => {
    ref.current =
      typeof next === "function" ? (next as (prev: T) => T)(ref.current) : next;
    setValue(ref.current);
    return ref.current;
  }, []);
  const get = useCallback(() => ref.current, []);
  return [value, set, get];
}
