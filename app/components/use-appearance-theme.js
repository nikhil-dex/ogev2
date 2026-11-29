'use client';

import { useSyncExternalStore } from 'react';
import { readTheme, subscribeTheme, setAppearanceTheme } from '../../lib/appearance-theme.js';

const serverTheme = () => 'dark';

export function useAppearanceTheme() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  return [theme, setAppearanceTheme];
}
