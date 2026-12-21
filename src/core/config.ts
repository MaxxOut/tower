/**
 * Game numbers. All tunable; starting values from docs/CONCEPT.md.
 * Sizes are in (nominal) scene meters, time in milliseconds.
 */

/** How many floors can be built (more in updates); topped by a roof of choice. */
export const MAX_FLOORS = 7;

/** Floor cube side and floor height; the ground floor (with entrance) is taller. */
export const FLOOR_SIZE = 2.3;
export const FLOOR_HEIGHT = 1.6;
export const GROUND_FLOOR_HEIGHT = 2;

/** Top of the base slab above the water. */
export const PLINTH_TOP = 0.5;
/** Thickness of soil on the slab: the ground floor stands on it. */
export const TURF = 0.07;
export const PLINTH_SIZE = 5.2;
/** Wooden boardwalk along the slab edge: grass only inside it. */
export const DECK_WIDTH = 0.5;
/** Boardwalk around the house walls. */
export const HOUSE_DECK = 0.35;

/** Real time for a floor to go through all stages with ideal care. */
export const FLOOR_GROW_MS = 6 * 60 * 60 * 1000;

/**
 * Floor stages by accumulated growth (0..1): the value at which each stage appears.
 * Order matters: the array index is the stage number.
 */
export const STAGES = [
  { id: 'bare', from: 0 },
  { id: 'windows', from: 0.2 },
  { id: 'balcony', from: 0.5 },
  { id: 'planters', from: 0.8 },
] as const;

/** Skew: how far a floor may shift and rotate relative to the one below. */
export const FLOOR_SHIFT_STEP = 0.22 * FLOOR_SIZE;
/** Limit on total offset from the building axis (center of mass stays over the slab). */
export const FLOOR_SHIFT_MAX = 0.3 * FLOOR_SIZE;
export const FLOOR_TURN_STEP = 0.14;
export const FLOOR_TURN_MAX = 0.3;

/**
 * Rooms: what is inside a floor (CONCEPT 4). Always a chandelier and rug, plus furniture by room type.
 * `balcony`: needs a balcony (fishing rod), so not for the ground floor.
 */
export const ROOMS = [
  { id: 'room.piano', balcony: false },
  { id: 'room.living', balcony: false },
  { id: 'room.fishing', balcony: true },
  { id: 'room.bedroom', balcony: false },
  { id: 'room.kitchen', balcony: false },
  { id: 'room.study', balcony: false },
  { id: 'room.library', balcony: false },
  { id: 'room.greenhouse', balcony: false },
] as const;

/**
 * Floor kinds (except the ground floor, which has the entrance): chosen by the player when placing a floor.
 * `spots`: sides with flower spots relative to the floor axis (0 is the axis side, 2 the opposite).
 */
export const FLOOR_KINDS = [
  { id: 'floor.balcony', spots: [0, 2] },
  // No flowers on the terrace (it has its own greenery); pots placed there before stay.
  { id: 'floor.terrace', spots: [] },
  { id: 'floor.window', spots: [0, 2] },
] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number]['id'];

/** Glazing on balcony sides, chosen with the floor: full-wall glass, or a glass door next to a window pane. */
export const GLAZINGS = ['glass', 'door'] as const;
export type Glazing = (typeof GLAZINGS)[number];

/** Roofs: placed once all floors are built. */
export const ROOF_KINDS = [
  { id: 'roof.pitched', label: 'Pitched' },
  // Id from v0.1 (it was a hammock); now a camp cot.
  { id: 'roof.hammock', label: 'Cot' },
  { id: 'roof.antenna', label: 'Antenna' },
  { id: 'roof.windmill', label: 'Windmill' },
  { id: 'roof.garden', label: 'Garden' },
] as const;
export type RoofKind = (typeof ROOF_KINDS)[number]['id'];

/**
 * Pastel floor colors: the player picks a color when placing a floor; the ground floor uses the seed.
 */
export const WALL_COLORS = [
  '#F4C7B8', // peach
  '#F6E2B3', // cream yellow
  '#CFE3D0', // mint
  '#C9DCEB', // sky
  '#DCCFE8', // lavender
  '#F3D0DD', // rose
  '#EDE6DA', // cream
] as const;

/* ── Flowers: a separate meter (CONCEPT 7) ── */

/** How long the flower meter takes to fill with ideal care. */
export const FLOWER_CHARGE_MS = 4 * 60 * 60 * 1000;
/** How many pots fit on a balcony (and by the entrance). */
export const FLOWERS_PER_SPOT = 3;

/* ── Neglect and care (CONCEPT 5–6) ── */

/** Simulation step: the world runs in whole steps, so one big catch-up = many small ones, exactly. */
export const SIM_STEP_MS = 2 * 60 * 1000;
/** Catch-up beyond this is skipped: by then everything is fully overgrown anyway. */
export const MAX_CATCHUP_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Ivy on walls (the `dirt` save field is historically "dirt"): a grid of cells on each of the 4 sides.
 * Grows bottom-up: a cell starts growing once the cell below reaches IVY_CLIMB
 * (the bottom row of an upper floor follows the top row of the floor below). The player tears ivy off with a finger.
 */
export const IVY_CLIMB = 0.45;
export const DIRT_COLS = 8;
export const DIRT_ROWS = 5;
export const DIRT_CELLS = 4 * DIRT_COLS * DIRT_ROWS;
/** How long a cell with average rate takes to fully overgrow. */
export const DIRT_FULL_MS = 3 * 24 * 60 * 60 * 1000;
/** Ivy level from which a cell is visible and can be torn off. */
export const DIRT_VISIBLE = 0.12;
/** "Finger" radius when scrubbing, in wall meters; how much dirt one stroke removes at the center. */
export const WIPE_RADIUS = 0.45;
export const WIPE_STRENGTH = 0.5;

/** Grass tufts on the slab. */
export const GRASS_TUFTS = 70;
/** How long a tuft with average rate takes to fully grow. */
export const GRASS_FULL_MS = 3 * 24 * 60 * 60 * 1000;
/** How much ivy (average 0..1) slows growth: 1 − ivy·k. */
export const CONDITION_DIRT = 0.9;
