import { router } from 'expo-router';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

import { KeyboardSafeSheet } from '@/components/KeyboardSafeSheet';

const SheetContext = createContext<{ close: () => void }>({ close: () => router.back() });

/** Animates the sheet away, then pops the route. Use this for Save / Cancel buttons. */
export const useSheetClose = () => useContext(SheetContext).close;

type BottomSheetProps = {
  children: ReactNode;
  /** See `KeyboardSafeSheet`. */
  scroll?: boolean;
};

/** `KeyboardSafeSheet` as a whole `transparentModal` route. */
export function BottomSheet({ children, scroll }: BottomSheetProps) {
  const [visible, setVisible] = useState(true);
  const close = useCallback(() => setVisible(false), []);
  const popRoute = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, []);

  return (
    <SheetContext.Provider value={{ close }}>
      <KeyboardSafeSheet visible={visible} onClose={close} onHidden={popRoute} scroll={scroll}>
        {children}
      </KeyboardSafeSheet>
    </SheetContext.Provider>
  );
}
