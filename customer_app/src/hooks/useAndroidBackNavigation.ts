import { useEffect, useRef } from 'react';
import { BackHandler, Platform, ToastAndroid } from 'react-native';

interface Options {
  hasActiveOverlay: boolean;
  onCloseOverlay: () => void;
  isOnCatalogWithFilter: boolean;
  onClearCatalogFilter: () => void;
  isOnHomeTab: boolean;
  onNavigateHome: () => void;
}

export function useAndroidBackNavigation({
  hasActiveOverlay,
  onCloseOverlay,
  isOnCatalogWithFilter,
  onClearCatalogFilter,
  isOnHomeTab,
  onNavigateHome,
}: Options) {
  const lastBackPressRef = useRef<number>(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Priority 1: Close active modal or bottom drawer
      if (hasActiveOverlay) {
        onCloseOverlay();
        return true;
      }

      // Priority 2: Clear active Catalog search/category filter
      if (isOnCatalogWithFilter) {
        onClearCatalogFilter();
        return true;
      }

      // Priority 3: Step back to Home tab from secondary tabs
      if (!isOnHomeTab) {
        onNavigateHome();
        return true;
      }

      // Priority 4: Double-tap to exit on Home
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        BackHandler.exitApp();
        return true;
      }
      lastBackPressRef.current = now;
      ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
      return true;
    });

    return () => sub.remove();
  }, [
    hasActiveOverlay,
    onCloseOverlay,
    isOnCatalogWithFilter,
    onClearCatalogFilter,
    isOnHomeTab,
    onNavigateHome,
  ]);
}
