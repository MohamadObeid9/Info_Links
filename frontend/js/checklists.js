import { AppState } from "./state.js";
import { apiRequest, sb } from "./supabase.js";
import { esc, _linkHref, setBtnLoading, adminCell, adminLongText } from "./ui.js";
import { showToast } from "./export.js";
import { openModal, closeModal } from "./modals.js";
import { getAdminTableSkeleton } from "./skeleton.js";
import { loadStudentDirectory, senderDetail, fmtDateTime } from "./students.js";
import { parseChecklistText, formatChecklistItems, describeItems, sitePath } from "./checklist-format.js";

const TICKS_KEY = "infolinks_checklist_ticks";
const ADMIN_PAGE_SIZE = 10;
const BADGE_FETCH_LIMIT = 100;
const MAX_ORDER = 9999;
const STATUS_LABELS = { pending: "Pending review", approved: "Published", rejected: "Rejected" };

let publicChecklists = null;
const openCards = new Set();
let formContext = null;
let adminStatusFilter = "pending";
let adminPage = 0;
let adminHasNext = false;

function _readTicks() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TICKS_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function _tickedSet(checklistId) {
  const list = _readTicks()[checklistId];
  return new Set(Array.isArray(list) ? list : []);
}

function _setTick(checklistId, key, on) {
  const all = _readTicks();
  const set = new Set(Array.isArray(all[checklistId]) ? all[checklistId] : []);
  if (on) set.add(key);
  else set.delete(key);
  all[checklistId] = [...set];
  try {
    localStorage.setItem(TICKS_KEY, JSON.stringify(all));
  } catch {}
}

async function loadChecklists() {
  const out = document.getElementById("checklistsOutput");
  if (!out) return;
  if (!publicChecklists) out.innerHTML = `<div class="empty">Loading checklists…</div>`;
  try {
    const list = await apiRequest("/api/checklists");
    publicChecklists = Array.isArray(list) ? list : [];
    renderChecklists();
  } catch (e) {
    if (!publicChecklists) out.innerHTML = `<div class="empty">⚠️ Could not load the checklists. ${esc(e.message)}</div>`;
  }
}

function _tickKey(item, parent) {
  return parent ? `${parent.text} › ${item.text}` : item.text;
}

function _itemHtml(checklistId, item, ticked, path, parent = null) {
  const key = _tickKey(item, parent);
  const id = `ck-${checklistId}-${path}`;
  const children = (item.children || [])
    .map((child, j) => _itemHtml(checklistId, child, ticked, `${path}-${j}`, item))
    .join("");
  return `<li class="checklist-item${ticked.has(key) ? " is-ticked" : ""}">
      <div class="checklist-line">
        <input type="checkbox" id="${id}" data-checklist-id="${checklistId}" data-tick="${esc(key)}"${ticked.has(key) ? " checked" : ""}>
        <label for="${id}">${esc(item.text)}</label>
        ${item.url ? _linkHtml(item.url) : ""}
      </div>
      ${item.note ? `<p class="checklist-note">${esc(item.note)}</p>` : ""}
      ${children ? `<ul class="checklist-sub">${children}</ul>` : ""}
    </li>`;
}

function _linkHtml(url) {
  const path = sitePath(url, window.location.host);
  if (path) return `<a class="checklist-link" href="${esc(path)}">Open →</a>`;
  return `<a class="hint-link checklist-link" href="${_linkHref(url)}" data-url="${esc(url)}" rel="noopener">Open ↗</a>`;
}

function _progress(c, ticked) {
  const done = (c.items || []).filter((i) => ticked.has(i.text)).length;
  return { done, total: (c.items || []).length };
}

function _progressLabel({ done, total }) {
  return done === total && total > 0 ? "✓ All ready" : `${done}/${total} ready`;
}

