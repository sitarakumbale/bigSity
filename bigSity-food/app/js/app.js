import { store } from "./store.js";
import * as M from "./map.js";
import { searchPlaces, fetchDetails } from "./places.js";
import { openImport } from "./importer.js";
import { runGate, showMessage } from "./gate.js";
import { initEvents, renderEvents } from "./events.js";
import {
  esc, stars, starInput, price, fmt, avg, I, toast, openSheet, heroStyle, initial,
  fmtDate, today, safeUrl, download, KINDS, kindOf,
} from "./ui.js";

const S = { view: "map", status: "all", cuisines: new Set(), prices: new Set(), q: "", sort: "top", selected: null, detail: null };
const $ = (s) => document.querySelector(s);
const byId = (id) => store.get().restaurants.find((r) => r.id === id);
const nameOf = (k) => store.get().people[k]?.name || (k === "me" ? "Me" : "Henri");
const ini = (k) => initial(nameOf(k));
const COMMON_CUISINES = ["American", "Bakery", "Bar", "Brunch", "Café", "Chinese", "Ethiopian", "French", "Greek", "Indian", "Italian", "Japanese", "Korean", "Lebanese", "Mediterranean", "Mexican", "Middle Eastern", "Pizza", "Ramen", "Seafood", "Spanish", "Sushi", "Thai", "Turkish", "Vietnamese"];

// ---------- filtering ----------
const allCuisines = () => [...new Set(store.get().restaurants.map((r) => r.cuisine || "Other"))].sort();

