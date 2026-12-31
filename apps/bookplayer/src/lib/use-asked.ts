/**
 * For a page that asks the server for something that can change meanwhile: a
 * count that goes up each time to ask at once, for an effect to depend on. It
 * does so by itself when the page is looked at again.
 */

import { useCallback, useEffect, useState } from "react";

export function useAsked(): [asked: number, askAgain: () => void] {
  const [asked, setAsked] = useState(0);
  const askAgain = useCallback(() => setAsked((count) => count + 1), []);

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) askAgain();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [askAgain]);

  return [asked, askAgain];
}
