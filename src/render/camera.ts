import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

/**
 * "Turntable" camera (CONCEPT 6, 10):
 * - one finger by default is for caring for the house (scrub, pull): events go to `PointerInput`;
 * - rotation around the vertical axis (with inertia, tilt fixed): always with two fingers,
 *   with one in "rotate" mode (UI button);
 * - no zoom: with the floor limit the building always fits in frame;
 * - double tap restores the overview;
 * - distance auto-adjusts so the whole building fits between the top and bottom panels.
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
/** Rotation inertia decay, fraction per second. */
const INERTIA_DAMPING = 4;
/** Tap: finger barely moved and was released quickly. */
const TAP_MOVE_PX = 10;
const TAP_MS = 300;
const DOUBLE_TAP_MS = 320;

export class CameraRig {
  readonly camera: PerspectiveCamera;
  private yaw = YAW_DEFAULT;
  private readonly pitch = PITCH_DEFAULT;
  private yawVelocity = 0;
  /** Extents of what we fit: height and horizontal "radius". */
  private fitHeight = 3;
  /** Radius of the bottom (slab at water) and top (roof), used to fit the frame. */
  private fitBase = 2.6;
  private fitTop = 1.4;
  private fitted = false;
  private readonly probe = new Vector3();
  private distance = 12;
  private targetY = 1.5;
  private height = 1;
  private insets: Insets = { top: 0, bottom: 0 };

  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** Midpoint of two fingers on the last move, for two-finger rotation. */
  private twoFingerX: number | null = null;
  private down: { x: number; y: number; t: number } | null = null;
  private lastTap = 0;
  private dragging = false;
  /** Finger is currently caring, not rotating. */
  private caring = false;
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
  }

  resize(width: number, height: number, insets: Insets): void {
    this.height = height;
    this.insets = insets;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** What to fit in frame: roof height (from water), bottom radius (slab) and top radius (roof). */
  fit(height: number, base: number, top: number): void {
    this.fitHeight = height;
    this.fitBase = base;
    this.fitTop = top;
  }

  reset(): void {
    this.yaw = YAW_DEFAULT;
    this.yawVelocity = 0;
  }

  update(dt: number): void {
    if (!this.dragging) {
      this.yaw += this.yawVelocity * dt;
      this.yawVelocity *= Math.exp(-INERTIA_DAMPING * dt);
      if (Math.abs(this.yawVelocity) < 0.01) this.yawVelocity = 0;
    }

    this.place();
    // House fills almost all free height: project the bottom (slab at water) and top (roof) rings
    // to screen and tune distance and look height so they fit between the panels.
    // Rings, not corners, so the frame doesn't "breathe" while rotating.
    const H = this.height;
    const top = 1 - (2 * this.insets.top) / H - 0.03;
    const bottom = -1 + (2 * this.insets.bottom) / H + 0.03;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxX = 0;
    for (const [y, r] of [[0, this.fitBase], [this.fitHeight, this.fitTop]] as const) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        this.probe.set(Math.cos(a) * r, y, Math.sin(a) * r).project(this.camera);
        minY = Math.min(minY, this.probe.y);
        maxY = Math.max(maxY, this.probe.y);
        maxX = Math.max(maxX, Math.abs(this.probe.x));
      }
    }
    const scale = Math.max((maxY - minY) / Math.max(0.2, top - bottom), maxX / 0.94);
    const tanHalf = Math.tan(MathUtils.degToRad(this.camera.fov / 2));
    const centerErr = (maxY + minY) / 2 - (top + bottom) / 2;
    const shift = (centerErr * this.distance * tanHalf) / Math.cos(this.pitch);

    // Smoothly: as the building grows the camera pulls back rather than jumps (first frame is instant).
    const k = this.fitted ? 1 - Math.exp(-3 * dt) : 1;
    this.fitted = true;
    this.distance += (this.distance * scale - this.distance) * k;
    this.targetY += shift * k;
    this.place();
  }

  private place(): void {
    const cosP = Math.cos(this.pitch);
    const offset = new Vector3(
      Math.sin(this.yaw) * cosP,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cosP,
    ).multiplyScalar(this.distance);
    this.camera.position.set(0, this.targetY, 0).add(offset);
    this.camera.lookAt(0, this.targetY, 0);
    this.camera.updateMatrixWorld();
  }

  private pointerDown = (e: PointerEvent): void => {
    this.el.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.yawVelocity = 0;
    this.dragging = true;
    if (this.pointers.size === 1) {
      this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.caring = !this.rotateMode;
      if (this.caring) this.input.careStart(...this.ndc(e));
    }
    if (this.pointers.size === 2) {
      this.down = null;
      this.caring = false;
      this.twoFingerX = this.midX();
    }
  };

  private pointerMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size >= 2) {
      // Two fingers always rotate (by the shift of their midpoint).
      const mid = this.midX();
      if (this.twoFingerX !== null) this.rotateBy(mid - this.twoFingerX, e.timeStamp);
      this.twoFingerX = mid;
      return;
    }
    if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > TAP_MOVE_PX) this.down = null;
    if (this.caring) {
      this.input.careMove(...this.ndc(e));
      return;
    }
    if (this.rotateMode) this.rotateBy(dx, e.timeStamp);
  };

  private rotateBy(dx: number, timeStamp: number): void {
    this.yaw -= dx * ROTATE_SPEED;
    // Velocity for inertia: smoothed over recent moves.
    const dt = Math.max(1, timeStamp - (this.lastMoveT || timeStamp - 16)) / 1000;
    this.lastMoveT = timeStamp;
    this.yawVelocity = this.yawVelocity * 0.6 + ((-dx * ROTATE_SPEED) / dt) * 0.4;
  }

  private lastMoveT = 0;

  private pointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    this.twoFingerX = null;
    if (this.pointers.size > 0) {
      // One finger left after two: it no longer cares or taps.
      this.down = null;
      return;
    }
    this.dragging = false;
    this.caring = false;
    // Released after a pause: no inertia.
    if (e.timeStamp - this.lastMoveT > 80) this.yawVelocity = 0;
    this.lastMoveT = 0;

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
    this.input.tap(...this.ndc(e));
  };

  private ndc(e: PointerEvent): [number, number] {
    const rect = this.el.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1];
  }

  private midX(): number {
    let sum = 0;
    for (const p of this.pointers.values()) sum += p.x;
    return sum / Math.max(1, this.pointers.size);
  }
}