function filtered() {
  const q = S.q.trim().toLowerCase();
  const list = store.get().restaurants.filter((r) =>
    (S.status === "all" || r.status === S.status) &&
    (!S.cuisines.size || S.cuisines.has(r.cuisine || "Other")) &&
    (!S.prices.size || S.prices.has(r.price || 0)) &&
    (!q || [r.name, r.cuisine, r.hood, r.address, r.notes, ...r.dishes.map((d) => d.name)].join(" ").toLowerCase().includes(q)));
  const sorters = {
    top: (a, b) => (avg(b) ?? -1) - (avg(a) ?? -1) || a.name.localeCompare(b.name),
    recent: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return list.sort(sorters[S.sort]);
}

// ---------- rendering ----------
function renderAll() {
  renderFilters();
  const list = filtered();
  M.setKnown(new Set(store.get().restaurants.map((r) => r.osmId).filter(Boolean)));
  M.renderPins(list, S.selected);
  renderCard();
  renderList(list);
  if (S.detail) renderDetail();
}

function renderFilters() {
  const st = [["all", "All"], ["been", "Been"], ["want", "Want to go"]].map(([k, l]) =>
    `<button class="chip ${S.status === k ? "on" : ""}" data-status="${k}">${k !== "all" ? `<i class="dot ${k}"></i>` : ""}${l}</button>`).join("");
  const cs = [...S.cuisines];
  const cl = cs.length ? cs[0] + (cs.length > 1 ? ` +${cs.length - 1}` : "") : "Cuisine";
  const pl = S.prices.size ? [...S.prices].sort().map((p) => (p ? "$".repeat(p) : "No price")).join(", ") : "Price";
  const any = S.cuisines.size || S.prices.size || S.status !== "all";
  $("#filters").innerHTML = st +
    `<button class="chip drop ${S.cuisines.size ? "on" : ""}" data-f="cuisine">${esc(cl)}</button>` +
    `<button class="chip drop ${S.prices.size ? "on" : ""}" data-f="price">${esc(pl)}</button>` +
    (any ? `<button class="chip ghost" data-f="clear">Clear</button>` : "");
}

// Newest photo for tiles; the letter shows until there is one.
const cover = (r) => r.photos?.find((p) => p.thumbUrl || p.url);
const coverImg = (r, big = false) => {
  const p = cover(r);
  return p ? `<img class="ph" src="${esc(big ? p.url || p.thumbUrl : p.thumbUrl || p.url)}" alt="" loading="lazy" decoding="async">` : "";
};
const metaLine = (r) => [r.cuisine && esc(r.cuisine), price(r.price), r.hood && esc(r.hood)].filter(Boolean).join(" · ");
const ratingRow = (r) => `<div class="rrow">${["me", "pt"].map((k) =>
  `<span class="who ${k}">${esc(ini(k))}</span>${stars(r.ratings[k], 12)}<span class="rnum">${fmt(r.ratings[k])}</span>`).join('<span class="sp"></span>')}</div>`;

function renderCard() {
  const r = S.selected && byId(S.selected);
  const el = $("#mapCard");
  $("#main").classList.toggle("has-card", !!r && S.view === "map");
  if (!r) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<button class="card-in" data-open="${r.id}">
    <span class="thumb h ${cover(r) ? "has-photo" : ""}" style="${heroStyle(r)}">${coverImg(r) || esc(initial(r.name))}</span>
    <span class="ci"><span class="h nm">${esc(r.name)}</span><span class="meta">${metaLine(r) || "&nbsp;"}</span>
      ${r.status === "been" ? ratingRow(r) : `<span class="rrow"><span class="pill want">${I.mark} Want to go</span></span>`}</span>
    <span class="chev">${I.back}</span></button>`;
}

function tile(r) {
  const a = avg(r);
  return `<button class="tile" data-open="${r.id}">
    <span class="hero ${cover(r) ? "has-photo" : ""}" style="${heroStyle(r)}">${coverImg(r) || `<span class="big h">${esc(initial(r.name))}</span>`}
      ${r.status === "want" ? `<span class="badge">${I.mark} Want to go</span>` : ""}
      <span class="cz">${KINDS[kindOf(r)].icon}${esc(r.cuisine || KINDS[kindOf(r)].short)}</span></span>
    <span class="body"><span class="nm h">${esc(r.name)}</span>
      <span class="meta">${[price(r.price), r.hood && esc(r.hood)].filter(Boolean).join(" · ") || "&nbsp;"}</span>
      ${r.status === "been"
        ? `<span class="rrow">${stars(a, 12)}<span class="rnum">${fmt(a)}</span></span>`
        : `<span class="rrow muted">Not rated yet</span>`}</span></button>`;
}

function renderList(list) {
  const total = store.get().restaurants.length;
  $("#count").textContent = `${list.length} ${list.length === 1 ? "place" : "places"}`;
  $("#grid").innerHTML = list.length ? list.map(tile).join("") :
    `<div class="empty">${total ? "No places match these filters." :
      S.readOnly ? "Nothing here yet." : `No restaurants yet.<br>Tap <b>+</b> to add one, or <button class="link" data-act="import">import from Google Maps</button>.`}</div>`;
}

// ---------- detail ----------
function openDetail(id) {
  S.detail = id;
  S.photo = null;
  S.selected = id;
  $("#detail").hidden = false;
  $("#detail").scrollTop = 0;
  renderDetail();
}
function closeDetail() { S.detail = null; $("#detail").hidden = true; renderAll(); }

function renderDetail() {
  const r = byId(S.detail);
  if (!r) return closeDetail();
  const me = S.readOnly ? null : store.me(); // view-only: nobody's rating is editable
  const a = avg(r);
  const dishLabel = r.status === "been" ? "Dishes we liked" : "Dishes to try";
  const photos = (r.photos || []).filter((p) => p.url || p.thumbUrl);
  const shown = photos.find((p) => p.id === S.photo) || photos[0];
  const canAdd = store.mode === "remote";
  $("#detail").innerHTML = `<div class="dwrap">
    <div class="dhero ${shown ? "has-photo" : ""}" style="${heroStyle(r)}">${shown
      ? `<button class="phbtn" data-act="viewphoto" data-photo="${esc(shown.id)}" aria-label="See photo bigger"><img class="ph" src="${esc(shown.url || shown.thumbUrl)}" alt="Photo of ${esc(r.name)}"></button>
         <span class="credit">Photo by ${esc(nameOf(shown.by))}</span>`
      : `<span class="big h">${esc(initial(r.name))}</span>`}
      ${canAdd ? `<label class="addph ${S.uploading ? "busy" : ""}">${I.camera}<span>${S.uploading ? "Adding…" : "Add photo"}</span><input type="file" accept="image/*" data-photo-input hidden ${S.uploading ? "disabled" : ""}></label>` : ""}
      <div class="dtop"><button class="iconbtn" data-act="back" aria-label="Back">${I.back}</button>
        <span class="row gap"><button class="iconbtn" data-act="edit" aria-label="Edit details">${I.edit}</button><button class="iconbtn" data-act="map" aria-label="Show on map">${I.pin}</button></span></div></div>
    <div class="dbody">
      ${photos.length > 1 ? `<div class="pstrip">${photos.map((p) => `<button class="pt ${p === shown ? "on" : ""}" data-pick-photo="${esc(p.id)}" aria-label="Photo by ${esc(nameOf(p.by))}"><img src="${esc(p.thumbUrl || p.url)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
      <h1 class="dname h">${esc(r.name)}</h1>
      <div class="tags"><span class="chip kind">${KINDS[kindOf(r)].icon}${KINDS[kindOf(r)].label}</span>${r.cuisine && r.cuisine !== KINDS[kindOf(r)].short ? `<span class="chip">${esc(r.cuisine)}</span>` : ""}${r.price ? `<span class="chip">${price(r.price)}</span>` : ""}${r.hood ? `<span class="chip">${esc(r.hood)}</span>` : ""}
        <span class="chip"><i class="dot ${r.status}"></i>${r.status === "been" ? "Been" + (r.visited ? " · " + fmtDate(r.visited) : "") : "Want to go"}</span></div>
      ${r.address || r.website || r.gmapsUrl ? `<div class="links meta">${r.address ? esc(r.address) : ""}
        ${r.website ? `<a class="link" href="${esc(safeUrl(r.website))}" target="_blank" rel="noopener">Website ↗</a>` : ""}
        ${r.gmapsUrl ? `<a class="link" href="${esc(safeUrl(r.gmapsUrl))}" target="_blank" rel="noopener">Google Maps ↗</a>` : ""}</div>` : ""}

      ${r.status === "want" ? `<button class="btn primary block mt" data-act="went">We went! Move to Been</button>` : `
      <div class="card"><h3>Our ratings</h3>
        ${["me", "pt"].map((k) => `<div class="rline ${k === me ? "mine" : ""}" data-rater="${k}">
          <span class="who ${k}">${esc(ini(k))}</span><span class="lab">${esc(nameOf(k))}</span>
          ${k === me ? starInput(r.ratings[k], 31) : stars(r.ratings[k], 22)}<span class="rnum">${fmt(r.ratings[k])}</span></div>`).join("")}
        <div class="avg"><span>Average</span><b>${a == null ? "–" : fmt(a) + " / 5"}</b></div>
        <div class="hint">Tap a star to rate. The left half of a star gives a half star. Tap your rating again to clear it.</div>
      </div>`}

      <div class="card"><h3>${dishLabel}</h3>
        ${r.dishes.length ? r.dishes.map((d) => `<div class="dish"><div class="dn">${esc(d.name)}${d.note ? `<div class="note">${esc(d.note)}</div>` : ""}</div>
          <span class="who ${d.by}" title="Added by ${esc(nameOf(d.by))}">${esc(ini(d.by))}</span>
          ${d.by === me ? `<button class="x" data-del-dish="${d.id}" aria-label="Remove ${esc(d.name)}">${I.x}</button>` : '<span class="x"></span>'}</div>`).join("") : `<div class="meta">Nothing yet.</div>`}
        <form class="adddish" data-form="dish"><input name="dish" placeholder="Add a dish" required maxlength="80" autocomplete="off"><input name="note" placeholder="Note (optional)" maxlength="140" autocomplete="off"><button class="btn primary small">Add</button></form>
      </div>

      <div class="card notes-card"><h3>Notes</h3><textarea data-notes rows="3" placeholder="Anything to remember: who recommended it, reservations, parking…">${esc(r.notes)}</textarea></div>

      ${r.status === "been" ? `<div class="card visited-card"><h3>Visited</h3><div class="row gap"><input type="date" data-visited value="${esc(r.visited || "")}" max="${today()}"><button class="link" data-act="unwent">Move back to Want to go</button></div></div>` : ""}

      <button class="link danger mt" data-act="delete">${I.trash} Delete restaurant</button>
    </div></div>`;
}

$("#detail").addEventListener("click", async (e) => {
  const r = byId(S.detail);
  if (!r) return;
  const half = e.target.closest(".sinput [data-v]");
  if (half) {
    const v = +half.dataset.v, me = store.me();
    return store.update(r.id, { ratings: { ...r.ratings, [me]: r.ratings[me] === v ? null : v } });
  }
  const other = !S.readOnly && e.target.closest(".rline:not(.mine)");
  if (other) return toast(`Only ${nameOf(other.dataset.rater)} can change their rating.`);
  const dd = e.target.closest("[data-del-dish]");
  if (dd) return store.removeDish(r.id, dd.dataset.delDish);
  const pick = e.target.closest("[data-pick-photo]");
  if (pick) { S.photo = pick.dataset.pickPhoto; return renderDetail(); }
  const vp = e.target.closest("[data-act=viewphoto]");
  if (vp) return viewPhoto(r, vp.dataset.photo);

  switch (e.target.closest("[data-act]")?.dataset.act) {
    case "back": return closeDetail();
    case "edit": return openForm(r, r);
    case "map":
      S.detail = null; $("#detail").hidden = true; setView("map");
      if (r.lat != null) M.focus(r); else toast("No map location saved. Tap the pencil to add an address.");
      return renderAll();
    case "went":
      await store.update(r.id, { status: "been", visited: r.visited || today() });
      return toast("Nice! Now add your rating.");
    case "unwent": return store.update(r.id, { status: "want" });
    case "delete":
      return confirmSheet(`Delete ${r.name}?`, "This removes it, its ratings, dishes and photos. This can't be undone.", "Delete", async () => {
        await store.remove(r.id);
        S.selected = null;
        closeDetail();
        toast("Deleted");
      });
  }
});

$("#detail").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const name = String(fd.get("dish") || "").trim();
  if (!name) return;
  await store.addDish(S.detail, { name, note: String(fd.get("note") || "").trim() });
  $("#detail [name=dish]")?.focus();
});

$("#detail").addEventListener("change", async (e) => {
  if (e.target.matches("[data-photo-input]")) {
    const file = e.target.files?.[0], id = S.detail;
    if (!file || S.uploading) return;
    S.uploading = true; renderDetail();
    try { await store.addPhoto(id, file); S.photo = null; toast("Photo added"); }
    catch (err) { toast(err.message || "Couldn't add that photo."); }
    finally { S.uploading = false; if (S.detail) renderDetail(); }
    return;
  }
  if (e.target.matches("[data-notes]")) store.update(S.detail, { notes: e.target.value });
  if (e.target.matches("[data-visited]")) store.update(S.detail, { visited: e.target.value || null });
});

// Full-screen photo, with delete for the person who added it.
function viewPhoto(r, photoId) {
  const p = r.photos.find((x) => x.id === photoId);
  if (!p) return;
  const box = document.createElement("div");
  box.className = "lightbox";
  const mine = !S.readOnly && p.by === "me";
  box.innerHTML = `<img src="${esc(p.url || p.thumbUrl)}" alt="Photo of ${esc(r.name)}">
    <div class="lbbar"><span>Photo by ${esc(nameOf(p.by))}${p.at ? " · " + esc(fmtDate(p.at.slice(0, 10))) : ""}</span>
      ${mine ? `<button class="btn small danger" data-del>${I.trash} Delete</button>` : ""}<button class="btn small" data-close>Close</button></div>`;
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => e.key === "Escape" && close();
  document.addEventListener("keydown", onKey);
  box.addEventListener("click", (e) => {
    if (e.target.closest("[data-del]")) {
      close();
      return confirmSheet("Delete this photo?", "It will be gone for both of you. This can't be undone.", "Delete", async () => {
        await store.removePhoto(r.id, p.id); S.photo = null; toast("Photo deleted");
      });
    }
    if (e.target.closest("[data-close]") || e.target === box) close();
  });
  document.body.appendChild(box);
}

function confirmSheet(title, text, okLabel, onOk) {
  openSheet({
    title,
    body: `<p class="meta">${esc(text)}</p><div class="row gap mt"><button class="btn grow" data-close>Cancel</button><button class="btn danger grow" data-ok>${esc(okLabel)}</button></div>`,
    onMount(root, close) { root.querySelector("[data-ok]").onclick = () => { close(); onOk(); }; },
  });
}

// ---------- add / edit ----------
async function addPlace(data) {
  const { osmId = null, name, cuisine = "", address = "", hood = "", lat = null, lng = null, website = "", status = "want", price: p = 0 } = data;
  const kind = kindOf(data);
  const r = await store.add({ osmId, name, cuisine, address, hood, lat, lng, website, status, kind, price: p, visited: status === "been" ? today() : null });
  S.selected = r.id;
  if (status === "been") { openDetail(r.id); toast("Added. Now rate it!"); }
  else {
    if (r.lat != null && S.view === "map") M.focus(r);
    toast(`Added ${r.name} to Want to go`);
  }
}

function openForm(pre = {}, existing = null) {
  const list = [...new Set([...allCuisines().filter((c) => c !== "Other"), ...COMMON_CUISINES])].sort();
  let pr = pre.price || 0, status = pre.status || "want", kind = kindOf(pre);
  openSheet({
    title: existing ? "Edit details" : "New place",
    body: `<form class="form" id="rf">
      <label class="field"><span>Name</span><input name="name" required maxlength="80" value="${esc(pre.name)}"></label>
      <div class="field"><span>Type</span><div class="segbtns" data-group="kind">${Object.entries(KINDS).map(([k, v]) =>
        `<button type="button" data-v="${k}" class="${kind === k ? "on" : ""}">${v.icon} ${v.short}</button>`).join("")}</div></div>
      <label class="field"><span>Cuisine</span><input name="cuisine" list="cuisineList" maxlength="40" value="${esc(pre.cuisine)}" placeholder="e.g. Italian">
        <datalist id="cuisineList">${list.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></label>
      <div class="field"><span>Price</span><div class="segbtns" data-group="price">${[1, 2, 3, 4].map((p) => `<button type="button" data-v="${p}" class="${pr === p ? "on" : ""}">${"$".repeat(p)}</button>`).join("")}</div></div>
      <label class="field"><span>Neighborhood</span><input name="hood" maxlength="40" value="${esc(pre.hood)}" placeholder="e.g. North End"></label>
      <label class="field"><span>Address</span><input name="address" maxlength="120" value="${esc(pre.address)}"></label>
      ${existing ? "" : `<div class="field"><span>Add to</span><div class="segbtns two" data-group="status">
        <button type="button" data-v="want" class="${status === "want" ? "on" : ""}">${I.mark} Want to go</button><button type="button" data-v="been" class="${status === "been" ? "on" : ""}">Been</button></div></div>`}
      ${pre.lat == null ? `<p class="meta">No map location, so it won't appear on the map.${existing ? ' <button type="button" class="link" data-act="relocate">Find it on the map</button>' : ""}</p>` : ""}
      <button class="btn primary block">Save</button></form>`,
    onMount(root, close) {
      root.querySelectorAll(".segbtns").forEach((g) => g.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-v]");
        if (!b) return;
        const grp = g.dataset.group;
        if (grp === "price") pr = pr === +b.dataset.v ? 0 : +b.dataset.v;
        else if (grp === "kind") kind = b.dataset.v;
        else status = b.dataset.v;
        g.querySelectorAll("button").forEach((x) => x.classList.toggle("on",
          grp === "price" ? +x.dataset.v === pr : x.dataset.v === (grp === "kind" ? kind : status)));
      }));
      root.querySelector("[data-act=relocate]")?.addEventListener("click", () => { close(); startPin(existing.id); });
      root.querySelector("#rf").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const vals = {
          name: String(fd.get("name")).trim(), cuisine: String(fd.get("cuisine")).trim(),
          hood: String(fd.get("hood")).trim(), address: String(fd.get("address")).trim(), price: pr, kind,
        };
        if (!vals.name) return;
        close();
        if (existing) { await store.update(existing.id, vals); toast("Saved"); }
        else await addPlace({ ...pre, ...vals, status });
      });
    },
  });
}

function openAdd() {
  const c = M.center();
  let ctrl, timer;
  openSheet({
    title: "Add a restaurant",
    body: `<label class="search big">${I.search}<input id="addq" type="search" placeholder="Search by name, e.g. Neptune Oyster" autocomplete="off"></label>
      <div id="res" class="results"><p class="meta pad">Start typing a restaurant name.</p></div>
      <div class="addalt"><button class="link" data-act="pin">${I.pin} Can't find it? Drop a pin on the map</button>
        <button class="link" data-act="manual">${I.edit} Add without a location</button>
        <button class="link" data-act="import">${I.upload} Import from Google Maps</button></div>`,
    onMount(root, close) {
      const input = root.querySelector("#addq"), res = root.querySelector("#res");
      let hits = [];
      setTimeout(() => input.focus(), 50);
      input.addEventListener("input", () => {
        clearTimeout(timer);
        const q = input.value.trim();
        if (q.length < 2) { res.innerHTML = `<p class="meta pad">Start typing a restaurant name.</p>`; return; }
        timer = setTimeout(async () => {
          ctrl?.abort();
          ctrl = new AbortController();
          res.innerHTML = `<p class="meta pad">Searching…</p>`;
          try {
            hits = await searchPlaces(q, c.lat, c.lng, { signal: ctrl.signal, includeFar: true });
            const known = new Set(store.get().restaurants.map((r) => r.osmId));
            const firstFar = hits.findIndex((h) => h.far);
            res.innerHTML = hits.length ? hits.map((h, i) => `${i === firstFar ? `<p class="results-head">Elsewhere</p>` : ""}<button class="result" data-i="${i}">
                <span class="grow"><b>${esc(h.name)}</b><span class="meta">${esc([h.address, h.hood, h.city !== h.hood ? h.city : ""].filter(Boolean).join(", "))}</span></span>
                ${known.has(h.osmId) ? '<span class="pill">On your list</span>' : ""}</button>`).join("")
              : `<p class="meta pad">No matches. Try another spelling, or drop a pin below.</p>`;
          } catch (err) {
            if (err.name !== "AbortError") res.innerHTML = `<p class="meta pad">Search isn't available right now. Check your connection, or add it without a location.</p>`;
          }
        }, 300);
      });
      res.addEventListener("click", async (e) => {
        const b = e.target.closest(".result");
        if (!b) return;
        const h = hits[+b.dataset.i];
        const dup = store.get().restaurants.find((r) => r.osmId && r.osmId === h.osmId);
        close();
        if (dup) { openDetail(dup.id); return toast("Already on your list"); }
        let extra = null;
        if (h.osmId) { try { extra = await fetchDetails(h.osmId); } catch { /* optional details */ } }
        openForm({ ...h, cuisine: extra?.cuisine || "", website: extra?.website || "", address: h.address || extra?.address || "" });
      });
      root.querySelector(".addalt").addEventListener("click", (e) => {
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (!act) return;
        close();
        if (act === "pin") startPin();
        if (act === "manual") openForm({ name: input.value.trim() });
        if (act === "import") openImport({ onDone: afterImport });
      });
    },
  });
}

