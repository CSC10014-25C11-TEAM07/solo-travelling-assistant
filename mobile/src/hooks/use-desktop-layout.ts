import { useMemo } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

import {
  getDesktopLayoutMetrics,
  type DesktopLayoutMetrics,
} from '@/utils/responsive';

export type DesktopLayoutState = DesktopLayoutMetrics & {
  width: number;
  height: number;
};

export function useDesktopLayout(): DesktopLayoutState {
  const { width, height } = useWindowDimensions();

  return useMemo(
    () => ({
      ...getDesktopLayoutMetrics(Platform.OS, width),
      width,
      height,
    }),
    [width, height],
  );
}
