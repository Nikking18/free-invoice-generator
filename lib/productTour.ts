import type { DriveStep, Driver } from 'driver.js';
import type { WorkspaceMode } from './repo/types';

export const TOUR_SEEN_KEY = 'fig_tour_seen_v1';
const TOUR_SEEN_EVENT = 'fig-tour-seen-change';
export const TOUR_AUTO_LAUNCH_MIN_WIDTH = 1024;

export function shouldAutoLaunchTour(viewportWidth: number): boolean {
  return viewportWidth >= TOUR_AUTO_LAUNCH_MIN_WIDTH;
}

export type TourMobileView = 'edit' | 'preview';

export interface ProductTourOptions {
  /** Translation lookup function matching LanguageContext's `t(key)`. */
  t: (key: string) => string;
  /** Current viewport width in px (defaults to `window.innerWidth` or 1440). */
  viewportWidth?: number;
  /** Workspace storage mode (`guest` or `cloud`). */
  mode?: WorkspaceMode;
  /** True for Business read-only Accountant Viewer seats. */
  isReadOnlyViewer?: boolean;
  /** Switches mobile Edit <-> Preview pane so mobile steps never target hidden nodes. */
  onMobileViewChange?: (view: TourMobileView) => void;
  /** Called once the tour closes or completes. */
  onComplete?: () => void;
}

export function subscribeTourSeen(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onChange = () => callback();
  window.addEventListener('storage', onChange);
  window.addEventListener(TOUR_SEEN_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(TOUR_SEEN_EVENT, onChange);
  };
}

export function hasSeenProductTour(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TOUR_SEEN_KEY) === 'true';
  } catch {
    return true;
  }
}

export function getTourSeenServerSnapshot(): boolean {
  return true;
}

export function markProductTourSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOUR_SEEN_KEY, 'true');
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event(TOUR_SEEN_EVENT));
}

function scheduleAfterPaint(fn: () => void): void {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(fn);
    });
  } else {
    fn();
  }
}

/**
 * Clamps a mobile tour popover's viewport top coordinate so it clears both
 * the sticky header and fixed bottom action bar.
 */
export function computeSafeMobilePopoverTop(params: {
  popoverTop: number;
  popoverHeight: number;
  headerBottom: number;
  bottomBarTop: number;
  gap?: number;
}): number {
  const gap = params.gap ?? 8;
  const minTop = Math.ceil(params.headerBottom) + gap;
  const maxBottom = Math.floor(params.bottomBarTop) - gap;
  if (params.popoverTop < minTop) {
    return minTop;
  }
  if (params.popoverTop + params.popoverHeight > maxBottom) {
    return Math.max(minTop, maxBottom - params.popoverHeight);
  }
  return params.popoverTop;
}

export function buildProductTourSteps({
  t,
  viewportWidth = 1440,
  mode = 'guest',
  isReadOnlyViewer = false,
  onMobileViewChange,
}: Omit<ProductTourOptions, 'onComplete'>): DriveStep[] {
  const isMobile = viewportWidth < 1024;
  const pdfSelector = isMobile
    ? '[data-tour="download-pdf-mobile"]'
    : '[data-tour="download-pdf-desktop"]';
  const clientSelector = isMobile
    ? '[data-tour="client-section"] > :first-child'
    : '[data-tour="client-section"]';
  const lineItemsSelector = isMobile
    ? '[data-tour="line-items"] > :first-child'
    : '[data-tour="line-items"]';
  const mobileStartScroll = isMobile ? ({ block: 'start', inline: 'nearest' } as const) : undefined;

  if (isReadOnlyViewer) {
    return [
      {
        element: '[data-tour="workspace-tabs"]',
        popover: {
          title: t('tourStep5Title'),
          description: t('tourStepViewerCsvDesc'),
          side: 'bottom',
          align: 'start',
        },
      },
      {
        element: '[data-tour="templates-preview"]',
        onHighlightStarted: (el, _step, opts) => {
          const isHidden = !el || (typeof el.getBoundingClientRect === 'function' && el.getBoundingClientRect().height === 0);
          if (isMobile && isHidden && onMobileViewChange) {
            onMobileViewChange('preview');
            scheduleAfterPaint(() => opts.driver.refresh());
          }
        },
        popover: {
          title: t('tourStep4Title'),
          description: t('tourStep4Desc'),
          side: 'bottom',
          align: isMobile ? 'center' : 'end',
        },
      },
      {
        element: pdfSelector,
        popover: {
          title: t('tourStep7Title'),
          description: t('tourStep7CloudDesc'),
          side: isMobile ? 'top' : 'bottom',
          align: 'end',
        },
      },
    ];
  }

  return [
    {
      element: '[data-tour="business-profile"]',
      scrollIntoView: mobileStartScroll,
      popover: {
        title: t('tourStep1Title'),
        description: t('tourStep1Desc'),
        side: isMobile ? 'bottom' : 'right',
        align: 'start',
      },
    },
    {
      element: clientSelector,
      scrollIntoView: mobileStartScroll,
      popover: {
        title: t('tourStep2Title'),
        description: t('tourStep2Desc'),
        side: isMobile ? 'bottom' : 'right',
        align: 'start',
      },
    },
    {
      element: lineItemsSelector,
      scrollIntoView: mobileStartScroll,
      onHighlightStarted: (el, _step, opts) => {
        const isHidden = !el || (typeof el.getBoundingClientRect === 'function' && el.getBoundingClientRect().height === 0);
        if (isMobile && isHidden && onMobileViewChange) {
          onMobileViewChange('edit');
          scheduleAfterPaint(() => opts.driver.refresh());
        }
      },
      popover: {
        title: t('tourStep3Title'),
        description: t('tourStep3Desc'),
        side: isMobile ? 'bottom' : 'right',
        align: 'start',
        onNextClick: (_el, _step, opts) => {
          if (isMobile && onMobileViewChange) {
            onMobileViewChange('preview');
            scheduleAfterPaint(() => opts.driver.moveNext());
            return;
          }
          opts.driver.moveNext();
        },
      },
    },
    {
      element: '[data-tour="templates-preview"]',
      onHighlightStarted: (el, _step, opts) => {
        const isHidden = !el || (typeof el.getBoundingClientRect === 'function' && el.getBoundingClientRect().height === 0);
        if (isMobile && isHidden && onMobileViewChange) {
          onMobileViewChange('preview');
          scheduleAfterPaint(() => opts.driver.refresh());
        }
      },
      popover: {
        title: t('tourStep4Title'),
        description: t('tourStep4Desc'),
        side: 'bottom',
        align: isMobile ? 'center' : 'end',
        onPrevClick: (_el, _step, opts) => {
          if (isMobile && onMobileViewChange) {
            onMobileViewChange('edit');
            scheduleAfterPaint(() => opts.driver.movePrevious());
            return;
          }
          opts.driver.movePrevious();
        },
      },
    },
    {
      element: '[data-tour="workspace-tabs"]',
      popover: {
        title: t('tourStep5Title'),
        description: t('tourStep5Desc'),
        side: 'bottom',
        align: 'start',
      },
    },
    {
      element: '[data-tour="send-invoice"]',
      popover: {
        title: t('tourStep6Title'),
        description: t('tourStep6Desc'),
        side: 'bottom',
        align: 'center',
      },
    },
    {
      element: pdfSelector,
      popover: {
        title: t('tourStep7Title'),
        description: mode === 'cloud' ? t('tourStep7CloudDesc') : t('tourStep7GuestDesc'),
        side: isMobile ? 'top' : 'bottom',
        align: 'end',
      },
    },
  ];
}

