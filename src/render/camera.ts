import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

/**
 * "Turntable" camera (CONCEPT 6, 10). Touches:
 * - one finger is for caring for the house (scrub ivy, tap the outline): events go to `PointerInput`;
 *   in "rotate" mode (UI button) one finger moves the camera instead, like two;
 * - two fingers: sideways — rotate around the vertical axis (with inertia, tilt fixed), up/down — scroll
 *   along the house when zoomed in, pinch — zoom. A gesture locks to rotate or scroll by its first movement;
 * - zoom: from the whole house down to how the very first floor looked (a grown house can be seen up close);
 * - double tap restores the overview; mouse wheel zooms (desktop).
 * Distance auto-adjusts so the whole building fits between the top and bottom panels.
 */
/** Coordinates are in NDC (−1..1) of the whole canvas. */
export interface PointerInput {
  tap(x: number, y: number): void;
  careStart(x: number, y: number): void;
  careMove(x: number, y: number): void;
}

export interface Insets {
  top: number;
  bottom: number;
}

const PITCH_DEFAULT = MathUtils.degToRad(24);
const YAW_DEFAULT = MathUtils.degToRad(35);
/** Radians per swipe pixel. */
const ROTATE_SPEED = 0.008;
/** Rotation inertia decay, fraction per second; velocity is measured over this window, ms. */
const INERTIA_DAMPING = 4;
const VELOCITY_WINDOW_MS = 100;
/** Released after holding still this long: no inertia. */
const INERTIA_HOLD_MS = 80;
/** Tap: finger barely moved and was released quickly. */
const TAP_MOVE_PX = 10;
const TAP_MS = 300;
const DOUBLE_TAP_MS = 320;
/** Closest zoom for a house taller than one floor (see `maxZoom`). */
const MIN_ZOOM = 1.8;
/** Movement (px) after which a camera gesture locks to rotate or scroll. */
const LOCK_PX = 12;

/** Distance and look height that fit a given height into the frame. */
interface Fit {
  distance: number;
  targetY: number;
}

export class CameraRig {
  readonly camera: PerspectiveCamera;
  private yaw = YAW_DEFAULT;
  private readonly pitch = PITCH_DEFAULT;
  private yawVelocity = 0;
  /** Extents of what we fit: roof height, and the bottom (slab) and top (roof) radii. */
  private fitHeight = 3;
  private fitBase = 3.7;
  private fitTop = 1.4;
  /** Height of a one-floor house: the closest zoom shows a grown house at that scale. */
  private startHeight = 3;
  private fitted = false;
  private readonly probe = new Vector3();
  private readonly probeCam = new PerspectiveCamera();
  /** Fits for the whole house and for the "first floor" scale (max zoom). */
  private readonly full: Fit = { distance: 12, targetY: 1.5 };
  private readonly start: Fit = { distance: 12, targetY: 1.5 };
  /** Zoom 1 = the whole house; scroll = look-height offset from the whole-house fit. */
  private zoom = 1;
  private scroll = 0;
  private distance = 12;
  private targetY = 1.5;
  private height = 1;
  private insets: Insets = { top: 0, bottom: 0 };

  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** Last two-finger midpoint and spread; gesture lock. */
  private twoMid: { x: number; y: number } | null = null;
  private twoSpread = 0;
  private lock: 'rotate' | 'scroll' | null = null;
  private lockTravel = { x: 0, y: 0 };
  private down: { x: number; y: number; t: number } | null = null;
  private lastTap = 0;
  private dragging = false;
  /** Finger is currently caring, not moving the camera. */
  private caring = false;
  /** Recent yaw samples, for release velocity. */
  private readonly yawSamples: { t: number; yaw: number }[] = [];
  /** "Rotate" mode: toggled by a UI button. */
  rotateMode = false;

  constructor(
    private readonly el: HTMLElement,
    private readonly input: PointerInput,
  ) {
    this.camera = new PerspectiveCamera(35, 1, 0.1, 200);
    el.addEventListener('pointerdown', this.pointerDown);
    el.addEventListener('pointermove', this.pointerMove);
    el.addEventListener('pointerup', this.pointerUp);
    el.addEventListener('pointercancel', this.pointerUp);
    el.addEventListener('wheel', this.wheel, { passive: false });
  }

  resize(width: number, height: number, insets: Insets): void {
    this.height = height;
    this.insets = insets;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.probeCam.copy(this.camera);
  }

