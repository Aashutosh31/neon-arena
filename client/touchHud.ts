import type { WeaponId } from "../shared/types";

// Side profiles stay sharp at small sizes and share the slot's selected color.
const silhouettes: Record<WeaponId, string> = {
  ak47: "M1 11 16 7H38V5H50V8H55V4H57V8H63V10H50V12H37Q37 17 42 21L36 23Q31 18 31 13H25L23 20H18L20 13H15L3 18H1Z",
  dmr: "M1 12 17 9H22V6H17V3H24V4H32V2H37V7H32V6H29V9H47V10H63V12H46L36 14H32L31 19H25V14H20L17 18H14V15L2 20H1Z",
  mp5: "M7 9H22V6H43V8H49V5H52V9H57V12H50V14H39Q40 19 44 21L39 23Q35 20 34 14H28L26 20H21L23 14H19V12H10V17H7Z",
  mp40: "M3 11H20L24 8H31V6H36V8H45V10H55V7H58V10H62V12H44V14H38V22H33V14H25L22 20H17L20 14H7V18H3Z",
  groza: "M4 8H19V4H36L39 8H46V10H60V14H44V16H39V21H34V15H28L26 21H21L22 15H17L15 22H9L11 15H6V17H4ZM23 6V8H34L33 6Z",
  lmg: "M1 9H15V6H24V4H37V7H47V9H62V12H48V13H44L49 21H46L41 14L39 21H36L39 13H34V21H21V14H17L15 20H10L12 14L2 17Z",
  sniper: "M1 10H13V8H21V6H15V2H22V3H31V1H37V7H31V6H28V8H43V10H57V8H63V13H57V12H43L49 21H46L40 13L37 21H35L37 13H28V18H22V13H17L14 20H10L12 14L2 18Z",
  shotgun: "M2 12 17 7H61V10H48V11H58V13H45V15H29V13H22L19 16H14L4 21H2ZM17 13V15H19L20 13Z",
};

export function weaponIcon(id: WeaponId): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 64 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", silhouettes[id]);
  path.setAttribute("fill-rule", "evenodd");
  svg.append(path);
  return svg;
}

type Placement = { x?: number; y?: number; size: number; opacity: number };
type Layout = Record<string, Placement>;
const key = "neon-arena-touch-layout-v1";
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function setupTouchHud() {
  const controls = document.getElementById("touch-controls")!;
  const strip = document.getElementById("weapon-slots")!;
  controls.append(strip);
  const items = [...controls.querySelectorAll<HTMLElement>(".touch-button, #touch-move, #weapon-slots")];
  const editor = document.getElementById("hud-editor")!;
  const size = document.querySelector<HTMLInputElement>("#hud-size")!;
  const opacity = document.querySelector<HTMLInputElement>("#hud-opacity")!;
  const selected = document.getElementById("hud-selected")!;
  let current = document.getElementById("touch-fire")!;
  let saved: Layout = {};
  let draft: Layout = {};
  let drag: { id: number; dx: number; dy: number } | undefined;

  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    for (const { id } of items) {
      const p = data?.[id];
      if (!p || !Number.isFinite(p.size) || !Number.isFinite(p.opacity)) continue;
      saved[id] = { size: clamp(p.size, 80, 150), opacity: clamp(p.opacity, 35, 100) };
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
        saved[id].x = clamp(p.x, 0, 100);
        saved[id].y = clamp(p.y, 0, 100);
      }
    }
  } catch { /* Use the default layout when storage is blocked. */ }

  function apply(item: HTMLElement, p?: Placement) {
    const style = item.style;
    style.setProperty("--scale", String((p?.size ?? 100) / 100));
    style.setProperty("--alpha", String((p?.opacity ?? 100) / 100));
    if (p?.x !== undefined && p.y !== undefined) {
      style.setProperty("--x", `${p.x}%`);
      style.setProperty("--y", `${p.y}%`);
    } else {
      style.removeProperty("--x");
      style.removeProperty("--y");
    }
  }

  function select(item: HTMLElement) {
    current.classList.remove("selected");
    current = item;
    item.classList.add("selected");
    selected.textContent = item === strip ? "WEAPONS" :
      item.dataset.label ?? item.id.slice(6).toUpperCase();
    size.value = String(draft[item.id]?.size ?? 100);
    opacity.value = String(draft[item.id]?.opacity ?? 100);
  }

  function change() {
    const p = draft[current.id] ??= { size: 100, opacity: 100 };
    p.size = Number(size.value);
    p.opacity = Number(opacity.value);
    apply(current, p);
  }
  size.oninput = opacity.oninput = change;
  // A browser may suppress the synthesized click just after a drag moves
  // the toolbar. Activate the touched button on release, exactly once.
  for (const button of editor.querySelectorAll("button")) {
    button.addEventListener("touchend", event => {
      event.preventDefault();
      const touch = event.changedTouches[0];
      if (button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) {
        button.click();
      }
    }, { passive: false });
  }
  document.getElementById("hud-shift")!.onclick = () => editor.classList.toggle("lower");

  function close() {
    drag = undefined;
    editor.hidden = true;
    current.classList.remove("selected");
    document.body.classList.remove("editing-hud");
    for (const item of items) apply(item, saved[item.id]);
  }
  for (const item of items) {
    item.classList.add("movable");
    apply(item, saved[item.id]);
    item.addEventListener("pointerdown", event => {
      if (editor.hidden || drag) return;
      event.preventDefault();
      select(item);
      const rect = item.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        dx: rect.left + rect.width / 2 - event.clientX,
        dy: rect.top + rect.height / 2 - event.clientY,
      };
      item.setPointerCapture(event.pointerId);
    });
    item.addEventListener("pointermove", event => {
      if (drag?.id !== event.pointerId) return;
      const x = clamp((event.clientX + drag.dx) / innerWidth, 0, 1);
      const y = clamp((event.clientY + drag.dy) / innerHeight, 0, 1);
      draft[item.id] = { x: x * 100, y: y * 100, size: +size.value, opacity: +opacity.value };
      apply(item, draft[item.id]);
      // Keep the tools out of the way of the finger.
      const toolbarY = innerHeight <= 400 ? 0.36 : 0.5;
      editor.classList.toggle("lower", Math.abs(y - toolbarY) < 0.17);
    });
    const release = (event: PointerEvent) => {
      if (drag?.id === event.pointerId) drag = undefined;
    };
    item.addEventListener("pointerup", release);
    item.addEventListener("pointercancel", release);
    item.addEventListener("lostpointercapture", release);
  }
  document.querySelectorAll<HTMLButtonElement>(".edit-hud").forEach(button => {
    button.onclick = () => {
      draft = JSON.parse(JSON.stringify(saved));
      document.body.classList.add("editing-hud");
      editor.hidden = false;
      editor.classList.remove("lower");
      select(document.getElementById("touch-fire")!);
    };
  });
  document.getElementById("hud-save")!.onclick = () => {
    saved = draft;
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* Session only. */ }
    close();
  };
  document.getElementById("hud-cancel")!.onclick = close;
  document.getElementById("hud-reset")!.onclick = () => {
    draft = {};
    for (const item of items) apply(item);
    select(current);
  };
  return { close };
}
