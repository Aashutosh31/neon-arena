import { MAX_MOVE_SPEED } from "./constants";
import type { WeaponId } from "./types";

export type WeaponCategory =
  | "short"
  | "assault"
  | "machine"
  | "sniper"
  | "shotgun";

export const WEAPON_CATEGORIES: Record<
  WeaponCategory,
  { label: string; order: number }
> = {
  short: { label: "SHORT RANGE", order: 0 },
  assault: { label: "LONG-RANGE AR", order: 1 },
  machine: { label: "MACHINE GUN", order: 2 },
  sniper: { label: "SNIPER", order: 3 },
  shotgun: { label: "SHOTGUN", order: 4 },
};

export interface ScopeLevel {
  fov: number;
  label: string;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  slot: number;
  category: WeaponCategory;
  damage: number;
  headshotMultiplier: number;
  fireIntervalMs: number;
  magazine: number;
  reserve: number;
  reloadTimeMs: number;
  pellets: number;
  spreadRad: number;
  adsSpreadMultiplier: number;
  range: number;
  falloffStart: number;
  minDamageMultiplier: number;
  automatic: boolean;
  adsFov: number;
  /** Optional variable-zoom levels, cycled with V / mouse wheel / touch ZOOM. */
  zoomLevels?: readonly ScopeLevel[];
  /** Optic shown in place of the first-person model while aiming. */
  scopeOverlay?: "open" | "scope";
  recoil: number;
  /** Horizontal kick multipliers applied shot-by-shot through a burst. */
  recoilPattern: readonly number[];
  /** Extra vertical climb added for each consecutive shot in a burst. */
  recoilRise: number;
  accent: number;
  hudColor: string;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  mp5: {
    id: "mp5",
    name: "MP5",
    shortName: "MP5",
    slot: 3,
    category: "short",
    damage: 18,
    headshotMultiplier: 1.65,
    fireIntervalMs: 44,
    magazine: 30,
    reserve: 180,
    reloadTimeMs: 1450,
    pellets: 1,
    spreadRad: 0.005,
    adsSpreadMultiplier: 0.3,
    range: 72,
    falloffStart: 21,
    minDamageMultiplier: 0.36,
    automatic: true,
    adsFov: 65,
    recoil: 0.22,
    recoilPattern: [0.12, -0.23, 0.31, -0.36, 0.26, -0.18],
    recoilRise: 1.018,
    accent: 0x64ffd4,
    hudColor: "#64ffd4",
  },
  mp40: {
    id: "mp40",
    name: "MP40",
    shortName: "MP40",
    slot: 4,
    category: "short",
    damage: 23,
    headshotMultiplier: 1.55,
    fireIntervalMs: 56,
    magazine: 32,
    reserve: 160,
    reloadTimeMs: 1850,
    pellets: 1,
    spreadRad: 0.0065,
    adsSpreadMultiplier: 0.34,
    range: 65,
    falloffStart: 18,
    minDamageMultiplier: 0.32,
    automatic: true,
    adsFov: 62,
    recoil: 0.32,
    recoilPattern: [-0.2, 0.42, 0.26, -0.47, -0.3, 0.22],
    recoilRise: 1.025,
    accent: 0xffb357,
    hudColor: "#ffb357",
  },
  ak47: {
    id: "ak47",
    name: "AK-47",
    shortName: "AK-47",
    slot: 1,
    category: "assault",
    damage: 37,
    headshotMultiplier: 1.95,
    fireIntervalMs: 100,
    magazine: 30,
    reserve: 150,
    reloadTimeMs: 2350,
    pellets: 1,
    spreadRad: 0.0085,
    adsSpreadMultiplier: 0.27,
    range: 150,
    falloffStart: 62,
    minDamageMultiplier: 0.66,
    automatic: true,
    adsFov: 54,
    scopeOverlay: "open",
    zoomLevels: [
      { fov: 54, label: "1.5X" },
      { fov: 42, label: "2X" },
    ],
    recoil: 0.86,
    recoilPattern: [0.25, 0.48, -0.38, -0.72, 0.54, 0.68, -0.45],
    recoilRise: 1.045,
    accent: 0xff7954,
    hudColor: "#ff7954",
  },
  groza: {
    id: "groza",
    name: "Groza",
    shortName: "GROZA",
    slot: 5,
    category: "assault",
    damage: 26,
    headshotMultiplier: 1.8,
    fireIntervalMs: 66,
    magazine: 30,
    reserve: 150,
    reloadTimeMs: 2200,
    pellets: 1,
    spreadRad: 0.007,
    adsSpreadMultiplier: 0.36,
    range: 108,
    falloffStart: 38,
    minDamageMultiplier: 0.52,
    automatic: true,
    adsFov: 56,
    scopeOverlay: "open",
    zoomLevels: [
      { fov: 56, label: "1.5X" },
      { fov: 43, label: "2X" },
    ],
    recoil: 0.62,
    recoilPattern: [-0.24, 0.31, 0.46, -0.54, 0.58, -0.66],
    recoilRise: 1.036,
    accent: 0xa7e85b,
    hudColor: "#a7e85b",
  },
  shotgun: {
    id: "shotgun",
    name: "BR-12 Breacher",
    shortName: "BR-12",
    slot: 8,
    category: "shotgun",
    damage: 15,
    headshotMultiplier: 1.35,
    fireIntervalMs: 540,
    magazine: 7,
    reserve: 35,
    reloadTimeMs: 2500,
    pellets: 9,
    spreadRad: 0.082,
    adsSpreadMultiplier: 0.65,
    range: 36,
    falloffStart: 10,
    minDamageMultiplier: 0.28,
    automatic: false,
    adsFov: 68,
    recoil: 1.05,
    recoilPattern: [0.08, -0.14],
    recoilRise: 1,
    accent: 0xff8c42,
    hudColor: "#ff8c42",
  },
  sniper: {
    id: "sniper",
    name: "LR-90 Longshot",
    shortName: "LR-90",
    slot: 7,
    category: "sniper",
    damage: 112,
    headshotMultiplier: 2.5,
    fireIntervalMs: 960,
    magazine: 6,
    reserve: 30,
    reloadTimeMs: 2700,
    pellets: 1,
    spreadRad: 0.003,
    adsSpreadMultiplier: 0.12,
    range: 260,
    falloffStart: 180,
    minDamageMultiplier: 0.9,
    automatic: false,
    adsFov: 28,
    zoomLevels: [
      { fov: 45, label: "2.5X" },
      { fov: 28, label: "4X" },
      { fov: 16, label: "6X" },
    ],
    scopeOverlay: "scope",
    recoil: 1.35,
    recoilPattern: [0.04],
    recoilRise: 1,
    accent: 0xff3d81,
    hudColor: "#ff3d81",
  },
  dmr: {
    id: "dmr",
    name: "M14 Sentinel",
    shortName: "M14",
    slot: 2,
    category: "assault",
    damage: 52,
    headshotMultiplier: 2.15,
    fireIntervalMs: 175,
    magazine: 12,
    reserve: 72,
    reloadTimeMs: 2300,
    pellets: 1,
    spreadRad: 0.0045,
    adsSpreadMultiplier: 0.16,
    range: 195,
    falloffStart: 100,
    minDamageMultiplier: 0.8,
    automatic: false,
    adsFov: 48,
    zoomLevels: [
      { fov: 48, label: "2X" },
      { fov: 32, label: "3X" },
    ],
    scopeOverlay: "scope",
    recoil: 0.9,
    recoilPattern: [0.1, -0.16, 0.2],
    recoilRise: 1.012,
    accent: 0x7dffc4,
    hudColor: "#7dffc4",
  },
  lmg: {
    id: "lmg",
    name: "MK-8 Bastion",
    shortName: "MK-8",
    slot: 6,
    category: "machine",
    damage: 25,
    headshotMultiplier: 1.55,
    fireIntervalMs: 60,
    magazine: 75,
    reserve: 225,
    reloadTimeMs: 3800,
    pellets: 1,
    spreadRad: 0.014,
    adsSpreadMultiplier: 0.48,
    range: 120,
    falloffStart: 45,
    minDamageMultiplier: 0.55,
    automatic: true,
    adsFov: 58,
    zoomLevels: [
      { fov: 58, label: "1.5X" },
      { fov: 44, label: "2X" },
    ],
    scopeOverlay: "open",
    recoil: 0.8,
    recoilPattern: [0.16, -0.24, 0.3, -0.36, 0.4, -0.32, 0.2],
    recoilRise: 1.026,
    accent: 0xc084fc,
    hudColor: "#c084fc",
  },
};