function renderChecklists() {
  const out = document.getElementById("checklistsOutput");
  if (!out) return;
  if (!publicChecklists || publicChecklists.length === 0) {
    out.innerHTML = `<div class="empty">No checklists yet. Know what students should prepare before something? Suggest one.</div>`;
    return;
  }
  out.innerHTML = publicChecklists
    .map((c) => {
      const ticked = _tickedSet(c.id);
      const progress = _progress(c, ticked);
      const complete = progress.total > 0 && progress.done === progress.total;
      return `<details class="checklist-card${complete ? " is-complete" : ""}" data-checklist-card="${c.id}"${openCards.has(c.id) ? " open" : ""}>
        <summary class="checklist-head">
          <h3>${esc(c.title)}</h3>
          <span class="checklist-progress" data-checklist-progress="${c.id}">${_progressLabel(progress)}</span>
        </summary>
        <div class="checklist-body">
          ${c.description ? `<p class="checklist-desc">${esc(c.description)}</p>` : ""}
          <ul class="checklist-items">${(c.items || []).map((i, n) => _itemHtml(c.id, i, ticked, String(n))).join("")}</ul>
        </div>
      </details>`;
    })
    .join("");
}

function _onCardToggle(e) {
  const card = e.target;
  if (!(card instanceof HTMLDetailsElement) || !card.dataset.checklistCard) return;
  const id = Number(card.dataset.checklistCard);
  if (card.open) openCards.add(id);
  else openCards.delete(id);
}

function _onTickChange(e) {
  const box = e.target;
  if (!(box instanceof HTMLInputElement) || !box.dataset.tick) return;
  const id = Number(box.dataset.checklistId);
  _setTick(id, box.dataset.tick, box.checked);
  box.closest(".checklist-item")?.classList.toggle("is-ticked", box.checked);
  const c = (publicChecklists || []).find((x) => x.id === id);
  if (!c) return;
  const progress = _progress(c, _tickedSet(id));
  const label = document.querySelector(`[data-checklist-progress="${id}"]`);
  if (label) label.textContent = _progressLabel(progress);
  document
    .querySelector(`[data-checklist-card="${id}"]`)
    ?.classList.toggle("is-complete", progress.total > 0 && progress.done === progress.total);
}

const ITEMS_PLACEHOLDER = `Print your ID in French
Bring the money in euros
At least 18 credits among:
- NSY103 · Linux | 6 credits | https://…/nsy103.pdf`;

function _openChecklistForm(ctx, c = null) {
  formContext = ctx;
  const isAdmin = ctx.mode !== "suggest";
  const heading = ctx.mode === "suggest" ? "💡 Suggest a checklist" : ctx.mode === "create" ? "📋 New checklist" : "✏️ Edit checklist";
  const intro =
    ctx.mode === "suggest"
      ? `<p class="checklist-form-intro">Something students keep finding out too late? Write what to prepare. It shows to everyone once an admin approves it.</p>`
      : "";
  const status = c?.status || "approved";
  openModal(`<h2>${heading}</h2>
    ${intro}
    <label for="clTitle">Title</label>
    <input id="clTitle" maxlength="120" placeholder="Before the DELF exam" value="${esc(c?.title || "")}">
    <label for="clDesc">Why it matters (optional)</label>
    <textarea id="clDesc" maxlength="1000" rows="2" placeholder="What students usually miss…">${esc(c?.description || "")}</textarea>
    <label for="clItems">What to prepare</label>
    <textarea id="clItems" rows="8" placeholder="${esc(ITEMS_PLACEHOLDER)}" oninput="updateChecklistFormSummary()">${esc(formatChecklistItems(c?.items))}</textarea>
    <p class="checklist-format-hint">One item per line. Start a line with <code>-</code> for a sub-item. Add a note after <code>|</code>. Paste a link (https://…) to attach it.</p>
    <p class="checklist-form-summary" id="clSummary"></p>
    ${
      isAdmin
        ? `<div class="checklist-form-row">
            <div><label for="clStatus">Status</label>
              <select id="clStatus">${Object.entries(STATUS_LABELS)
                .map(([v, l]) => `<option value="${v}"${v === status ? " selected" : ""}>${l}</option>`)
                .join("")}</select></div>
            <div><label for="clOrder">Order</label>
              <input id="clOrder" type="number" min="0" max="${MAX_ORDER}" step="1" value="${Number(c?.display_order) || 0}"></div>
          </div>`
        : ""
    }
    <div class="modal-actions">
      <button class="btn btn-ghost" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" id="clSave" onclick="saveChecklistForm()">${ctx.mode === "suggest" ? "Send for review" : "Save"}</button>
    </div>`);
  updateChecklistFormSummary();
}

