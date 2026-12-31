// TEST ONLY: a tiny in-browser stand-in for Supabase, used by tools/make_test_app.py.
// Mimics the bits of supabase-js bigSity uses, and enforces the same "who can see/change what"
// rules as supabase/schema.sql, so the app's sync code can be exercised without a real project.
(function () {
  const DB_KEY = "mockdb", SESSION_KEY = "mock-session";
  const load = () => JSON.parse(localStorage.getItem(DB_KEY) || "null") ||
    { users: [], households: [], members: [], restaurants: [], ratings: [], dishes: [], events: [], event_interest: [] };
  const _load = load;
  const loadFull = () => { const db = _load(); for (const k of ["users", "households", "members", "restaurants", "ratings", "dishes", "photos", "events", "event_interest", "event_calendar_adds"]) db[k] ||= []; return db; };
  const save = (db) => localStorage.setItem(DB_KEY, JSON.stringify(db));
  const uuid = () => crypto.randomUUID();
  const nowIso = () => new Date().toISOString();
  const session = () => JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  const uid = () => session()?.user.id || null;
  const myHH = (db) => db.members.find((m) => m.user_id === uid())?.household_id || null;
  const err = (message) => ({ data: null, error: { message } });

  function visible(db, table) {
    const hh = myHH(db);
    const rids = new Set(db.restaurants.filter((r) => r.household_id === hh).map((r) => r.id));
    db.events ||= []; db.event_interest ||= [];
    const eids = new Set(db.events.filter((e) => e.household_id === hh).map((e) => e.id));
    return {
      events: () => db.events.filter((e) => e.household_id === hh),
      event_interest: () => db.event_interest.filter((x) => eids.has(x.event_id)),
      event_calendar_adds: () => (db.event_calendar_adds || []).filter((x) => eids.has(x.event_id)),
      households: () => db.households.filter((h) => h.id === hh),
      members: () => db.members.filter((m) => m.household_id === hh),
      restaurants: () => db.restaurants.filter((r) => r.household_id === hh),
      ratings: () => db.ratings.filter((r) => rids.has(r.restaurant_id)),
      dishes: () => db.dishes.filter((d) => rids.has(d.restaurant_id)),
      photos: () => db.photos.filter((d) => rids.has(d.restaurant_id)),
    }[table]();
  }

  class Query {
    constructor(table) { Object.assign(this, { table, op: "select", filters: [], want: null, one: false, maybe: false }); }
    select(cols = "*") { if (this.op === "select") this.cols = cols; else this.want = cols; return this; }
    insert(p) { this.op = "insert"; this.payload = p; return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    upsert(p) { this.op = "upsert"; this.payload = p; return this; }
    delete() { this.op = "delete"; return this; }
    eq(c, v) { this.filters.push([c, v]); return this; }
    gte(c, v) { this.ranges = [...(this.ranges || []), [c, v]]; return this; }
    order(c, o) { this.orderBy = [c, o?.ascending !== false]; return this; }
    single() { this.one = true; return this; }
    maybeSingle() { this.maybe = true; return this; }
    then(ok, bad) { return new Promise((r) => setTimeout(() => r(this.run()), 15)).then(ok, bad); }

    embed(db, rows) {
      if (this.table !== "restaurants" || !/ratings|dishes/.test(this.cols || this.want || "")) return rows;
      return rows.map((r) => ({ ...r, ratings: db.ratings.filter((x) => x.restaurant_id === r.id), dishes: db.dishes.filter((d) => d.restaurant_id === r.id) }));
    }
    finish(db, rows) {
      rows = this.embed(db, rows);
      if (this.orderBy) { const [c, asc] = this.orderBy; rows = rows.slice().sort((a, b) => (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)); }
      if (this.one) return rows.length === 1 ? { data: rows[0], error: null } : err("Expected one row");
      if (this.maybe) return { data: rows[0] || null, error: null };
      return { data: rows, error: null };
    }
    run() {
      const db = loadFull(), me = uid(), hh = myHH(db), t = this.table;
      if (!me) return err("Not signed in");
      const match = (row) => this.filters.every(([c, v]) => row[c] === v) && (this.ranges || []).every(([c, v]) => row[c] >= v);
      const inHH = (rid) => db.restaurants.some((r) => r.id === rid && r.household_id === hh);
      if (this.op === "select") return this.finish(db, visible(db, t).filter(match));
      if (this.op === "insert" || this.op === "upsert") {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const out = [];
        for (const p of list) {
          let row = { ...p };
          if (t === "restaurants") {
            if (row.household_id !== hh) return err("new row violates row-level security policy");
            row = { id: uuid(), kind: "restaurant", cuisine: "", price: 0, hood: "", address: "", lat: null, lng: null, osm_id: null, website: "", gmaps_url: "", status: "want", notes: "", visited: null, created_by: me, created_at: nowIso(), updated_at: nowIso(), ...row };
          }
          if (t === "ratings") {
            row.user_id ??= me;
            if (row.user_id !== me || !inHH(row.restaurant_id)) return err("new row violates row-level security policy");
            if (!(row.value >= 0.5 && row.value <= 5 && row.value * 2 === Math.floor(row.value * 2))) return err("ratings_value_check");
            const i = db.ratings.findIndex((x) => x.restaurant_id === row.restaurant_id && x.user_id === row.user_id);
            if (i >= 0) { if (this.op !== "upsert") return err("duplicate key"); db.ratings[i] = { ...db.ratings[i], ...row, updated_at: nowIso() }; out.push(db.ratings[i]); continue; }
            row.updated_at = nowIso();
          }
          if (t === "dishes") {
            row = { id: uuid(), note: "", added_by: me, created_at: nowIso(), ...row };
            if (row.added_by !== me || !inHH(row.restaurant_id)) return err("new row violates row-level security policy");
          }
          if (t === "photos") {
            row = { id: uuid(), added_by: me, created_at: nowIso(), ...row };
            const pre = `${hh}/${row.restaurant_id}/`;
            if (row.added_by !== me || !inHH(row.restaurant_id) || !row.path.startsWith(pre) || !row.thumb_path.startsWith(pre)) return err("new row violates row-level security policy");
          }
          if (t === "event_calendar_adds") { row.user_id ??= me; row.created_at = nowIso(); }
          if (t === "event_interest") {
            row.user_id ??= me;
            if (row.user_id !== me || !db.events.some((e) => e.id === row.event_id && e.household_id === hh)) return err("new row violates row-level security policy");
            row.created_at = nowIso();
          }
          if (t === "members" || t === "households" || t === "events") return err("permission denied");
          db[t].push(row); out.push(row);
        }
        save(db);
        return this.finish(db, out);
      }
      if (this.op === "update") {
        if (t === "members" && Object.keys(this.payload).some((k) => !["display_name", "calendar_email"].includes(k))) return err("permission denied");
        if (t === "households" && Object.keys(this.payload).some((k) => k !== "share_enabled")) return err("permission denied");
        if (t === "dishes") return err("permission denied");
        const rows = visible(db, t).filter(match).filter((r) => (t === "members" ? r.user_id === me : t === "ratings" ? r.user_id === me : true));
        rows.forEach((r) => Object.assign(r, this.payload, t === "restaurants" ? { updated_at: nowIso() } : {}));
        save(db);
        return { data: null, error: null };
      }
      if (this.op === "delete") {
        if (t === "events") return err("permission denied");
        const rows = new Set(visible(db, t).filter(match).filter((r) => (t === "ratings" || t === "event_interest" ? r.user_id === me : t === "dishes" ? r.added_by === me : true)));
        db[t] = db[t].filter((r) => !rows.has(r));
        if (t === "restaurants") { const ids = new Set([...rows].map((r) => r.id)); db.ratings = db.ratings.filter((x) => !ids.has(x.restaurant_id)); db.dishes = db.dishes.filter((x) => !ids.has(x.restaurant_id)); db.photos = db.photos.filter((x) => !ids.has(x.restaurant_id)); }
        save(db);
        return { data: null, error: null };
      }
    }
  }

  const rpcs = {
    create_household(db, { p_name }) {
      if (db.members.some((m) => m.user_id === uid())) return err("You already have a list.");
      const h = { id: uuid(), invite_code: Math.random().toString(36).slice(2, 8).toUpperCase(), share_token: uuid(), share_enabled: false, created_at: nowIso() };
      db.households.push(h); db.members.push({ household_id: h.id, user_id: uid(), display_name: p_name, joined_at: nowIso() });
      return { data: h.id, error: null };
    },
    join_household(db, { p_code, p_name }) {
      if (db.members.some((m) => m.user_id === uid())) return err("You already have a list.");
      const h = db.households.find((x) => x.invite_code === String(p_code).trim().toUpperCase());
      if (!h) return err("That invite code didn't match a list.");
      if (db.members.filter((m) => m.household_id === h.id).length >= 2) return err("That list already has two people.");
      db.members.push({ household_id: h.id, user_id: uid(), display_name: p_name, joined_at: nowIso() });
      return { data: h.id, error: null };
    },
    join_bigsity(db, { p_name }) {
      const mine = db.members.find((m) => m.user_id === uid());
      if (mine) { if (p_name && p_name.trim()) mine.display_name = p_name.trim(); return { data: mine.household_id, error: null }; }
      const count = (h) => db.members.filter((m) => m.household_id === h.id).length;
      let h = db.households.slice().sort((a, b) => count(b) - count(a) || (a.created_at > b.created_at ? 1 : -1))[0];
      if (!h) { h = { id: uuid(), invite_code: "", share_token: uuid(), share_enabled: false, created_at: nowIso() }; db.households.push(h); }
      else if (count(h) >= 2) return err("This bigSity already has two people.");
      db.members.push({ household_id: h.id, user_id: uid(), display_name: p_name, joined_at: nowIso() });
      return { data: h.id, error: null };
    },
    reset_share_link(db) { const h = db.households.find((x) => x.id === myHH(db)); h.share_token = uuid(); return { data: h.share_token, error: null }; },
    get_shared_list(db, { p_token }) {
      const h = db.households.find((x) => x.share_token === p_token && x.share_enabled);
      if (!h) return { data: null, error: null };
      const people = db.members.filter((m) => m.household_id === h.id).sort((a, b) => (a.joined_at > b.joined_at ? 1 : -1)).map((m) => ({ id: m.user_id, name: m.display_name }));
      const restaurants = db.restaurants.filter((r) => r.household_id === h.id).map((r) => ({
        id: r.id, name: r.name, kind: r.kind, cuisine: r.cuisine, price: r.price, hood: r.hood, address: r.address, lat: r.lat, lng: r.lng,
        website: r.website, status: r.status, visited: r.visited, created_at: r.created_at,
        ratings: Object.fromEntries(db.ratings.filter((x) => x.restaurant_id === r.id).map((x) => [x.user_id, x.value])),
        dishes: db.dishes.filter((d) => d.restaurant_id === r.id).map((d) => ({ name: d.name, note: d.note, by: d.added_by })),
        photos: (db.photos || []).filter((x) => x.restaurant_id === r.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map((x) => ({ path: x.path, thumb: x.thumb_path, by: x.added_by, at: x.created_at })),
      }));
      return { data: { people, restaurants }, error: null };
    },
  };

  window.supabase = {
    createClient() {
      return {
        auth: {
          async getSession() { return { data: { session: session() }, error: null }; },
          async signUp({ email, password }) {
            const db = load();
            if (db.users.some((u) => u.email === email)) return { data: {}, error: { message: "User already registered" } };
            if (password.length < 6) return { data: {}, error: { message: "Password should be at least 6 characters." } };
            const user = { id: uuid(), email, password }; db.users.push(user); save(db);
            const s = { user: { id: user.id, email } }; localStorage.setItem(SESSION_KEY, JSON.stringify(s));
            return { data: { session: s, user: s.user }, error: null };
          },
          async signInWithPassword({ email, password }) {
            const u = load().users.find((x) => x.email === email && x.password === password);
            if (!u) return { data: {}, error: { message: "Invalid login credentials" } };
            const s = { user: { id: u.id, email } }; localStorage.setItem(SESSION_KEY, JSON.stringify(s));
            return { data: { session: s, user: s.user }, error: null };
          },
          async signOut() { localStorage.removeItem(SESSION_KEY); return { error: null }; },
          async updateUser({ password }) {
            if (!session()) return { data: {}, error: { message: "Not signed in" } };
            if (!password || password.length < 6) return { data: {}, error: { message: "Password should be at least 6 characters." } };
            const db = load(); db.users.find((x) => x.id === uid()).password = password; save(db);
            return { data: { user: session().user }, error: null };
          },
        },
        from: (t) => new Query(t),
        async rpc(name, args = {}) {
          const db = loadFull();
          if (name !== "get_shared_list" && !uid()) return err("Please sign in first.");
          const res = rpcs[name](db, args); save(db); return res;
        },
        // Storage: files kept as data URLs in localStorage (test photos only). Same folder rules as photos.sql.
        storage: {
          from() {
            const FILES = "mockfiles";
            const files = () => JSON.parse(localStorage.getItem(FILES) || "{}");
            const canSee = (path) => {
              const db = loadFull(), hh = path.split("/")[0];
              return uid() ? myHH(db) === hh : db.households.some((h) => h.id === hh && h.share_enabled);
            };
            return {
              async upload(path, blob) {
                if (!uid() || myHH(loadFull()) !== path.split("/")[0]) return { data: null, error: { message: "new row violates row-level security policy" } };
                const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
                const f = files();
                if (f[path]) return { data: null, error: { message: "The resource already exists" } };
                f[path] = data;
                localStorage.setItem(FILES, JSON.stringify(f));
                window.__mockUploads = (window.__mockUploads || []).concat({ path, size: blob.size });
                return { data: { path }, error: null };
              },
              async createSignedUrls(paths) {
                const f = files();
                return { data: paths.map((p) => (f[p] && canSee(p) ? { path: p, signedUrl: f[p], error: null } : { path: p, signedUrl: null, error: "Object not found" })), error: null };
              },
              async remove(paths) {
                const f = files();
                for (const p of paths) if (uid() && myHH(loadFull()) === p.split("/")[0]) delete f[p];
                localStorage.setItem(FILES, JSON.stringify(f));
                return { data: paths, error: null };
              },
            };
          },
        },
        channel() { const ch = { on: () => ch, subscribe: () => ch }; return ch; },
      };
    },
  };
})();
