import type { WeaponId } from "../shared/types";
import { WEAPON_ORDER } from "../shared/weapons";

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

function synthExplosion(): Float32Array {
  const duration = 0.55;
  const length = Math.round(SAMPLE_RATE * duration);
  const samples = new Float32Array(length);
  let noise = 0;
  let seed = 0x5a617282;

  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const white = (seed / 0x7fffffff) * 2 - 1;
    noise = noise * 0.82 + white * 0.18;
    const thump = Math.sin(2 * Math.PI * (70 - 42 * (t / duration)) * t);
    samples[i] =
      (noise * 0.9 + thump * 0.45) * Math.exp(-5.4 * t);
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

const SHOT_VOLUME: Record<WeaponId, number> = {
  mp5: 0.33,
  mp40: 0.36,
  ak47: 0.43,
  groza: 0.38,
  shotgun: 0.56,
  sniper: 0.6,
  dmr: 0.48,
  lmg: 0.45,
};

export class GameAudio {
  private readonly context = typeof AudioContext === "undefined" ? null : new AudioContext();
  private readonly shots = new Map<WeaponId, AudioBuffer>();
  private readonly fallback = new Map<WeaponId, HTMLAudioElement>();
  private readonly hit: HTMLAudioElement;
  private readonly headshot: HTMLAudioElement;
  private readonly death: HTMLAudioElement;
  private readonly reload: HTMLAudioElement;
  private readonly empty: HTMLAudioElement;
  private readonly spawn: HTMLAudioElement;
  private readonly grenadeThrow: HTMLAudioElement;
  private readonly explosion: HTMLAudioElement;
  private readonly pickup: HTMLAudioElement;
  private readonly footstep: HTMLAudioElement;
  private readonly land: HTMLAudioElement;

  constructor() {
    const ctx = this.context;
    if (ctx) {
      const unlock = () => {
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      };
      document.addEventListener("pointerdown", unlock);
      document.addEventListener("keydown", unlock);
      for (const weapon of WEAPON_ORDER) {
        void fetch(`/audio/${weapon}.mp3`)
          .then(response => response.arrayBuffer())
          .then(bytes => ctx.decodeAudioData(bytes))
          .then(buffer => this.shots.set(weapon, buffer))
          .catch(() => {}); // Fall back to native media playback.
      }
    }
    this.hit = createAudio(encodeWav(synthHit()), 0.25);
    this.headshot = createAudio(encodeWav(synthHit()), 0.3);
    this.headshot.playbackRate = 1.3;
    this.death = createAudio(encodeWav(synthDeath()), 0.24);
    this.reload = createAudio(encodeWav(synthClick(260, 0.08)), 0.2);
    this.empty = createAudio(encodeWav(synthClick(120, 0.05)), 0.16);
    this.spawn = createAudio(encodeWav(synthClick(640, 0.12)), 0.14);
    this.spawn.playbackRate = 0.8;
    this.grenadeThrow = createAudio(encodeWav(synthClick(210, 0.07)), 0.16);
    this.explosion = createAudio(encodeWav(synthExplosion()), 0.5);
    this.pickup = createAudio(encodeWav(synthPickup()), 0.2);
    this.footstep = createAudio(encodeWav(synthFootstep()), 0.15);
    this.land = createAudio(encodeWav(synthLand()), 0.3);
  }

  playShoot(weapon: WeaponId, remote = false): void {
    const ctx = this.context;
    const buffer = this.shots.get(weapon);
    const volume = SHOT_VOLUME[weapon] * (remote ? 0.42 : 0.85);
    const rate = 0.98 + Math.random() * 0.04;
    if (ctx?.state === "running" && buffer) {
      // Reuse decoded samples; rapid fire can overlap without seeking a player.
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = volume;
      source.playbackRate.value = rate;
      source.connect(gain).connect(ctx.destination);
      source.start();
      return;
    }
    let shot = this.fallback.get(weapon);
    if (!shot) {
      shot = createAudio(`/audio/${weapon}.mp3`, volume);
      this.fallback.set(weapon, shot);
    }
    shot.volume = volume;
    shot.playbackRate = rate;
    this.play(shot);
  }

  playRemoteShoot(weapon: WeaponId): void {
    this.playShoot(weapon, true);
  }

  playHit(headshot = false): void {
    this.play(headshot ? this.headshot : this.hit);
  }

  playDeath(): void {
    this.play(this.death);
  }

  playReload(): void {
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

  playExplosion(): void {
    this.play(this.explosion);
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
