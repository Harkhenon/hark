// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests de la partie Twitch du cœur : connexion (par code, et classique), jetons, événements en temps réel (EventSub)
// et messages du chat. Le vrai serveur démarre face à un faux Twitch : fetch et WebSocket sont remplacés, aucune
// requête ne sort de l'ordinateur, et les données vont dans un dossier temporaire.
//   node tools/test-twitch.js

const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { spawnSync } = require("child_process");

const scenario = process.argv[2];
if (!scenario) {
  // Un processus par scénario : server.js ne se charge qu'une fois.
  const run = typeof Deno !== "undefined" ? ["run", "--no-prompt", "-A"] : [];
  let ok = 0, ko = 0;
  for (const name of ["code", "classique", "reseau"]) {
    const r = spawnSync(process.execPath, [...run, __filename, name], { encoding: "utf8", timeout: 120000 });
    const lines = String(r.stdout).split("\n").filter((l) => /^[✓✗] /.test(l));
    console.log(lines.join("\n"));
    ok += lines.filter((l) => l[0] === "✓").length;
    ko += lines.filter((l) => l[0] === "✗").length;
    if (!/^FIN$/m.test(r.stdout)) { ko++; console.log(`✗ scénario « ${name} » interrompu\n${r.stdout.slice(-1500)}\n${String(r.stderr).slice(-1500)}`); }
  }
  console.log(`\n${ok} réussi(s), ${ko} échec(s)`);
  process.exit(ko ? 1 : 0);
}

const { check, wait, until } = require("./test-lib");

