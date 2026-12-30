// Safe localStorage persistence with in-memory fallback for sandboxed iframes.
const KEY = 'lofi_summit_save_v1';
let memoryFallback = null;

function canUseStorage() {
  try {
    const t = '__lofi_test__';
    window.localStorage.setItem(t, '1');
    window.localStorage.removeItem(t);
    return true;
  } catch {
    return false;
  }
}

const hasLS = typeof window !== 'undefined' && canUseStorage();

export function loadState() {
  try {
    const raw = hasLS ? window.localStorage.getItem(KEY) : memoryFallback;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.hero || !Array.isArray(parsed.tasks)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveState(state) {
  try {
    const serialized = JSON.stringify(state);
    if (hasLS) {
      window.localStorage.setItem(KEY, serialized);
    } else {
      memoryFallback = serialized;
    }
    return true;
  } catch {
    return false;
  }
}

export function clearState() {
  memoryFallback = null;
  try {
    if (hasLS) window.localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

export function exportStateJson(state) {
  return JSON.stringify(state, null, 2);
}

export function parseImportedState(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || !parsed.hero || !Array.isArray(parsed.tasks)) {
    throw new Error('Invalid Lofi\'s Summit save file.');
  }
  return parsed;
}
