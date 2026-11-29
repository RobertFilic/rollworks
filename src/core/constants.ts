/** World-scale constants. Changing any of these is a decisions-log entry. */

/** Hex circumradius (centre to corner), world units. */
export const HEX_SIZE = 1;

/** Hex apothem (centre to edge midpoint). Ports sit here. */
export const HEX_APOTHEM = (Math.sqrt(3) / 2) * HEX_SIZE;

/** Vertical size of one height level, world units. */
export const LEVEL_HEIGHT = 0.5;

/** Marble radius, world units. The marble's centre rides this far above the track. */
export const MARBLE_RADIUS = 0.16;

/** Simulation tick rate. Fixed timestep; never derived from frame time. */
export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

/** Hard cap on a run: 60 seconds of game time. */
export const SIM_MAX_TICKS = SIM_HZ * 60;

/** Gravity, world units / s². Shared by the simulation and the cannon's aim. */
export const GRAVITY = 9;

/** Height of a water surface above ground level 0 (water sits slightly sunken). */
export const WATER_LEVEL = -0.08;

/** A marble that falls into a gap ends its run once it is this far below ground. */
export const VOID_DEPTH = -2;