function startPin(existingId = null) {
  S.detail = null; $("#detail").hidden = true;
  setView("map");
  $("#pinBanner").hidden = false;
  M.pick((ll) => {
    if (existingId) { store.update(existingId, { lat: ll.lat, lng: ll.lng }); toast("Location saved"); }
    else openForm({ lat: ll.lat, lng: ll.lng });
  });
}

function openNearby(p) {
  openSheet({
    title: p.name,
    body: `<p class="meta">${esc([p.cuisine, p.address, p.hood].filter(Boolean).join(" · ") || "Restaurant")}</p>
      ${p.website ? `<a class="link" href="${esc(safeUrl(p.website))}" target="_blank" rel="noopener">Website ↗</a>` : ""}
      <div class="row gap mt nearby-actions"><button class="btn green grow" data-s="want">${I.mark} Want to go</button><button class="btn primary grow" data-s="been">We've been</button></div>`,
    onMount(root, close) {
      root.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { close(); addPlace({ ...p, status: b.dataset.s }); }));
    },
  });
}

function afterImport() {
  S.status = "all"; S.cuisines.clear(); S.prices.clear();
  renderAll();
  M.fit(store.get().restaurants);
}

// ---------- filters ----------
function openCuisineFilter() {
  const all = allCuisines();
  if (!all.length) return toast("Add some restaurants first");
  const count = (c) => store.get().restaurants.filter((r) => (r.cuisine || "Other") === c).length;
  openSheet({
    title: "Cuisine",
    body: `<div class="checks">${all.map((c) => `<label class="check"><input type="checkbox" value="${esc(c)}" ${S.cuisines.has(c) ? "checked" : ""}><span class="grow">${esc(c)}</span><span class="n">${count(c)}</span></label>`).join("")}</div>
      <div class="row gap mt"><button class="btn grow" data-clear>Clear</button><button class="btn primary grow" data-close>Done</button></div>`,
    onMount(root) {
      root.addEventListener("change", (e) => { e.target.checked ? S.cuisines.add(e.target.value) : S.cuisines.delete(e.target.value); renderAll(); });
      root.querySelector("[data-clear]").onclick = () => { S.cuisines.clear(); root.querySelectorAll("input").forEach((i) => (i.checked = false)); renderAll(); };
    },
  });
}

