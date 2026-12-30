// Finding restaurants: OpenStreetMap data via Overpass (nearby places + details)
// and Photon (search-as-you-type). Both are free and need no account.

import { prettyCuisine } from "./ui.js";

const OVERPASS = "https://overpass-api.de/api/interpreter";
const PHOTON = "https://photon.komoot.io/api/";
const FOOD = "restaurant|cafe|fast_food|bar|pub|ice_cream|food_court";

async function overpass(query, signal) {
  const res = await fetch(OVERPASS, {
    method: "POST",
    body: new URLSearchParams({ data: query }),
    signal,
  });
  if (!res.ok) throw new Error("Overpass " + res.status);
  return (await res.json()).elements || [];
}

function cuisineFrom(t) {
  if (t.cuisine) return prettyCuisine(t.cuisine);
  return { cafe: "Café", fast_food: "Fast food", bar: "Bar", pub: "Pub", ice_cream: "Ice cream" }[t.amenity] || "";
}

function fromOsm(el) {
  const t = el.tags || {};
  return {
    osmId: `${el.type}/${el.id}`,
    name: t.name || "",
    cuisine: cuisineFrom(t),
    address: [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" "),
    hood: t["addr:neighbourhood"] || t["addr:suburb"] || t["addr:city"] || "",
    website: t.website || t["contact:website"] || "",
    kind: t.amenity || t.shop || "",
    lat: el.lat ?? el.center?.lat ?? null,
    lng: el.lon ?? el.center?.lon ?? null,
  };
}

// All named restaurants/cafés/counter spots inside a box.
export async function fetchNearby(s, w, n, e) {
  const q = `[out:json][timeout:25];nwr[amenity~"^(restaurant|cafe|fast_food|bar|pub|ice_cream)$"][name](${s},${w},${n},${e});out center tags;`;
  return (await overpass(q)).map(fromOsm).filter((p) => p.name && p.lat != null);
}

// Every named food & drink place in a box, in ONE request (used by the Google Maps import).
export async function fetchFoodInArea(s, w, n, e, signal) {
  const b = `(${s},${w},${n},${e})`;
  const q = `[out:json][timeout:90];(nwr[amenity~"^(restaurant|cafe|fast_food|bar|pub|ice_cream|food_court|biergarten)$"][name]${b};` +
            `nwr[shop~"^(bakery|pastry|confectionery|coffee|deli|tea|ice_cream|chocolate)$"][name]${b};);out center tags;`;
  return (await overpass(q, signal)).map(fromOsm).filter((p) => p.name && p.lat != null);
}

// Extra details (cuisine, website, address) for one OSM place.
export async function fetchDetails(osmId) {
  const [type, id] = osmId.split("/");
  const els = await overpass(`[out:json][timeout:15];${type}(${id});out center tags;`, AbortSignal.timeout(6000));
  return els[0] ? fromOsm(els[0]) : null;
}

const OSM_TYPE = { N: "node", W: "way", R: "relation" };

function fromPhoton(f) {
  const p = f.properties || {};
  const [lng, lat] = f.geometry?.coordinates || [];
  return {
    osmId: p.osm_type && p.osm_id ? `${OSM_TYPE[p.osm_type]}/${p.osm_id}` : null,
    name: p.name || "",
    kind: p.osm_value || "",
    address: [p.housenumber, p.street].filter(Boolean).join(" "),
    hood: p.district || p.locality || p.city || "",
    city: p.city || "",
    lat, lng,
  };
}

// Search-as-you-type for food places, biased toward a point (usually the map center).
export async function searchPlaces(q, lat, lng, { foodOnly = true, limit = 8, signal, bbox, includeFar = false } = {}) {
  const params = new URLSearchParams({ q, limit: String(limit * 2), lang: "en" });
  if (lat != null) { params.set("lat", lat); params.set("lon", lng); params.set("location_bias_scale", "0.1"); }
  if (foodOnly) {
    FOOD.split("|").forEach((v) => params.append("osm_tag", "amenity:" + v));
    ["bakery", "pastry", "coffee", "deli", "confectionery"].forEach((v) => params.append("osm_tag", "shop:" + v));
  }
  if (bbox) params.set("bbox", `${bbox.w},${bbox.s},${bbox.e},${bbox.n}`); // only inside this area
  const res = await fetch(PHOTON + "?" + params, { signal });
  if (!res.ok) throw new Error("Search " + res.status);
  const hits = ((await res.json()).features || []).map(fromPhoton).filter((p) => p.name && p.lat != null);
  if (lat == null || bbox) return hits.slice(0, limit);
  // Only show places within ~60 km of the map center when there are any;
  // otherwise fall back to everything (handy when you're traveling).
  const near = hits.filter((p) => Math.hypot(p.lat - lat, (p.lng - lng) * Math.cos((lat * Math.PI) / 180)) < 0.55);
  if (includeFar) {
    // Nearby first, then a few from elsewhere (marked far: true) so places in other cities can be added too.
    const far = hits.filter((h) => !near.includes(h));
    return [...near.slice(0, limit), ...far.slice(0, 4).map((h) => ({ ...h, far: true }))];
  }
  return (near.length ? near : hits).slice(0, limit);
}
