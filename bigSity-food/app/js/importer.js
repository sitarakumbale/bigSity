// Import saved places from Google Maps (via Google Takeout).
// Reads:  Saved/<List name>.csv          (each saved list: "Want to go", "Favorites", custom lists)
//         Saved Places.json              (starred places)
//         Reviews.json                   (places you reviewed, with your star rating)
// Then finds each place in OpenStreetMap so it gets a map pin and cuisine.

import { store } from "./store.js";
import { searchPlaces, fetchFoodInArea } from "./places.js";
import { esc, openSheet, toast, I, kindOf } from "./ui.js";

const BOSTON = { lat: 42.3555, lng: -71.064 };

// ---------- parsing ----------
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", q = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

// Pull coordinates out of a Google Maps link when they are there.
function coordsFromUrl(url = "") {
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /search\/(-?\d+\.\d+),\+?(-?\d+\.\d+)/, /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/];
  for (const p of pats) {
    const m = url.match(p);
    if (m) return { lat: +m[1], lng: +m[2] };
  }
  return {};
}

function nameFromUrl(url = "") {
  const m = url.match(/\/maps\/place\/([^/@?]+)/);
  return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : "";
}

function fromCSV(text) {
  const rows = parseCSV(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (n) => head.indexOf(n);
  const [ti, ni, ui, ci] = [col("title"), col("note"), col("url"), col("comment")];
  if (ti < 0 && ui < 0) throw new Error("This CSV doesn't look like a Google Maps list.");
  return rows.slice(1).map((r) => {
    const url = r[ui] || "";
    const name = (r[ti] || "").trim() || nameFromUrl(url);
    const note = [r[ni], r[ci]].filter((v) => v && v.trim()).join(" — ");
    return { name, note, url, address: "", ...coordsFromUrl(url) };
  }).filter((x) => x.name || x.lat != null);
}

function fromGeoJSON(data, isReviews) {
  return (data.features || []).map((f) => {
    const p = f.properties || {};
    const loc = p.location || p.Location || {};
    const [lng, lat] = f.geometry?.coordinates || [];
    const hasCoords = lat && lng && !(lat === 0 && lng === 0);
    const url = p.google_maps_url || p["Google Maps URL"] || "";
    const geo = loc["Geo Coordinates"] || {};
    return {
      name: loc.name || loc["Business Name"] || p.Title || nameFromUrl(url),
      address: loc.address || loc.Address || "",
      url,
      note: isReviews ? (p.review_text_published || "") : "",
      rating: isReviews ? Number(p.five_star_rating_published) || null : null,
      lat: hasCoords ? lat : geo.Latitude ? +geo.Latitude : coordsFromUrl(url).lat,
      lng: hasCoords ? lng : geo.Longitude ? +geo.Longitude : coordsFromUrl(url).lng,
    };
  }).filter((x) => x.name);
}

async function parseFile(file) {
  const text = await file.text();
  const listName = file.name.replace(/\.(csv|json)$/i, "");
  if (/\.json$/i.test(file.name)) {
    const data = JSON.parse(text);
    const isReviews = /review/i.test(file.name) || data.features?.[0]?.properties?.five_star_rating_published != null;
    return { listName, items: fromGeoJSON(data, isReviews), isReviews };
  }
  return { listName, items: fromCSV(text), isReviews: false };
}

const guessStatus = (name, isReviews) =>
  isReviews || /favou?rite|starred|been|visited|loved|liked/i.test(name) ? "been" : "want";

// ---------- matching to OpenStreetMap ----------
// Greater Boston (Cambridge, Somerville, Boston, Brookline, Watertown, Medford...). Places outside it aren't matched.
const AREA = { s: 42.2, w: -71.3, n: 42.47, e: -70.95 };
const PLACE_WORDS = new Set(["cambridge", "somerville", "boston", "brookline", "harvard", "square", "sq", "lechmere", "central",
  "davis", "porter", "union", "inman", "kendall", "allston", "brighton", "watertown", "medford", "arlington", "ma", "usa"]);
const FILLER = new Set(["the", "and", "of", "a", "an", "restaurant", "cafe", "bar", "co", "inc", "llc", "company", "shop", "house", "eatery"]);
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const tokens = (s) => norm(s).split(" ").filter((w) => w && !FILLER.has(w) && !PLACE_WORDS.has(w));

// "Si Cara- Cambridge" → "Si Cara"; "Cambridge - Jaho Coffee..." → "Jaho Coffee..."; "X | Harvard square" → "X".
function nameVariants(name) {
  const parts = String(name).split(/\s*[|@]\s*|\s+-\s*|-\s+|\s+–\s+/).map((x) => x.trim()).filter(Boolean);
  const useful = parts.filter((x) => tokens(x).length);
  return [...new Set([name, ...useful])];
}

// Words that describe a kind of place, not which place. They never make two names match on their own.
const GENERIC = new Set(["bakery", "bakeshop", "pizzeria", "pizza", "kitchen", "grill", "club", "jazz", "cuisine", "coffee", "roasters",
  "roaster", "tea", "bubble", "bistro", "tavern", "dining", "craft", "burger", "burgers", "sandwich", "sandwiches", "ice", "cream",
  "creamery", "wine", "pub", "lounge", "diner", "deli", "market", "express", "indian", "thai", "mexican", "cuban", "japanese", "korean",
  "chinese", "vietnamese", "italian", "french", "asian", "belgian", "waffles", "waffle", "homemade", "sushi", "ramen", "noodle",
  "noodles", "bagel", "bagels", "taqueria", "cantina", "steakhouse", "brewery", "brewing", "supplies", "baking", "american"]);
const distinct = (toks) => toks.filter((w) => !GENERIC.has(w));
const sameWord = (x, y) => {
  if (x === y) return true;
  const [a, b] = x.length <= y.length ? [x, y] : [y, x];
  return a.length >= 5 && b.startsWith(a) && a.length / b.length >= 0.75; // "chutney" ~ "chutneys", not "masa" ~ "masala"
};

// 0..1 similarity between two names, judged on their distinctive words.
function score(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.length || !B.length) return 0;
  if (A.join(" ") === B.join(" ")) return 1;
  const dA = distinct(A), dB = distinct(B);
  if (!dA.length || !dB.length) return 0; // only generic words on one side: too vague to trust
  const hitsA = dA.filter((x) => dB.some((y) => sameWord(x, y))).length;
  const hitsB = dB.filter((y) => dA.some((x) => sameWord(x, y))).length;
  if (!hitsA) return 0;
  // The first distinctive word of the shorter name must appear in the other ("Black Ruby" needs "black" AND it can't be just a prefix).
  const [shortD, longD] = dA.length <= dB.length ? [dA, dB] : [dB, dA];
  if (!longD.some((y) => sameWord(shortD[0], y))) return 0;
  // Unmatched distinctive words on either side count against it ("Masala Square" isn't "Tikki Masala").
  return Math.min(hitsA, hitsB) / Math.max(dA.length, dB.length);
}
function similar(a, b) { return score(a, b) >= 0.6; }
// Truly the same name (every word, ignoring only "the", "restaurant", neighborhood tags and so on).
const sameName = (a, b) => nameVariants(a).some((v) => tokens(v).join(" ") === tokens(b).join(" "));

