import { request } from "./api.js";
import { state, set, save, load } from "./state.js";
import { setLanguage, LANGUAGES } from "./i18n.js";

export const THEMES = [
  { code: "system", icon: "🖥️" },
  { code: "light", icon: "☀️" },
  { code: "dark", icon: "🌙" },
];

const SYNCED_KEY = "il.prefsSynced";
const PENDING_KEY = "il.prefsPending";

const toServerLang = (code) => (code === "en" ? "eng" : code);
const fromServerLang = (code) => (code === "eng" ? "en" : code);
const isLang = (code) => LANGUAGES.some((l) => l.code === code);
const isTheme = (code) => THEMES.some((th) => th.code === code);

const darkQuery = () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null);

function paintTheme(pref) {
  const theme = pref === "system" ? (darkQuery()?.matches ? "dark" : "light") : pref;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === "dark" ? "#0b1f8c" : "#1532c6";
  set({ theme, themePref: pref });
}

function applyLang(code) {
  const lang = setLanguage(code);
  save("il.lang", lang);
  set({ lang });
}

function applyTheme(pref) {
  save("il.theme", pref === "system" ? null : pref);
  paintTheme(pref);
}

export function startPreferences() {
  state.lang = setLanguage(state.lang);
  paintTheme(state.themePref);
  darkQuery()?.addEventListener?.("change", () => {
    if (state.themePref === "system") paintTheme("system");
  });
}

// Choices made locally that the server has not confirmed yet.
function readPending() {
  try {
    const p = JSON.parse(load(PENDING_KEY, "null"));
    return p && typeof p === "object" ? p : null;
  } catch {
    return null;
  }
}

function writePending(p) {
  save(PENDING_KEY, p && (p.lang || p.theme) ? JSON.stringify(p) : null);
}

function queue(changes) {
  const userId = state.user?.id ?? null;
  const prev = readPending();
  const base = prev && (prev.userId ?? null) === userId ? prev : { userId };
  writePending({ ...base, ...changes });
  return flushPreferences();
}

let inflight = null;

export function flushPreferences() {
  if (!inflight) {
    inflight = drain().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

async function drain() {
  for (;;) {
    const user = state.user;
    const p = readPending();
    if (!user || !p || p.userId !== user.id) return;
    const body = {};
    if (p.lang) body.prefered_lang = toServerLang(p.lang);
    if (p.theme) body.prefered_theme = p.theme;
    try {
      await request("/api/users/me/preferences", { method: "PATCH", body });
    } catch {
      return;
    }
    if (state.user?.id === user.id) Object.assign(state.user, body);
    const now = readPending();
    if (!now || now.userId !== user.id) continue;
    if (now.lang === p.lang) delete now.lang;
    if (now.theme === p.theme) delete now.theme;
    writePending(now);
  }
}

export function chooseLanguage(code) {
  applyLang(code);
  return queue({ lang: state.lang });
}

export function chooseTheme(pref) {
  if (!isTheme(pref)) return Promise.resolve();
  applyTheme(pref);
  return queue({ theme: pref });
}

/**
 * Bring the UI in line with a freshly loaded profile.
 * mode "adopt": the profile wins (an existing session or a sign-in).
 * mode "carry": the current UI choices are copied onto a brand new profile.
 */
export function syncPreferences(user, mode = "adopt") {
  if (!user) return;
  const serverLang = fromServerLang(user.prefered_lang);
  const serverTheme = user.prefered_theme;
  if (!isLang(serverLang) || !isTheme(serverTheme)) return;

  const pending = readPending();
  const local = { lang: state.lang, theme: state.themePref };
  const next = { lang: serverLang, theme: serverTheme };

  if (mode === "carry") {
    Object.assign(next, local);
  } else if (mode === "resume") {
    if (!load(SYNCED_KEY, "")) {
      if (serverLang === "en" && isLang(load("il.lang", ""))) next.lang = local.lang;
      if (serverTheme === "system" && isTheme(load("il.theme", ""))) next.theme = local.theme;
    }
    if (pending && (pending.userId == null || pending.userId === user.id)) {
      if (isLang(pending.lang)) next.lang = pending.lang;
      if (isTheme(pending.theme)) next.theme = pending.theme;
    }
  }

  save(SYNCED_KEY, "1");
  applyLang(next.lang);
  applyTheme(next.theme);

  const changes = { userId: user.id };
  if (next.lang !== serverLang) changes.lang = next.lang;
  if (next.theme !== serverTheme) changes.theme = next.theme;
  writePending(changes);
  return flushPreferences();
}
