import { museRequest, seats, text } from "./text.js";

// --- small helpers. Everything assistants wrote goes in as text, never as HTML. ---

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
    else if (name === "class") el.className = value;
    else if (name in el && name !== "list") el[name] = value;
    else el.setAttribute(name, value === true ? "" : value);
  }
  el.append(...children.flat(2).filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}
/** Our own wording only: turns **word** into bold. */
const rich = (words) => words.split("**").map((part, i) => (i % 2 ? h("b", {}, part) : part));
/** Redraws a part only when what it shows has changed, so typing and open sections are left alone. */
function draw(el, value, build) {
  const now = JSON.stringify(value);
  if (el.shown === now) return;
  el.shown = now;
  el.replaceChildren(...[build()].flat().filter(Boolean));
}
const face = (id, size = "") => h("img", { class: `face ${size} ${id}`, src: `/avatars/${id}.webp`, alt: "", width: 72, height: 72 });
const scene = (name, cls = "") => h("img", { class: `scene ${cls}`, src: `/art/${name}.webp`, alt: "", width: 1200, height: 800 });
const button = (label, onclick, cls = "") => h("button", { type: "button", class: cls, onclick }, label);

let lang = localStorage.getItem("lang") ?? (navigator.language.startsWith("ko") ? "ko" : "en");
let t = text[lang];
const app = document.getElementById("app");
const toastEl = document.getElementById("toast");
let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.className = "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = ""; }, 3200);
}

async function call(action, body) {
  const response = await fetch(`/api/${action}`, body === undefined ? {} :
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({ error: "failed" }));
  if (result.error === "signed-out") { start(); throw new Error("signed-out"); }
  return result;
}
/** Runs a button's work once at a time and says so if it fails. */
async function act(el, work) {
  if (el.disabled) return;
  el.disabled = true;
  try { await work(); } catch (error) { if (error.message !== "signed-out") toast(t.failed); } finally { el.disabled = false; }
}

/** `words` may be a promise: Safari only allows copying if the write starts during the click. */
async function copy(words) {
  const ready = Promise.resolve(words);
  try {
    if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ "text/plain": ready.then((w) => new Blob([w], { type: "text/plain" })) })]);
    else await navigator.clipboard.writeText(await ready);
    toast(t.copied);
  } catch {
    const box = h("textarea", { readOnly: true, rows: 3, value: await ready, onfocus: () => box.select() });
    dialog(t.copyByHand, box);
  }
}

function dialog(title, body, action, dismiss = action ? t.cancel : t.close) {
  const el = h("dialog", { onclose: () => el.remove(), onclick: (e) => { if (e.target === el) el.close(); } },
    h("h2", {}, title), typeof body === "string" ? h("p", {}, body) : body,
    h("div", { class: "row end" }, button(dismiss, () => el.close(), "quiet"),
      action && button(action.label, (e) => act(e.target, async () => { if (await action.run() !== false) el.close(); }), "main")));
  document.body.append(el);
  el.showModal();
}

const ago = (time) => {
  const minutes = Math.round((time - Date.now()) / 60_000);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  return minutes > -1 ? t.now : minutes > -60 ? format.format(minutes, "minute") : minutes > -1440 ? format.format(Math.round(minutes / 60), "hour")
    : format.format(Math.round(minutes / 1440), "day");
};
const langButton = () => button(t.otherLang, () => {
  lang = lang === "ko" ? "en" : "ko";
  localStorage.setItem("lang", lang);
  t = text[lang];
  start();
}, "quiet");

// --- signing in ---