function updateChecklistFormSummary() {
  const el = document.getElementById("clSummary");
  const text = document.getElementById("clItems")?.value || "";
  if (el) el.textContent = text.trim() ? describeItems(parseChecklistText(text)) : "";
}

function openSuggestChecklist() {
  if (AppState.adminLoggedIn) {
    _openChecklistForm({ mode: "create" });
    return;
  }
  if (!window.requireStudent(openSuggestChecklist)) return;
  _openChecklistForm({ mode: "suggest" });
}

async function saveChecklistForm() {
  const ctx = formContext;
  if (!ctx) return;
  const title = document.getElementById("clTitle").value.trim();
  const description = document.getElementById("clDesc").value.trim();
  const items = parseChecklistText(document.getElementById("clItems").value);
  if (!title) {
    showToast("Please give the checklist a title.", true);
    return;
  }
  if (!items.length) {
    showToast("Please write at least one thing to prepare.", true);
    return;
  }
  const body = { title, description, items };
  if (ctx.mode !== "suggest") {
    body.status = document.getElementById("clStatus").value;
    body.display_order = Math.min(MAX_ORDER, Math.max(0, parseInt(document.getElementById("clOrder").value, 10) || 0));
  }

  const btn = document.getElementById("clSave");
  setBtnLoading(btn, true, "Saving…");
  try {
    if (ctx.mode === "suggest") {
      await apiRequest("/api/checklists", { method: "POST", body });
    } else if (ctx.mode === "create") {
      await sb("checklists", "POST", body);
    } else {
      await sb(`checklists?id=eq.${ctx.id}`, "PATCH", body);
    }
    closeModal();
    formContext = null;
    showToast(ctx.mode === "suggest" ? "Thanks! An admin will review your checklist." : "Checklist saved.");
    if (ctx.mode !== "suggest") {
      publicChecklists = null;
      if (AppState.currentAdminTab === "checklists") renderAdminChecklists();
      loadChecklistBadge();
    }
    if (document.getElementById("view-checklists")?.classList.contains("active")) loadChecklists();
  } catch (e) {
    if (ctx.mode === "suggest" && window.handleStudentAuthError?.(e, () => _resendSuggestion(body))) return;
    showToast("Failed to save: " + e.message, true);
  } finally {
    setBtnLoading(btn, false);
  }
}

async function _resendSuggestion(body) {
  try {
    await apiRequest("/api/checklists", { method: "POST", body });
    formContext = null;
    showToast("Thanks! An admin will review your checklist.");
  } catch (e) {
    showToast("Failed to save: " + e.message, true);
    _openChecklistForm({ mode: "suggest" }, body);
  }
}

function _itemsPreview(items) {
  const top = (items || []).map((i) => (i.children?.length ? `${i.text} (+${i.children.length})` : i.text));
  return `${describeItems(items || [])}: ${top.join(" · ")}`;
}