function openPriceFilter() {
  const draw = () => [1, 2, 3, 4, 0].map((p) => `<button type="button" data-v="${p}" class="${S.prices.has(p) ? "on" : ""}">${p ? "$".repeat(p) : "Not set"}</button>`).join("");
  openSheet({
    title: "Price",
    body: `<div class="segbtns five" id="pf">${draw()}</div><div class="row gap mt"><button class="btn grow" data-clear>Clear</button><button class="btn primary grow" data-close>Done</button></div>`,
    onMount(root) {
      const g = root.querySelector("#pf");
      g.onclick = (e) => {
        const b = e.target.closest("[data-v]");
        if (!b) return;
        const v = +b.dataset.v;
        S.prices.has(v) ? S.prices.delete(v) : S.prices.add(v);
        g.innerHTML = draw(); renderAll();
      };
      root.querySelector("[data-clear]").onclick = () => { S.prices.clear(); g.innerHTML = draw(); renderAll(); };
    },
  });
}

// ---------- settings / export ----------
function exportCSV() {
  const head = ["Name", "List", "Cuisine", "Price", "Neighborhood", "Address", `${nameOf("me")} rating`, `${nameOf("pt")} rating`, "Average", "Dishes", "Notes", "Visited", "Latitude", "Longitude"];
  const rows = store.get().restaurants.map((r) => [r.name, r.status === "been" ? "Been" : "Want to go", r.cuisine, r.price ? "$".repeat(r.price) : "", r.hood, r.address,
    r.ratings.me ?? "", r.ratings.pt ?? "", avg(r) ?? "", r.dishes.map((d) => (d.note ? `${d.name} (${d.note})` : d.name)).join("; "), r.notes, r.visited || "", r.lat ?? "", r.lng ?? ""]);
  const cell = (v) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+@-]/.test(s)) s = "'" + s; // stop spreadsheets treating text as formulas
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  download("bigsity.csv", "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\n"), "text/csv");
}