function gate(...children) {
  app.replaceChildren(h("main", { class: "gate" }, scene("meeting"), h("h1", {}, "MoaChat"), h("p", { class: "tagline" }, t.tagline), ...children, langButton()));
}
function showSetup() {
  gate(h("section", { class: "card" }, h("h2", {}, t.setupTitle), h("ol", {}, t.setupSteps.map((step) => h("li", {}, step)))));
}
function showSignIn() {
  const error = h("p", { class: "error", role: "alert" });
  const password = h("input", { type: "password", autocomplete: "current-password", required: true, "aria-label": t.password, placeholder: t.password });
  const submit = h("button", { class: "main" }, t.signIn);
  gate(h("form", { class: "signin", onsubmit: (e) => {
    e.preventDefault();
    act(submit, async () => {
      const result = await call("login", { password: password.value });
      if (!result.error) return start();
      error.textContent = passwordError(result.error);
      password.select();
    });
  } }, password, submit, h("p", { class: "note" }, t.firstTime), error));
  password.focus();
}
const passwordError = (error) => ({ "too-many-tries": t.tooMany, locked: t.locked, "too-short": t.tooShort })[error] ?? t.wrongPassword;
function showPasswordChange() {
  const field = (label, autocomplete) => h("input", { type: "password", autocomplete, maxLength: 500, "aria-label": label, placeholder: label });
  const [current, next, again] = [field(t.currentPassword, "current-password"), field(t.newPassword, "new-password"), field(t.newAgain, "new-password")];
  const error = h("p", { class: "error", role: "alert" });
  const enter = (e) => { if (e.key === "Enter") e.target.closest("dialog").querySelector(".main").click(); };
  const form = h("form", { class: "fields", onsubmit: (e) => e.preventDefault(), onkeydown: enter }, current, next, again, h("p", { class: "note" }, t.passwordNote), error);
  dialog(t.changePassword, form, { label: t.changePassword, run: async () => {
    error.textContent = next.value.length < 4 ? t.tooShort : next.value !== again.value ? t.notSame : "";
    if (error.textContent) return false;
    const result = await call("password", { current: current.value, next: next.value });
    if (result.error) { error.textContent = passwordError(result.error); return false; }
    toast(t.passwordDone);
  } });
}

// --- the two tabs ---

let state;
let tab;
let views;

function shell() {
  const tabs = { meeting: button(t.tabMeeting, () => show("meeting")), seats: button(t.tabSeats, () => show("seats")) };
  for (const el of Object.values(tabs)) el.setAttribute("role", "tab");
  const panels = { meeting: h("section", { role: "tabpanel" }), seats: h("section", { role: "tabpanel" }) };
  const offline = h("p", { class: "offline", role: "status", hidden: true }, t.offline);
  views = { tabs, panels, offline, meeting: meetingView(), seats: seatsView() };
  panels.meeting.append(views.meeting.el);
  panels.seats.append(views.seats.el);
  app.replaceChildren(
    h("header", {}, h("div", { class: "brand" }, h("span", { class: "faces" }, Object.keys(seats).map((id) => face(id, "small"))), h("strong", {}, "MoaChat")),
      h("nav", { role: "tablist" }, tabs.meeting, tabs.seats),
      h("div", { class: "row" }, langButton(), button(t.password, showPasswordChange, "quiet"), button(t.signOut, async () => { await call("logout", {}); start(); }, "quiet"))),
    offline, h("main", {}, panels.meeting, panels.seats));
}
function show(name) {
  tab = name;
  for (const id of ["meeting", "seats"]) {
    views.tabs[id].setAttribute("aria-selected", id === name);
    views.panels[id].hidden = id !== name;
  }
}

function seatsView() {
  const cards = Object.fromEntries(Object.keys(seats).map((id) => [id, h("article", { class: "card seat" })]));
  const count = h("p", { class: "count" });
  const grid = h("div", { class: "grid" }, Object.values(cards));
  const el = h("div", {}, h("div", { class: "intro" }, h("div", {}, h("h1", {}, t.tabSeats), count, h("p", { class: "lead" }, t.seatsIntro)), scene("connect")),
    grid);
  const link = (id) => call("link", { seat: id });
  const reset = (id) => dialog(t.resetTitle(seats[id].name), t.resetBody, { label: t.resetDo, run: async () => {
    const result = await call("rotate", { seat: id });
    if (result.error) throw new Error(result.error);
    await refresh();
    toast(t.resetDone);
  } });
  const build = (seat) => {
    const { id } = seat;
    const about = seats[id];
    const on = !!seat.connectedAt;
    const copies = id === "muse"
      ? [button(t.copyRequest, () => copy(museRequest(location.origin)), on ? "" : "main"), button(t.copyKey, () => copy(link(id).then((r) => r.key)))]
      : [button(t.copyAddress, () => copy(link(id).then((r) => r.url)), on ? "" : "main")];
    const guide = [h("ol", {}, t.steps[id].map((step) => h("li", {}, rich(step)))), t.notes[id] && h("p", { class: "note" }, t.notes[id]),
      h("div", { class: "row actions" }, copies, h("a", { class: "button", href: about.home, target: "_blank", rel: "noreferrer" }, t.open(about.app)))];
    return [
      h("div", { class: "who" }, face(id), h("div", {}, h("h2", {}, about.name), h("p", {}, about.maker)),
        h("span", { class: on ? "pill on" : "pill" }, on ? t.connected : t.notConnected)),
      on ? [h("p", { class: "note" }, t.seen(ago(seat.lastSeen))), h("details", {}, h("summary", {}, t.howAgain), guide)] : guide,
      h("button", { type: "button", class: "link", onclick: () => reset(id) }, t.reset),
    ].flat();
  };
  return { el, update() {
    const on = state.seats.filter((seat) => seat.connectedAt).length;
    count.textContent = t.count(on);
    grid.classList.toggle("even", on === 0 || on === state.seats.length);
    for (const seat of state.seats) draw(cards[seat.id], [!!seat.connectedAt, seat.lastSeen && ago(seat.lastSeen)], () => build(seat));
  } };
}

