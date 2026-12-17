const STORAGE_KEY = "neon-arena-controls";

function sensitivity(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0.25, Math.min(3, value))
    : 1;
}

export function bindPreferences(touch: boolean) {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
  } catch {
    // Preferences are optional when storage is unavailable.
  }
  const preferences = {
    look: sensitivity(saved.look),
    scope: sensitivity(saved.scope),
    effects: typeof saved.effects === "boolean" ? saved.effects : !touch,
    diagnostics: saved.diagnostics === true,
  };
  for (const key of ["look", "scope", "effects", "diagnostics"] as const) {
    const control = document.querySelector<HTMLInputElement>(`#setting-${key}`);
    if (!control) continue;
    if (key === "look" || key === "scope") {
      control.value = String(preferences[key]);
    } else {
      control.checked = preferences[key];
    }
    control.onchange = () => {
      if (key === "look" || key === "scope") {
        preferences[key] = sensitivity(control.valueAsNumber);
        control.value = String(preferences[key]);
      } else {
        preferences[key] = control.checked;
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
      } catch {
        // Keep the current session's values even if storage is blocked.
      }
    };
  }
  return preferences;
}
