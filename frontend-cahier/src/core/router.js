const PATH_VIEWS = {
  "/report-submit": "report",
  "/feedback": "feedback",
  "/about": "about",
  "/admin-gate": "admin-gate",
  "/admin": "admin",
};
const VIEW_PATHS = Object.fromEntries(Object.entries(PATH_VIEWS).map(([p, v]) => [v, p]));

const FIXED_TABS = {
  "/extra": "extra",
  "/community": "community",
  "/companies": "companies",
  "/checklists": "checklists",
  "/tips": "tips",
  "/favorites": "favorites",
};

/** Paths that look like a single tab segment but are not tabs. */
const RESERVED = new Set([
  "api",
  "assets",
  "icons",
  "course",
  "courses",
  "program",
  "sitemap.xml",
  "robots.txt",
  "sw.js",
  "manifest.webmanifest",
]);

export const isAdminPath = (path) => path === "/admin" || path === "/admin-gate" || path.startsWith("/admin/");

const toId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function tabFromPath(path) {
  if (FIXED_TABS[path]) return FIXED_TABS[path];
  if (!/^\/[A-Za-z0-9_-]+$/.test(path)) return null;
  const seg = path.slice(1);
  if (RESERVED.has(seg) || PATH_VIEWS[path]) return null;
  return seg;
}

export function parse(url) {
  const u = new URL(url, "http://x");
  const path = u.pathname.replace(/\/+$/, "") || "/";
  if (PATH_VIEWS[path]) return { view: PATH_VIEWS[path], tab: "all", yearId: null, semesterId: null };
  const yearId = toId(u.searchParams.get("year"));
  const semesterId = toId(u.searchParams.get("sem"));
  const fromPath = tabFromPath(path);
  const tab = fromPath || u.searchParams.get("tab") || "all";
  return { view: "home", tab, yearId, semesterId };
}

export function href({ view = "home", tab = "all", yearId = null, semesterId = null } = {}) {
  if (view !== "home") return VIEW_PATHS[view] || "/";
  const q = new URLSearchParams();
  if (yearId) q.set("year", yearId);
  if (semesterId) q.set("sem", semesterId);
  const s = q.toString();
  if (!tab || tab === "all") return s ? `/?${s}` : "/";
  const path = `/${tab}`;
  return s ? `${path}?${s}` : path;
}

let onChange = () => {};

export function startRouter(handler) {
  onChange = handler;
  window.addEventListener("popstate", () => onChange(parse(location.href), { pop: true }));
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[data-nav]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin) return;
    e.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  });
  onChange(parse(location.href), { initial: true });
}

export function navigate(url, { replace = false } = {}) {
  if (url === location.pathname + location.search + location.hash) return;
  history[replace ? "replaceState" : "pushState"](null, "", url);
  onChange(parse(location.href), {});
}