function meetingView() {
  const el = h("div");
  const current = h("div");
  const past = h("div");
  el.append(current, past);
  let live;
  return { el, update() {
    const key = state.meeting ? state.meeting.id : "new";
    if (live?.key !== key) {
      live = { key, ...(state.meeting ? openMeeting(state.meeting) : newMeeting()) };
      current.replaceChildren(live.el);
    }
    live.update();
    draw(past, state.history, pastMeetings);
  } };
}

function newMeeting() {
  const agenda = h("textarea", { id: "agenda", rows: 3, maxLength: 1000, placeholder: t.agendaHint });
  const conditions = h("textarea", { id: "conditions", rows: 2, placeholder: t.conditionsHint });
  const error = h("p", { class: "error", role: "alert" });
  const chosen = {}; // only what the owner changed by hand; otherwise connected assistants join
  const joins = (seat) => chosen[seat.id] ?? !!seat.connectedAt;
  const people = h("div", { class: "people" });
  const submit = h("button", { class: "main" }, t.openMeeting);
  const form = h("form", { class: "card", onsubmit: (e) => {
    e.preventDefault();
    const lines = conditions.value.split("\n").map((line) => line.trim()).filter(Boolean);
    const joining = state.seats.filter(joins).map((seat) => seat.id);
    error.textContent = !agenda.value.trim() ? t.needAgenda : joining.length < 2 ? t.needTwo
      : lines.length > 5 ? t.conditionsHint : lines.some((line) => line.length > 200) ? t.tooLong : "";
    if (error.textContent) return;
    act(submit, async () => {
      const result = await call("open", { agenda: agenda.value.trim(), constraints: lines, seats: joining });
      if (result.error) toast(t.failed);
      await refresh();
    });
  } },
    h("h1", {}, t.newMeeting),
    h("label", { htmlFor: "agenda" }, t.agenda), agenda,
    h("label", { htmlFor: "conditions" }, t.conditions), conditions,
    h("fieldset", {}, h("legend", {}, t.who), people),
    h("p", { class: "note" }, t.privacy), error, submit);
  const first = h("div", { class: "card starter" }, scene("connect"), h("h2", {}, t.connectFirst), button(t.goConnect, () => show("seats"), "main"));
  const el = h("div", {}, first, form);
  return { el, update() {
    const ready = state.seats.filter((seat) => seat.connectedAt).length >= 2;
    first.hidden = ready;
    form.hidden = !ready;
    draw(people, state.seats.map((seat) => [seat.id, !!seat.connectedAt]), () => state.seats.map((seat) =>
      h("label", { class: "person" }, h("input", { type: "checkbox", checked: joins(seat), onchange: (e) => { chosen[seat.id] = e.target.checked; } }),
        face(seat.id, "small"), h("span", {}, seats[seat.id].name, !seat.connectedAt && h("small", {}, t.notConnected)))));
  } };
}

function opinionCard(row, use) {
  return h("article", { class: `card opinion ${row.who}` },
    h("div", { class: "who" }, face(row.who), h("div", {}, h("h2", {}, seats[row.who].name), h("p", {}, t.confidence(row.confidence)))),
    h("p", { class: "stance" }, row.stance), h("ul", {}, row.reasons.map((reason) => h("li", {}, reason))),
    row.risk && h("p", { class: "note" }, h("b", {}, `${t.risk} `), row.risk),
    row.final && h("div", { class: "final" }, h("p", {}, h("span", { class: "pill on" }, t.finalLabel), h("span", { class: "pill" }, row.final.changed ? t.changed : t.kept)),
      h("p", { class: "stance" }, row.final.choice), h("p", {}, row.final.why), use && button(t.useThis, () => use(row.final.choice))));
}
const agendaBlock = (meeting) => [h("h1", { class: "agenda" }, meeting.agenda),
  meeting.constraints.length > 0 && h("ul", { class: "conditions" }, meeting.constraints.map((item) => h("li", {}, item)))];