  /**
   * What to fit in frame: roof height (from water), bottom radius (slab) and top radius (roof);
   * `startHeight` — the house with one floor, the scale of the closest zoom.
   */
  fit(height: number, base: number, top: number, startHeight: number): void {
    this.fitHeight = height;
    this.fitBase = base;
    this.fitTop = top;
    this.startHeight = startHeight;
  }

  reset(): void {
    this.yaw = YAW_DEFAULT;
    this.yawVelocity = 0;
    this.zoom = 1;
    this.scroll = 0;
  }

  update(dt: number): void {
    if (!this.dragging) {
      this.yaw += this.yawVelocity * dt;
      this.yawVelocity *= Math.exp(-INERTIA_DAMPING * dt);
      if (Math.abs(this.yawVelocity) < 0.01) this.yawVelocity = 0;
    }
    // Two refinement steps per frame: converges in a couple of frames from any start.
    for (let i = 0; i < 2; i++) {
      this.solve(this.full, this.fitHeight, this.fitTop);
      this.solve(this.start, Math.min(this.startHeight, this.fitHeight), this.fitTop);
    }
    this.clampView();

    // Smoothly: as the building grows the camera pulls back rather than jumps (first frame is instant).
    const k = this.fitted ? 1 - Math.exp(-8 * dt) : 1;
    this.fitted = true;
    const wantDistance = this.full.distance / this.zoom;
    this.distance += (wantDistance - this.distance) * k;
    this.targetY += (this.full.targetY + this.scroll - this.targetY) * k;
    this.place(this.camera, this.distance, this.targetY);
  }

  /**
   * Closest zoom: the grown house at the scale of a one-floor house. On a narrow screen that one is framed
   * by the slab width and is barely closer, so a tall house always gets at least MIN_ZOOM.
   */
  private get maxZoom(): number {
    const tall = this.fitHeight > this.startHeight + 0.5;
    return Math.max(1, this.full.distance / this.start.distance, tall ? MIN_ZOOM : 1);
  }

  /** Keep zoom in range and scroll inside the house: the view never leaves its full-house frame. */
  private clampView(): void {
    this.zoom = MathUtils.clamp(this.zoom, 1, this.maxZoom);
    const range = (this.fitHeight / 2) * (1 - 1 / this.zoom);
    this.scroll = MathUtils.clamp(this.scroll, -range, range);
  }

