// Import saved places from Google Maps (via Google Takeout).
// Reads:  Saved/<List name>.csv          (each saved list: "Want to go", "Favorites", custom lists)
//         Saved Places.json              (starred places)
//         Reviews.json                   (places you reviewed, with your star rating)
// Then finds each place in OpenStreetMap so it gets a map pin and cuisine.

import { store } from "./store.js";
import { searchPlaces, fetchDetails } from "./places.js";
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
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
function similar(a, b) {
  const A = norm(a), B = norm(b);
  if (!A || !B) return false;
  if (A === B || A.includes(B) || B.includes(A)) return true;
  const STOP = new Set(["the", "and", "restaurant", "cafe", "bar", "of", "a"]);
  const wa = A.split(" ").filter((w) => !STOP.has(w)), wb = B.split(" ").filter((w) => !STOP.has(w));
  if (!wa.length || !wb.length) return false;
  const same = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)));
  const hits = wa.filter((x) => wb.some((y) => same(x, y))).length;
  return hits / Math.max(wa.length, wb.length) >= 0.5;
}
const km = (a, b) => {
  const R = 6371, dLat = ((b.lat - a.lat) * Math.PI) / 180, dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

async function matchItem(item) {
  if (!item.name) return item.lat != null ? { lat: item.lat, lng: item.lng, matched: false } : null;
  const bias = item.lat != null ? item : BOSTON;
  const query = item.address ? `${item.name} ${item.address.split(",")[0]}` : item.name;
  let hits = await searchPlaces(query, bias.lat, bias.lng, { limit: 5 });
  if (!hits.length && item.address) hits = await searchPlaces(item.name, bias.lat, bias.lng, { limit: 5 });
  const best = hits.find((h) => similar(h.name, item.name) && (item.lat == null || km(h, item) < 0.4));
  if (best) {
    let extra = null;
    if (best.osmId) { try { extra = await fetchDetails(best.osmId); } catch { /* optional */ } }
    return { ...best, kind: extra?.kind || best.kind || "", cuisine: extra?.cuisine || "", website: extra?.website || "", address: best.address || extra?.address || "", matched: true };
  }
  return item.lat != null ? { lat: item.lat, lng: item.lng, matched: false } : null;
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
        let i = 0;
        async function worker() {
          while (running && i < todo.length) {
            const it = todo[i++];
            let m = null;
            try { m = await matchItem(it); } catch { /* network hiccup: leave unmatched */ }
            const row = {
              src: it, status: it.status,
              name: m?.matched ? m.name : it.name || "Dropped pin",
              osmId: m?.osmId || null, kind: kindOf(m || {}), cuisine: m?.cuisine || "", address: m?.address || it.address || "",
              hood: m?.hood || "", website: m?.website || "", lat: m?.lat ?? null, lng: m?.lng ?? null,
              matched: !!m?.matched,
            };
            row.dup = isDup(row);
            row.include = !row.dup && row.matched; // non-restaurants (museums, parks…) start unticked
            rows.push(row);
            const done = rows.length;
            const bar = box.querySelector("#impBar"), msg = box.querySelector("#impMsg");
            if (bar) bar.style.width = (100 * done) / todo.length + "%";
            if (msg) msg.textContent = `Finding places… ${done} of ${todo.length}`;
          }
        }
        await Promise.all([worker(), worker()]);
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
                <span class="meta">${r.dup ? "Already on your list" : r.matched ? esc([r.cuisine, r.address, r.hood].filter(Boolean).join(" · ") || "Found on map") : r.lat != null ? "Map location only (not a known restaurant)" : "Not found: no map pin"}</span></span>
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
export const _test = { parseCSV, fromCSV, fromGeoJSON, coordsFromUrl, similar };