function _adminActions(c) {
  const edit = `<button class="action-btn" onclick="openEditChecklist(${c.id})">✏️ Edit</button>`;
  const del = `<button class="action-btn del" onclick="confirmAction('Delete this checklist permanently?',()=>deleteChecklist(${c.id}))">🗑</button>`;
  if (c.status === "pending") {
    return `<button class="action-btn" style="color:var(--success); border-color:var(--success)" onclick="setChecklistStatus(${c.id},'approved','Checklist published.')">✅ Approve</button>
      <button class="action-btn del" onclick="confirmAction('Reject this checklist? It stays in the list as rejected.',()=>setChecklistStatus(${c.id},'rejected','Checklist rejected.'),'Reject')">✕ Reject</button>
      ${edit}`;
  }
  if (c.status === "rejected") {
    return `<button class="action-btn" onclick="setChecklistStatus(${c.id},'pending','Checklist moved back to pending.')">↩ Reopen</button>${del}`;
  }
  return `${edit}
    <button class="action-btn" onclick="setChecklistStatus(${c.id},'pending','Checklist hidden from students.')">🙈 Unpublish</button>
    ${del}`;
}

let adminChecklists = [];

async function renderAdminChecklists() {
  const content = document.getElementById("adminContent");
  content.innerHTML = getAdminTableSkeleton();
  const q = (AppState.adminSearch || "").trim();
  const offset = adminPage * ADMIN_PAGE_SIZE;
  try {
    const [fetched] = await Promise.all([
      sb(
        `checklists?limit=${ADMIN_PAGE_SIZE + 1}&offset=${offset}&q=${encodeURIComponent(q)}&status=${encodeURIComponent(adminStatusFilter)}`,
        "GET",
      ).then((r) => r || []),
      loadStudentDirectory(),
    ]);
    const rows = fetched.slice(0, ADMIN_PAGE_SIZE);
    if (adminPage > 0 && rows.length === 0) {
      adminPage -= 1;
      renderAdminChecklists();
      return;
    }
    adminHasNext = fetched.length > ADMIN_PAGE_SIZE;
    adminChecklists = rows;
    const filter = `<select class="inp checklist-admin-filter" aria-label="Show" onchange="setChecklistAdminFilter(this.value)">
        ${[["pending", "Pending review"], ["approved", "Published"], ["rejected", "Rejected"], ["", "All"]]
          .map(([v, l]) => `<option value="${v}"${v === adminStatusFilter ? " selected" : ""}>${l}</option>`)
          .join("")}
      </select>`;
    let html = `<div class="checklist-admin-bar">
        <input class="admin-search" placeholder="🔍 Search checklists…" value="${esc(AppState.adminSearch)}" oninput="AppState.adminSearch=this.value;resetAdminChecklistPage();renderAdminChecklists()"/>
        ${filter}
        <button class="btn btn-primary" onclick="openAddChecklist()">+ New checklist</button>
      </div>`;
    if (!rows.length) {
      const empty = q
        ? `No checklist matching "${esc(q)}".`
        : adminStatusFilter === "pending"
          ? "No suggestions waiting for review."
          : "No checklists here.";
      content.innerHTML = html + `<div class="empty">${empty}</div>`;
      return;
    }
    html += `<table class="admin-table"><thead><tr><th>Sender</th><th>Checklist</th><th>Items</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead><tbody>`;
    rows.forEach((c) => {
      const tag = c.status === "pending" ? "tag-open" : c.status === "rejected" ? "tag-rejected" : "tag-resolved";
      const sender = c.user_id
        ? senderDetail(c.user_id)
        : adminCell(
            "admin-detail",
            "Sender",
            `<span class="admin-muted" title="Written by an admin, or sent by a student whose account was deleted">Admin / no account</span>`,
          );
      html += `<tr class="admin-row">
        ${sender}
        ${adminCell("admin-pri", "Checklist", `${esc(c.title)}${c.description ? `<div class="admin-muted">${esc(c.description)}</div>` : ""}`)}
        ${adminCell("admin-sec", "Items", adminLongText(_itemsPreview(c.items)))}
        ${adminCell("admin-meta", "Status", `<span class="tag ${tag}">${esc(STATUS_LABELS[c.status] || c.status)}</span>`)}
        ${adminCell("admin-meta", "Updated", esc(fmtDateTime(c.updated_at)))}
        ${adminCell("admin-actions action-btns", "Actions", _adminActions(c))}
      </tr>`;
    });
    html += "</tbody></table>";
    html += _renderAdminChecklistPager();
    content.innerHTML = html;
  } catch (e) {
    content.innerHTML = `<div class="empty">⚠️ ${esc(e.message)}</div>`;
  }
}

