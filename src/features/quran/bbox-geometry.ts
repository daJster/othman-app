import type { Bbox } from '@/core/types';

/**
 * Geometry for the ayah overlay.
 *
 * The payload stores boxes as fractions of the page (0–1), which is the right
 * unit for a scan drawn at whatever size the screen offers. This module turns
 * those fractions into percentage styles and computes the on-screen size of the
 * page itself — no colours, no theme, no React, so both rules are unit-tested
 * without a renderer.
 *
 * Why the page size is computed instead of using `aspect-[412/600]` alone: the
 * overlay must land on the *image*, and an `expo-image` with
 * `contentFit="contain"` letterboxes inside its view. If the view is not the
 * scan's aspect ratio, the boxes drift. Fitting the box to the container first
 * makes the view and the image the same rectangle, so a fraction of the page is
 * a fraction of the view.
 */

/** A percentage string, the unit React Native accepts for `left`/`width`. */
export type Percent = `${number}%`;

export type Rect = {
  readonly left: Percent;
  readonly top: Percent;
  readonly width: Percent;
  readonly height: Percent;
};

export type Size = {
  readonly width: number;
  readonly height: number;
};

/** Percentages are rounded so equal boxes produce equal strings in tests. */
function percent(fraction: number): Percent {
  return `${Math.round(fraction * 1e4) / 100}%`;
}

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;

  return Math.min(1, Math.max(0, value));
}

/**
 * One box, as a percentage rectangle.
 *
 * Clamping and the `Math.max(0, …)` are not defensive noise: a corrupt payload
 * with a negative width would otherwise draw a view with a negative size, which
 * React Native rejects on Android. A degenerate box is invisible, which is the
 * honest rendering of "this ayah has no area".
 */
export function bboxToRect(bbox: Bbox): Rect {
  const left = clampFraction(bbox.left);
  const top = clampFraction(bbox.top);
  const right = clampFraction(bbox.right);
  const bottom = clampFraction(bbox.bottom);

  return {
    left: percent(left),
    top: percent(top),
    width: percent(Math.max(0, right - left)),
    height: percent(Math.max(0, bottom - top)),
  };
}

/**
 * The largest rectangle with `page`'s aspect ratio that fits in `container`.
 *
 * `Math.floor` keeps the result inside the container on devices that report
 * fractional points; half a point of overflow would clip the last line of the
 * page.
 */
export function fitBox(page: Size, container: Size): Size {
  if (
    page.width <= 0 ||
    page.height <= 0 ||
    container.width <= 0 ||
    container.height <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const scale = Math.min(
    container.width / page.width,
    container.height / page.height,
  );

  return {
    width: Math.floor(page.width * scale),
    height: Math.floor(page.height * scale),
  };
}

/** The most any side may be trimmed. Beyond this the trim stops being a margin. */
export const MAX_PAGE_TRIM = 0.2;

export type PageFrame = {
  /** The visible rectangle. The scan is clipped to this. */
  box: Size;
  /** The full scan, drawn larger than the box and cropped by it. */
  frame: Size;
  /** Distance from the box's top-left to the frame's, so the crop is centred. */
  offset: Size;
};

/**
 * The visible box and the scan it crops.
 *
 * The mushaf is drawn as a scan *plus* a bbox overlay, and the two only agree
 * when both are the same rectangle. That is why the box is derived from the
 * scan's own ratio rather than from a fixed 412×600 frame: a fixed frame
 * letterboxes a taller scan inside it, and every percentage in the overlay then
 * lands a few points off its line.
 *
 * `trim` is the "zoom" the reader asks for: a fraction of each side that is
 * clipped away once the scan is fitted. It is uniform on purpose — trimming the
 * same fraction of width and height keeps the page's ratio exactly, so the text
 * is never stretched.
 */
export function pageFrame(page: Size, container: Size, trim = 0): PageFrame {
  const empty = { width: 0, height: 0 };

  if (page.width <= 0 || page.height <= 0) {
    return { box: empty, frame: empty, offset: empty };
  }

  const safeTrim = Number.isFinite(trim)
    ? Math.min(MAX_PAGE_TRIM, Math.max(0, trim))
    : 0;
  // What survives the crop, in the scan's own units.
  const visible = {
    width: page.width * (1 - 2 * safeTrim),
    height: page.height * (1 - 2 * safeTrim),
  };
  const box = fitBox(visible, container);

  if (box.width <= 0 || box.height <= 0) {
    return { box, frame: empty, offset: empty };
  }

  // The cropped edges still exist in the layout, they are just outside the box:
  // scaling the box back up by the trim restores the whole scan at the same
  // scale, and with no trim the frame and the box are the same rectangle.
  const expansion = 1 / (1 - 2 * safeTrim);
  const frame = {
    width: Math.round(box.width * expansion),
    height: Math.round(box.height * expansion),
  };

  return {
    box,
    frame,
    offset: {
      width: Math.round((frame.width - box.width) / 2),
      height: Math.round((frame.height - box.height) / 2),
    },
  };
}
