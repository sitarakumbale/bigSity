// Data layer. Three modes, one interface for the rest of the app:
//   local  – saved only in this browser (no Supabase settings in config.js)
//   remote – signed in; synced through Supabase with your partner
//   shared – a friend opened a view-only link (?share=...), nothing can be changed
//
// In every mode the app sees the same shape: people.me / people.pt, and each restaurant's
// ratings.me / ratings.pt and dishes[].by = "me" | "pt". In remote mode "me" is whoever is signed in.

import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { kindOf } from "./ui.js";
import { preparePhoto } from "./photos.js";

const KEY = "bigsity:v1";
const ME_KEY = "bigsity:me";
// Carry over anything saved under the app's earlier working name.
for (const [oldKey, newKey] of [["ourtable:v1", KEY], ["ourtable:me", ME_KEY]]) {
  const v = localStorage.getItem(oldKey);
  if (v !== null && localStorage.getItem(newKey) === null) localStorage.setItem(newKey, v);
  localStorage.removeItem(oldKey);
}

const blank = () => ({ version: 1, people: { me: { name: "Me" }, pt: { name: "Henri" } }, restaurants: [] });
const now = () => new Date().toISOString();
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function loadLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.restaurants)) return { ...blank(), ...d };
  } catch { /* fall through */ }
  return blank();
}

export const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase);
const sb = configured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "bigsity-auth" } })
  : null;

let mode = "local";
let state = loadLocal();
let myId = null, myEmail = "", household = null, memberCount = 0;
const subs = new Set(), errorSubs = new Set();

function emit() { subs.forEach((f) => f(state)); }
function commitLocal() { localStorage.setItem(KEY, JSON.stringify(state)); emit(); }
function report(err) {
  const msg = friendly(err);
  console.error(err);
  errorSubs.forEach((f) => f(msg));
}
function friendly(err) {
  const m = String(err?.message || err || "Something went wrong");
  if (/Failed to fetch|NetworkError|network/i.test(m)) return "Can't reach the server. Check your connection.";
  if (/Invalid login credentials/i.test(m)) return "That email and password don't match.";
  if (/User already registered/i.test(m)) return "There's already an account with that email. Try signing in.";
  if (/Password should be/i.test(m)) return "Passwords need at least 6 characters.";
  if (/join_bigsity|Could not find the function/i.test(m)) return "The database needs one more update: run supabase/one-list.sql in the Supabase SQL Editor, then tap Try again.";
  if (/permission denied for (table|function)/i.test(m)) return "You're signed in, but the database isn't fully set up yet. Run supabase/grants.sql in the Supabase SQL Editor (see SETUP.md), then tap Try again.";
  return m.replace(/^.*?ERROR:\s*/, "");
}
const fail = (error) => { if (error) throw error; };

// ---------- mapping between the database and the app ----------
const FIELDS = { name: "name", kind: "kind", cuisine: "cuisine", price: "price", hood: "hood", address: "address", lat: "lat", lng: "lng",
  osmId: "osm_id", website: "website", gmapsUrl: "gmaps_url", status: "status", notes: "notes", visited: "visited" };

function toRow(data) {
  const row = {};
  for (const [app, db] of Object.entries(FIELDS)) if (data[app] !== undefined) row[db] = data[app];
  if (row.kind !== undefined) row.kind = kindOf({ kind: row.kind, cuisine: data.cuisine });
  if (row.visited === "") row.visited = null;
  return row;
}

