// The map: your places as pins, every other restaurant as small grey dots.
/* global L */
import { fetchNearby } from "./places.js";
import { avg, fmt, KINDS, kindOf } from "./ui.js";
import { bistroStyle } from "./mapstyle.js";

const BOSTON = [42.3555, -71.064];
const MIN_ZOOM_NEARBY = 15; // grey dots only when zoomed into a neighborhood
const CELL = 0.02;          // fetch nearby places in ~2 km squares, once each

let map, userLayer, nearbyLayer, renderer, meDot;
let handlers = {};
const nearby = new Map();
const loadedCells = new Set();
let known = new Set();
let inflight = false, pending = false, picking = null;

export function init(el, h) {
  handlers = h;
  map = L.map(el, { zoomControl: false, maxZoom: 19 }).setView(BOSTON, 13);
  addBaseMap(el);
  renderer = L.canvas({ padding: 0.5 });
  nearbyLayer = L.layerGroup().addTo(map);
  userLayer = L.layerGroup().addTo(map);

  map.on("click", (e) => {
    if (picking) {
      const cb = picking;
      picking = null;
      handlers.onPickEnd?.();
      cb(e.latlng);
      return;
    }
    handlers.onBackground?.();
  });
  map.on("moveend", refreshNearby);
  refreshNearby();
}

// Bistro-colored vector map; falls back to standard OpenStreetMap tiles if it can't load.
async function addBaseMap(el) {
  const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  try {
    if (!L.maplibreGL) throw new Error("no maplibre");
    const style = await bistroStyle();
    L.maplibreGL({ style, attribution: `<a href="https://openfreemap.org">OpenFreeMap</a> ${osm}` }).addTo(map);
  } catch {
    el.classList.add("raster");
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: osm }).addTo(map);
  }
}

export function renderPins(list, selectedId) {
  userLayer.clearLayers();
  for (const r of list) {
    if (r.lat == null) continue;
    const sel = r.id === selectedId ? "sel" : "";
    const a = avg(r);
    const icon = KINDS[kindOf(r)].icon;
    const html = r.status === "been"
      ? `<div class="pin been ${sel}"><div class="bub">${icon}${a == null ? "" : `<span>${fmt(a)}</span>`}</div><div class="tip"></div></div>`
      : `<div class="pin want ${sel}"><div class="bub">${icon}</div><div class="tip"></div></div>`;
    L.marker([r.lat, r.lng], {
      icon: L.divIcon({ className: "pinwrap", html, iconSize: [64, 36], iconAnchor: [32, 36] }),
      zIndexOffset: sel ? 1000 : r.status === "been" ? 200 : 100,
      keyboard: true,
      title: r.name,
    }).on("click", () => handlers.onPin(r.id)).addTo(userLayer);
  }
}

// Hide grey dots for places already on your lists.
export function setKnown(osmIds) { known = osmIds; drawNearby(); }

async function refreshNearby() {
  const z = map.getZoom();
  drawNearby();
  if (z < MIN_ZOOM_NEARBY) return handlers.onNearbyStatus?.("zoom");
  handlers.onNearbyStatus?.("");
  if (inflight) { pending = true; return; }

  const b = map.getBounds();
  const cells = [];
  for (let la = Math.floor(b.getSouth() / CELL); la <= Math.floor(b.getNorth() / CELL); la++)
    for (let lo = Math.floor(b.getWest() / CELL); lo <= Math.floor(b.getEast() / CELL); lo++)
      if (!loadedCells.has(la + ":" + lo)) cells.push([la, lo]);
  if (!cells.length) return;

  const las = cells.map((c) => c[0]), los = cells.map((c) => c[1]);
  const s = Math.min(...las) * CELL, n = (Math.max(...las) + 1) * CELL;
  const w = Math.min(...los) * CELL, e = (Math.max(...los) + 1) * CELL;

  inflight = true;
  handlers.onNearbyStatus?.("loading");
  try {
    const places = await fetchNearby(s, w, n, e);
    places.forEach((p) => nearby.set(p.osmId, p));
    cells.forEach((c) => loadedCells.add(c[0] + ":" + c[1]));
    handlers.onNearbyStatus?.(map.getZoom() < MIN_ZOOM_NEARBY ? "zoom" : "");
    drawNearby();
  } catch {
    handlers.onNearbyStatus?.("error");
  } finally {
    inflight = false;
    if (pending) { pending = false; refreshNearby(); }
  }
}

function drawNearby() {
  nearbyLayer.clearLayers();
  if (map.getZoom() < MIN_ZOOM_NEARBY) return;
  const b = map.getBounds().pad(0.2);
  for (const p of nearby.values()) {
    if (known.has(p.osmId) || !b.contains([p.lat, p.lng])) continue;
    L.circleMarker([p.lat, p.lng], {
      renderer, radius: 6, color: "#fff", weight: 1.5,
      fillColor: "#A08F80", fillOpacity: 0.9, bubblingMouseEvents: false,
    })
      .bindTooltip(p.name, { direction: "top", offset: [0, -5] })
      .on("click", () => handlers.onNearby(p))
      .addTo(nearbyLayer);
  }
}

export function focus(r, zoom = 16) {
  if (r.lat == null) return;
  map.setView([r.lat, r.lng], Math.max(map.getZoom(), zoom));
}

export function fit(list) {
  let pts = list.filter((r) => r.lat != null).map((r) => [r.lat, r.lng]);
  // Open on where most places are (e.g. Boston), not zoomed out to include a few in other cities.
  if (pts.length > 2) {
    const mid = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const c = [mid(pts.map((p) => p[0])), mid(pts.map((p) => p[1]))];
    const near = pts.filter((p) => Math.hypot(p[0] - c[0], (p[1] - c[1]) * Math.cos((c[0] * Math.PI) / 180)) < 0.45); // ~50 km
    if (near.length) pts = near;
  }
  if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 15 });
  else if (pts.length === 1) map.setView(pts[0], 15);
}

export const center = () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; };
export const invalidate = () => map.invalidateSize();
export const pick = (cb) => { picking = cb; };
export const cancelPick = () => { picking = null; };

export function locate() {
  if (!navigator.geolocation) return Promise.reject(new Error("unsupported"));
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition((pos) => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      meDot?.remove();
      meDot = L.circleMarker(ll, { radius: 7, color: "#fff", weight: 3, fillColor: "#2F7DE1", fillOpacity: 1, interactive: false }).addTo(map);
      map.setView(ll, 16);
      resolve(ll);
    }, reject, { enableHighAccuracy: true, timeout: 10000 }));
}
