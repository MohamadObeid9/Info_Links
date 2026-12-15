import { request, ApiError } from "./api.js";
import { state, set, save, load, isRegistered } from "./state.js";

const clean = ({ first_name, last_name, number }) => ({
  first_name: String(first_name || "").trim().toLowerCase(),
  last_name: String(last_name || "").trim().toLowerCase(),
  number: Number(number),
});

export function validateIdentity(input) {
  const v = clean(input);
  if (!v.first_name || !v.last_name) return "name";
  if (!Number.isInteger(v.number) || v.number < 1 || v.number > 100) return "number";
  return "";
}

function applyUser(user, token) {
  if (token) save("il.token", token);
  set({ user, favorites: new Set(user?.favorite_course_ids || []) });
}

const guest = () => ({ id: 0, is_guest: true, favorite_course_ids: [] });

export async function bootstrap() {
  const token = load("il.token", "");
  try {
    if (!token) throw new ApiError(401, "no token");
    applyUser(await request("/api/users/me"));
  } catch (e) {
    if (e.status !== 401 && e.status !== 403 && e.status !== 404 && token) {
      applyUser(guest());
      return;
    }
    await startGuest();
  }
}

async function startGuest() {
  save("il.token", null);
  try {
    const { token } = await request("/api/users/guest", { method: "POST" });
    save("il.token", token);
  } catch {
    save("il.token", null);
  }
  applyUser(guest());
}

export async function authenticate(mode, input) {
  const body = clean(input);
  const { token, user } = await request(`/api/users/${mode === "register" ? "register" : "login"}`, { method: "POST", body });
  applyUser(user, token);
  return user;
}

export async function signOut() {
  await startGuest();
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
