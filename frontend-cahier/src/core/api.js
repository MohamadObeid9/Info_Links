import { load, save } from "./state.js";

export class ApiError extends Error {
  constructor(status, message, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Same key the old student app uses, so a sign-in is a real backend session. */
export const STUDENT_TOKEN_KEY = "infolinks_student_token";

function tokenUsable(token) {
  if (!token || token.split(".").length !== 3) return false;
  try {
    const raw = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(raw + "=".repeat((4 - (raw.length % 4)) % 4)));
    return !payload.exp || payload.exp * 1000 > Date.now();
  } catch {
    // A token the page cannot read may still be valid for the API. Keep it and
    // let GET /api/users/me accept or reject it, instead of signing the student out.
    return true;
  }
}

export function studentToken() {
  let token = load(STUDENT_TOKEN_KEY, "");
  if (!token) {
    const legacy = load("il.token", "");
    if (legacy) {
      save(STUDENT_TOKEN_KEY, legacy);
      save("il.token", null);
      token = legacy;
    }
  }
  if (!tokenUsable(token)) {
    if (token) save(STUDENT_TOKEN_KEY, null);
    return "";
  }
  return token;
}

async function getJSON(url, { cache } = {}) {
  const res = await fetch(url, { headers: { Accept: "application/json" }, cache });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.includes("json")) throw new ApiError(res.status, `GET ${url} failed`);
  return res.json();
}

export function loadContent() {
  return getJSON("/api/content", { cache: "no-store" });
}

export async function loadCollection(name, embedded) {
  if (Array.isArray(embedded)) return embedded;
  try {
    const rows = await getJSON(`/api/${name}`);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return null;
  }
}

export async function request(path, { method = "GET", body } = {}) {
  const headers = { Accept: "application/json" };
  const token = studentToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "offline");
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(res.status, data?.error || data?.message || `HTTP ${res.status}`, data?.code || "");
  return data;
}