function toApp(r) {
  const mine = r.ratings?.find((x) => x.user_id === myId);
  const theirs = r.ratings?.find((x) => x.user_id !== myId);
  return {
    id: r.id, name: r.name, kind: r.kind, cuisine: r.cuisine, price: r.price, hood: r.hood, address: r.address,
    lat: r.lat, lng: r.lng, osmId: r.osm_id, website: r.website, gmapsUrl: r.gmaps_url, status: r.status,
    notes: r.notes, visited: r.visited, createdAt: r.created_at, updatedAt: r.updated_at,
    createdBy: r.created_by === myId ? "me" : "pt",
    ratings: { me: mine ? Number(mine.value) : null, pt: theirs ? Number(theirs.value) : null },
    dishes: (r.dishes || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((d) => ({ id: d.id, name: d.name, note: d.note, by: d.added_by === myId ? "me" : "pt", at: d.created_at })),
    photos: [],
  };
}

// ---------- photos ----------
// Files are private: the app asks Supabase for links that work for a week, and remembers them
// so the browser can reuse its cached copy instead of downloading the photo again.
const URL_KEY = "bigsity:photo-urls";
const WEEK = 7 * 24 * 3600;
let urlCache = {};
try { urlCache = JSON.parse(localStorage.getItem(URL_KEY)) || {}; } catch { urlCache = {}; }
const cachedUrl = (path) => { const c = urlCache[path]; return c && c.exp - Date.now() > 24 * 3600 * 1000 ? c.u : ""; };

async function signPaths(paths) {
  const need = [...new Set(paths.filter((p) => p && !cachedUrl(p)))];
  if (!need.length) return false;
  const { data, error } = await sb.storage.from("photos").createSignedUrls(need, WEEK);
  if (error) { console.warn("photo links:", error.message); return false; }
  const exp = Date.now() + WEEK * 1000;
  for (const d of data || []) if (d.signedUrl && !d.error) urlCache[d.path] = { u: d.signedUrl, exp };
  for (const [k, v] of Object.entries(urlCache)) if (v.exp < Date.now()) delete urlCache[k];
  try { localStorage.setItem(URL_KEY, JSON.stringify(urlCache)); } catch { /* storage full: links still work this visit */ }
  return true;
}
const withUrls = (ph) => ({ ...ph, url: cachedUrl(ph.path), thumbUrl: cachedUrl(ph.thumb) });
function photoRow(p, byKey) {
  return { id: p.id || p.path, path: p.path, thumb: p.thumb_path || p.thumb, by: byKey(p.added_by ?? p.by), at: p.created_at || p.at };
}
// Attach photos (newest first) to each place, then fetch any missing links and show them.
async function attachPhotos(rows, byKey) {
  const byPlace = new Map();
  for (const p of rows) {
    const list = byPlace.get(p.restaurant_id) || [];
    list.push(photoRow(p, byKey));
    byPlace.set(p.restaurant_id, list);
  }
  const apply = () => {
    state = { ...state, restaurants: state.restaurants.map((r) => ({ ...r, photos: (byPlace.get(r.id) || []).map(withUrls) })) };
    emit();
  };
  apply();
  const all = [...byPlace.values()].flat();
  if (await signPaths(all.flatMap((p) => [p.thumb, p.path]))) apply();
}
let photosReady = true;
async function loadPhotos() {
  const { data, error } = await sb.from("photos").select("*").order("created_at", { ascending: false });
  if (error) { photosReady = false; console.warn("photos not set up yet:", error.message); return; }
  photosReady = true;
  await attachPhotos(data || [], (u) => (u === myId ? "me" : "pt"));
}

async function loadHousehold() {
  const { data, error } = await sb.from("households").select("*").maybeSingle();
  fail(error);
  household = data;
  return household;
}

async function loadAll() {
  const [{ data: rows, error }, { data: mem, error: e2 }] = await Promise.all([
    sb.from("restaurants").select("*, ratings(*), dishes(*)").order("created_at", { ascending: false }),
    sb.from("members").select("*").order("joined_at"), // "*" so a missing calendar_email column (older setup) doesn't break loading
  ]);
  fail(error); fail(e2);
  memberCount = mem.length;
  const me = mem.find((m) => m.user_id === myId), pt = mem.find((m) => m.user_id !== myId);
  state = {
    version: 1,
    people: {
      me: { name: me?.display_name || "Me", calendarEmail: me?.calendar_email || "" },
      pt: { name: pt?.display_name || "Henri", joined: Boolean(pt), calendarEmail: pt?.calendar_email || "" },
    },
    // keep photos already on screen until the photo list reloads, so tiles don't flicker
    restaurants: rows.map((row) => ({ ...toApp(row), photos: state.restaurants.find((x) => x.id === row.id)?.photos || [] })),
    events: state.events || [],
    eventsError: state.eventsError || "",
  };
  emit();
  await Promise.all([loadPhotos().catch((e) => console.warn(e)), loadEvents()]);
}

// ---------- events (bigSity-events) ----------
// Loaded separately so the restaurant list still works if the events tables aren't set up yet.
async function loadEvents() {
  const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString(); // keep tonight's events visible
  const [{ data: evs, error }, { data: marks, error: e2 }] = await Promise.all([
    sb.from("events").select("*").gte("starts_at", since).order("starts_at"),
    sb.from("event_interest").select("event_id, user_id"),
  ]);
  if (error || e2) {
    const m = String((error || e2).message || "");
    state = { ...state, events: [], eventsError: /does not exist|schema cache|permission denied/i.test(m)
      ? "Events aren't set up in the database yet (run run-once-events.sql)." : m };
    return emit();
  }
  const byEvent = new Map();
  for (const k of marks || []) {
    const v = byEvent.get(k.event_id) || { me: false, pt: false };
    v[k.user_id === myId ? "me" : "pt"] = true;
    byEvent.set(k.event_id, v);
  }
  state = { ...state, eventsError: "", events: (evs || []).map((e) => ({
    id: e.id, section: e.section, category: e.category, emoji: e.emoji, title: e.title,
    startsAt: e.starts_at, endsAt: e.ends_at, venue: e.venue, neighborhood: e.neighborhood, address: e.address,
    speaker: e.speaker, priceText: e.price_text, priceMax: e.price_max == null ? null : Number(e.price_max),
    url: e.url, description: e.description, bookBy: e.book_by, splurge: e.splurge, splurgeReason: e.splurge_reason,
    weekStart: e.week_start, interested: byEvent.get(e.id) || { me: false, pt: false },
  })) };
  emit();
}

let refreshTimer, channel;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => loadAll().catch(report), 400);
}
function startLive() {
  if (channel) return;
  channel = sb.channel("bigsity-live");
  for (const table of ["restaurants", "ratings", "dishes", "photos", "members", "events", "event_interest"]) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, scheduleRefresh);
  }
  channel.subscribe();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && mode === "remote") scheduleRefresh(); });
}

