import { ApiError } from "../core/api.js";

export const ADMIN_TOKEN_KEY = "infolinks_token";
export const PAGE_SIZE = 20;

export function adminToken() {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (!token) return "";
  try {
    const payload = JSON.parse(atob(token.split(".")[1]));
    if (payload.exp * 1000 > Date.now()) return token;
  } catch {
    /* ignore */
  }
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  return "";
}

export function clearAdminToken() {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
}

export async function adminRequest(path, { method = "GET", body } = {}) {
  const headers = { Accept: "application/json" };
  const token = adminToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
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

/** Supabase-style helper used by the old admin: `table?id=eq.N` → `/api/admin/table/N`. */
export function sb(table, method = "GET", body = null) {
  let clean = table;
  let id = null;
  if (table.includes("?id=eq.")) {
    const parts = table.split("?id=eq.");
    clean = parts[0];
    id = parts[1];
  }
  let url = `/api/admin/${clean}`;
  if (id) url += `/${id}`;
  return adminRequest(url, { method, body: body ?? undefined });
}

export function asList(data, keys = []) {
  if (Array.isArray(data)) return data;
  for (const k of keys) {
    if (Array.isArray(data?.[k])) return data[k];
  }
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

export function isValidUrl(url) {
  try {
    const p = new URL(url);
    return p.protocol === "http:" || p.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseContributionNote(raw) {
  let text = String(raw || "").trim();
  let linkType = "";
  let contentTypes = "";
  const typeMatch = text.match(/^\[Type:\s*([^\]]+)\]\s*/i);
  if (typeMatch) {
    linkType = typeMatch[1].trim();
    text = text.slice(typeMatch[0].length);
  }
  const contentMatch = text.match(/^\[Content:\s*([^\]]+)\]\s*/i);
  if (contentMatch) {
    contentTypes = contentMatch[1]
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .join(",");
    text = text.slice(contentMatch[0].length);
  }
  return { linkType, contentTypes, note: text.trim() };
}
