import { PLAYER_HALF_DEPTH, PLAYER_HALF_WIDTH } from "./constants";
import type { MapObject } from "./map";
import type { Vec3 } from "./types";

export interface Slab {
  start: Vec3;
  size: Vec3;
  velocity: Vec3;
  duration: number;
  spin: number;
}

export const FALL_ACCELERATION = 16;

export function landingTime(y: number, speed: number): number {
  return (speed + Math.sqrt(speed * speed + 2 * FALL_ACCELERATION * y)) / FALL_ACCELERATION;
}

/** Generate identical paths on the server and renderer from the map index. */
export function concreteSlabs(box: MapObject, seed: number): Slab[] {
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const nx = Math.ceil(box.width / 2.4), nz = Math.ceil(box.depth / 2.4);
  const ny = Math.ceil(box.height / 1.6);
  const size = { x: box.width / nx, y: box.height / ny, z: box.depth / nz };
  const slabs: Slab[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const start = {
      x: box.x + (i + 0.5 - nx / 2) * size.x,
      y: box.y + (j + 0.5) * size.y,
      z: box.z + (k + 0.5 - nz / 2) * size.z,
    };
    const velocity = {
      x: (random() - 0.5) * 2.4, y: random() * 2.4, z: (random() - 0.5) * 2.4,
    };
    slabs.push({ start, size, velocity, duration: landingTime(start.y, velocity.y), spin: random() * 8 - 4 });
  }
  return slabs;
}

/** Sweep the descending underside through head height, even on a slow tick.
 * Contact from above only: standing on a failing roof isn't a crushing hit. */
export function concreteImpact(
  slab: Slab, previous: number, elapsed: number, position: Vec3, height: number,
): boolean {
  const { start, velocity, size } = slab;
  const drop = start.y - size.y / 2 - position.y - height;
  if (drop <= 0) return false;
  const t = landingTime(drop, velocity.y);
  return t > previous && t <= elapsed &&
    Math.abs(start.x + velocity.x * t - position.x) < size.x / 2 + PLAYER_HALF_WIDTH &&
    Math.abs(start.z + velocity.z * t - position.z) < size.z / 2 + PLAYER_HALF_DEPTH;
}