  /**
   * One step of fitting: project the bottom (slab at water) and top (roof) rings to screen and tune distance
   * and look height so they fit between the panels. Rings, not corners, so the frame doesn't "breathe" while rotating.
   */
  private solve(fit: Fit, height: number, topRadius: number): void {
    const cam = this.probeCam;
    this.place(cam, fit.distance, fit.targetY);
    const H = this.height;
    const top = 1 - (2 * this.insets.top) / H - 0.03;
    const bottom = -1 + (2 * this.insets.bottom) / H + 0.03;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxX = 0;
    for (const [y, r] of [[0, this.fitBase], [height, topRadius]] as const) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        this.probe.set(Math.cos(a) * r, y, Math.sin(a) * r).project(cam);
        minY = Math.min(minY, this.probe.y);
        maxY = Math.max(maxY, this.probe.y);
        maxX = Math.max(maxX, Math.abs(this.probe.x));
      }
    }
    const scale = Math.max((maxY - minY) / Math.max(0.2, top - bottom), maxX / 0.96);
    const centerErr = (maxY + minY) / 2 - (top + bottom) / 2;
    fit.targetY += (centerErr * fit.distance * this.tanHalf) / Math.cos(this.pitch);
    fit.distance *= scale;
  }

  private get tanHalf(): number {
    return Math.tan(MathUtils.degToRad(this.camera.fov / 2));
  }

  private place(cam: PerspectiveCamera, distance: number, targetY: number): void {
    const cosP = Math.cos(this.pitch);
    cam.position.set(
      Math.sin(this.yaw) * cosP * distance,
      targetY + Math.sin(this.pitch) * distance,
      Math.cos(this.yaw) * cosP * distance,
    );
    cam.lookAt(0, targetY, 0);
    cam.updateMatrixWorld();
  }

  /** Zoom by a factor, keeping the point at screen height `ndcY` in place. */
  private zoomBy(factor: number, ndcY: number): void {
    const before = this.zoom;
    this.zoom = MathUtils.clamp(this.zoom * factor, 1, this.maxZoom);
    const per = (this.full.distance * this.tanHalf) / Math.cos(this.pitch);
    // World height under the finger stays put: y = target + ndcY · distance · tan / cos.
    this.scroll += ndcY * per * (1 / before - 1 / this.zoom);
    this.clampView();
  }

  /** Scroll by a screen shift in pixels (finger up → look lower, the house follows the finger). */
  private scrollBy(dyPx: number): void {
    const visible = (2 * this.full.distance * this.tanHalf) / this.zoom / Math.cos(this.pitch);
    this.scroll += (dyPx / this.height) * visible;
    this.clampView();
  }

  private rotateBy(dx: number, timeStamp: number): void {
    this.yaw -= dx * ROTATE_SPEED;
    this.yawSamples.push({ t: timeStamp, yaw: this.yaw });
    while (this.yawSamples.length > 2 && timeStamp - this.yawSamples[0]!.t > VELOCITY_WINDOW_MS) this.yawSamples.shift();
  }

  /** Camera move by a pointer delta: locks to rotate or scroll by the first movement. */
  private moveCamera(dx: number, dy: number, timeStamp: number): void {
    if (!this.lock) {
      this.lockTravel.x += dx;
      this.lockTravel.y += dy;
      const { x, y } = this.lockTravel;
      if (Math.hypot(x, y) < LOCK_PX) return;
      // Scroll only makes sense when zoomed in.
      this.lock = Math.abs(y) > Math.abs(x) * 1.2 && this.zoom > 1.01 ? 'scroll' : 'rotate';
    }
    if (this.lock === 'rotate') this.rotateBy(dx, timeStamp);
    else this.scrollBy(dy);
  }

  private resetGesture(): void {
    this.lock = null;
    this.lockTravel = { x: 0, y: 0 };
    this.yawSamples.length = 0;
  }

  private pointerDown = (e: PointerEvent): void => {
    this.el.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.yawVelocity = 0;
    this.dragging = true;
    this.resetGesture();
    if (this.pointers.size === 1) {
      this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.caring = !this.rotateMode;
      if (this.caring) this.input.careStart(...this.ndc(e.clientX, e.clientY));
    }
    if (this.pointers.size === 2) {
      this.down = null;
      this.caring = false;
      this.twoMid = this.mid();
      this.twoSpread = this.spread();
    }
  };

  private pointerMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size >= 2) {
      const mid = this.mid();
      const spread = this.spread();
      if (this.twoMid) {
        this.moveCamera(mid.x - this.twoMid.x, mid.y - this.twoMid.y, e.timeStamp);
        if (this.twoSpread > 20 && spread > 20) this.zoomBy(spread / this.twoSpread, this.ndc(mid.x, mid.y)[1]);
      }
      this.twoMid = mid;
      this.twoSpread = spread;
      return;
    }
    if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > TAP_MOVE_PX) this.down = null;
    if (this.caring) {
      this.input.careMove(...this.ndc(e.clientX, e.clientY));
      return;
    }
    if (this.rotateMode) this.moveCamera(dx, dy, e.timeStamp);
  };

  private pointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.twoMid = null;
    if (this.pointers.size > 0) {
      // One finger left after two: it no longer cares or taps, and doesn't move the camera.
      this.down = null;
      this.yawVelocity = 0;
      return;
    }
    this.dragging = false;
    this.caring = false;
    // Inertia from the yaw change over the last moments; none if the finger rested before release.
    const samples = this.yawSamples;
    const last = samples.at(-1);
    const first = samples[0];
    if (last && first && last !== first && e.timeStamp - last.t < INERTIA_HOLD_MS) {
      this.yawVelocity = ((last.yaw - first.yaw) / Math.max(16, last.t - first.t)) * 1000;
    } else this.yawVelocity = 0;
    this.resetGesture();

    const down = this.down;
    this.down = null;
    if (!down || performance.now() - down.t > TAP_MS) return;
    this.yawVelocity = 0;
    const now = performance.now();
    if (now - this.lastTap < DOUBLE_TAP_MS) {
      this.lastTap = 0;
      this.reset();
      return;
    }
    this.lastTap = now;
    this.input.tap(...this.ndc(e.clientX, e.clientY));
  };

  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomBy(Math.exp(-e.deltaY * 0.0015), this.ndc(e.clientX, e.clientY)[1]);
  };

  private ndc(x: number, y: number): [number, number] {
    const rect = this.el.getBoundingClientRect();
    return [((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1];
  }

  private mid(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const p of this.pointers.values()) {
      x += p.x;
      y += p.y;
    }
    const n = Math.max(1, this.pointers.size);
    return { x: x / n, y: y / n };
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
