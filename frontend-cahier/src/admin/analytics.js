import { html } from "../core/html.js";
import { t } from "../core/i18n.js";

const RANGES = [
  ["7", "admin.analytics.r7"],
  ["30", "admin.analytics.r30"],
  ["90", "admin.analytics.r90"],
  ["all", "admin.analytics.rall"],
];

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function n(value) {
  return (Number(value) || 0).toLocaleString();
}

function delta(current, prev) {
  const c = Number(current) || 0;
  const p = Number(prev) || 0;
  if (!p) return c ? "+100%" : "—";
  const d = Math.round(((c - p) / p) * 100);
  return `${d > 0 ? "+" : ""}${d}%`;
}

function gainedFor(summary, range) {
  if (range === "all") return Number(summary.total_students) || 0;
  const map = { 7: summary.students_gained_7d, 30: summary.students_gained_30d, 90: summary.students_gained_90d };
  return Number(map[range]) || 0;
}

function linkIndex(catalog) {
  const map = new Map();
  for (const p of catalog?.programs || []) {
    for (const y of p.years || []) {
      for (const s of y.semesters || []) {
        for (const c of s.courses || []) {
          for (const l of c.links || []) {
            map.set(`link:${l.id}`, { label: l.label || "Link", where: `${c.code} · ${c.name}` });
          }
        }
      }
    }
  }
  for (const sec of catalog?.extraSections || []) {
    for (const l of sec.links || []) {
      map.set(`extra_link:${l.id}`, { label: l.label || "Link", where: sec.title || "Extra" });
    }
  }
  return map;
}

function person(row) {
  return row.handle || (row.user_id ? `#${row.user_id}` : "—");
}

function dayLabel(iso) {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso).slice(5);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function seriesPoints(summary, series) {
  if (series === "roster") {
    return (summary.daily_roster || []).map((d) => ({ label: d.day, value: Number(d.total) || 0 }));
  }
  return (summary.daily_unique_visits || []).map((d) => ({ label: d.day, value: Number(d.users) || 0 }));
}

function kpi(value, label, note, { hero = false } = {}) {
  return html`<li class="ax-kpi${hero ? " is-hero" : ""}">
    <span class="ax-kpi-value">${value}</span>
    <span class="ax-kpi-label">${label}</span>
    ${note ? html`<span class="ax-kpi-note">${note}</span>` : ""}
  </li>`;
}

function toggle(action, attr, current, options) {
  return html`<div class="ax-toggle" role="group">
    ${options.map(
      ([value, label]) => html`<button type="button" class="ax-toggle-btn" data-action="${action}" data-${attr}="${value}" aria-pressed="${current === value ? "true" : "false"}">${label}</button>`,
    )}
  </div>`;
}

function rankList(rows, renderRow, empty, key, more, limit = 6) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return html`<p class="ax-empty">${empty}</p>`;
  const open = more?.has(key);
  const visible = open ? list : list.slice(0, limit);
  return html`<ol class="ax-rank">
      ${visible.map((row, i) => html`<li>
        <span class="ax-rank-n" aria-hidden="true">${i + 1}</span>
        <div class="ax-rank-body">${renderRow(row, i)}</div>
      </li>`)}
    </ol>
    ${list.length > limit
      ? html`<button type="button" class="btn btn-quiet btn-small" data-action="admin-analytics-more" data-key="${key}">
          ${open ? t("admin.analytics.less") : t("admin.analytics.more", { n: list.length })}
        </button>`
      : ""}`;
}

function panel(title, body, { wide = false, tools = "" } = {}) {
  return html`<section class="ax-panel${wide ? " is-wide" : ""}">
    <header class="ax-panel-head">
      <h3 class="ax-panel-title">${title}</h3>
      ${tools}
    </header>
    <div class="ax-panel-body">${body}</div>
  </section>`;
}

function bars(points) {
  const list = points.slice(-Math.min(points.length, 31));
  const max = Math.max(1, ...list.map((p) => p.value));
  const today = new Date().toISOString().slice(0, 10);
  if (!list.length) return html`<p class="ax-empty">${t("admin.analytics.emptyChart")}</p>`;
  return html`<div class="ax-bars" style="--cols:${list.length}">
    ${list.map((p) => {
      const h = Math.max(4, Math.round((p.value / max) * 100));
      const isToday = p.label === today;
      return html`<div class="ax-bar${isToday ? " is-today" : ""}" style="--h:${h}" title="${p.label}: ${p.value}">
        <span class="ax-bar-val">${p.value || ""}</span>
        <span class="ax-bar-fill"></span>
        <small>${dayLabel(p.label)}</small>
      </div>`;
    })}
  </div>`;
}

function heatPaint(count, max) {
  if (!count || !max) return "";
  const t = Math.min(1, Math.sqrt(count / max));
  const stops = [
    { t: 0, h: 165, s: 55, l: 78 },
    { t: 0.35, h: 168, s: 72, l: 42 },
    { t: 0.7, h: 38, s: 95, l: 52 },
    { t: 1, h: 8, s: 88, l: 54 },
  ];
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i].t && t <= stops[i + 1].t) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  const span = b.t - a.t || 1;
  const p = (t - a.t) / span;
  const h = a.h + (b.h - a.h) * p;
  const s = a.s + (b.s - a.s) * p;
  const l = a.l + (b.l - a.l) * p;
  const ink = l < 58 ? "#fff" : "#14302c";
  return `background:hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%);color:${ink}`;
}

