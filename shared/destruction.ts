import { MAP_OBJECTS, type MapObject } from "./map";
import type { Vec3 } from "./types";
import { concreteImpact, concreteSlabs, type Slab } from "./concrete";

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
  return { id, supports, headers, roof, fixtures };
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
  private readonly pending = new Map<MapObject, { deadline: number; owner: string }>();
  private readonly falling: {
    slabs: Slab[]; started: number; elapsed: number; owner: string; top: number;
    hit: Set<string>; heavy: boolean; volume: number;
  }[] = [];
  snapshot: readonly number[] | undefined;

  blast(position: Vec3, now: number, owner = ""): void {
    const affected = new Set<string>();
    for (const box of walls) {
      if (this.removed.has(box)) continue;
      const d = distance(position, box);
      if (d > 4.6) continue;
      if (d <= 2.65 || this.pending.has(box)) this.drop(box, now, owner);
      else this.weaken(box, now, owner);
      affected.add(box.structure!.building);
    }
    for (const id of affected) this.checkSupports(id, now, owner);
    if (affected.size) this.publish();
  }

  update(now: number): void {
    let changed = false;
    for (const [box, { deadline, owner }] of this.pending) {
      if (now < deadline) continue;
      this.drop(box, now, owner);
      this.checkSupports(box.structure?.building ?? box.id.slice(0, -5), now, owner);
      changed = true;
    }
    if (changed) this.publish();
  }

  impacts<T extends { id: string; position: Vec3; height: number; health: number }>(
    now: number, players: ReadonlyMap<string, T>,
    hit: (victim: T, owner: string, damage: number, heavy: boolean) => void,
  ): void {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const section = this.falling[i];
      const elapsed = (now - section.started) / 1000;
      for (const player of players.values()) {
        if (player.health <= 0 || section.hit.has(player.id)) continue;
        // A player riding the roof down can fall faster than the debris.
        if (section.elapsed === 0 && player.position.y >= section.top - 0.1) {
          section.hit.add(player.id);
          continue;
        }
        if (!section.slabs.some(slab =>
          concreteImpact(slab, section.elapsed, elapsed, player.position, player.height))) continue;
        // A section may overlap the player with several pieces. Count it once.
        section.hit.add(player.id);
        hit(player, section.owner, Math.round(25 + section.volume * 65), section.heavy);
      }
      section.elapsed = elapsed;
      if (section.slabs.every(slab => elapsed >= slab.duration)) this.falling.splice(i, 1);
    }
  }

  reset(): void {
    this.falling.length = 0;
    this.pending.clear();
    this.removed.clear();
    this.snapshot = undefined;
  }

  private weaken(box: MapObject, now: number, owner: string): void {
    if (!this.removed.has(box) && !this.pending.has(box)) {
      this.pending.set(box, { deadline: now + 750 + Math.random() * 1600, owner });
    }
  }

  private drop(box: MapObject, now: number, owner: string): void {
    this.pending.delete(box);
    this.removed.add(box);
    const slabs = concreteSlabs(box, indices.get(box)!);
    const { size } = slabs[0];
    const volume = size.x * size.y * size.z;
    this.falling.push({
      slabs, started: now, elapsed: 0, owner, hit: new Set(), volume, top: box.y + box.height,
      // A broad wall collapsing together is lethal even if split into narrow render pieces.
      heavy: box.id.endsWith("-roof") || volume >= 1.2 || box.width * box.height * box.depth >= 9,
    });
  }

  private checkSupports(building: string, now: number, owner: string): void {
    for (const { id, supports, headers, roof, fixtures } of structures) {
      if (id !== building) continue;
      for (const { header, adjacent } of headers) {
        if (adjacent.length && adjacent.every(box => this.removed.has(box))) {
          this.weaken(header, now, owner);
        }
      }
      if (this.removed.has(roof)) {
        for (const fixture of fixtures) this.removed.add(fixture);
        continue;
      }
      let total = 0, lost = 0;
      for (const box of supports) {
        const span = Math.max(box.width, box.depth);
        total += span;
        if (this.removed.has(box)) lost += span;
      }
      if (lost >= total * 0.4) this.weaken(roof, now, owner);
    }
  }

  private publish(): void {
    this.snapshot = [
      ...Array.from(this.removed, box => indices.get(box)!),
      ...Array.from(this.pending.keys(), box => -indices.get(box)!),
    ];
  }
}
