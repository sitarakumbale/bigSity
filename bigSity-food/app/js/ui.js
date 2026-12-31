// Small shared UI helpers: escaping, stars, icons, sheets, toasts.

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const initial = (n) => (String(n || "?").trim().charAt(0) || "?").toUpperCase();
export const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
export const fmtDate = (d) =>
  d ? new Date(d + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
export const fmt = (n) => (n == null ? "–" : Number.isInteger(n) ? n.toFixed(1) : String(n));
export const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : "https://" + u);

export function avg(r) {
  const v = [r.ratings?.me, r.ratings?.pt].filter((x) => x != null);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
}

export const price = (p) =>
  p ? `<span class="price">${"$".repeat(p)}<span class="faded">${"$".repeat(4 - p)}</span></span>` : "";

export const prettyCuisine = (c) =>
  String(c || "").split(";")[0].trim().replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());

export function heroStyle(r) {
  let h = 0;
  for (const ch of r.name || "") h = (h * 31 + ch.charCodeAt(0)) | 0;
  const c = r.status === "want" ? "var(--accent2)" : "var(--accent)"; // green = want to go, red = been
  const a = 26 + (Math.abs(h >> 3) % 14);
  return `background:linear-gradient(135deg,color-mix(in srgb,${c} ${a}%,var(--surface)),color-mix(in srgb,${c} ${a + 32}%,var(--surface)))`;
}

const STAR = "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z";
let uid = 0;
function starSvg(fill, size) {
  const id = "st" + uid++;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}" fill="var(--line)"/><clipPath id="${id}"><rect width="${24 * fill}" height="24"/></clipPath><path d="${STAR}" fill="var(--star)" clip-path="url(#${id})"/></svg>`;
}

// Read-only stars (supports halves).
export function stars(r, size = 13) {
  let s = "";
  for (let i = 0; i < 5; i++) s += starSvg(r == null ? 0 : Math.max(0, Math.min(1, r - i)), size);
  return `<span class="stars" aria-label="${r == null ? "Not rated" : r + " out of 5"}">${s}</span>`;
}

// Tappable stars: left half of a star = .5, right half = whole.
export function starInput(r, size = 30) {
  let s = "";
  for (let i = 0; i < 5; i++) {
    s += `<span class="si">${starSvg(r == null ? 0 : Math.max(0, Math.min(1, r - i)), size)}<button class="half l" data-v="${i + 0.5}" aria-label="${i + 0.5} stars"></button><button class="half r" data-v="${i + 1}" aria-label="${i + 1} stars"></button></span>`;
  }
  return `<span class="sinput">${s}</span>`;
}

const svg = (d, extra = "") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const I = {
  map: svg('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>'),
  grid: svg('<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 'stroke-width="2.4"'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  mark: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>',
  fork: svg('<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M17 21V3c-2 1-3 4-3 8h3"/>'),
  cal: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/>'),
  pin: svg('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  x: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  locate: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  download: svg('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'),
  upload: svg('<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>'),
  camera: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
};

let toastTimer;
export function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// Bottom sheet. Returns a close() function.
// ---------- place types ----------
const kindSvg = (d) => `<svg class="ki" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const KINDS = {
  restaurant: { label: "Restaurant", short: "Restaurant", icon: kindSvg('<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M17 21V3c-2 1-3 4-3 8h3"/>') },
  cafe: { label: "Café & sweets", short: "Café", icon: kindSvg('<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5v2.5M12 3.5v2.5"/>') },
  bar: { label: "Bar", short: "Bar", icon: kindSvg('<path d="M4 4h16l-8 9v7M8 20h8M6.5 7h11"/>') },
};
const RAW_KIND = {
  cafe: "cafe", ice_cream: "cafe", bakery: "cafe", pastry: "cafe", confectionery: "cafe",
  bar: "bar", pub: "bar", biergarten: "bar", nightclub: "bar",
  restaurant: "restaurant", fast_food: "restaurant", food_court: "restaurant",
};
// Works on saved places, OSM/search results (raw type) and old records (guess from cuisine).
export function kindOf(r = {}) {
  if (KINDS[r.kind]) return r.kind;
  if (RAW_KIND[r.kind]) return RAW_KIND[r.kind];
  const c = String(r.cuisine || "").toLowerCase();
  if (/caf[eé]|coffee|bakery|ice cream|gelato|dessert|donut|pastr|bagel|\btea\b|boba|bubble tea|crepe/.test(c)) return "cafe";
  if (/\bbars?\b|\bpubs?\b|brew|cocktail|wine|beer|tavern|speakeasy/.test(c)) return "bar";
  return "restaurant";
}

export function openSheet({ title = "", body, onMount, onClose, wide = false }) {
  const root = document.createElement("div");
  root.className = "backdrop";
  root.innerHTML = `<div class="sheet ${wide ? "wide" : ""}" role="dialog" aria-modal="true"><div class="grab"></div>
    <div class="sheet-head"><h2 class="h">${esc(title)}</h2><button class="iconbtn" data-close aria-label="Close">${I.x}</button></div>
    <div class="sheet-body">${body}</div></div>`;
  document.body.appendChild(root);
  let closed = false;
  const onKey = (e) => e.key === "Escape" && close();
  function close() {
    if (closed) return;
    closed = true;
    root.remove();
    document.removeEventListener("keydown", onKey);
    onClose?.();
  }
  document.addEventListener("keydown", onKey);
  root.addEventListener("click", (e) => {
    if (e.target === root || e.target.closest("[data-close]")) close();
  });
  onMount?.(root.querySelector(".sheet"), close);
  return close;
}

export function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