const shareUrl = (token) => `${location.origin}${location.pathname}?share=${token}`;

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch { prompt("Copy this:", text); }
}

// Settings when signed in and syncing.
function openSyncedSettings() {
  const p = store.get().people;
  const draw = () => {
    const h = store.household();
    const appLink = `${location.origin}${location.pathname}`;
    const partner = p.pt.joined
      ? `<p class="meta">Sharing this list with <b>${esc(p.pt.name)}</b>.</p>`
      : `<p class="meta">Henri hasn't joined yet. Send him the app link. When he creates an account, he's added to your list automatically.</p>
         <div class="codebox"><span class="link-text">${esc(appLink)}</span><button class="btn small" type="button" data-a="copyapp">Copy</button></div>`;
    const share = h.shareEnabled
      ? `<p class="meta">Anyone with this link can see your places, ratings and dishes (not your notes). They can't change anything.</p>
         <div class="codebox"><span class="link-text">${esc(shareUrl(h.shareToken))}</span><button class="btn small" type="button" data-a="copylink">Copy</button></div>
         <div class="row gap mt"><button class="btn grow" type="button" data-a="newlink">Make a new link</button><button class="btn grow" type="button" data-a="shareoff">Turn off</button></div>
         <p class="meta mt">Making a new link stops the old one from working.</p>`
      : `<p class="meta">Make a view-only link for friends. They won't need an account and can't change anything.</p>
         <button class="btn primary block" type="button" data-a="shareon">Turn on the friends' link</button>`;
    return `<form class="form" id="names"><label class="field"><span>Your name</span><input name="me" maxlength="40" value="${esc(p.me.name)}"></label>
        <button class="btn block">Save name</button></form>
      <form class="form sect" id="calform"><label class="field"><span>Your calendar email</span>
        <input name="cal" type="email" autocomplete="email" maxlength="200" value="${esc(p.me.calendarEmail || "")}" placeholder="The Google or Outlook address you use for your calendar"></label>
        <p class="meta">When ${esc(p.pt.name)} adds an event to their calendar, you get invited at this address, so it lands on yours too.</p>
        <button class="btn block">Save calendar email</button></form>
      <div class="sect"><h3>Shared with</h3>${partner}</div>
      <div class="sect"><h3>Share with friends</h3>${share}</div>
      <div class="sect"><h3>Import</h3><button class="btn block" data-a="gmaps">${I.upload} Import from Google Maps</button>
        <label class="btn block">${I.upload} Add places from a backup file<input type="file" accept=".json,application/json" hidden data-a="restore"></label></div>
      <div class="sect"><h3>Export</h3>
        <button class="btn block" data-a="csv">${I.download} Export as spreadsheet (CSV)</button>
        <button class="btn block" data-a="json">${I.download} Download a backup</button></div>
      <div class="sect"><h3>Account</h3><p class="meta">Signed in as ${esc(store.email)}</p><button class="btn block" data-a="password">Change password</button><button class="btn block" data-a="signout">Sign out</button></div>`;
  };
  openSheet({
    title: "Settings",
    body: `<div id="setbody">${draw()}</div>`,
    onMount(root, close) {
      const body = root.querySelector("#setbody");
      const redraw = () => { body.innerHTML = draw(); };
      body.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (e.target.id === "calform") {
          const cal = String(new FormData(e.target).get("cal")).trim();
          if (cal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cal)) return toast("That doesn't look like an email address");
          await store.setCalendarEmail(cal);
          return toast(cal ? "Calendar email saved" : "Calendar email removed");
        }
        const name = String(new FormData(e.target).get("me")).trim();
        if (!name) return toast("Add your name");
        await store.setPeople({ me: { name } });
        toast("Name saved");
      });
      body.addEventListener("click", async (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        const h = store.household();
        try {
          if (a === "copyapp") copy(`${location.origin}${location.pathname}`);
          if (a === "copylink") copy(shareUrl(h.shareToken));
          if (a === "shareon") { await store.setSharing(true); redraw(); toast("Friends' link is on"); }
          if (a === "shareoff") { await store.setSharing(false); redraw(); toast("Friends' link is off"); }
          if (a === "newlink") { await store.resetShareLink(); redraw(); toast("New link made. The old one no longer works."); }
        } catch (err) { toast(err.message); }
        if (a === "gmaps") { close(); openImport({ onDone: afterImport }); }
        if (a === "csv") exportCSV();
        if (a === "json") download(`bigsity-backup-${today()}.json`, JSON.stringify(store.get(), null, 2), "application/json");
        if (a === "signout") store.signOut();
        if (a === "password") { close(); openChangePassword(); }
      });
      body.addEventListener("change", async (e) => {
        if (!e.target.matches("[data-a=restore]")) return;
        const f = e.target.files[0];
        if (!f) return;
        try { await store.replaceAll(JSON.parse(await f.text())); close(); afterImport(); toast("Places added"); }
        catch (err) { toast(err.message || "Couldn't read that backup"); }
      });
    },
  });
}

