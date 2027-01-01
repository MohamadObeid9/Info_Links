import { request, ApiError, STUDENT_TOKEN_KEY, studentToken } from "./api.js";
import { state, set, save, load, isRegistered } from "./state.js";
import { syncPreferences, flushPreferences } from "./preferences.js";

const UID_KEY = "infolinks_student_uid";
const HAS_ACCOUNT_KEY = "infolinks_has_account";

const clean = ({ first_name, last_name, number }) => ({
  first_name: String(first_name || "").trim(),
  last_name: String(last_name || "").trim(),
  number: Number(number),
});

export function validateIdentity(input) {
  const v = clean(input);
  if (!v.first_name || !v.last_name) return "name";
  if (!Number.isInteger(v.number) || v.number < 1 || v.number > 100) return "number";
  return "";
}

function applyUser(user, prefs = "resume") {
  const registered = !!user && user.is_guest === false;
  if (registered) {
    save(HAS_ACCOUNT_KEY, "1");
    save(UID_KEY, String(user.id));
  } else {
    save(UID_KEY, null);
  }
  set({ user: user || null, favorites: new Set(user?.favorite_course_ids || []) });
  syncPreferences(user, prefs);
}

function storeToken(token) {
  if (!token) throw new ApiError(500, "missing token");
  save(STUDENT_TOKEN_KEY, token);
  save("il.token", null);
}

async function createGuest() {
  const data = await request("/api/users/guest", { method: "POST" });
  storeToken(data?.token);
  return studentToken();
}

async function loadProfile(prefs = "resume") {
  const user = await request("/api/users/me");
  applyUser(user, prefs);
  return user;
}

let bootPromise = null;

/** Guest session on first visit, then the real profile from GET /api/users/me. */
export function bootstrap() {
  if (!bootPromise) bootPromise = runBootstrap();
  return bootPromise;
}

async function runBootstrap() {
  try {
    const fresh = !studentToken();
    if (fresh) await createGuest();
    if (studentToken()) await loadProfile(fresh ? "carry" : "resume");
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      await resetToGuest();
      return;
    }
    if (!state.user) applyUser(null);
  } finally {
    set({ sessionReady: true });
  }
}

async function resetToGuest() {
  save(STUDENT_TOKEN_KEY, null);
  save("il.token", null);
  save(UID_KEY, null);
  try {
    await createGuest();
    await loadProfile("carry");
  } catch {
    applyUser(null);
  }
}

/**
 * Sign in or register against the API. The current guest token rides along so
 * the server can claim that row (register) or move its activity (login).
 */
export async function authenticate(mode, input, { confirmDifferent = false } = {}) {
  await bootstrap();
  await flushPreferences();
  const body = clean(input);
  if (mode === "register") body.confirm_different = !!confirmDifferent;
  const path = mode === "register" ? "/api/users/register" : "/api/users/login";
  const data = await request(path, { method: "POST", body });
  storeToken(data?.token);
  const prefs = mode === "register" ? "carry" : "adopt";
  if (data?.user) applyUser(data.user, prefs);
  else await loadProfile(prefs);
  return state.user;
}

export async function signOut() {
  await flushPreferences();
  await resetToGuest();
}

export async function toggleFavorite(courseId) {
  if (!isRegistered()) return false;
  const next = new Set(state.favorites);
  const adding = !next.has(courseId);
  if (adding) next.add(courseId);
  else next.delete(courseId);
  set({ favorites: next });
  try {
    await request(`/api/users/me/favorites/${courseId}`, { method: adding ? "POST" : "DELETE" });
    return true;
  } catch (e) {
    const back = new Set(state.favorites);
    if (adding) back.delete(courseId);
    else back.add(courseId);
    set({ favorites: back });
    throw e;
  }
}

export function hasAccountOnDevice() {
  return load(HAS_ACCOUNT_KEY, "") === "1";
}
