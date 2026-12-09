// The drawing surface. Strokes are stored in 0..1 canvas units, so a
// drawing survives resizes, and rendered with perfect-freehand.
import { getStroke } from 'perfect-freehand';

/** One stroke: [x, y, pressure] in 0..1 canvas units. */
export type Stroke = [number, number, number][];

export class Pad {
  private ctx: CanvasRenderingContext2D;
  private strokes: Stroke[] = [];
  private current: Stroke | null = null;
  private penPressure = false;

  constructor(
    private canvas: HTMLCanvasElement,
    /** Called on every change; `done` is true when a stroke ends. */
    private onChange: (strokes: Stroke[], done: boolean) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    new ResizeObserver(() => this.resize()).observe(canvas);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.render());
  }

  /** True while a stroke is in progress. */
  get drawing(): boolean {
    return this.current !== null;
  }

  /** Strokes including the one being drawn. */
  get all(): Stroke[] {
    return this.current ? [...this.strokes, this.current] : this.strokes;
  }

  set(strokes: Stroke[]) {
    this.strokes = strokes.map((s) => s.slice());
    this.current = null;
    this.render();
  }

  private point(e: PointerEvent): [number, number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, e.pressure || 0.5];
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.penPressure = e.pointerType === 'pen';
    this.current = [this.point(e)];
    this.render();
    this.onChange(this.all, false);
  };

  private move = (e: PointerEvent) => {
    if (!this.current) return;
    const events = e.getCoalescedEvents?.() ?? [e];
    for (const ev of events.length ? events : [e]) this.current.push(this.point(ev));
    this.render();
    this.onChange(this.all, false);
  };

  private up = () => {
    if (!this.current) return;
    this.strokes.push(this.current);
    this.current = null;
    this.render();
    this.onChange(this.strokes, true);
  };

  private resize() {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.render();
  }

  render() {
    const { ctx, canvas } = this;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--ink').trim() || '#1b1a17';
    const size = Math.max(6, w * 0.026);
    for (const s of this.all) {
      const outline = getStroke(
        s.map(([x, y, p]) => [x * w, y * h, p]),
        { size, thinning: 0.45, smoothing: 0.55, streamline: 0.45, simulatePressure: !this.penPressure, last: s !== this.current },
      );
      if (!outline.length) continue;
      ctx.beginPath();
      ctx.moveTo(outline[0][0], outline[0][1]);
      for (let i = 1; i < outline.length; i++) {
        const [x0, y0] = outline[i];
        const [x1, y1] = outline[(i + 1) % outline.length];
        ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** Flattens strokes to x, y pairs with a NaN pair between strokes. */
export function packStrokes(strokes: Stroke[]): Float32Array {
  const out: number[] = [];
  strokes.forEach((s, i) => {
    if (i) out.push(NaN, NaN);
    for (const [x, y] of s) out.push(x, y);
  });
  return Float32Array.from(out);
}
