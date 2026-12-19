import * as THREE from "three";
import { FLOOR_SIZE, MAP_STREET_LINES, MAP_STREETLIGHTS, MAP_WINDOWS } from "../shared/map";

// All artwork is baked once. Nothing here runs in the animation loop.
function surface(size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { ctx, texture };
}

export function streetLighting(): THREE.CanvasTexture {
  const { ctx, texture } = surface(1024);
  ctx.translate(512, 512);
  ctx.scale(1024 / FLOOR_SIZE, 1024 / FLOOR_SIZE);
  ctx.fillStyle = "#101720";
  ctx.fillRect(-FLOOR_SIZE / 2, -FLOOR_SIZE / 2, FLOOR_SIZE, FLOOR_SIZE);
  for (let axis = 0; axis < 2; axis++) {
    for (const lane of MAP_STREET_LINES) {
      const edge = lane === 0 ? 4.85 : 1.82;
      for (let i = -64; i <= 64; i += 4) {
        if (MAP_STREET_LINES.some(cross => Math.abs(i - cross) < 4)) continue;
        ctx.fillStyle = "#a5824a";
        ctx.fillRect(i - 0.86, lane - 0.08, 1.72, 0.16);
        ctx.fillStyle = "#435365";
        for (const side of [-1, 1]) ctx.fillRect(i - 2, lane + side * edge, 4, 0.12);
      }
      for (const cross of MAP_STREET_LINES) {
        if (!cross && !lane) continue;
        ctx.fillStyle = "#566572";
        for (const side of [-1, 1]) {
          const x = cross + side * (cross === 0 ? 6.2 : 3.55);
          for (let j = -edge + 0.24; j < edge - 0.2; j += 0.76) {
            ctx.fillRect(x - 0.68, lane + j, 1.36, 0.35);
          }
        }
      }
    }
    ctx.rotate(Math.PI / 2);
  }
  ctx.globalCompositeOperation = "lighter";
  for (const lamp of MAP_STREETLIGHTS) {
    const { x, z } = lamp;
    const glow = ctx.createRadialGradient(x, z, 0, x, z, 5.2);
    const hex = `#${lamp.color.toString(16).padStart(6, "0")}`;
    glow.addColorStop(0, hex + "38");
    glow.addColorStop(1, hex + "00");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 5.2, z - 5.2, 10.4, 10.4);
  }
  return texture;
}

