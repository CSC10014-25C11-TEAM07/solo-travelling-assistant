/**
 * Pure responsive layout helpers for Desktop Web vs. Mobile viewports.
 * Framework-free TypeScript so Node unit tests run directly.
 */

export const DESKTOP_BREAKPOINT = 860;
export const WIDE_DESKTOP_BREAKPOINT = 1180;
export const DESKTOP_FLOATING_DOCK_HEIGHT = 44;
export const DESKTOP_FLOATING_DOCK_BOTTOM = 14;
export const DESKTOP_FLOATING_DOCK_CLEARANCE = 84;

export type DesktopLayoutMetrics = {
  isDesktop: boolean;
  isWideDesktop: boolean;
  contentMaxWidth: number;
  chatMaxWidth: number;
  detailMaxWidth: number;
  floatingDockClearance: number;
  searchGridColumns: number;
  savedGridColumns: number;
  exploreSidebarWidth: number;
};

export function getDesktopLayoutMetrics(
  platformOS: string,
  viewportWidth: number,
): DesktopLayoutMetrics {
  const safeWidth = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
  const isDesktop = platformOS === 'web' && safeWidth >= DESKTOP_BREAKPOINT;
  const isWideDesktop = platformOS === 'web' && safeWidth >= WIDE_DESKTOP_BREAKPOINT;

  return {
    isDesktop,
    isWideDesktop,
    contentMaxWidth: isWideDesktop ? 1120 : isDesktop ? 960 : 760,
    chatMaxWidth: isDesktop ? 860 : 760,
    detailMaxWidth: isDesktop ? 960 : 740,
    floatingDockClearance: isDesktop ? DESKTOP_FLOATING_DOCK_CLEARANCE : 28,
    searchGridColumns: isWideDesktop ? 4 : isDesktop ? 3 : 2,
    savedGridColumns: isDesktop ? 2 : 1,
    exploreSidebarWidth: isWideDesktop ? 420 : 370,
  };
}

export function chunkItems<T>(items: readonly T[], columns: number): (T | null)[][] {
  const safeCols = Math.max(1, Math.floor(columns));
  const rows: (T | null)[][] = [];
  for (let i = 0; i < items.length; i += safeCols) {
    const row: (T | null)[] = [];
    for (let c = 0; c < safeCols; c += 1) {
      row.push(items[i + c] ?? null);
    }
    rows.push(row);
  }
  return rows;
}