function openChangePassword() {
  openSheet({
    title: "Change password",
    body: `<form class="form" id="pwform">
        <input type="email" name="username" autocomplete="username" value="${esc(store.email)}" readonly class="sr-only" tabindex="-1" aria-hidden="true">
        <label class="field"><span>New password</span><input name="pw" type="password" minlength="6" required autocomplete="new-password" placeholder="At least 6 characters"></label>
        <label class="field"><span>Type it again</span><input name="pw2" type="password" minlength="6" required autocomplete="new-password"></label>
        <p class="gate-error" hidden></p>
        <button class="btn primary block">Save new password</button>
        <p class="meta">Your iPhone should offer to save it. Say yes, so you can find it later in Settings → Passwords.</p>
      </form>`,
    onMount(root, close) {
      const form = root.querySelector("#pwform"), err = root.querySelector(".gate-error");
      const show = (m) => { err.textContent = m; err.hidden = !m; };
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(form), pw = String(fd.get("pw")), pw2 = String(fd.get("pw2"));
        if (pw.length < 6) return show("Passwords need at least 6 characters.");
        if (pw !== pw2) return show("Those two don't match.");
        const btn = form.querySelector("button"); btn.disabled = true; btn.textContent = "Saving…";
        try { await store.changePassword(pw); close(); toast("Password changed"); }
        catch (x) { show(x.message); btn.disabled = false; btn.textContent = "Save new password"; }
      });
    },
  });
}

