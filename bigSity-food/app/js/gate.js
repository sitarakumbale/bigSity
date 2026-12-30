// Full-screen steps shown before the app: sign in, start or join a list,
// and offer to move places saved on this device into the shared list.

import { store, stripIds } from "./store.js";
import { esc } from "./ui.js";

const gate = () => document.getElementById("gate");

function show(html) {
  const el = gate();
  el.innerHTML = `<div class="gate-card"><div class="gate-brand h">bigSity</div>${html}</div>`;
  el.hidden = false;
  el.querySelector("input")?.focus();
  return el;
}
function hide() { gate().hidden = true; gate().innerHTML = ""; }
function busy(btn, on, label) {
  btn.disabled = on;
  if (label) btn.textContent = label;
}
function setError(el, msg) {
  const e = el.querySelector(".gate-error");
  e.textContent = msg || "";
  e.hidden = !msg;
}

export function showMessage(title, text, { signOut = false } = {}) {
  const el = show(`<h1 class="h">${esc(title)}</h1><p class="meta">${esc(text)}</p><button class="btn primary block" id="retry">Try again</button>
    ${signOut ? '<button class="btn block" id="out">Sign out</button>' : ""}`);
  el.querySelector("#retry").onclick = () => location.reload();
  el.querySelector("#out")?.addEventListener("click", () => store.signOut());
}

// Resolves once the app can start.
export function runGate(status) {
  return new Promise((done) => {
    const finish = async () => { await offerMove(); hide(); done(); };
    if (status === "signed-out") signIn(async (next) => (next === "ready" ? finish() : chooseList(finish)));
    else if (status === "needs-household") chooseList(finish);
    else finish();
  });
}

function signIn(next) {
  let creating = false;
  const draw = () => {
    const el = show(`
      <h1 class="h">${creating ? "Create your account" : "Sign in"}</h1>
      <p class="meta">${creating ? "One account each for you and your partner. You'll stay signed in on this phone." : "Welcome back."}</p>
      <form class="form" id="auth">
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>Password</span><input name="pw" type="password" minlength="6" required
          autocomplete="${creating ? "new-password" : "current-password"}" placeholder="${creating ? "At least 6 characters" : ""}"></label>
        <p class="gate-error" hidden></p>
        <button class="btn primary block">${creating ? "Create account" : "Sign in"}</button>
      </form>
      <button class="link gate-switch" id="switch">${creating ? "Already have an account? Sign in" : "New here? Create an account"}</button>`);
    el.querySelector("#switch").onclick = () => { creating = !creating; draw(); };
    el.querySelector("#auth").onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), btn = e.target.querySelector("button");
      busy(btn, true, creating ? "Creating…" : "Signing in…");
      setError(el, "");
      try {
        const email = String(fd.get("email")).trim(), pw = String(fd.get("pw"));
        next(await (creating ? store.signUp(email, pw) : store.signIn(email, pw)));
      } catch (err) {
        if (err.afterAuth) return showMessage("Almost there", err.message, { signOut: true });
        setError(el, err.message);
        busy(btn, false, creating ? "Create account" : "Sign in");
      }
    };
  };
  draw();
}

function chooseList(next) {
  const el = show(`
    <h1 class="h">Welcome!</h1>
    <form class="form" id="who"><label class="field"><span>1. Your first name</span><input name="name" maxlength="40" required autocomplete="given-name" enterkeyhint="done"></label></form>
    <p class="gate-step">2. Then choose one:</p>
    <div class="gate-choices">
      <button class="gate-choice" data-c="new"><b>Start a new list</b><span class="meta">You'll get a code to send your partner.</span></button>
      <button class="gate-choice" data-c="join"><b>Join a list</b><span class="meta">Your partner already started one and sent you a code.</span></button>
    </div>
    <form class="form" id="joinform" hidden><label class="field"><span>Invite code</span><input name="code" maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="e.g. 7F3K9Q"></label>
      <button class="btn primary block">Join</button></form>
    <p class="gate-error" hidden></p>`);
  // Pressing Go/Return on a phone keyboard must not reload the page (that wiped the name).
  el.querySelector("#who").addEventListener("submit", (e) => {
    e.preventDefault();
    el.querySelector("[name=name]").blur();
    if (nameOk()) { setError(el, ""); el.querySelector(".gate-step").classList.add("nudge"); }
  });
  const nameOk = () => {
    const name = String(el.querySelector("[name=name]").value).trim();
    if (!name) { setError(el, "Add your first name first."); el.querySelector("[name=name]").focus(); }
    return name;
  };
  el.querySelector('[data-c="new"]').onclick = async (e) => {
    const name = nameOk(); if (!name) return;
    const btn = e.currentTarget; busy(btn, true);
    try {
      await store.createHousehold(name);
      showInvite(next);
    } catch (err) { setError(el, err.message); busy(btn, false); }
  };
  el.querySelector('[data-c="join"]').onclick = () => {
    el.querySelector("#joinform").hidden = false;
    el.querySelector("[name=code]").focus();
  };
  el.querySelector("#joinform").onsubmit = async (e) => {
    e.preventDefault();
    const name = nameOk(); if (!name) return;
    const code = String(new FormData(e.target).get("code")).trim();
    if (!code) return setError(el, "Enter the code your partner sent you.");
    const btn = e.target.querySelector("button"); busy(btn, true, "Joining…");
    try { await store.joinHousehold(code, name); next(); }
    catch (err) { setError(el, err.message); busy(btn, false, "Join"); }
  };
}

function showInvite(next) {
  const code = store.household().inviteCode;
  const el = show(`
    <h1 class="h">Your list is ready</h1>
    <p class="meta">Send this code to your partner. They create their own account in bigSity, choose <b>Join a list</b>, and type it in.</p>
    <div class="codebox big"><span class="code">${esc(code)}</span><button class="btn small" id="copy">Copy</button></div>
    <p class="meta">You can find it again later in Settings.</p>
    <button class="btn primary block" id="go">Continue</button>`);
  el.querySelector("#copy").onclick = async () => {
    try { await navigator.clipboard.writeText(code); el.querySelector("#copy").textContent = "Copied"; } catch { /* ignore */ }
  };
  el.querySelector("#go").onclick = () => next();
}

// Places saved on this device before signing in can be added to the shared list.
function offerMove() {
  const local = store.localData().restaurants;
  if (!local.length) return Promise.resolve();
  return new Promise((resolve) => {
    const el = show(`
      <h1 class="h">Bring your saved places?</h1>
      <p class="meta">This device has <b>${local.length}</b> place${local.length === 1 ? "" : "s"} saved from before you signed in. Add ${local.length === 1 ? "it" : "them"} to your shared list?</p>
      <p class="meta">Your own ratings and all dishes come along. Ratings saved for your partner on this device don't, since they'll add their own.</p>
      <p class="gate-error" hidden></p>
      <button class="btn primary block" id="move">Add them</button>
      <button class="btn block" id="skip">Not now</button>`);
    el.querySelector("#move").onclick = async (e) => {
      busy(e.currentTarget, true, "Adding…");
      try {
        const me = localStorage.getItem("bigsity:me") === "pt" ? "pt" : "me";
        const added = await store.addMany(local.map((r) => ({ ...stripIds(r), ratings: { me: r.ratings?.[me] ?? null } })));
        if (!added) throw new Error("Couldn't add them just now. Your places are still saved here, so try again.");
        store.clearLocal();
        resolve();
      } catch (err) { setError(el, err.message); busy(e.currentTarget, false, "Add them"); }
    };
    el.querySelector("#skip").onclick = () => resolve();
  });
}
