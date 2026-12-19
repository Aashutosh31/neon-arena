import type { Camera } from "three";
import type { Vec3, WeaponId } from "../shared/types";
import { WEAPON_ORDER, WEAPONS } from "../shared/weapons";

const SAMPLE_RATE = 11025;

function encodeWav(samples: Float32Array): string {
  const buffer = new ArrayBuffer(44 + samples.length);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + samples.length, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  writeAscii(36, "data");
  view.setUint32(40, samples.length, true);

  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setUint8(44 + i, Math.round(sample * 127 + 128));
  }

  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }

  return `data:audio/wav;base64,${btoa(binary)}`;
}

function synthClick(frequency: number, duration: number): Float32Array {
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    samples[i] =
      Math.sin(2 * Math.PI * frequency * t) * Math.exp(-70 * t);
  }
  return samples;
}

function synthHit(): Float32Array {
  const duration = 0.075;
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);

  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.exp(-48 * t);
    samples[i] =
      (Math.sin(2 * Math.PI * 1250 * t) * 0.6 +
        Math.sin(2 * Math.PI * 1875 * t) * 0.4) *
      envelope;
  }

  return samples;
}

function synthDeath(): Float32Array {
  const duration = 0.45;
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);
  let phase = 0;
  let seed = 0x2a3b4c5d;

  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    const frequency = 300 * Math.exp(-3.2 * t) + 55;
    phase += (2 * Math.PI * frequency) / SAMPLE_RATE;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const noise = (seed / 0x7fffffff) * 2 - 1;
    samples[i] =
      (Math.sin(phase) * 0.7 + noise * 0.12) * Math.exp(-3.2 * t);
  }

  return samples;
}

function synthFootstep(): Float32Array {
  const duration = 0.13;
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);
  let noise = 0;
  let seed = 0x7c1d3a5f;

  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const white = (seed / 0x7fffffff) * 2 - 1;
    noise = noise * 0.82 + white * 0.18;
    const thud =
      Math.sin(2 * Math.PI * (105 - 42 * (t / duration)) * t) *
      Math.exp(-42 * t);
    samples[i] =
      (noise * 0.22 + thud * 0.5) * Math.exp(-30 * t);
  }

  return samples;
}

function synthLand(): Float32Array {
  const duration = 0.22;
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);
  let noise = 0;
  let seed = 0x3f5a7c91;

  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const white = (seed / 0x7fffffff) * 2 - 1;
    noise = noise * 0.78 + white * 0.22;
    const thud =
      Math.sin(2 * Math.PI * (74 - 30 * (t / duration)) * t) *
      Math.exp(-16 * t);
    samples[i] = (noise * 0.28 + thud * 0.72) * Math.exp(-12 * t);
  }

  return samples;
}

function synthPickup(): Float32Array {
  const duration = 0.16;
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);

  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.exp(-18 * t);
    samples[i] =
      (Math.sin(2 * Math.PI * 620 * t) * 0.55 +
        Math.sin(2 * Math.PI * 930 * t) * 0.35) *
      envelope;
  }

  return samples;
}

function createAudio(url: string, volume: number): HTMLAudioElement {
  const audio = new Audio(url);
  audio.preload = "auto";
  audio.volume = volume;
  return audio;
}

// Match perceived burst levels: the range recordings have very different tails.
const SHOT_VOLUME: Record<WeaponId, number> = {
  mp5: 0.33,
  mp40: 0.19,
  ak47: 0.53,
  groza: 0.21,
  shotgun: 0.5,
  sniper: 0.68,
  dmr: 0.56,
  lmg: 0.26,
};

const TAKE_COUNT: Partial<Record<WeaponId, number>> = {
  mp5: 3, mp40: 2, ak47: 3, groza: 3, lmg: 3,
};

function takeName(weapon: WeaponId, index: number): string {
  return index ? `${weapon}-${index + 1}` : weapon;
}

export class GameAudio {
  private readonly context = typeof AudioContext === "undefined" ? null : new AudioContext();
  private readonly samples = new Map<string, AudioBuffer>();
  private readonly fallback = new Map<string, HTMLAudioElement>();
  private readonly localTake = new Map<WeaponId, number>();
  private readonly remoteTake = new Map<WeaponId, number>();
  private readonly hit: HTMLAudioElement;
  private readonly headshot: HTMLAudioElement;
  private readonly death: HTMLAudioElement;
  private readonly magazine = createAudio("/audio/magazine.mp3", 0.36);
  private readonly bolt = createAudio("/audio/bolt.mp3", 0.42);
  private readonly pump = createAudio("/audio/pump.mp3", 0.38);
  private reload: HTMLAudioElement | null = null;
  private readonly empty: HTMLAudioElement;
  private readonly spawn: HTMLAudioElement;
  private readonly grenadeThrow: HTMLAudioElement;
  private nextCollapse = 0;
  private readonly pickup: HTMLAudioElement;
  private readonly footstep: HTMLAudioElement;
  private readonly land: HTMLAudioElement;