/** Shared by authoritative hits and the HUD's estimate of the shot cone. */
export function shotSpread(
  spec: WeaponSpec,
  aiming: boolean,
  speed: number,
  grounded: boolean,
  crouching: boolean,
): number {
  const movement = Math.min(speed / MAX_MOVE_SPEED, 1.5);
  const penalty = spec.category === "short" ? 0.1 : spec.automatic ? 0.32 : 0.62;
  let spread = spec.spreadRad * (1 + movement * penalty);
  if (grounded && spec.category === "short") spread *= 0.65;
  if (aiming) {
    spread *= spec.adsSpreadMultiplier;
    // Keep the reticle accurate through a strafe; pellets still form a cone.
    if (grounded && spec.pellets === 1) {
      spread *= 0.25 * Math.min(1, Math.max(0, (speed - 0.25) / (MAX_MOVE_SPEED - 0.25)));
    }
  }
  return spread * (grounded ? 1 : 1.85) * (crouching ? 0.72 : 1);
}

export const WEAPON_ORDER: readonly WeaponId[] = [
  "ak47",
  "dmr",
  "mp5",
  "mp40",
  "groza",
  "lmg",
  "sniper",
  "shotgun",
];

export function isWeaponId(value: unknown): value is WeaponId {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(WEAPONS, value)
  );
}

export function weaponForSlot(slot: number): WeaponId | null {
  return WEAPON_ORDER[slot - 1] ?? null;
}

export function nextWeapon(current: WeaponId, direction = 1): WeaponId {
  const index = WEAPON_ORDER.indexOf(current);
  const next =
    (index + direction + WEAPON_ORDER.length) % WEAPON_ORDER.length;
  return WEAPON_ORDER[next];
}
