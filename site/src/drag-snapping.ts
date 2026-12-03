import type { Bounds, Point } from '../../dist/bindings/api.mjs';

export const SNAP_GRID_STEP = 20;

export type GuideIndex = { x: readonly number[]; y: readonly number[] };
export type SnapOptions = {
  grid: boolean;
  guides?: GuideIndex;
  // Convert a fixed screen-pixel tolerance to diagram units at the current zoom.
  tolerance: number;
};
export type SnapResult = {
  delta: Point;
  guideX?: number;
  guideY?: number;
};

function anchors(start: number, length: number): [number, number, number] {
  return [start, start + length / 2, start + length];
}

export function guideIndex(shapes: readonly Bounds[]): GuideIndex {
  const x = new Set<number>();
  const y = new Set<number>();
  for (const b of shapes) {
    for (const value of anchors(b.x, b.width)) if (Number.isFinite(value)) x.add(value);
    for (const value of anchors(b.y, b.height)) if (Number.isFinite(value)) y.add(value);
  }
  return { x: [...x].sort((a, b) => a - b), y: [...y].sort((a, b) => a - b) };
}

function nearest(values: readonly number[], target: number): number | undefined {
  let start = 0;
  let end = values.length;
  while (start < end) {
    const mid = start + Math.floor((end - start) / 2);
    if (values[mid] < target) start = mid + 1;
    else end = mid;
  }
  if (start === 0) return values[0];
  if (start === values.length) return values[start - 1];
  const low = values[start - 1];
  const high = values[start];
  return target - low <= high - target ? low : high;
}

function snapAxis(
  start: number, length: number, raw: number, targets: readonly number[] | undefined, options: SnapOptions,
): { delta: number; guide?: number } {
  let best: { distance: number; delta: number; guide: number } | undefined;
  if (targets?.length) {
    for (const anchor of anchors(start, length)) {
      const target = nearest(targets, anchor + raw);
      if (target === undefined) continue;
      const distance = Math.abs(target - (anchor + raw));
      if (distance <= options.tolerance && (!best || distance < best.distance)) {
        best = { distance, delta: target - anchor, guide: target };
      }
    }
  }
  if (best) return { delta: best.delta, guide: best.guide };
  const delta = options.grid ? Math.round((start + raw) / SNAP_GRID_STEP) * SNAP_GRID_STEP - start : raw;
  return { delta };
}

// Use the dragged shape as a reference; every selected shape receives the same delta.
export function snapDrag(anchor: Bounds, raw: Point, options: SnapOptions): SnapResult {
  const x = snapAxis(anchor.x, anchor.width, raw.x, options.guides?.x, options);
  const y = snapAxis(anchor.y, anchor.height, raw.y, options.guides?.y, options);
  return { delta: { x: x.delta, y: y.delta }, guideX: x.guide, guideY: y.guide };
}