function heatmap(cells, unit) {
  const list = Array.isArray(cells) ? cells : [];
  if (!list.length) return html`<p class="ax-empty">${t("admin.analytics.emptyHeat")}</p>`;
  const map = new Map();
  let max = 0;
  let peak = null;
  for (const cell of list) {
    const dow = Number(cell.dow) || 0;
    const hour = Number(cell.hour) || 0;
    const count = Number(cell.count) || 0;
    map.set(`${dow}-${hour}`, count);
    if (count > max) {
      max = count;
      peak = { dow, hour, count };
    }
  }
  const hours = [];
  for (let h = 0; h < 24; h += 1) hours.push(h);
  const peakLine = peak
    ? html`<p class="ax-heat-peak">${DAYS[peak.dow]} ${String(peak.hour).padStart(2, "0")}:00 · ${n(peak.count)} ${unit}</p>`
    : "";
  return html`<div class="ax-heat-wrap">
    ${peakLine}
    <div class="ax-heat" style="--cols:${hours.length}">
      <span class="ax-heat-corner"></span>
      ${hours.map((h) => html`<span class="ax-heat-h">${h}</span>`)}
      ${DAYS.map(
        (label, dow) => html`<span class="ax-heat-d">${label}</span>
          ${hours.map((hour) => {
            const count = map.get(`${dow}-${hour}`) || 0;
            const style = heatPaint(count, max);
            return html`<span class="ax-heat-cell${count ? " is-hit" : ""}" style="${style}" title="${label} ${hour}:00 — ${count} ${unit}">${count || ""}</span>`;
          })}`,
      )}
    </div>
    <div class="ax-heat-legend" aria-hidden="true">
      <span>${t("admin.analytics.quiet")}</span>
      <span class="ax-heat-swatch is-empty"></span>
      <span class="ax-heat-swatch" style="${heatPaint(1, 4)}"></span>
      <span class="ax-heat-swatch" style="${heatPaint(2, 4)}"></span>
      <span class="ax-heat-swatch" style="${heatPaint(4, 4)}"></span>
      <span>${t("admin.analytics.busy")}</span>
    </div>
  </div>`;
}

function countLine(count, label) {
  return html`<span class="ax-count"><b>${n(count)}</b> ${label}</span>`;
}