function _renderAdminChecklistPager() {
  if (adminPage === 0 && !adminHasNext) return "";
  const button = (label, enabled, delta) =>
    enabled
      ? `<button type="button" class="action-btn pager-btn" onclick="setAdminChecklistPage(${delta})">${label}</button>`
      : `<button type="button" class="action-btn pager-btn" disabled>${label}</button>`;
  return `<div class="admin-pager">${button("← Prev", adminPage > 0, -1)}<span>Page ${adminPage + 1}</span>${button("Next →", adminHasNext, 1)}</div>`;
}

function setAdminChecklistPage(delta) {
  if ((delta < 0 && adminPage === 0) || (delta > 0 && !adminHasNext)) return;
  adminPage = Math.max(0, adminPage + delta);
  renderAdminChecklists();
}

function resetAdminChecklistPage() {
  adminPage = 0;
}

function setChecklistAdminFilter(value) {
  adminStatusFilter = value;
  adminPage = 0;
  renderAdminChecklists();
}

function openAddChecklist() {
  _openChecklistForm({ mode: "create" });
}

function openEditChecklist(id) {
  const c = adminChecklists.find((x) => x.id === id);
  if (c) _openChecklistForm({ mode: "edit", id }, c);
}

async function setChecklistStatus(id, status, toast) {
  try {
    await sb(`checklists?id=eq.${id}`, "PATCH", { status });
    publicChecklists = null;
    renderAdminChecklists();
    loadChecklistBadge();
    if (toast) showToast(toast);
  } catch (e) {
    showToast(e.message, true);
  }
}

async function deleteChecklist(id) {
  try {
    await sb(`checklists?id=eq.${id}`, "DELETE");
    publicChecklists = null;
    renderAdminChecklists();
    loadChecklistBadge();
    showToast("Checklist deleted.");
  } catch (e) {
    showToast(e.message, true);
  }
}

async function loadChecklistBadge() {
  if (!AppState.adminLoggedIn) return;
  try {
    const pending = await sb(`checklists?limit=${BADGE_FETCH_LIMIT}&offset=0&status=pending`, "GET");
    const n = Array.isArray(pending) ? pending.length : 0;
    const label = n >= BADGE_FETCH_LIMIT ? `${BADGE_FETCH_LIMIT - 1}+` : String(n);
    const badge = document.getElementById("checklistBadge");
    if (badge) {
      badge.style.display = n ? "inline" : "none";
      badge.textContent = label;
      badge.classList.toggle("is-alert", n > 0);
    }
    const opt = document.querySelector('#adminTabSelect option[value="checklists"]');
    if (opt) opt.textContent = n ? `Checklists (${label})` : "Checklists";
  } catch {}
}

document.addEventListener("change", (e) => {
  if (e.target?.closest?.("#checklistsOutput")) _onTickChange(e);
});
document.addEventListener(
  "toggle",
  (e) => {
    if (e.target?.closest?.("#checklistsOutput")) _onCardToggle(e);
  },
  true,
);

Object.assign(window, {
  loadChecklists,
  openSuggestChecklist,
  updateChecklistFormSummary,
  saveChecklistForm,
  renderAdminChecklists,
  setChecklistAdminFilter,
  setAdminChecklistPage,
  resetAdminChecklistPage,
  openAddChecklist,
  openEditChecklist,
  setChecklistStatus,
  deleteChecklist,
});

export {
  loadChecklists,
  renderChecklists,
  renderAdminChecklists,
  resetAdminChecklistPage,
  loadChecklistBadge,
  openSuggestChecklist,
};