async function enterRemote(session) {
  myId = session.user.id;
  myEmail = session.user.email || "";
  mode = "remote";
  if (!(await loadHousehold())) return "needs-household";
  await loadAll();
  startLive();
  return "ready";
}

// Signed in fine, but loading the list failed: flag it so the screen doesn't send people back to the form.
async function enterAfterAuth(session) {
  try { return await enterRemote(session); }
  catch (e) { const err = new Error(friendly(e)); err.afterAuth = true; throw err; }
}

// Optimistic change: update the screen now, roll back by reloading if the server says no.
function patchLocalState(id, patch) {
  state = { ...state, restaurants: state.restaurants.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now() } : r)) };
  emit();
}
async function guarded(fn) {
  try { return await fn(); } catch (err) { report(err); await loadAll().catch(() => {}); return null; }
}

function normalizeLocal(data) {
  return {
    id: newId(), name: "", cuisine: "", price: 0, hood: "", address: "", lat: null, lng: null, osmId: null,
    website: "", gmapsUrl: "", status: "want", ratings: { me: null, pt: null }, dishes: [], notes: "", visited: null,
    ...data, createdBy: store.me(), createdAt: now(), updatedAt: now(),
  };
}
const readOnly = () => { throw new Error("This is a view-only list."); };

// ---------- public interface ----------
export const store = {
  get: () => state,
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
  onError(f) { errorSubs.add(f); },
  get mode() { return mode; },
  get configured() { return configured; },

  // Start up. Returns "ready" | "signed-out" | "needs-household" | "shared".
  async init({ shareToken } = {}) {
    if (shareToken && configured) {
      mode = "shared";
      const { data, error } = await sb.rpc("get_shared_list", { p_token: shareToken });
      fail(error);
      if (!data) throw new Error("This link isn't active anymore. Ask for a new one.");
      const [a, b] = data.people || [];
      state = {
        version: 1,
        people: { me: { name: a?.name || "Person 1" }, pt: { name: b?.name || "Person 2" } },
        restaurants: (data.restaurants || []).map((r) => ({
          id: r.id, name: r.name, kind: r.kind, cuisine: r.cuisine, price: r.price, hood: r.hood, address: r.address,
          lat: r.lat, lng: r.lng, website: r.website, gmapsUrl: "", status: r.status, notes: "", visited: r.visited,
          createdAt: r.created_at, osmId: null,
          ratings: { me: r.ratings?.[a?.id] ?? null, pt: r.ratings?.[b?.id] ?? null },
          dishes: (r.dishes || []).map((d, i) => ({ id: String(i), name: d.name, note: d.note, by: d.by === a?.id ? "me" : "pt" })),
          photos: [],
        })),
      };
      const shared = (data.restaurants || []).flatMap((r) => (r.photos || []).map((p) => ({ ...p, restaurant_id: r.id })));
      attachPhotos(shared, (u) => (u === a?.id ? "me" : "pt")).catch((e) => console.warn(e));
      return "shared";
    }
    if (!configured) { mode = "local"; return "ready"; }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return "signed-out";
    return enterAfterAuth(session);
  },

  // ----- account -----
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(friendly(error));
    return enterAfterAuth(data.session);
  },
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) throw new Error(friendly(error));
    if (!data.session) throw new Error("Account made, but Supabase wants email confirmation. Turn off \"Confirm email\" (see the setup guide), then sign in.");
    return enterAfterAuth(data.session);
  },
  async signOut() { await sb.auth.signOut(); location.reload(); },
  async changePassword(password) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw new Error(friendly(error));
  },
  get email() { return myEmail; },

  // ----- the shared list -----
  // There's one shared list: signing in for the first time joins it (two people max).
  async joinTheList(name) {
    const { error } = await sb.rpc("join_bigsity", { p_name: name });
    if (error) throw new Error(friendly(error));
    await loadHousehold(); await loadAll(); startLive();
  },
  household: () => household && { inviteCode: household.invite_code, shareEnabled: household.share_enabled, shareToken: household.share_token, memberCount },
  async setSharing(on) {
    const { error } = await sb.from("households").update({ share_enabled: on }).eq("id", household.id);
    if (error) throw new Error(friendly(error));
    await loadHousehold();
  },
  async resetShareLink() {
    const { error } = await sb.rpc("reset_share_link");
    if (error) throw new Error(friendly(error));
    await loadHousehold();
  },

  // Places saved on this device before syncing was set up.
  localData: () => loadLocal(),
  clearLocal() {
    const old = localStorage.getItem(KEY);
    if (old) localStorage.setItem(KEY + ":moved-to-sync", old); // keep a copy, just in case
    localStorage.removeItem(KEY);
  },

  // ----- who am I (local mode only; signed-in mode is always "me") -----
  me: () => (mode !== "local" ? "me" : localStorage.getItem(ME_KEY) === "pt" ? "pt" : "me"),
  setMe(k) { localStorage.setItem(ME_KEY, k); emit(); },

  // ----- places -----
  async add(data) {
    if (mode === "shared") readOnly();
    if (mode === "local") {
      const r = normalizeLocal(data);
      state = { ...state, restaurants: [r, ...state.restaurants] };
      commitLocal();
      return r;
    }
    return guarded(async () => {
      const { data: row, error } = await sb.from("restaurants").insert({ ...toRow(data), household_id: household.id }).select("*, ratings(*), dishes(*)").single();
      fail(error);
      if (data.ratings?.me != null) {
        const { error: e2 } = await sb.from("ratings").insert({ restaurant_id: row.id, user_id: myId, value: data.ratings.me });
        fail(e2);
        row.ratings = [{ user_id: myId, value: data.ratings.me }];
      }
      const r = toApp(row);
      state = { ...state, restaurants: [r, ...state.restaurants] };
      emit();
      return r;
    });
  },

  async addMany(list) {
    if (mode === "shared") readOnly();
    if (mode === "local") {
      const rs = list.map(normalizeLocal);
      state = { ...state, restaurants: [...rs, ...state.restaurants] };
      commitLocal();
      return rs;
    }
    return guarded(async () => {
      const { data: rows, error } = await sb.from("restaurants").insert(list.map((d) => ({ ...toRow(d), household_id: household.id }))).select("id");
      fail(error);
      const ratings = [], dishes = [];
      rows.forEach((row, i) => {
        const d = list[i];
        if (d.ratings?.me != null) ratings.push({ restaurant_id: row.id, user_id: myId, value: d.ratings.me });
        for (const dish of d.dishes || []) dishes.push({ restaurant_id: row.id, name: dish.name, note: dish.note || "" });
      });
      if (ratings.length) fail((await sb.from("ratings").insert(ratings)).error);
      if (dishes.length) fail((await sb.from("dishes").insert(dishes)).error);
      await loadAll();
      return rows;
    });
  },

  async update(id, patch) {
    if (mode === "shared") readOnly();
    if (mode === "local") {
      state = { ...state, restaurants: state.restaurants.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now() } : r)) };
      return commitLocal();
    }
    patchLocalState(id, patch);
    return guarded(async () => {
      if ("ratings" in patch) {
        const v = patch.ratings.me;
        const q = v == null
          ? sb.from("ratings").delete().eq("restaurant_id", id).eq("user_id", myId)
          : sb.from("ratings").upsert({ restaurant_id: id, user_id: myId, value: v }, { onConflict: "restaurant_id,user_id" });
        fail((await q).error);
      }
      const row = toRow(patch);
      if (Object.keys(row).length) fail((await sb.from("restaurants").update(row).eq("id", id)).error);
    });
  },

  async remove(id) {
    if (mode === "shared") readOnly();
    const files = (state.restaurants.find((r) => r.id === id)?.photos || []).flatMap((p) => [p.path, p.thumb]);
    state = { ...state, restaurants: state.restaurants.filter((r) => r.id !== id) };
    if (mode === "local") return commitLocal();
    emit();
    return guarded(async () => {
      fail((await sb.from("restaurants").delete().eq("id", id)).error);
      if (files.length) await sb.storage.from("photos").remove(files).catch(() => {});
    });
  },

  // ----- photos -----
  get photosAvailable() { return mode === "remote" && photosReady; },
  async addPhoto(id, file) {
    if (mode !== "remote") throw new Error(mode === "shared" ? "This is a view-only list." : "Photos need you to be signed in.");
    if (!photosReady) throw new Error("Photos aren't set up in the database yet: run supabase/photos.sql in the Supabase SQL Editor.");
    const { full, thumb } = await preparePhoto(file);
    const base = `${household.id}/${id}/${newId()}`;
    const path = `${base}.jpg`, thumbPath = `${base}-t.jpg`;
    const bucket = sb.storage.from("photos");
    const opts = { contentType: "image/jpeg", cacheControl: "31536000", upsert: false };
    const up = await Promise.all([bucket.upload(path, full, opts), bucket.upload(thumbPath, thumb, opts)]);
    const upErr = up.find((x) => x.error)?.error;
    const { error } = upErr ? { error: upErr } : await sb.from("photos").insert({ restaurant_id: id, path, thumb_path: thumbPath });
    if (error) {
      await bucket.remove([path, thumbPath]).catch(() => {});
      throw new Error(friendly(error));
    }
    // Show it straight away from the file in hand; the signed link comes with the next load.
    const local = { id: path, path, thumb: thumbPath, by: "me", at: now(), url: URL.createObjectURL(full), thumbUrl: URL.createObjectURL(thumb) };
    patchLocalState(id, { photos: [local, ...(state.restaurants.find((r) => r.id === id)?.photos || [])] });
    loadPhotos().catch(() => {});
  },
  async removePhoto(id, photoId) {
    if (mode !== "remote") readOnly();
    const r = state.restaurants.find((x) => x.id === id);
    const ph = r?.photos.find((p) => p.id === photoId);
    if (!ph) return;
    patchLocalState(id, { photos: r.photos.filter((p) => p.id !== photoId) });
    return guarded(async () => {
      fail((await sb.from("photos").delete().eq("path", ph.path)).error);
      await sb.storage.from("photos").remove([ph.path, ph.thumb]).catch(() => {});
    });
  },

  async addDish(id, { name, note }) {
    if (mode === "shared") readOnly();
    const r = state.restaurants.find((x) => x.id === id);
    if (!r) return;
    if (mode === "local") return store.update(id, { dishes: [...r.dishes, { id: newId(), name, note, by: store.me(), at: now() }] });
    return guarded(async () => {
      const { data: d, error } = await sb.from("dishes").insert({ restaurant_id: id, name, note }).select().single();
      fail(error);
      patchLocalState(id, { dishes: [...r.dishes, { id: d.id, name: d.name, note: d.note, by: "me", at: d.created_at }] });
    });
  },

  async removeDish(id, dishId) {
    if (mode === "shared") readOnly();
    const r = state.restaurants.find((x) => x.id === id);
    if (!r) return;
    if (mode === "local") return store.update(id, { dishes: r.dishes.filter((d) => d.id !== dishId) });
    patchLocalState(id, { dishes: r.dishes.filter((d) => d.id !== dishId) });
    return guarded(async () => fail((await sb.from("dishes").delete().eq("id", dishId)).error));
  },

  // ----- events -----
  async toggleInterest(eventId) {
    if (mode !== "remote") readOnly();
    const ev = (state.events || []).find((e) => e.id === eventId);
    if (!ev) return;
    const on = !ev.interested.me;
    state = { ...state, events: state.events.map((e) => (e.id === eventId ? { ...e, interested: { ...e.interested, me: on } } : e)) };
    emit();
    return guarded(async () => {
      const q = on
        ? sb.from("event_interest").insert({ event_id: eventId, user_id: myId })
        : sb.from("event_interest").delete().eq("event_id", eventId).eq("user_id", myId);
      fail((await q).error);
    });
  },
  // Remember which events got added to a calendar (the weekly search learns from this). Never blocks the user.
  logCalendarAdd(eventId, app) {
    if (mode !== "remote") return;
    sb.from("event_calendar_adds").insert({ event_id: eventId, user_id: myId, app: String(app || "").slice(0, 20) })
      .then(({ error }) => { if (error) console.warn("calendar add not logged:", error.message); });
  },
  async setCalendarEmail(email) {
    if (mode !== "remote") readOnly();
    const v = String(email || "").trim().slice(0, 200);
    state = { ...state, people: { ...state.people, me: { ...state.people.me, calendarEmail: v } } };
    emit();
    return guarded(async () => fail((await sb.from("members").update({ calendar_email: v }).eq("user_id", myId)).error));
  },

  async setPeople(people) {
    if (mode === "local") { state = { ...state, people }; return commitLocal(); }
    if (mode === "shared") readOnly();
    const name = String(people.me?.name || "").trim().slice(0, 40);
    state = { ...state, people: { ...state.people, me: { ...state.people.me, name } } };
    emit();
    return guarded(async () => fail((await sb.from("members").update({ display_name: name }).eq("user_id", myId)).error));
  },

  // Restore a backup file. Signed in, it adds the places to the shared list instead of replacing it.
  async replaceAll(data) {
    if (!data || !Array.isArray(data.restaurants)) throw new Error("That file isn't a bigSity backup.");
    if (mode === "local") { state = { ...blank(), ...data }; return commitLocal(); }
    return store.addMany(data.restaurants.map(stripIds));
  },

  async clear() {
    if (mode !== "local") throw new Error("Signed in, places are deleted one at a time.");
    state = blank();
    commitLocal();
  },
};

// Drop ids/timestamps from local records before sending them to the database.
export function stripIds(r) {
  const { id, createdAt, updatedAt, createdBy, ...rest } = r;
  return rest;
}