  constructor(private readonly listener: Camera) {
    const ctx = this.context;
    if (ctx) {
      const unlock = () => {
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      };
      document.addEventListener("pointerdown", unlock);
      document.addEventListener("keydown", unlock);
      const preload = (name: string) => {
        void fetch(`/audio/${name}.mp3`)
          .then(response => response.arrayBuffer())
          .then(bytes => ctx.decodeAudioData(bytes))
          .then(buffer => this.samples.set(name, buffer))
          .catch(() => {}); // Fall back to native media playback.
      };
      preload("frag");
      preload("rubble");
      // Prioritize the first take of every weapon on slow connections.
      for (let index = 0; index < 3; index++) {
        for (const weapon of WEAPON_ORDER) {
          if (index >= (TAKE_COUNT[weapon] ?? 1)) continue;
          preload(takeName(weapon, index));
        }
      }
    }
    this.hit = createAudio(encodeWav(synthHit()), 0.25);
    this.headshot = createAudio(encodeWav(synthHit()), 0.3);
    this.headshot.playbackRate = 1.3;
    this.death = createAudio(encodeWav(synthDeath()), 0.24);
    this.empty = createAudio("/audio/empty.mp3", 0.26);
    this.spawn = createAudio(encodeWav(synthClick(640, 0.12)), 0.14);
    this.spawn.playbackRate = 0.8;
    this.grenadeThrow = createAudio(encodeWav(synthClick(210, 0.07)), 0.16);
    this.pickup = createAudio(encodeWav(synthPickup()), 0.2);
    this.footstep = createAudio(encodeWav(synthFootstep()), 0.15);
    this.land = createAudio(encodeWav(synthLand()), 0.3);
  }

  playShoot(weapon: WeaponId, origin?: Vec3): void {
    const sequence = origin ? this.remoteTake : this.localTake;
    const index = sequence.get(weapon) ?? 0;
    sequence.set(weapon, (index + 1) % (TAKE_COUNT[weapon] ?? 1));
    const take = takeName(weapon, index);
    let volume = SHOT_VOLUME[weapon];
    let pan = 0;
    if (origin) {
      const { position, rotation } = this.listener;
      const dx = origin.x - position.x;
      const dz = origin.z - position.z;
      const distance = Math.hypot(dx, origin.y - position.y, dz);
      volume *= 0.72 / (1 + distance / 30);
      pan = 0.82 * (dx * Math.cos(rotation.y) - dz * Math.sin(rotation.y)) /
        Math.max(1, distance);
    }
    const name = !this.samples.has(take) && this.samples.has(weapon) ? weapon : take;
    this.playSample(name, volume, pan, 0.99 + Math.random() * 0.02);
  }

  private playSample(take: string, volume: number, pan = 0, rate = 1): void {
    const ctx = this.context;
    const buffer = this.samples.get(take);
    if (ctx?.state === "running" && buffer) {
      // Reuse decoded samples; rapid fire can overlap without seeking a player.
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = volume;
      source.playbackRate.value = rate;
      source.connect(gain);
      if (pan && ctx.createStereoPanner) {
        const stereo = ctx.createStereoPanner();
        stereo.pan.value = pan;
        gain.connect(stereo).connect(ctx.destination);
      } else {
        gain.connect(ctx.destination);
      }
      source.start();
      return;
    }
    let shot = this.fallback.get(take);
    if (!shot) {
      shot = createAudio(`/audio/${take}.mp3`, volume);
      this.fallback.set(take, shot);
    }
    shot.volume = volume;
    shot.playbackRate = rate;
    this.play(shot);
  }

  playHit(headshot = false): void {
    this.play(headshot ? this.headshot : this.hit);
  }

  playDeath(): void {
    this.stopReload();
    this.play(this.death);
  }

  stopReload(): void {
    this.reload?.pause();
    this.reload = null;
  }

  playReload(weapon: WeaponId): void {
    this.stopReload();
    this.reload = weapon === "shotgun" ? this.pump : weapon === "sniper" ? this.bolt : this.magazine;
    if (this.reload === this.magazine) {
      this.reload.playbackRate = Math.max(0.8, 2030 / WEAPONS[weapon].reloadTimeMs);
    }
    this.play(this.reload);
  }

  playEmpty(): void {
    this.play(this.empty);
  }

  playSpawn(): void {
    this.play(this.spawn);
  }

  playGrenadeThrow(): void {
    this.play(this.grenadeThrow);
  }

  playCollapse(distance: number): void {
    // Multiple panels usually break together. Let their shared rumble finish.
    const now = performance.now();
    if (distance > 52 || now < this.nextCollapse) return;
    this.nextCollapse = now + 1100;
    this.playSample("rubble", 0.62 / (1 + distance / 16));
  }

  playExplosion(distance: number, effects: boolean): void {
    this.playSample("frag", 0.85 / (1 + distance / 24));
    const ctx = this.context;
    if (!effects || distance >= 12 || ctx?.state !== "running") return;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + 0.09;
    tone.frequency.value = 1850;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.026 * (1 - distance / 12), start + 0.08);
    gain.gain.linearRampToValueAtTime(0, start + 1.15);
    tone.connect(gain).connect(ctx.destination);
    tone.start(start);
    tone.stop(start + 1.16);
  }

  playPickup(): void {
    this.play(this.pickup);
  }

  playFootstep(sprinting = false): void {
    this.footstep.playbackRate =
      (sprinting ? 1.12 : 0.96) + (Math.random() - 0.5) * 0.12;
    this.footstep.volume = sprinting ? 0.22 : 0.15;
    this.play(this.footstep);
  }

  playLand(impact = 1): void {
    this.land.playbackRate = 0.94 + Math.random() * 0.08;
    this.land.volume = Math.min(0.4, Math.max(0.16, 0.16 + impact * 0.16));
    this.play(this.land);
  }

  private play(audio: HTMLAudioElement): void {
    audio.currentTime = 0;
    void audio.play().catch(() => undefined);
  }
}