function bestLocal(item, places) {
  let best = null, bestScore = 0;
  for (const v of nameVariants(item.name)) {
    for (const p of places) {
      const sc = score(v, p.name);
      if (sc > bestScore) { best = p; bestScore = sc; }
    }
  }
  return bestScore >= 0.6 ? best : null;
}

async function searchFallback(item) {
  for (const v of nameVariants(item.name)) {
    const hits = await searchPlaces(v, 42.3736, -71.1097, { limit: 5, bbox: AREA, signal: AbortSignal.timeout(5000) });
    const best = hits.find((h) => similar(h.name, v));
    if (best) return best;
  }
  return null;
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const inArea = (p) => p.lat >= AREA.s && p.lat <= AREA.n && p.lng >= AREA.w && p.lng <= AREA.e;

// Out-of-town saves (a Chicago trip, say): search worldwide and keep a match that's NOT in Boston.
async function searchAnywhere(item) {
  for (const v of nameVariants(item.name)) {
    const hits = await searchPlaces(v, null, null, { limit: 8, signal: AbortSignal.timeout(6000) });
    const best = hits.find((h) => similar(h.name, v) && !inArea(h));
    if (best) return best;
  }
  return null;
}

// Google's place links carry an id whose first hex digits roughly encode where the place is.
// Places whose prefix differs from most of the list are probably elsewhere (e.g. a Chicago trip).
const regionOf = (url = "") => (url.match(/!1s(0x[0-9a-f]{4})/i) || [])[1] || "";
function usualRegion(items) {
  const c = {};
  items.forEach((it) => { const r = regionOf(it.url); if (r) c[r] = (c[r] || 0) + 1; });
  const [top, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0] || [];
  return n >= 3 ? top : "";
}

// ---------- the import sheet ----------
export function openImport({ onDone }) {
  let files = [];   // { listName, items, status, isReviews }
  let rows = [];    // flattened, after matching
  let running = false;

  openSheet({
    title: "Import from Google Maps",
    wide: true,
    body: `<div id="imp"></div>`,
    onMount(root, close) {
      const box = root.querySelector("#imp");
      const existing = () => store.get().restaurants;
      const isDup = (r) => existing().some((e) => (r.osmId && e.osmId === r.osmId) || norm(e.name) === norm(r.name));

      function step1() {
        box.innerHTML = `
          <ol class="steps">
            <li>Go to <a class="link" href="https://takeout.google.com" target="_blank" rel="noopener">takeout.google.com</a>, click <b>Deselect all</b>, then tick <b>Saved</b> (your lists) and, if you like, <b>Maps (your places)</b> (starred places and your reviews).</li>
            <li>Create the export and download the .zip from the email Google sends you.</li>
            <li>Unzip it, then pick the files here: the <b>.csv</b> files in the <b>Saved</b> folder, and <b>Saved Places.json</b> or <b>Reviews.json</b> if you want those.</li>
          </ol>
          <label class="btn primary block">${I.upload} Choose files<input type="file" id="impFiles" accept=".csv,.json" multiple hidden></label>
          <p class="meta mt">Your files stay on this device. Only place names are sent to the free OpenStreetMap search to find them on the map.</p>`;
        box.querySelector("#impFiles").onchange = async (e) => {
          files = [];
          for (const f of e.target.files) {
            try {
              const p = await parseFile(f);
              if (p.items.length) files.push({ ...p, status: guessStatus(p.listName, p.isReviews) });
            } catch (err) {
              toast(`Couldn't read ${f.name}: ${err.message}`);
            }
          }
          files.length ? step2() : toast("No places found in those files");
        };
      }

      function step2() {
        box.innerHTML = `<p class="meta">Choose where each Google list goes.</p>
          <div class="implists">${files.map((f, i) => `
            <div class="implist"><div><b>${esc(f.listName)}</b><div class="meta">${f.items.length} places${f.isReviews ? " · your star ratings come along" : ""}</div></div>
              <select data-i="${i}"><option value="want" ${f.status === "want" ? "selected" : ""}>Want to go</option><option value="been" ${f.status === "been" ? "selected" : ""}>Been</option><option value="skip">Skip</option></select></div>`).join("")}
          </div>
          <button class="btn primary block mt" id="impFind">Find them on the map</button>`;
        box.querySelectorAll("select").forEach((s) => (s.onchange = () => (files[+s.dataset.i].status = s.value)));
        box.querySelector("#impFind").onclick = step3;
      }

      async function step3() {
        const todo = [];
        const seen = new Set();
        for (const f of files) {
          if (f.status === "skip") continue;
          for (const it of f.items) {
            const key = norm(it.name) + (it.lat ?? "");
            if (seen.has(key)) continue; // same place in two lists: keep the first
            seen.add(key);
            todo.push({ ...it, status: f.status, list: f.listName });
          }
        }
        if (!todo.length) return toast("Nothing to import");
        running = true;
        box.innerHTML = `<div class="progress"><div class="bar" id="impBar"></div></div><p class="meta" id="impMsg">Finding places… 0 of ${todo.length}</p><button class="btn block mt" id="impStop">Stop and review what's found</button>`;
        box.querySelector("#impStop").onclick = () => (running = false);
        rows = [];
        const msg = (text, pct) => {
          const bar = box.querySelector("#impBar"), m = box.querySelector("#impMsg");
          if (m) m.textContent = text;
          if (bar && pct != null) bar.style.width = pct + "%";
        };
        // 1. One download of every food & drink place in the Boston area, then match names on the phone.
        msg("Downloading Boston-area restaurants and cafés…", 5);
        let area = [];
        try { area = await fetchFoodInArea(AREA.s, AREA.w, AREA.n, AREA.e); }
        catch { msg("Couldn't download the map data; searching one by one instead (slower)…", 5); }
        const home = usualRegion(todo);
        const elsewhere = (it) => home && regionOf(it.url) && regionOf(it.url) !== home;
        const found = new Map(), left = [];
        todo.forEach((it) => {
          let m = it.name && area.length ? bestLocal(it, area) : null;
          // Out-of-town saves only keep a Boston match if the name is an exact match (e.g. a Felipe's saved oddly);
          // otherwise they're looked up in their own city below.
          if (m && elsewhere(it) && !sameName(it.name, m.name)) m = null;
          if (m && elsewhere(it)) it.elsewhereButHome = true;
          if (m) found.set(it, m); else left.push(it);
        });
        msg(`Matched ${found.size} of ${todo.length}. Looking up the rest…`, 60);
        // 2. Careful search (Boston area only) just for the leftovers. Skips places saved elsewhere,
        //    and gives up if the search service isn't answering, so the import always finishes.
        let failures = 0;
        for (let i = 0; i < left.length && running; i++) {
          const it = left[i];
          if (it.name && failures < 3) {
            try { const m = await (elsewhere(it) ? searchAnywhere(it) : searchFallback(it)); if (m) found.set(it, m); failures = 0; }
            catch { failures++; }
            await pause(350);
          }
          msg(`Matched ${found.size} of ${todo.length}. Looking up the rest… ${i + 1} of ${left.length}`, 60 + (40 * (i + 1)) / left.length);
        }
        for (const it of todo) {
          const m = found.get(it);
          const row = {
            src: it, status: it.status,
            name: m ? m.name : it.name || "Dropped pin",
            osmId: m?.osmId || null, kind: kindOf(m || {}), cuisine: m?.cuisine || "", address: m?.address || it.address || "",
            hood: m?.hood || "", city: m?.city || "", website: m?.website || "", lat: m?.lat ?? it.lat ?? null, lng: m?.lng ?? it.lng ?? null,
            matched: Boolean(m), elsewhere: elsewhere(it) && !it.elsewhereButHome,
          };
          row.dup = isDup(row);
          // Unmatched places, and ones Google says are probably outside Boston, start unticked.
          row.include = !row.dup && row.matched; // includes food places found in other cities
          rows.push(row);
        }
        running = false;
        step4();
      }

      function step4() {
        const found = rows.filter((r) => r.matched).length;
        const pinOnly = rows.filter((r) => !r.matched && r.lat != null).length;
        const none = rows.filter((r) => r.lat == null).length;
        const dups = rows.filter((r) => r.dup).length;
        box.innerHTML = `
          <div class="impsum"><span><b>${found}</b> matched</span>${pinOnly ? `<span><b>${pinOnly}</b> location only</span>` : ""}${none ? `<span><b>${none}</b> not found</span>` : ""}${dups ? `<span><b>${dups}</b> already on your list</span>` : ""}</div>
          <p class="meta">Untick anything you don't want. Places that weren't found can still come in without a map pin, and you can fix them later.</p>
          <div class="improws">${rows.map((r, i) => `
            <label class="improw ${r.include ? "" : "off"}">
              <input type="checkbox" data-i="${i}" ${r.include ? "checked" : ""}>
              <span class="grow"><b>${esc(r.name)}</b>
                <span class="meta">${r.dup ? "Already on your list" : r.elsewhere ? (r.matched ? `Outside Boston: ${esc([r.cuisine, r.city || r.hood].filter(Boolean).join(" · ") || "found on the map")}` : "Outside Boston, and not a food place we could find") : r.matched ? esc([r.cuisine, r.address, r.hood].filter(Boolean).join(" · ") || "Found on map") : r.lat != null ? "Map location only (not a known restaurant)" : "Not found in the Boston area"}</span></span>
              <span class="pill ${r.status}">${r.status === "been" ? "Been" : "Want to go"}</span>
            </label>`).join("")}</div>
          <button class="btn primary block mt" id="impGo">Import ${rows.filter((r) => r.include).length} places</button>`;
        box.querySelectorAll(".improw input").forEach((cb) => (cb.onchange = () => {
          rows[+cb.dataset.i].include = cb.checked;
          cb.closest(".improw").classList.toggle("off", !cb.checked);
          box.querySelector("#impGo").textContent = `Import ${rows.filter((r) => r.include).length} places`;
        }));
        box.querySelector("#impGo").onclick = async () => {
          const me = store.me();
          const pick = rows.filter((r) => r.include);
          if (!pick.length) return toast("Nothing selected");
          await store.addMany(pick.map((r) => ({
            name: r.name, osmId: r.osmId, kind: r.kind, cuisine: r.cuisine, address: r.address, hood: r.hood,
            website: r.website, lat: r.lat, lng: r.lng, gmapsUrl: r.src.url || "",
            status: r.status, notes: r.src.note || "",
            ratings: { me: r.src.rating && me === "me" ? r.src.rating : null, pt: r.src.rating && me === "pt" ? r.src.rating : null },
          })));
          close();
          toast(`Imported ${pick.length} places`);
          onDone?.();
        };
      }

      step1();
    },
    onClose() { running = false; },
  });
}

// Exposed for testing.
export const _test = { parseCSV, fromCSV, fromGeoJSON, coordsFromUrl, similar, score, nameVariants, bestLocal, searchAnywhere, sameName };