// --- Faux Twitch ---------------------------------------------------------------------------------------------------
const ALL = "moderator:read:followers channel:read:subscriptions bits:read channel:read:redemptions user:read:chat user:write:chat chat:edit moderator:manage:shoutouts channel:manage:broadcast channel:read:goals channel:manage:redemptions channel:manage:raids moderator:manage:chat_settings channel:manage:polls channel:manage:predictions moderator:manage:chat_messages moderator:manage:banned_users moderator:manage:warnings".split(" ");
const tw = {
  calls: [],          // { method, url, body, token }
  valid: new Set(),   // jetons acceptés par l'API
  n: 0,
  scope: ALL,
  device: "authorization_pending", // réponse au code : en attente, refusé ou "ok"
  refresh: 200,       // statut du rafraîchissement
  drop: null,         // raison de refus d'un message
  offline: false,     // réseau coupé : aucun appel à Twitch n'aboutit
  hang: false,        // Twitch ne répond plus (l'appel attend jusqu'au délai maximum)
  slow: {},           // adresse -> réponse retardée (ms)
  ircWait: 0,         // réponse du chat IRC à la connexion retardée (ms)
  busy: 0,            // nombre de « trop de requêtes » (429) à renvoyer
  refuse: {},         // type d'événement -> statut renvoyé à l'abonnement
  deviceFor: {},      // device_code -> compte
  users: {},          // jeton -> compte
};
const ME = { id: "100", login: "streameuse", display_name: "Streameuse" };
const BOT = { id: "200", login: "robot", display_name: "Robot" };
function newToken(user, scope = tw.scope) {
  const t = { access_token: "at" + ++tw.n, refresh_token: "rt" + tw.n, scope, token_type: "bearer" };
  tw.valid.add(t.access_token);
  tw.users[t.access_token] = tw.users[t.refresh_token] = user;
  return t;
}
const reply = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status });
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, opts = {}) => {
  const url = new URL(String(input));
  if (url.hostname === "localhost") return realFetch(input, opts);
  const form = opts.body instanceof URLSearchParams ? Object.fromEntries(opts.body) : null;
  const call = { method: opts.method || "GET", url: url.href, path: url.pathname, form, body: form || (opts.body ? JSON.parse(opts.body) : null), token: String(opts.headers?.Authorization || "").replace("Bearer ", "") };
  tw.calls.push(call);
  await wait(20 + (tw.slow[url.pathname] || 0));
  if (tw.offline) throw new Error("réseau coupé (test)");
  if (tw.hang) return new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(opts.signal.reason)));
  if (tw.busy > 0 && url.hostname === "api.twitch.tv") {
    tw.busy--;
    return new Response("{}", { status: 429, headers: { "Ratelimit-Reset": String(Math.ceil(Date.now() / 1000) + 1) } });
  }
  if (url.hostname === "id.twitch.tv") {
    if (url.pathname === "/oauth2/validate") return tw.valid.has(String(opts.headers?.Authorization).replace("OAuth ", "")) ? reply(200, {}) : reply(401, { message: "invalid access token" });
    if (url.pathname === "/oauth2/revoke") { tw.valid.delete(form.token); return reply(200, null); }
    if (url.pathname === "/oauth2/device") {
      const code = "dev" + ++tw.n;
      tw.deviceFor[code] = form.scopes.split(" ").length === 2 ? BOT : ME;
      return reply(200, { device_code: code, user_code: "ABCD" + tw.n, verification_uri: "https://www.twitch.tv/activate?x=1&y=2", expires_in: 1800, interval: 1 });
    }
    if (form.grant_type === "refresh_token") {
      if (tw.refresh !== 200) return reply(tw.refresh, { message: "Invalid refresh token" });
      return reply(200, newToken(tw.users[form.refresh_token]));
    }
    if (form.grant_type === "authorization_code") return form.code === "bon" ? reply(200, newToken(ME)) : reply(400, { message: "Invalid code" });
    if (tw.device !== "ok") return reply(400, { message: tw.device });
    return reply(200, newToken(tw.deviceFor[form.device_code], form.scopes.split(" ").filter((s) => tw.scope.includes(s))));
  }
  if (url.hostname === "api.twitch.tv") {
    if (!tw.valid.has(call.token)) return reply(401, { message: "Invalid OAuth token" });
    if (url.pathname === "/helix/users") return reply(200, { data: [tw.users[call.token]] });
    if (url.pathname === "/helix/eventsub/subscriptions" && call.method === "POST" && tw.refuse[call.body.type]) return reply(tw.refuse[call.body.type], { message: "refusé (test)" });
    if (url.pathname === "/helix/eventsub/subscriptions") return call.method === "DELETE" ? reply(204, null) : reply(202, { data: [{ id: "sub-" + call.body.type }] });
    if (url.pathname === "/helix/streams") return reply(200, { data: [{ viewer_count: 42, started_at: "2026-12-17T20:00:00Z" }] });
    if (url.pathname === "/helix/channels/followers") return reply(200, { total: 1234, data: [] });
    if (url.pathname === "/helix/subscriptions") return reply(400, { message: "pas affilié" });
    if (url.pathname === "/helix/chat/messages") {
      if (tw.drop && tw.drop.who === call.body.sender_id) return reply(200, { data: [{ message_id: "", is_sent: false, drop_reason: { code: "x", message: tw.drop.why } }] });
      return reply(200, { data: [{ message_id: "msg" + ++tw.n, is_sent: true }] });
    }
  }
  throw new Error("réseau coupé (test)");
};

