import { load } from "./state.js";

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.includes("json")) throw new ApiError(res.status, `GET ${url} failed`);
  return res.json();
}

export function loadContent() {
  return getJSON("/api/content");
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
  const token = load("il.token", "");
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
  if (!res.ok) throw new ApiError(res.status, data?.error || data?.message || `HTTP ${res.status}`);
  return data;
}
