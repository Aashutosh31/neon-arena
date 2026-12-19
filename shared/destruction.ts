import { MAP_OBJECTS, type MapObject } from "./map";
import type { Vec3 } from "./types";

const indices = new Map(MAP_OBJECTS.map((box, i) => [box, i + 1]));
const walls = MAP_OBJECTS.filter(box => box.structure);
const buildings = new Set(walls.map(box => box.structure!.building));
const structures = Array.from(buildings, id => {
  const pieces = walls.filter(box => box.structure!.building === id);
  const supports = pieces.filter(box =>
    box.structure!.kind === "wall" && box.structure!.side !== "partition");
  const headers = pieces.filter(box => box.structure!.kind === "header").map(header => ({
    header,
    adjacent: pieces.filter(box => box.structure!.kind === "wall" &&
      box.structure!.side === header.structure!.side &&
      Math.abs(box.x - header.x) <= (box.width + header.width) / 2 + 0.01 &&
      Math.abs(box.z - header.z) <= (box.depth + header.depth) / 2 + 0.01),
  }));
  const roof = MAP_OBJECTS.find(box => box.id === `${id}-roof`)!;
  const fixtures = MAP_OBJECTS.filter(box =>
    box.id.startsWith(`${id}-`) && box.y >= roof.y + roof.height);
  return { supports, headers, roof, fixtures };
});

function distance(point: Vec3, box: MapObject): number {
  return Math.hypot(
    Math.max(0, Math.abs(point.x - box.x) - box.width / 2),
    Math.max(0, box.y - point.y, point.y - box.y - box.height),
    Math.max(0, Math.abs(point.z - box.z) - box.depth / 2),
  );
}

/** Only the simulation chooses failure times. Snapshots also cover late joins. */
export class Destruction {
  readonly removed = new Set<MapObject>();
  private readonly pending = new Map<MapObject, number>();
  snapshot: readonly number[] | undefined;

  blast(position: Vec3, now: number): void {
    for (const box of walls) {
      if (this.removed.has(box)) continue;
      const d = distance(position, box);
      if (d > 4.6) continue;
      if (d <= 2.65 || this.pending.has(box)) this.drop(box);
      else this.weaken(box, now);
    }
    this.checkSupports(now);
  }

  update(now: number): void {
    let changed = false;
    for (const [box, deadline] of this.pending) {
      if (now < deadline) continue;
      this.drop(box);
      changed = true;
    }
    if (changed) this.checkSupports(now);
  }

  reset(): void {
    this.pending.clear();
    this.removed.clear();
    this.snapshot = undefined;
  }

  private weaken(box: MapObject, now: number): void {
    if (!this.removed.has(box) && !this.pending.has(box)) {
      this.pending.set(box, now + 750 + Math.random() * 1600);
    }
  }

  private drop(box: MapObject): void {
    this.pending.delete(box);
    this.removed.add(box);
  }

  private checkSupports(now: number): void {
    for (const { supports, headers, roof, fixtures } of structures) {
      for (const { header, adjacent } of headers) {
        if (adjacent.length && adjacent.every(box => this.removed.has(box))) {
          this.weaken(header, now);
        }
      }
      if (this.removed.has(roof)) {
        for (const fixture of fixtures) this.drop(fixture);
        continue;
      }
      let total = 0, lost = 0;
      for (const box of supports) {
        const span = Math.max(box.width, box.depth);
        total += span;
        if (this.removed.has(box)) lost += span;
      }
      if (lost >= total * 0.4) this.weaken(roof, now);
    }
    this.snapshot = [
      ...Array.from(this.removed, box => indices.get(box)!),
      ...Array.from(this.pending.keys(), box => -indices.get(box)!),
    ];
  }
}
