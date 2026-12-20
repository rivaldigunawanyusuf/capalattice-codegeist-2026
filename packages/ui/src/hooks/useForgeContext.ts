import { useEffect, useState } from 'react';
import { view, type FullContext } from '@forge/bridge';

export interface ForgeContextState {
  context: FullContext | null;
  isForge: boolean;
  loading: boolean;
}

export function useForgeContext(): ForgeContextState {
  const [state, setState] = useState<ForgeContextState>({
    context: null,
    isForge: false,
    loading: true,
  });

  useEffect(() => {
    let active = true;

    const loadContext = async () => {
      try {
        const ctx = await view.getContext();
        if (active) {
          setState({ context: ctx, isForge: true, loading: false });
        }
      } catch {
        if (active) {
          setState({ context: null, isForge: false, loading: false });
        }
      }
    };

    void loadContext();

    return () => {
      active = false;
    };
  }, []);

  return state;
}
