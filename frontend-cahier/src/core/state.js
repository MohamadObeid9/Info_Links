const read = (key, fallback) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

export const state = {
  view: "home",
  tab: "all",
  yearId: null,
  semesterId: null,
  query: "",

  lang: read("il.lang", "en"),
  theme: document.documentElement.dataset.theme || "light",
  themePref: ["light", "dark"].includes(read("il.theme", "")) ? read("il.theme", "") : "system",

  loading: true,
  loadError: "",
  catalog: null,
  services: [],
  companies: [],
  checklists: [],
  available: { companies: false, checklists: false },

  user: null,
  favorites: new Set(),
  sessionReady: false,

  mobile: false,
};

const listeners = new Set();
let queued = false;

export function set(patch) {
  Object.assign(state, patch);
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    for (const fn of listeners) fn(state);
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function save(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
  }
}

export const load = read;

export const isRegistered = () => !!state.user && !state.user.is_guest;