export function concreteMaterial(random: () => number): THREE.MeshLambertMaterial {
  const { ctx, texture } = surface(256);
  ctx.fillStyle = "#dedede";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = i % 2 ? "#44372d12" : "#ffffff34";
    ctx.fillRect(random() * 256, random() * 256, 1 + random() * 3, random() * 16);
  }
  for (const y of [0, 128]) {
    ctx.fillStyle = "#878886";
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = "#fafafa";
    ctx.fillRect(0, y + 2, 256, 1);
    for (const x of [15, 241]) {
      for (const dy of [15, 113]) {
        ctx.fillStyle = "#828280";
        ctx.fillRect(x, y + dy, 3, 3);
      }
    }
  }
  ctx.fillStyle = "#949599";
  ctx.fillRect(0, 0, 2, 256);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  const material = new THREE.MeshLambertMaterial({
    map: texture, vertexColors: true, emissive: 0x10171e,
  });
  // Align formwork seams across adjacent instanced wall segments, irrespective
  // of their dimensions. The same projection covers horizontal surfaces.
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", `
      #include <uv_vertex>
      vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
      vMapUv = (abs(normal.y) > 0.5 ? p.xz : vec2(p.x + p.z, p.y)) * 0.25;
    `);
  };
  return material;
}

export function skylineTexture(random: () => number): THREE.CanvasTexture {
  const { ctx, texture } = surface(256);
  ctx.fillStyle = "#0c1926";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 4; y < 256; y += 12) {
    for (let x = 5; x < 256; x += 24) {
      ctx.fillStyle = random() < 0.7 ? "#192e3d" : random() < 0.8 ? "#528199" : "#c6996a";
      ctx.fillRect(x, y, 16, 5);
    }
  }
  return texture;
}

export function pavementTexture(random: () => number): THREE.CanvasTexture {
  const { ctx, texture } = surface(128);
  ctx.fillStyle = "#bbc1c4";
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = i % 2 ? "#efffff35" : "#343c4133";
    ctx.fillRect(random() * 128, random() * 128, 1, 1);
  }
  for (let y = 0; y < 128; y += 32) {
    ctx.fillStyle = "#4c5358";
    ctx.fillRect(0, y, 128, 2);
    for (let x = y % 64; x < 128; x += 64) ctx.fillRect(x, y, 2, 32);
    ctx.fillStyle = "#e2e5e6";
    ctx.fillRect(0, y + 2, 128, 1);
  }
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 6);
  return texture;
}

// One point batch adds soft spill around bulbs without extra lights or bloom.
export function lampHalos(): THREE.Points {
  const { ctx, texture } = surface(64);
  const light = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, "#ffffffcf");
  light.addColorStop(0.2, "#ffffff49");
  light.addColorStop(0.55, "#ffffff10");
  light.addColorStop(1, "#ffffff00");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 64, 64);
  const points = new THREE.BufferGeometry();
  const positions: number[] = [], colors: number[] = [];
  for (const lamp of MAP_STREETLIGHTS) {
    positions.push(lamp.x, lamp.height + 0.12, lamp.z);
    const c = new THREE.Color(lamp.color);
    colors.push(c.r, c.g, c.b);
  }
  points.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  points.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(points, new THREE.PointsMaterial({
    map: texture, size: 4, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
}

export function facadePanels(): THREE.Mesh {
  const { ctx, texture } = surface(512);
  ctx.fillStyle = "#090f18";
  ctx.fillRect(0, 0, 512, 512);
  // Four variants of recessed glazing, followed by entry lights and signs.
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    const glass = ctx.createLinearGradient(0, 5, 0, 58);
    glass.addColorStop(0, "#fffefa");
    glass.addColorStop(0.12, "#c1cbda");
    glass.addColorStop(1, "#425473");
    ctx.fillStyle = glass;
    ctx.fillRect(x + 6, 6, 116, 51);
    ctx.fillStyle = "#101828";
    ctx.fillRect(x + 62, 5, 4, 53);
    ctx.fillRect(x + 6, 20, 116, 3);
    ctx.fillRect(x + 8 + 24 * i, 42, 26, 16);
    ctx.fillStyle = "#203648bc";
    ctx.fillRect(x + (i % 2 ? 6 : 66), 6, 56, 51);
    ctx.fillStyle = "#768799";
    ctx.fillRect(x + 2, 58, 124, 2);
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 68, 32, 24);
  const vertices: number[] = [], uvs: number[] = [], colors: number[] = [];
  const color = new THREE.Color();
  const signs = MAP_WINDOWS.filter(panel => panel.label).length;
  const signHeight = Math.min(22, Math.floor((512 - 96) / Math.ceil(signs / 2)));
  let sign = 0;
  MAP_WINDOWS.forEach((panel, i) => {
    let u = i % 4 * 128, v = 0, w = 128, h = 64;
    if (panel.label) {
      u = (sign % 2) * 256;
      v = 96 + Math.floor(sign / 2) * signHeight;
      sign++;
      h = signHeight;
      w = 140;
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px monospace";
      ctx.fillText(panel.label.toUpperCase(), u + 13, v + 16);
      ctx.fillRect(u + 4, v + 4, 3, 14);
      ctx.fillRect(u + 118, v + 5, 16, 3);
      ctx.fillRect(u + 118, v + 11, 10, 3);
    } else if (panel.height > 1) {
      u = 2; v = 68; w = 28; h = 24;
    }
    const alongX = panel.side === "north" || panel.side === "south";
    const facing = panel.side === "south" || panel.side === "east" ? 1 : -1;
    color.setHex(panel.color);
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      vertices.push(
        panel.x + facing * (alongX ? (s - 0.5) * panel.width : 0.035),
        panel.y + t * panel.height,
        panel.z + facing * (alongX ? 0.035 : (0.5 - s) * panel.depth),
      );
      colors.push(color.r, color.g, color.b);
      uvs.push((u + 1 + s * (w - 2)) / 512, 1 - (v + 1 + (1 - t) * (h - 2)) / 512);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture, vertexColors: true, toneMapped: false,
  }));
}