function openMeeting({ id }) {
  const head = h("div");
  const progress = h("ul", { class: "progress" });
  const say = h("div", { class: "say" });
  const opinions = h("div", { class: "grid" });
  const decision = h("textarea", { id: "decision", rows: 2, maxLength: 300, placeholder: t.decisionHint });
  const error = h("p", { class: "error", role: "alert" });
  const submit = h("button", { class: "main" }, t.decide);
  const end = async (body) => {
    const result = await call("close", { id, ...body });
    if (result.error) toast(t.failed);
    else if (body.decision) dialog(t.decidedTitle, h("div", { class: "decided" }, scene("decided"), h("p", { class: "stance" }, body.decision)),
      { label: t.copyDecision, run: () => copy(body.decision) }, t.close);
    await refresh();
  };
  const form = h("form", { class: "card", onsubmit: (e) => {
    e.preventDefault();
    error.textContent = decision.value.trim() ? "" : t.needDecision;
    if (!error.textContent) act(submit, () => end({ decision: decision.value.trim() }));
  } }, h("label", { htmlFor: "decision" }, t.decision), decision, error,
    h("div", { class: "row" }, submit, button(t.fold, () => dialog(t.foldTitle, t.foldBody, { label: t.fold, run: () => end({}) }), "quiet")));
  const use = (choice) => { decision.value = choice.slice(0, 300); decision.focus(); decision.scrollIntoView({ block: "center", behavior: "smooth" }); };
  return { el: h("div", {}, h("div", { class: "card top" }, head, progress, say), opinions, form), update() {
    const { meeting } = state;
    const rows = Object.fromEntries(meeting.rows.map((row) => [row.who, row]));
    const people = [...new Set([...meeting.seats, ...Object.keys(rows)])];
    const stage = (who) => (rows[who]?.final ? "final" : rows[who] ? "first" : "wait");
    draw(head, meeting.id, () => agendaBlock(meeting));
    draw(progress, people.map(stage), () => people.map((who) => h("li", { class: stage(who) }, face(who, "small"), h("span", {}, h("b", {}, seats[who].name), t.stage[stage(who)]))));
    const unfinished = people.filter((who) => !rows[who]?.final);
    const step = meeting.waiting.length ? "First" : unfinished.length ? "Final" : "Done";
    const left = step === "First" ? meeting.waiting : unfinished;
    draw(say, [step, left], () => [h("p", {}, t[`ask${step}`], left.length > 0 && [": ", h("b", {}, left.map((who) => seats[who].name).join(", "))]),
      step !== "Done" && h("div", { class: "sentence" }, h("q", {}, t[`say${step}`]), button(t.copySentence, () => copy(t[`say${step}`]), "main"))]);
    draw(opinions, meeting.rows, () => meeting.rows.map((row) => opinionCard(row, use)));
  } };
}

function pastMeetings() {
  if (!state.history.length) return [];
  return [h("h2", { class: "past" }, t.history), ...state.history.map((item) => {
    const body = h("div");
    return h("details", { class: "card old", ontoggle: async (e) => {
      if (!e.target.open || body.childElementCount) return;
      const meeting = await call(`meeting/${item.id}`).catch(() => null);
      if (meeting?.rows) body.replaceChildren(...agendaBlock(meeting).slice(1).filter(Boolean), h("div", { class: "grid" }, meeting.rows.map((row) => opinionCard(row))));
    } }, h("summary", {}, h("span", {}, h("b", {}, item.agenda), h("small", {}, item.decision ? `${t.decision}: ${item.decision}` : t.folded)),
      h("time", {}, new Date(item.closedAt).toLocaleDateString(lang))), body);
  })];
}

// --- keeping up to date ---

let timer;
async function refresh() {
  state = await call("state");
  if (!views) {
    shell();
    show(tab ?? (state.meeting || state.seats.filter((seat) => seat.connectedAt).length >= 2 ? "meeting" : "seats"));
  }
  views.meeting.update();
  views.seats.update();
}
async function poll() {
  clearTimeout(timer);
  if (!views || document.hidden) return;
  try { await refresh(); if (views) views.offline.hidden = true; } catch (error) { if (error.message !== "signed-out" && views) views.offline.hidden = false; }
  if (views) timer = setTimeout(poll, 5000);
}
document.addEventListener("visibilitychange", poll);

async function start() {
  clearTimeout(timer);
  views = undefined;
  document.documentElement.lang = lang;
  document.title = `MoaChat · ${t.title}`;
  try {
    const session = await (await fetch("/api/session")).json();
    if (session.state === "setup") return showSetup();
    if (session.state !== "in") return showSignIn();
    await refresh();
    timer = setTimeout(poll, 5000);
  } catch (error) {
    if (error.message === "signed-out") return;
    gate(h("p", { class: "offline", role: "status" }, t.offline));
    timer = setTimeout(start, 5000);
  }
}
start();