function openSettings() {
  if (store.mode === "remote") return openSyncedSettings();
  const p = store.get().people;
  openSheet({
    title: "Settings",
    body: `<form class="form" id="names"><div class="row gap">
        <label class="field grow"><span>Your name</span><input name="me" maxlength="24" value="${esc(p.me.name)}"></label>
        <label class="field grow"><span>Henri's name</span><input name="pt" maxlength="24" value="${esc(p.pt.name)}"></label></div>
        <button class="btn block">Save names</button></form>
      <div class="sect"><h3>Whose device is this?</h3>
        <p class="meta">Until we add sign-in, this decides whose ratings and dishes you're adding. Set it once on each phone.</p>
        <div class="segbtns two mt" id="owner">${["me", "pt"].map((k) => `<button type="button" data-k="${k}" class="${store.me() === k ? "on" : ""}">${esc(nameOf(k))}</button>`).join("")}</div></div>
      <div class="sect"><h3>Import</h3><button class="btn block" data-a="gmaps">${I.upload} Import from Google Maps</button></div>
      <div class="sect"><h3>Export &amp; backup</h3>
        <button class="btn block" data-a="csv">${I.download} Export as spreadsheet (CSV)</button>
        <button class="btn block" data-a="json">${I.download} Download a backup</button>
        <label class="btn block">${I.upload} Restore from a backup<input type="file" accept=".json,application/json" hidden data-a="restore"></label></div>
      <div class="sect"><h3>Share with friends</h3><p class="meta">The view-only link for friends works once syncing is set up (see SETUP.md). Until then, export the spreadsheet to share.</p></div>
      <div class="sect"><button class="link danger" data-a="wipe">${I.trash} Delete all data on this device</button></div>`,
    onMount(root, close) {
      root.querySelector("#names").onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        await store.setPeople({ me: { name: String(fd.get("me")).trim() || "Me" }, pt: { name: String(fd.get("pt")).trim() || "Henri" } });
        toast("Names saved");
        root.querySelectorAll("#owner button").forEach((b) => (b.textContent = nameOf(b.dataset.k)));
      };
      root.querySelector("#owner").onclick = (e) => {
        const b = e.target.closest("[data-k]");
        if (!b) return;
        store.setMe(b.dataset.k);
        root.querySelectorAll("#owner button").forEach((x) => x.classList.toggle("on", x === b));
        toast(`This device is now ${nameOf(b.dataset.k)}'s`);
      };
      root.addEventListener("click", (e) => {
        const a = e.target.closest("[data-a]")?.dataset.a;
        if (a === "gmaps") { close(); openImport({ onDone: afterImport }); }
        if (a === "csv") exportCSV();
        if (a === "json") download(`bigsity-backup-${today()}.json`, JSON.stringify(store.get(), null, 2), "application/json");
        if (a === "wipe") { close(); confirmSheet("Delete everything?", "Every restaurant, rating and dish on this device will be removed. Download a backup first if you might want it back.", "Delete everything", async () => { await store.clear(); S.selected = null; toast("All data deleted"); }); }
      });
      root.querySelector("[data-a=restore]").onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try { await store.replaceAll(JSON.parse(await f.text())); close(); afterImport(); toast("Backup restored"); }
        catch (err) { toast(err.message || "Couldn't read that backup"); }
      };
    },
  });
}

// ---------- wiring ----------
function setView(v) {
  S.view = v;
  document.querySelectorAll("#seg button").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
  $("#mapView").hidden = v !== "map";
  $("#listView").hidden = v !== "list";
  renderCard();
  if (v === "map") setTimeout(M.invalidate, 0);
}

