/**
 * Pan/zoom state kept outside React: the diagram's <g transform> is updated directly
 * so panning thousands of SVG elements never re-renders components.
 */
export interface View {
  x: number; // screen = world * k + (x, y)
  y: number;
  k: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 6;

type Listener = (v: View) => void;

export class Viewport {
  view: View = { x: 0, y: 0, k: 1 };
  width = 1;
  height = 1;
  private listeners = new Set<Listener>();
  private anim = 0;

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    l(this.view);
    return () => this.listeners.delete(l);
  }

  private emit() {
    for (const l of this.listeners) l(this.view);
  }

  setSize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.emit();
  }

  set(v: View) {
    cancelAnimationFrame(this.anim);
    this.view = { x: v.x, y: v.y, k: clamp(v.k, MIN_ZOOM, MAX_ZOOM) };
    this.emit();
  }

  panBy(dx: number, dy: number) {
    this.set({ ...this.view, x: this.view.x + dx, y: this.view.y + dy });
  }

  /** zoom by factor keeping screen point (sx, sy) fixed */
  zoomAt(sx: number, sy: number, factor: number) {
    const { x, y, k } = this.view;
    const nk = clamp(k * factor, MIN_ZOOM, MAX_ZOOM);
    const f = nk / k;
    this.set({ k: nk, x: sx - (sx - x) * f, y: sy - (sy - y) * f });
  }

  zoomCenter(factor: number) {
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  /** view that shows rect r centered with padding; maxK caps the zoom */
  viewFor(r: Rect, pad = 24, maxK = 1.5): View {
    const k = clamp(Math.min((this.width - 2 * pad) / Math.max(r.w, 1), (this.height - 2 * pad) / Math.max(r.h, 1), maxK), MIN_ZOOM, MAX_ZOOM);
    return { k, x: this.width / 2 - (r.x + r.w / 2) * k, y: this.height / 2 - (r.y + r.h / 2) * k };
  }

  fit(r: Rect, animate = false) {
    const v = this.viewFor(r, 24, 1.25);
    if (animate) this.animateTo(v);
    else this.set(v);
  }

  /** center on rect r; zoom in to at least minK unless r would not fit (used by panels/search) */
  focus(r: Rect, minK = 1) {
    const fitK = this.viewFor(r, 80, MAX_ZOOM).k;
    const k = clamp(Math.min(Math.max(this.view.k, minK), fitK), MIN_ZOOM, MAX_ZOOM);
    this.animateTo({ k, x: this.width / 2 - (r.x + r.w / 2) * k, y: this.height / 2 - (r.y + r.h / 2) * k });
  }

  animateTo(target: View, ms = 280) {
    cancelAnimationFrame(this.anim);
    const from = { ...this.view };
    const t0 = performance.now();
    const step = (t: number) => {
      const u = Math.min(1, (t - t0) / ms);
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      // interpolate zoom logarithmically for a natural feel
      const k = Math.exp(Math.log(from.k) + (Math.log(target.k) - Math.log(from.k)) * e);
      this.view = { k, x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e };
      this.emit();
      if (u < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  /** world rect currently visible */
  visibleWorld(): Rect {
    const { x, y, k } = this.view;
    return { x: -x / k, y: -y / k, w: this.width / k, h: this.height / k };
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** the diagram's viewport (one diagram per window) */
export const viewport = new Viewport();
