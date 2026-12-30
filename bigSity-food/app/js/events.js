// The Events tab (bigSity-events): this week's picks, Book ahead, Interested marks, add to calendar.

import { store } from "./store.js";
import { esc, initial, openSheet, safeUrl } from "./ui.js";

const TZ = "America/New_York";
const E = { filter: "all" };
const $ = (s) => document.querySelector(s);
const nameOf = (k) => store.get().people[k]?.name || (k === "me" ? "Me" : "Henri");

// ---------- dates (always shown in Boston time) ----------
const fmt = (opts) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...opts });
// YYYY-MM-DD in Boston time
const dayKey = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso) => fmt({ weekday: "long", month: "short", day: "numeric" }).format(new Date(iso));
const shortDate = (iso) => fmt({ weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
const timeLabel = (iso) => fmt({ hour: "numeric", minute: "2-digit" }).format(new Date(iso)).replace(":00", "");
const dateOnly = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

// Color the label like the old digest: Learn teal / AI purple / governance navy / humanities rust; Go out orange.
function labelColor(ev) {
  if (ev.section === "goout") return "#c87941";
  const c = `${ev.category} ${ev.title}`.toUpperCase();
  if (/\bAI\b|TECH|DIGITAL|DATA|ALGORITHM/.test(c)) return "#7b5ea7";
  if (/GOVERN|LAW|POLITIC|INSTITUTION|DEMOCRA/.test(c)) return "#1e3a5c";
  if (/HISTOR|PHILOS|HUMANIT|LITERAT/.test(c)) return "#b5541c";
  return "#2a7a6f";
}

// Which filter group an event belongs to.
export function groupOf(ev) {
  if (ev.section === "learn") return "learn";
  const c = `${ev.category}`.toUpperCase();
  if (/MUSIC|JAZZ|CLASSICAL|CONCERT|OPERA|SYMPHON/.test(c)) return "music";
  if (/COMEDY|STAND-?UP|IMPROV/.test(c)) return "comedy";
  if (/FILM|MOVIE|SCREENING|CINEMA|BOOK|AUTHOR|READING|LITERA|POETRY/.test(c)) return "filmbooks";
  return "more";
}
const GROUPS = [["all", "All"], ["learn", "🎓 Learn"], ["music", "🎵 Music"], ["comedy", "🎤 Comedy"], ["filmbooks", "🎬 Film & Books"], ["more", "✨ More"], ["interested", "★"]];
const BOOK_AHEAD_MAX = 2;

// End of the latest searched week (its Friday), in YYYY-MM-DD. Learn talks after this are "Coming up".
function weekEnd() {
  const starts = (store.get().events || []).map((e) => e.weekStart).filter(Boolean).sort();
  if (!starts.length) return null;
  const d = new Date(starts[starts.length - 1] + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}
const isComingUp = (ev, end) => ev.section === "learn" && !ev.bookBy && end && dayKey(ev.startsAt) > end;

function upcoming() {
  const evs = store.get().events || [];
  const today = dayKey(new Date().toISOString());
  const ahead = evs.filter((e) => e.bookBy && e.bookBy >= today);
  // "This week": things in the next ~2 weeks (book-ahead picks further out only appear in Book ahead).
  // Show the searched week plus the two weeks after it (for "Coming up" talks).
  const end = weekEnd();
  const soonLimit = Math.max(Date.now() + 15 * 86400000, end ? new Date(end + "T23:59:00Z").getTime() + 15 * 86400000 : 0);
  let week = evs.filter((e) => new Date(e.startsAt).getTime() <= soonLimit);
  if (E.filter === "interested") week = evs.filter((e) => e.interested.me || e.interested.pt);
  else if (E.filter !== "all") week = week.filter((e) => groupOf(e) === E.filter);
  // Book ahead: the 2 most urgent (soonest book-by date).
  return { ahead: ahead.sort((a, b) => a.bookBy.localeCompare(b.bookBy)).slice(0, BOOK_AHEAD_MAX), week };
}

const who = (k) => `<span class="who ${k}" title="${esc(nameOf(k))} is interested">${esc(initial(nameOf(k)))}</span>`;

function card(ev, { compact = false } = {}) {
  const color = labelColor(ev);
  const when = `${shortDate(ev.startsAt)} · ${timeLabel(ev.startsAt)}`;
  const where = [ev.venue, ev.neighborhood].filter(Boolean).map(esc).join(" · ");
  const marks = (ev.interested.me ? who("me") : "") + (ev.interested.pt ? who("pt") : "");
  return `<article class="ev ${compact ? "compact" : ""}" data-ev="${ev.id}">
    <p class="ev-label" style="color:${color}">${esc(ev.emoji)} ${esc(ev.category || (ev.section === "learn" ? "TALK" : "GO OUT"))} · ${esc(when)}${ev.priceText ? ` · ${esc(ev.priceText)}` : ""}</p>
    <h3 class="ev-title">${esc(ev.title)}</h3>
    ${where ? `<p class="ev-meta">${where}</p>` : ""}
    ${ev.speaker ? `<p class="ev-meta">${esc(ev.speaker)}</p>` : ""}
    ${(ev.bookBy || ev.splurge || isComingUp(ev, weekEnd())) ? `<p class="ev-flags">${isComingUp(ev, weekEnd()) ? `<span class="flag soon">Coming up</span>` : ""}${ev.bookBy ? `<span class="flag book">Book by ${esc(dateOnly(ev.bookBy))}</span>` : ""}${ev.splurge ? `<span class="flag splurge">Worth the splurge?</span>` : ""}</p>` : ""}
    ${ev.splurge && ev.splurgeReason ? `<p class="ev-meta">${esc(ev.splurgeReason)}</p>` : ""}
    ${!compact && ev.description ? `<p class="ev-desc">${esc(ev.description)}</p>` : ""}
    <div class="ev-actions">
      <button class="chip ${ev.interested.me ? "on" : ""}" data-act="interest" aria-pressed="${ev.interested.me}">${ev.interested.me ? "★ Interested" : "☆ Interested"}</button>
      <span class="ev-marks">${marks}</span>
      <span class="grow"></span>
      <button class="link" data-act="cal">Add to calendar</button>
      <a class="link" href="${esc(safeUrl(ev.url))}" target="_blank" rel="noopener">Details ↗</a>
    </div>
  </article>`;
}

export function renderEvents() {
  const root = $("#eventsView");
  if (!root || root.hidden) return;
  const st = store.get();
  if (store.mode !== "remote") {
    root.innerHTML = `<div class="empty">Events are part of your signed-in bigSity.</div>`;
    return;
  }
  const chips = GROUPS
    .map(([k, l]) => `<button class="chip ${E.filter === k ? "on" : ""}" data-ef="${k}" ${k === "interested" ? 'aria-label="Interested"' : ""}>${l}</button>`).join("");
  let body = "";
  if (st.eventsError) {
    body = `<div class="empty">${esc(st.eventsError)}</div>`;
  } else {
    const { ahead, week: all } = upcoming();
    // Events already shown in Book ahead aren't repeated in the day-by-day list.
    const shown = new Set(E.filter === "all" ? ahead.map((e) => e.id) : []);
    const week = all.filter((e) => !shown.has(e.id));
    if (E.filter === "all" && ahead.length) {
      body += `<section class="ev-sect"><h2 class="h">Book ahead</h2><p class="meta">Things that sell out: worth booking early.</p>${ahead.map((e) => card(e, { compact: true })).join("")}</section>`;
    }
    if (week.length) {
      const groups = new Map();
      for (const e of week) {
        const k = dayKey(e.startsAt);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(e);
      }
      body += [...groups.values()].map((list) =>
        `<section class="ev-sect"><h2 class="h ev-day">${esc(dayLabel(list[0].startsAt))}</h2>${list.map((e) => card(e)).join("")}</section>`).join("");
    } else if (!ahead.length || E.filter !== "all") {
      body += `<div class="empty">${E.filter === "interested" ? "Nothing marked yet. Tap ☆ Interested on anything that catches your eye." :
        E.filter === "all" ? "No events yet. The weekly search runs Tuesday mornings and fills this in." : "Nothing in this group this week."}</div>`;
    }
  }
  root.innerHTML = `<div class="filters ev-filters">${chips}</div><div class="ev-list">${body}</div>`;
}

// ---------- add to calendar (yours + invite the other person) ----------
const gDate = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function endOf(ev) {
  if (ev.endsAt) return new Date(ev.endsAt);
  return new Date(new Date(ev.startsAt).getTime() + (ev.section === "learn" ? 60 : 120) * 60000);
}
function details(ev) {
  return [ev.speaker, ev.priceText && `Price: ${ev.priceText}`, ev.description, ev.url, "Added from bigSity"].filter(Boolean).join("\n\n");
}
function calendarLinks(ev, guest) {
  const start = new Date(ev.startsAt), end = endOf(ev);
  const location = [ev.venue, ev.address || ev.neighborhood].filter(Boolean).join(", ");
  const g = new URLSearchParams({ action: "TEMPLATE", text: ev.title, dates: `${gDate(start)}/${gDate(end)}`, details: details(ev), location, ctz: TZ });
  if (guest) g.set("add", guest);
  const o = (host) => {
    const p = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: ev.title,
      startdt: start.toISOString(), enddt: end.toISOString(), location, body: details(ev) });
    if (guest) p.set("to", guest);
    return `https://${host}/calendar/0/deeplink/compose?${p}`;
  };
  return {
    google: `https://calendar.google.com/calendar/render?${g}`,
    outlook: o("outlook.live.com"),
    outlookWork: o("outlook.office.com"),
  };
}

function openCalendar(ev) {
  const other = store.get().people.pt;
  const guest = other.joined ? other.calendarEmail : "";
  const links = calendarLinks(ev, guest);
  const note = guest
    ? `It goes on your calendar with <b>${esc(other.name)}</b> invited (${esc(guest)}), so it lands on both. Pick which of your calendars on the next screen.`
    : `It goes on your calendar. ${esc(other.name)} hasn't added a calendar email yet (Settings → Calendar email), so they won't be invited automatically.`;
  openSheet({
    title: "Add to calendar",
    body: `<p class="ev-title-sm">${esc(ev.title)}</p><p class="meta">${esc(dayLabel(ev.startsAt))} · ${esc(timeLabel(ev.startsAt))}</p>
      <p class="meta mt">${note}</p>
      <a class="btn primary block" data-app="google" href="${esc(links.google)}" target="_blank" rel="noopener">Google Calendar</a>
      <a class="btn block" data-app="outlook" href="${esc(links.outlook)}" target="_blank" rel="noopener">Outlook (personal)</a>
      <a class="btn block" data-app="outlook-work" href="${esc(links.outlookWork)}" target="_blank" rel="noopener">Outlook (work or school)</a>`,
    onMount(root, close) { root.querySelectorAll("a.btn").forEach((a) => a.addEventListener("click", () => { store.logCalendarAdd(ev.id, a.dataset.app); setTimeout(close, 300); })); },
  });
}

// ---------- wiring ----------
export function initEvents() {
  const root = $("#eventsView");
  root.addEventListener("click", (e) => {
    const f = e.target.closest("[data-ef]");
    if (f) { E.filter = f.dataset.ef; return renderEvents(); }
    const card = e.target.closest("[data-ev]");
    if (!card) return;
    const ev = (store.get().events || []).find((x) => x.id === card.dataset.ev);
    if (!ev) return;
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "interest") store.toggleInterest(ev.id);
    if (act === "cal") openCalendar(ev);
  });
  store.subscribe(renderEvents);
}

export const _test = { calendarLinks, labelColor };