document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", I[el.dataset.icon]));

$("#seg").addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); });
// Tapping the app name goes "home": close anything open and show the map.
$("#brandBtn").addEventListener("click", () => {
  document.querySelectorAll(".backdrop").forEach((b) => b.remove());
  showTab("restaurants");
  if (S.detail) { S.detail = null; $("#detail").hidden = true; }
  M.cancelPick(); $("#pinBanner").hidden = true;
  setView("map");
  renderAll();
});
$("#filters").addEventListener("click", (e) => {
  const st = e.target.closest("[data-status]");
  if (st) { S.status = st.dataset.status; return renderAll(); }
  const f = e.target.closest("[data-f]")?.dataset.f;
  if (f === "cuisine") openCuisineFilter();
  if (f === "price") openPriceFilter();
  if (f === "clear") { S.status = "all"; S.cuisines.clear(); S.prices.clear(); renderAll(); }
});
document.addEventListener("click", (e) => {
  const o = e.target.closest("[data-open]");
  if (o) return openDetail(o.dataset.open);
  if (e.target.closest("#grid [data-act=import]")) openImport({ onDone: afterImport });
});
$("#q").addEventListener("input", (e) => { S.q = e.target.value; renderAll(); });
$("#sort").addEventListener("change", (e) => { S.sort = e.target.value; renderAll(); });
$("#fab").addEventListener("click", openAdd);
$("#settingsBtn").addEventListener("click", openSettings);
// Bottom tabs: Restaurants / Events
function showTab(t) {
  const ev = t === "events";
  $("#restaurantsTab").classList.toggle("on", !ev);
  $("#eventsTab").classList.toggle("on", ev);
  ["#seg", "#filters", "#main"].forEach((s) => { $(s).hidden = ev; });
  $("#eventsView").hidden = !ev;
  if (ev) renderEvents(); else setTimeout(M.invalidate, 0);
}
$("#restaurantsTab").addEventListener("click", () => showTab("restaurants"));
$("#eventsTab").addEventListener("click", () => {
  if (S.readOnly) return toast("Events are only in your own bigSity");
  showTab("events");
});
initEvents();
$("#pinCancel").addEventListener("click", () => { M.cancelPick(); $("#pinBanner").hidden = true; });
$("#locateBtn").addEventListener("click", () => M.locate().catch(() => toast("Couldn't get your location")));

M.init($("#map"), {
  onPin: (id) => { S.selected = id; renderAll(); },
  onBackground: () => { if (S.selected) { S.selected = null; renderAll(); } },
  onNearby: openNearby,
  onNearbyStatus: (s) => {
    const el = $("#mapStatus");
    el.hidden = !s;
    el.textContent = { zoom: "Zoom in to see other restaurants", loading: "Loading nearby restaurants…", error: "Couldn't load nearby restaurants" }[s] || "";
  },
  onPickEnd: () => ($("#pinBanner").hidden = true),
});

store.onError((msg) => toast(msg));

// ---------- "Install bigSity" prompt ----------
// Android Chrome: a real Install button. iPhone: Apple doesn't allow install popups, so show how.
const INSTALL_KEY = "bigsity:install-dismissed";
const installed = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const dismissedRecently = () => Date.now() - Number(localStorage.getItem(INSTALL_KEY) || 0) < 30 * 86400000;
let deferredInstall = null;
function showInstallBar(html) {
  if (installed() || dismissedRecently() || S.readOnly) return;
  const bar = $("#installBar");
  bar.innerHTML = `<span class="grow">${html}</span><button class="iconbtn" data-install="close" aria-label="Dismiss">${I.x}</button>`;
  bar.hidden = false;
}
$("#installBar").addEventListener("click", async (e) => {
  const act = e.target.closest("[data-install]")?.dataset.install;
  if (act === "go" && deferredInstall) {
    deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    deferredInstall = null;
    if (outcome === "accepted") $("#installBar").hidden = true;
  }
  if (act === "close") { localStorage.setItem(INSTALL_KEY, String(Date.now())); $("#installBar").hidden = true; }
});
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  showInstallBar(`<b>Install bigSity</b> on your home screen. <button class="btn small primary" data-install="go">Install</button>`);
});
window.addEventListener("appinstalled", () => { $("#installBar").hidden = true; });
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
if (isIOS) setTimeout(() => showInstallBar(`<b>Install bigSity:</b> tap <b>Share</b> <span class="ios-share" aria-hidden="true">${I.share}</span> then <b>Add to Home Screen</b>.`), 1500);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// ---------- start up ----------
async function boot() {
  const shareToken = new URLSearchParams(location.search).get("share");
  let status;
  try {
    status = await store.init({ shareToken });
  } catch (err) {
    return showMessage("Couldn't open bigSity", err.message || String(err), { signOut: store.mode === "remote" });
  }
  if (status === "shared") {
    S.readOnly = true;
    document.body.classList.add("readonly");
    const p = store.get().people;
    $("#roBanner").textContent = `${p.me.name} & ${p.pt.name}'s places · view only`;
    $("#roBanner").hidden = false;
  } else if (status !== "ready") {
    await runGate(status); // sign in, then start or join a list, then offer to move saved places
  }
  store.subscribe(renderAll);
  renderAll();
  M.fit(store.get().restaurants);
}
boot();

// Handy while building: window.food.store in the browser console.
window.food = { store, S };
