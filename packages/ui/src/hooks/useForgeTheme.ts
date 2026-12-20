import { useCallback, useEffect, useState } from 'react';
import { view } from '@forge/bridge';

export type ColorMode = 'light' | 'dark';

function detectInitialMode(): ColorMode {
  const attr = document.documentElement.getAttribute('data-color-mode');
  if (attr === 'dark' || attr === 'light') {
    return attr;
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function useForgeTheme(): {
  colorMode: ColorMode;
  toggleColorMode: () => void;
  forgeThemeSynced: boolean;
} {
  const [colorMode, setColorMode] = useState<ColorMode>(detectInitialMode);
  const [forgeThemeSynced, setForgeThemeSynced] = useState(false);

  useEffect(() => {
    let active = true;

    const enableForgeTheme = async () => {
      try {
        await view.theme.enable();
        if (active) {
          setForgeThemeSynced(true);
        }
      } catch {
        // Standalone preview outside Forge iframe: apply system preference cleanly.
        if (active) {
          const initial = detectInitialMode();
          document.documentElement.setAttribute('data-color-mode', initial);
          setColorMode(initial);
        }
      }
    };

    void enableForgeTheme();

    const observer = new MutationObserver(() => {
      const next = document.documentElement.getAttribute('data-color-mode');
      if (next === 'dark' || next === 'light') {
        setColorMode(next);
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-mode'],
    });

    return () => {
      active = false;
      observer.disconnect();
    };
  }, []);

  const toggleColorMode = useCallback(() => {
    setColorMode((prev) => {
      const next: ColorMode = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-color-mode', next);
      return next;
    });
  }, []);

  return { colorMode, toggleColorMode, forgeThemeSynced };
}