export function analyticsView(summary, opts) {
  const s = summary || {};
  const range = opts.range || "7";
  const series = opts.series === "roster" ? "roster" : "visitors";
  const linksScope = opts.linksScope === "range" ? "range" : "today";
  const more = opts.more;
  const links = linkIndex(opts.catalog);
  const devices = s.devices_in_range || {};
  const inbox = s.inbox || {};
  const courseLinks = Number(s.course_links) || 0;
  const extraLinks = Number(s.extra_links) || 0;
  const visitors = s.visitors_today?.visitors || [];
  const topLinks = (linksScope === "today" ? s.top_links_today : s.top_links) || [];
  const rangeKey = RANGES.find(([id]) => id === range)?.[1] || "admin.analytics.r7";

  return html`<div class="ax">
    <div class="ax-toolbar">
      <p class="ax-lede">${t("admin.analytics.lede", { range: t(rangeKey) })}</p>
      <nav class="ax-ranges" aria-label="${t("admin.analytics.rangeLabel")}">
        ${RANGES.map(
          ([id, key]) => html`<button type="button" class="ax-range" data-action="admin-analytics-range" data-range="${id}" aria-current="${range === id ? "true" : "false"}">${t(key)}</button>`,
        )}
      </nav>
    </div>

    <ul class="ax-hero">
      ${kpi(n(s.total_students), t("admin.analytics.students"), `+${n(s.students_gained_7d)} ${t("admin.analytics.thisWeek")}`, { hero: true })}
      ${kpi(`${n(s.visits_today)} / ${n(s.visits_in_range)}`, t("admin.analytics.visits"), `${delta(s.visits_in_range, s.prev_visits_in_range)} · ${t("admin.analytics.todayVsRange")}`, { hero: true })}
      ${kpi(n(s.clicks_in_range), t("admin.analytics.clicks"), `${n(s.clickers_in_range)} ${t("admin.analytics.people")} · ${(Number(s.clicks_per_active) || 0).toFixed(1)}`, { hero: true })}
    </ul>

    <ul class="ax-strip">
      ${kpi(`${n(devices.phone)} / ${n(devices.laptop)}`, t("admin.analytics.devices"), `${n(devices.both)} ${t("admin.analytics.both")}`)}
      ${kpi(n((s.new_students_today || []).length), t("admin.analytics.newToday"), `+${n(gainedFor(s, range))} ${t("admin.analytics.inRange")}`)}
      ${kpi(n(s.all_time_visitors), t("admin.analytics.allVisits"), t("admin.analytics.pageLoads"))}
      ${kpi(n(courseLinks + extraLinks), t("admin.analytics.links"), `${n(courseLinks)} · ${n(extraLinks)}`)}
      ${kpi(`${n(s.courses_with_links)} / ${n(s.total_courses)}`, t("admin.analytics.courses"), t("admin.analytics.withLinks"))}
      ${kpi(`${n(inbox.reports)} / ${n(inbox.contributions)} / ${n(inbox.feedback)}`, t("admin.analytics.inboxShort"), t("admin.analytics.inbox"))}
    </ul>

    ${panel(
      t("admin.analytics.growth"),
      bars(seriesPoints(s, series)),
      {
        wide: true,
        tools: toggle("admin-analytics-series", "series", series, [
          ["visitors", t("admin.analytics.seriesVisits")],
          ["roster", t("admin.analytics.seriesRoster")],
        ]),
      },
    )}

    <div class="ax-grid">
      ${panel(
        t("admin.analytics.visitorsToday"),
        rankList(visitors, (row) => html`${countLine(row.clicks, "")}<span class="ax-name">${person(row)}</span>`, t("admin.analytics.noneVisitors"), "visitors", more),
      )}
      ${panel(
        t("admin.analytics.newToday"),
        rankList(s.new_students_today, (row) => html`<span class="ax-name">${person(row)}</span>`, t("admin.analytics.noneNew"), "new", more),
      )}
      ${panel(
        t("admin.analytics.topLinks"),
        html`${toggle("admin-analytics-links", "scope", linksScope, [
          ["today", t("admin.analytics.today")],
          ["range", t("admin.analytics.inRange")],
        ])}
        ${rankList(
          topLinks,
          (row) => {
            const extra = row.extra_link_id != null;
            const id = extra ? row.extra_link_id : row.link_id;
            const info = links.get(`${extra ? "extra_link" : "link"}:${id}`) || { label: `#${id}`, where: "" };
            return html`${countLine(row.clicks, "")}<span class="ax-name">${info.label}</span><span class="ax-meta">${info.where}</span>`;
          },
          t("admin.analytics.noneClicks"),
          "links",
          more,
        )}`,
      )}
      ${panel(
        t("admin.analytics.topStudents"),
        rankList(s.top_users, (row) => html`${countLine(row.clicks, "")}<span class="ax-name">${person(row)}</span>`, t("admin.analytics.noneClicks"), "users", more),
      )}
      ${panel(
        t("admin.analytics.topCourses"),
        rankList(
          s.top_courses,
          (row) => html`${countLine(row.count, "")}<span class="ax-name">${row.code || row.name}</span>${row.code ? html`<span class="ax-meta">${row.name}</span>` : ""}`,
          t("admin.analytics.noneClicks"),
          "courses",
          more,
        ),
      )}
      ${panel(
        t("admin.analytics.topServices"),
        rankList(
          s.top_services,
          (row) => html`${countLine(row.count, "")}<span class="ax-name">${row.title}</span><span class="ax-meta">${row.category || ""}</span>`,
          t("admin.analytics.noneServices"),
          "services",
          more,
        ),
      )}
      ${panel(
        t("admin.analytics.favorites"),
        rankList(
          s.top_favorites,
          (row) => html`${countLine(row.count, "")}<span class="ax-name">${row.code || row.name}</span>${row.code ? html`<span class="ax-meta">${row.name}</span>` : ""}`,
          t("admin.analytics.noneFav"),
          "fav",
          more,
        ),
      )}
      ${panel(
        t("admin.analytics.searches"),
        rankList(s.search_terms, (row) => html`${countLine(row.count, "")}<span class="ax-name">“${row.query}”</span>`, t("admin.analytics.noneSearch"), "search", more),
      )}
      ${panel(
        t("admin.analytics.zeroCourses"),
        rankList(
          s.zero_click_courses,
          (row) => html`<span class="ax-name">${row.code || row.name}</span><span class="ax-meta">${row.program_name || row.name}</span>`,
          t("admin.analytics.noneZero"),
          "zero-courses",
          more,
        ),
      )}
      ${panel(
        t("admin.analytics.deadLinks"),
        rankList(
          s.zero_click_links,
          (row) => html`<span class="ax-name">${row.label || "Link"}</span><span class="ax-meta">${row.course_name || ""}</span>`,
          t("admin.analytics.noneDead"),
          "dead",
          more,
        ),
      )}
      ${panel(
        t("admin.analytics.zeroServices"),
        rankList(s.zero_click_services, (row) => html`<span class="ax-name">${row.title}</span>`, t("admin.analytics.noneZeroServices"), "zero-services", more),
      )}
    </div>

    <div class="ax-heat-grid">
      ${panel(t("admin.analytics.heatVisits"), heatmap(s.visit_heatmap, t("admin.analytics.visitsUnit")), { wide: true })}
      ${panel(t("admin.analytics.heatClicks"), heatmap(s.click_heatmap, t("admin.analytics.clicksUnit")), { wide: true })}
    </div>
  </div>`;
}