export async function startProductTour(options: ProductTourOptions): Promise<Driver | null> {
  if (typeof window === 'undefined') return null;

  const viewportWidth = options.viewportWidth ?? window.innerWidth;
  const isMobile = viewportWidth < 1024;

  // Ensure mobile starts on Edit view before Step 1 highlights the form
  if (isMobile && !options.isReadOnlyViewer) {
    options.onMobileViewChange?.('edit');
  } else if (isMobile && options.isReadOnlyViewer) {
    options.onMobileViewChange?.('preview');
  }

  const { driver } = await import('driver.js');

  const steps = buildProductTourSteps({
    t: options.t,
    viewportWidth,
    mode: options.mode,
    isReadOnlyViewer: options.isReadOnlyViewer,
    onMobileViewChange: options.onMobileViewChange,
  });

  const driverObj = driver({
    steps,
    animate: true,
    smoothScroll: false,
    scrollIntoView: { block: 'center', inline: 'nearest' },
    allowClose: true,
    allowKeyboardControl: true,
    skipMissingElement: true,
    overlayColor: '#0F172A',
    overlayOpacity: 0.58,
    stagePadding: isMobile ? 6 : 8,
    stageRadius: 12,
    popoverOffset: isMobile ? 10 : 14,
    popoverClass: 'fig-driver-popover',
    showProgress: true,
    progressText: '{{current}} / {{total}}',
    nextBtnText: options.t('tourNext'),
    prevBtnText: options.t('tourPrev'),
    doneBtnText: options.t('tourDone'),
    closeBtnLabel: options.t('tourClose'),
    onPopoverPositioned: (popover) => {
      if (!isMobile || !popover?.wrapper) return;
      const wrapper = popover.wrapper;
      const rect = wrapper.getBoundingClientRect();
      const headerEl = document.querySelector('header');
      const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 96;
      const mobileBar = document
        .querySelector('[data-tour="download-pdf-mobile"]')
        ?.closest('div.fixed');
      const bottomBarTop = mobileBar
        ? mobileBar.getBoundingClientRect().top
        : window.innerHeight - 76;
      const safeTop = computeSafeMobilePopoverTop({
        popoverTop: rect.top,
        popoverHeight: rect.height,
        headerBottom,
        bottomBarTop,
      });
      if (Math.abs(safeTop - rect.top) >= 1) {
        const parsedTop = Number.parseFloat(wrapper.style.top);
        const nextTop = Number.isFinite(parsedTop)
          ? parsedTop + (safeTop - rect.top)
          : safeTop;
        wrapper.style.top = `${Math.round(nextTop)}px`;
        wrapper.style.bottom = 'auto';
      }
    },
    onDestroyed: () => {
      markProductTourSeen();
      if (isMobile) {
        options.onMobileViewChange?.('edit');
      }
      options.onComplete?.();
    },
  });

  scheduleAfterPaint(() => {
    driverObj.drive(0);
  });

  return driverObj;
}