const sockets = [];
globalThis.WebSocket = class {
  constructor(url) {
    Object.assign(this, { url: String(url), sent: [], closed: false });
    sockets.push(this);
    setTimeout(() => {
      if (this.irc) this.onopen?.({});
    }, 10);
  }
  get irc() { return this.url.includes("irc-ws"); }
  send(text) {
    this.sent.push(text);
    if (!this.irc) return;
    const say = (l) => setTimeout(() => this.onmessage?.({ data: l + "\r\n" }), 5);
    if (text.startsWith("PASS ")) this.pass = text.slice("PASS oauth:".length);
    if (text.startsWith("NICK ")) setTimeout(() => say(tw.valid.has(this.pass) ? ":tmi.twitch.tv 001 x :Welcome" : ":tmi.twitch.tv NOTICE * :Login authentication failed"), tw.ircWait);
    if (text.startsWith("JOIN ")) say(":x!x@x.tmi.twitch.tv " + text);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    setTimeout(() => this.onclose?.({}), 5);
  }
  message(type, payload = {}) { return this.onmessage?.({ data: JSON.stringify({ metadata: { message_type: type }, payload }) }); }
  welcome(id, keepalive = 30) { return this.message("session_welcome", { session: { id, keepalive_timeout_seconds: keepalive } }); }
  event(type, event, id) { return this.onmessage?.({ data: JSON.stringify({ metadata: { message_type: "notification", message_id: id }, payload: { subscription: { type }, event } }) }); }
};
const eventSub = () => sockets.filter((s) => s.url.includes("eventsub"));
const callsTo = (p, method) => tw.calls.filter((c) => c.path === p && (!method || c.method === method));
const posted = () => callsTo("/helix/chat/messages").map((c) => c.body);

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "hark-twitch-"));
  const port = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  fs.writeFileSync(path.join(dataDir, "obs.json"), JSON.stringify({ enabled: false }));
  fs.writeFileSync(path.join(dataDir, "updates.json"), JSON.stringify({ enabled: false }));
  if (scenario === "classique") fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({ clientId: "monapp", clientSecret: "cle-de-test" }));
  for (const k of ["HARK_LAUNCHER", "HARK_PARENT_PID", "HARK_CLIENT_ID"]) delete process.env[k];
  process.env.HARK_TEST_TWITCH_RETRY = "400"; // nouveaux essais (démarrage manqué, abonnement retiré) en 0,4 s
  process.env.HARK_TEST_TWITCH_TIMEOUT = "1500";
  if (scenario === "reseau") { // compte déjà lié, mais Hark! démarre avant que le réseau soit prêt
    fs.writeFileSync(path.join(dataDir, "tokens.json"), JSON.stringify(newToken(ME)));
    tw.offline = true;
    process.env.HARK_TEST_TWITCH_VALIDATE = "1000"; // vérification du jeton chaque seconde
    process.env.HARK_TEST_TWITCH_RECONNECT = "1000"; // temps réel coupé : 1 s, 2 s, 4 s…
  }
  process.env.PORT = String(port);
  process.env.HARK_DATA = dataDir;

  const base = `http://localhost:${port}`;
  const tokensFile = path.join(dataDir, "tokens.json");
  const saved = () => { try { return JSON.parse(fs.readFileSync(tokensFile, "utf8")); } catch { return null; } };
  const get = async (p, opts) => { const r = await realFetch(base + p, { redirect: "manual", ...opts }); return { status: r.status, location: r.headers.get("location"), text: await r.text() }; };
  const json = async (p) => JSON.parse((await get(p)).text);
  const post = async (p, body) => { const r = await get(p, { method: "POST", headers: { Origin: base, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }); return { ...r, body: r.text[0] === "{" ? JSON.parse(r.text) : null }; };
  const seen = async () => (await json("/api/stats")).events; // ne se met à jour que toutes les 5 s
  const log = () => fs.readFileSync(path.join(dataDir, "server.log"), "utf8");
  const chatLine = (id, text, who = ME) => ({ message_id: id, chatter_user_id: who.id, chatter_user_login: who.login, chatter_user_name: who.display_name, broadcaster_user_id: ME.id, broadcaster_user_login: ME.login, message: { text, fragments: [{ type: "text", text }] }, badges: [], color: "" });

  require("../server/server.js");
  await until(() => get("/api/status").then((r) => r.status === 200, () => false));
  let st = await json("/api/status");

  if (scenario === "reseau") {
    let r;
    const tries = () => (log().match(/Nouvel essai dans/g) || []).length;
    check("réseau absent au démarrage : nouvel essai prévu", !!await until(() => tries() >= 2, 8000), log().slice(-400));
    check("réseau absent : compte gardé", !!saved() && !(await json("/api/status")).connected);
    tw.offline = false;
    check("réseau revenu : connecté sans redémarrer Hark!", !!await until(() => eventSub().length === 1, 12000) && (await json("/api/status")).login === "streameuse");
    tw.refuse = { "channel.follow": 403, "channel.cheer": 503 };
    eventSub()[0].welcome("r1");
    check("réseau revenu : événements reçus", !!await until(async () => (await json("/api/status")).eventSub === "connecté"));
    st = await json("/api/status");
    const why = (t) => st.refused.find((x) => x.type === t)?.reason || "";
    check("abonnement refusé : signalé avec sa raison", /autorisation manquante/.test(why("channel.follow")) && /ne répond pas/.test(why("channel.cheer")) && st.refused.length === 2, JSON.stringify(st.refused));
    check("abonnement refusé : nommé pour l'accueil", st.refused.find((x) => x.type === "channel.follow")?.label === "les nouveaux follows");
    check("abonnement refusé : barre du haut prévenue", (await json("/api/stats")).twitch.refused === 2);
    delete tw.refuse["channel.cheer"];
    check("Twitch en panne puis revenu : abonnement refait seul", !!await until(async () => (await json("/api/status")).refused.length === 1, 5000), JSON.stringify((await json("/api/status")).refused));
    tw.refuse = {};

    tw.hang = true;
    const t0 = Date.now();
    r = await post("/api/bot/test");
    tw.hang = false;
    check("Twitch muet : abandon après le délai maximum, erreur lisible", Date.now() - t0 < 6000 && /ne répond pas/.test(r.text), `${Date.now() - t0} ms ${r.text}`);
    r = await post("/api/bot/test");
    check("Twitch muet puis revenu : la file n'est pas bloquée", r.body?.sent === true, r.text);

    tw.busy = 1;
    const n0 = callsTo("/helix/chat/messages").length;
    r = await post("/api/bot/test");
    check("trop de requêtes : attente puis nouvel essai réussi", r.body?.sent === true && callsTo("/helix/chat/messages").length === n0 + 2, r.text);
    tw.busy = 2;
    r = await post("/api/bot/test");
    check("trop de requêtes deux fois : erreur, sans boucle", r.status === 400 && /429/.test(r.text) && callsTo("/helix/chat/messages").length === n0 + 4, r.text);
    tw.busy = 0;

    // Temps réel coupé à répétition (panne de Twitch) : nouveaux essais de plus en plus espacés.
    const reconnects = () => log().match(/nouvelle tentative dans \d+ s/g) || [];
    const open = () => eventSub().filter((s) => !s.closed);
    open()[0].close();
    await until(() => open().length === 1, 3000);
    open()[0].close();
    await until(() => open().length === 1, 4000);
    check("temps réel coupé : nouveaux essais espacés (1 s puis 2 s)", reconnects().slice(-2).join() === "nouvelle tentative dans 1 s,nouvelle tentative dans 2 s", reconnects().join());
    open()[0].welcome("r2");
    await until(async () => (await json("/api/status")).eventSub === "connecté");
    open()[0].close();
    await until(() => open().length === 1, 3000);
    check("temps réel revenu : délai remis à 1 s", reconnects().at(-1) === "nouvelle tentative dans 1 s", reconnects().join());
    open()[0].welcome("r3");
    await until(async () => (await json("/api/status")).eventSub === "connecté");

    // Vérification horaire du jeton (ici chaque seconde).
    const before = saved().access_token;
    tw.valid.delete(before);
    check("jeton refusé à la vérification : renouvelé sans rien demander", !!await until(() => saved()?.access_token !== before, 4000) && /jeton refusé à la vérification horaire, renouvelé/.test(log()) && (await json("/api/status")).connected);
    tw.refresh = 400;
    const sockets0 = eventSub().length;
    tw.valid.delete(saved().access_token);
    check("compte délié depuis Twitch : repéré sans activité", !!await until(async () => !(await json("/api/status")).connected, 4000) && !saved());
    await wait(2500);
    check("compte délié : temps réel arrêté, sans nouvel essai", open().length === 0 && eventSub().length === sockets0, `${open().length} ouvert(s), ${eventSub().length - sockets0} nouveau(x)`);
    tw.refresh = 200;
    return finish();
  }
  check(`${scenario} : démarrage sans compte`, !st.connected && st.login === null && st.eventSub === "déconnecté" && st.missingScopes.length === 0, JSON.stringify(st));

  if (scenario === "classique") {
    // Deux demandes avec le même jeton périmé, une réponse en retard : le jeton neuf n'est pas renouvelé pour rien.
    const { createTwitchAuth, single } = require("../server/core/twitch-auth");
    const auth = createTwitchAuth({ clientId: "monapp", clientSecret: "x" });
    let token = "perime", renewed = 0;
    const renew = single(async () => { renewed++; token = "neuf"; });
    tw.valid.add("neuf");
    tw.users.neuf = ME;
    tw.slow["/helix/streams"] = 200;
    const both = await Promise.all(["/users", "/streams"].map((p) => auth.helix("GET", p, null, () => token, renew)));
    check("réponse en retard : un seul renouvellement, les deux demandes aboutissent", renewed === 1 && both.every((x) => x.data.length === 1), String(renewed));
    tw.valid.delete("neuf");
    await auth.helix("GET", "/users", null, () => token, async () => { renewed++; token = "neuf2"; tw.valid.add("neuf2"); tw.users.neuf2 = ME; });
    check("jeton neuf refusé à son tour : bien renouvelé", renewed === 2, String(renewed));
    tw.slow = {};

    // Deux /me pendant la même connexion au chat, ouverte avec un jeton remplacé entre-temps.
    const { createChat } = require("../server/core/chat");
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "hark-chat-"));
    let mine = "T0", again = 0, normal = 0;
    const chat = createChat({ dataDir: dir2, clientId: "monapp", clientSecret: "x", log() {}, onChange() {}, twitch: {
      user: () => ME, token: () => mine, hasScope: () => true,
      refresh: async () => { mine = "R" + ++again; tw.valid.add(mine); },
      helix: async () => { normal++; return { data: [{ is_sent: true, message_id: "x" }] }; } } });
    chat.bot.setStyle({ action: true });
    tw.valid.add("T1");
    tw.ircWait = 100;
    const me = (t) => chat.send(t);
    const a = me("un");
    await wait(20);
    mine = "T1"; // renouvelé par une autre demande
    const both2 = await Promise.all([a, me("deux")]);
    check("/me en même temps qu'un renouvellement : jeton neuf gardé, les deux partent en /me", again === 0 && normal === 0 && both2.every((x) => x.sent), `${again} renouvellement(s), ${normal} message(s) normal(aux)`);
    tw.valid.delete("T1");
    for (const x of sockets) if (x.irc) x.close();
    await wait(30);
    const last = await me("trois");
    check("/me : jeton vraiment refusé, un seul renouvellement", again === 1 && normal === 0 && last.sent, `${again}, ${normal}`);
    for (const x of sockets) if (x.irc) x.close();
    tw.ircWait = 0;
    fs.rmSync(dir2, { recursive: true, force: true });
    let r = await get("/auth");
    const to = new URL(r.location);
    check("classique : /auth envoie sur Twitch", r.status === 302 && to.host === "id.twitch.tv" && to.searchParams.get("client_id") === "monapp" && to.searchParams.get("redirect_uri") === base + "/callback");
    check("classique : toutes les autorisations sont demandées", to.searchParams.get("scope") === ALL.join(" "), to.searchParams.get("scope"));
    check("classique : la clé secrète n'est pas dans l'adresse", !r.location.includes("cle-de-test"));
    const state = to.searchParams.get("state");
    check("classique : retour sans code refusé", (await get("/callback?error_description=non")).status === 400);
    check("classique : retour non demandé refusé", (await get("/callback?code=bon&state=faux")).status === 400 && !callsTo("/oauth2/token").length);
    r = await get("/callback?code=bon&state=" + state);
    const sent = callsTo("/oauth2/token")[0].form;
    check("classique : code échangé avec la clé secrète", r.status === 302 && r.location === "/" && sent.client_secret === "cle-de-test" && sent.code === "bon");
    check("classique : compte connecté, jeton enregistré", (await json("/api/status")).login === "streameuse" && saved().access_token === "at1");
    check("classique : un retour ne sert qu'une fois", (await get("/callback?code=bon&state=" + state)).status === 400);
    tw.valid.delete("at1");
    eventSub()[0].welcome("s1");
    await until(async () => (await json("/api/status")).eventSub === "connecté");
    const ref = callsTo("/oauth2/token").filter((c) => c.form.grant_type === "refresh_token");
    check("classique : rafraîchissement avec la clé secrète", ref.length === 1 && ref[0].form.client_secret === "cle-de-test" && ref[0].form.refresh_token === "rt1");
    return finish();
  }

  // --- Connexion par code
  check("code : page ouverte autrement que comme une page refusée", (await get("/auth", { headers: { "sec-fetch-dest": "iframe" } })).status === 403);
  let r = await get("/auth");
  check("code : la page montre le code et le lien, échappé", r.status === 200 && r.text.includes("ABCD1") && r.text.includes("activate?x=1&amp;y=2"));
  check("code : toutes les autorisations sont demandées", callsTo("/oauth2/device")[0].form.scopes === ALL.join(" "));
  await get("/auth");
  check("code : recharger la page garde le même code", callsTo("/oauth2/device").length === 1);
  check("code : en attente", (await json("/api/auth/status")).status === "pending");
  check("code : compte bot impossible avant le compte principal", (await get("/auth/bot")).location === "/" && (await post("/api/bot/test")).status === 409);
  tw.device = "authorization_denied";
  const denied = await until(async () => { const s = await json("/api/auth/status"); return s.status === "error" && s; });
  check("code : refus sur Twitch expliqué", denied && denied.error === "Connexion refusée sur Twitch.", JSON.stringify(denied));
  tw.scope = ALL.filter((s) => s !== "bits:read");
  tw.device = "ok";
  await get("/auth");
  check("code : nouvel essai, compte connecté", !!await until(async () => (await json("/api/auth/status")).status === "done" && (await json("/api/status")).connected));
  st = await json("/api/status");
  check("code : autorisation manquante signalée, les facultatives non", st.login === "streameuse" && st.missingScopes.join() === "bits:read", JSON.stringify(st.missingScopes));
  check("code : sans clé secrète", callsTo("/oauth2/token").every((c) => !("client_secret" in c.form)));
  check("code : jeton enregistré", saved()?.access_token === [...tw.valid][0]);
  check("code : le jeton n'apparaît pas dans le journal", !log().includes(saved().access_token));
  const page = (await get("/")).text;
  check("code : l'accueil nomme le compte et l'autorisation manquante", page.includes("GG <b>streameuse</b>") && /Des autorisations manquent \(bits:read\)/.test(page));
  tw.scope = ALL;

  // --- EventSub
  const subs = (m) => callsTo("/helix/eventsub/subscriptions", m);
  await until(() => eventSub().length === 1);
  let s = eventSub()[0];
  s.welcome("s1");
  check("EventSub : connecté", !!await until(async () => (await json("/api/status")).eventSub === "connecté"));
  const types = subs("POST").map((c) => c.body.type);
  const keys = subs("POST").map((c) => c.body.type + JSON.stringify(c.body.condition));
  check("EventSub : abonné aux événements des outils, une fois chacun", types.includes("channel.chat.message") && types.includes("channel.follow") && new Set(keys).size === keys.length, types.join());
  const raids = subs("POST").filter((c) => c.body.type === "channel.raid").map((c) => JSON.stringify(c.body.condition)).sort().join();
  check("EventSub : raids reçus et raids lancés (Fin de live)", raids === '{"from_broadcaster_user_id":"100"},{"to_broadcaster_user_id":"100"}', raids);
  const follow = subs("POST").find((c) => c.body.type === "channel.follow")?.body;
  check("EventSub : version, condition et session du follow", follow?.version === "2" && follow.condition.moderator_user_id === "100" && follow.transport.session_id === "s1", JSON.stringify(follow));

  const before = await seen();
  s.event("channel.chat.message", chatLine("m1", "bonjour", BOT));
  r = await post("/api/bot/test");
  check("chat : message envoyé avec le compte du streamer", r.body?.sent && r.body.sender === "streameuse" && posted()[0].sender_id === "100" && posted()[0].broadcaster_id === "100", r.text);
  s.event("channel.chat.message", chatLine(r.body.id, "Test de Hark!"));
  const after = await until(async () => { const e = await seen(); return e.total > before.total && e; }, 12000);
  check("chat : message reçu transmis, message de Hark! ignoré", after && after.byType["channel.chat.message"] === 1, JSON.stringify(after));
  s.event("channel.raid", { from_broadcaster_user_id: "100", from_broadcaster_user_name: "streameuse", to_broadcaster_user_id: "7", to_broadcaster_user_name: "Amie", viewers: 12 });
  s.event("channel.raid", { from_broadcaster_user_id: "8", from_broadcaster_user_name: "Visiteur", to_broadcaster_user_id: "100", to_broadcaster_user_name: "streameuse", viewers: 5 });
  const raidSeen = await until(async () => { const e = await seen(); return e.byType["channel.raid.out"] && e; }, 12000);
  check("raid lancé : transmis à part (channel.raid.out), le raid reçu reste channel.raid", raidSeen && raidSeen.byType["channel.raid.out"] === 1 && raidSeen.byType["channel.raid"] === 1, JSON.stringify(raidSeen));

  // --- Accueil : chiffres de la chaîne et derniers événements
  s.event("channel.follow", { user_name: "Luna", user_login: "luna", user_id: "5" });
  await post("/api/test/event", { type: "channel.raid", name: "Mira", amount: 23 });
  const ch = await json("/api/channel");
  check("accueil : chiffres lus sur Twitch, inconnu sans erreur", ch.online && ch.viewers === 42 && ch.followers === 1234 && ch.subscribers === null && ch.chatPerMinute === 1, JSON.stringify(ch));
  check("accueil : derniers événements, le test est marqué et le chat n'y est pas", ch.latest.map((e) => e.name + e.amount + e.test).join() === "Mira23true,Luna0false,Visiteur5false", JSON.stringify(ch.latest));
  const asked = callsTo("/helix/subscriptions").length + callsTo("/helix/streams").length;
  await json("/api/channel");
  check("accueil : Twitch interrogé une fois par minute au plus", asked > 0 && callsTo("/helix/subscriptions").length + callsTo("/helix/streams").length === asked);

  // --- Doublons et abonnements retirés par Twitch
  const follows = async () => (await seen()).byType["channel.follow"] || 0;
  await until(async () => (await follows()) === 1, 12000); // le follow de Luna, compté au relevé suivant (5 s)
  s.event("channel.follow", { user_name: "Echo", user_login: "echo", user_id: "6" }, "dup-1");
  s.event("channel.follow", { user_name: "Echo", user_login: "echo", user_id: "6" }, "dup-1");
  await until(async () => (await follows()) >= 2, 12000);
  await wait(5500); // un relevé de plus : un doublon y serait apparu
  check("EventSub : un événement reçu deux fois n'est compté qu'une fois", (await follows()) === 2, JSON.stringify(await seen()));
  const followPosts = () => subs("POST").filter((c) => c.body.type === "channel.follow").length;
  const f0 = followPosts();
  s.message("revocation", { subscription: { type: "channel.follow", status: "moderator_removed" } });
  check("EventSub : abonnement retiré par Twitch, refait seul", !!await until(() => followPosts() === f0 + 1, 5000) && /abonnement retiré par Twitch/.test(log()), `${followPosts()}/${f0 + 1}`);

  // --- Outil désactivé : désabonnement de ce que plus personne ne demande
  const wantsChat = (await json("/api/plugins")).filter((p) => p.status === "active");
  const p0 = subs("POST").length;
  for (const p of wantsChat) await post("/api/plugins/disable", { id: p.id });
  check("EventSub : désabonné quand plus aucun outil n'en a besoin", !!await until(() => subs("DELETE").length === types.length), `${subs("DELETE").length}/${types.length}`);
  for (const p of wantsChat) await post("/api/plugins/enable", { id: p.id });
  check("EventSub : réabonné quand l'outil revient", !!await until(() => subs("POST").length === p0 + types.length), `${subs("POST").length}/${p0 + types.length}`);

  // --- Session déplacée par Twitch, puis perdue
  const nb = subs("POST").length;
  s.message("session_reconnect", { session: { reconnect_url: "wss://eventsub.wss.twitch.tv/ws?suite=1" } });
  const s2 = eventSub()[1];
  check("EventSub : suit l'adresse de reconnexion", s2?.url.endsWith("suite=1") && !s.closed);
  s2.welcome("s2");
  await wait(100);
  check("EventSub : ancienne session fermée, abonnements gardés", s.closed && subs("POST").length === nb && (await json("/api/status")).eventSub === "connecté" && eventSub().length === 2);
  s2.close();
  await wait(100);
  check("EventSub : coupure signalée", (await json("/api/status")).eventSub === "déconnecté");
  await until(() => eventSub().length === 3);
  const s3 = eventSub()[2];
  s3.welcome("s3", 1);
  check("EventSub : reconnecté seul, abonnements refaits", !!await until(() => subs("POST").length === nb + types.length) && subs("POST").at(-1).body.transport.session_id === "s3");
  check("EventSub : silence de Twitch détecté", !!await until(() => s3.closed, 9000));
  await until(() => eventSub().length === 4);
  eventSub()[3].welcome("s4");
  await until(async () => (await json("/api/status")).eventSub === "connecté");

  // --- Jetons
  const refreshes = () => callsTo("/oauth2/token").filter((c) => c.form.grant_type === "refresh_token");
  tw.valid.clear();
  const both = await Promise.all([post("/api/bot/test"), post("/api/bot/test")]);
  check("jeton expiré : rafraîchi une seule fois pour deux envois", both.every((x) => x.body?.sent) && refreshes().length === 1 && saved().access_token === [...tw.valid][0], `${refreshes().length} rafraîchissement(s)`);
  tw.valid.clear();
  tw.refresh = 503;
  r = await post("/api/bot/test");
  check("panne de Twitch : la connexion est gardée", r.status === 400 && /503/.test(r.text) && !!saved() && (await json("/api/status")).connected, r.text);
  tw.refresh = 200;

  // --- Style des messages et /me
  await post("/api/bot/style", { prefixEnabled: true, prefix: "[H] " });
  r = await post("/api/bot/test");
  check("style : préfixe ajouté", posted().at(-1).message.startsWith("[H] Test de Hark!"));
  await post("/api/bot/style", { action: true });
  const nbPosts = posted().length;
  r = await post("/api/bot/test");
  const irc = sockets.filter((x) => x.irc);
  const line = irc[0]?.sent.find((x) => x.includes("PRIVMSG")) || "";
  check("/me : envoyé par IRC, pas par l'API", r.body?.sent && posted().length === nbPosts && /PRIVMSG #streameuse :\u0001ACTION \[H\] Test/.test(line), line);
  const n0 = (await seen()).total;
  const text = /ACTION (.*)\u0001/.exec(line)?.[1];
  eventSub()[3].event("channel.chat.message", chatLine("m8", "\u0001ACTION " + text + "\u0001"));
  eventSub()[3].event("channel.chat.message", chatLine("m9", text));
  await wait(5500);
  check("/me : notre message ignoré une seule fois", (await seen()).total === n0 + 1, `${(await seen()).total - n0}`);
  irc[0].close();
  await wait(50);
  tw.valid.clear();
  r = await post("/api/bot/test");
  check("/me : jeton expiré rafraîchi, puis envoyé", r.body?.sent && r.body.id === null && sockets.filter((x) => x.irc).length === 3, r.text);
  await post("/api/bot/style", { action: false, prefixEnabled: false });

  // --- Compte bot
  r = await get("/auth/bot");
  check("bot : page de connexion du second compte", r.text.includes("Compte bot du chat") && r.text.includes("streameuse") && r.text.includes("/api/bot/auth-status"));
  await until(async () => (await json("/api/bot")).connected);
  let b = await json("/api/bot");
  check("bot : connecté et actif", b.login === "robot" && b.enabled && b.streamer === "streameuse" && b.streamerCanAction && b.botCanAction, JSON.stringify(b));
  r = await post("/api/bot/test");
  check("bot : le message part avec son compte", r.body?.sender === "robot" && posted().at(-1).sender_id === "200" && posted().at(-1).broadcaster_id === "100");
  tw.drop = { who: "200", why: "followers only" };
  r = await post("/api/bot/test");
  check("bot refusé : le message part avec le streamer, et c'est expliqué", r.body?.sent && r.body.sender === "streameuse" && /followers only/.test(r.body.bot.error || ""), r.text);
  tw.drop = { who: "100", why: "slow mode" };
  await post("/api/bot/enabled", { enabled: false });
  r = await post("/api/bot/test");
  check("bot en pause et streamer refusé : raison rendue", r.body && !r.body.sent && r.body.reason === "slow mode", r.text);
  tw.drop = null;
  b = (await post("/api/bot/disconnect")).body;
  check("bot : déconnecté, jeton révoqué", b && !b.connected && callsTo("/oauth2/revoke").length === 1 && !fs.existsSync(path.join(dataDir, "bot.json")));

  // --- Connexion perdue pour de bon
  tw.valid.clear();
  tw.refresh = 400;
  r = await post("/api/bot/test");
  st = await json("/api/status");
  check("connexion révoquée : compte retiré, à reconnecter", /reconnecte-toi/.test(r.text) && !st.connected && !saved(), r.text);
  const home = (await get("/")).text;
  check("connexion révoquée : l'accueil propose de se connecter", home.includes('id="twitch-warn"') && !home.includes("GG <b>"));
  finish();

  function finish() {
    console.log("FIN");
    process.on("exit", () => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* journal encore ouvert */ } });
    setTimeout(() => process.exit(0), 100);
  }
})().catch((err) => { console.log("✗ " + scenario + " : " + err.stack); process.exit(1); });
