// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Tipeee (plugins/tipeee/main.js) avec un faux TipeeeStream (fetch et socket.io simulés) :
// connexion (protocole récent, et repli sur l'ancien), don reçu → alerte, doublon ignoré, clé refusée, et la clé API
// jamais dans le journal, les cartes de l'accueil ni ce qui part vers les pages. Puis la file (pause, passer, file commune avec
// Alertes), les paliers, la voix, le filtre de mots, le remerciement, les totaux et l'historique.
//   node tools/test-tipeee.js

const { check, finish, interrupted } = require("./test-lib");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEY = "cleSecrete0123456789abcdef";
let server = { eio4: true, acceptKey: true };
const sockets = [];

// --- Faux réseau ------------------------------------------------------------------------------
globalThis.fetch = async (url) => {
  const u = new URL(url);
  const json = (status, body) => ({ status, ok: status < 300, json: async () => body, text: async () => JSON.stringify(body) });
  if (u.pathname === "/socket.io/") { // poignée de main Engine.IO (vérification de la clé)
    const good = u.searchParams.get("access_token") === KEY && server.acceptKey;
    return good ? { status: 200, ok: true, text: async () => '96:0{"sid":"p"}' } : json(403, { code: 4, message: "Forbidden" });
  }
  if (u.pathname.startsWith("/v2.0/widgets/")) return json(200, { project: { slug: "harkhenon" } });
  if (u.pathname === "/v2.0/site/socket") return json(200, { code: 200, datas: { port: "443", host: "https://sso-cf.tipeeestream.com" } });
  if (u.pathname === "/v1.0/events.json") return u.searchParams.get("apiKey") === KEY && server.acceptKey ? json(200, { events: [] }) : json(401, {});
  if (u.pathname === "/v1.0/me.json") return u.searchParams.get("apiKey") === KEY ? json(200, { username: "harkhenon" }) : json(401, {});
  return json(404, {});
};
class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.eio = Number(new URL(url).searchParams.get("EIO"));
    sockets.push(this);
    setTimeout(() => {
      if (this.eio === 4 && !server.eio4) return this.onclose && this.onclose({ code: 1006 }); // serveur ancien
      this.recv('0{"sid":"abc","pingInterval":25000,"pingTimeout":20000}');
      if (this.eio === 3) this.recv("40"); // l'ancien protocole se connecte tout seul à « / »
    }, 5);
  }
  recv(s) { setTimeout(() => this.onmessage && this.onmessage({ data: s }), 1); }
  send(s) {
    this.sent.push(s);
    if (s === "40") this.recv("40" + JSON.stringify({ sid: "xyz" }));
  }
  close() { this.closed = true; }
}
globalThis.WebSocket = FakeWebSocket;

// --- Faux « hark » ---------------------------------------------------------------------------
const files = {};
const routes = {};
const broadcasts = [];
const logs = [];
const cards = [];
const shared = [];
const hark = {
  id: "tipeee",
  log: (...a) => logs.push(a.join(" ")),
  storage: { read: (n, d = null) => (n in files ? JSON.parse(files[n]) : d), write: (n, v) => { files[n] = JSON.stringify(v); } },
  http: { get: (r, fn, opts) => { routes["GET " + r] = fn; if (opts?.shared) shared.push(r); }, post: (r, fn) => { routes["POST " + r] = fn; } },
  broadcast: (e, d) => broadcasts.push({ e, d }),
  home: { set: (c) => cards.push(c) },
  settings: { get: () => ({}) },
  on: () => {},
};

// Deuxième faux « hark », avec de vrais réglages : pour la file, les totaux, la voix et le chat.
const template = require("../server/assets/core/template.js");
const manifests = { tipeee: require("../plugins/tipeee/plugin.json"), alertes: require("../plugins/alertes/plugin.json") };
function fakeHark(id, { settings = {}, files: init = {}, stream = null, deps = {} } = {}) {
  const f = structuredClone(init), r = {}, handlers = {}, said = [], sent = [], home = [], isShared = new Set();
  const S = { ...manifests[id].settings, ...settings };
  const h = {
    log: () => {}, template,
    settings: { get: () => S },
    storage: { read: (n, d = null) => (n in f ? structuredClone(f[n]) : d), write: (n, v) => { f[n] = structuredClone(v); } },
    http: { get: (x, fn, o) => { r["GET " + x] = fn; if (o?.shared) isShared.add("GET " + x); }, post: (x, fn, o) => { r["POST " + x] = fn; if (o?.shared) isShared.add("POST " + x); } },
    broadcast: (e, d) => sent.push([e, structuredClone(d)]),
    home: { set: (c) => home.push(c) },
    chat: { send: async (t) => { said.push(t); } },
    twitch: { broadcaster: stream ? { id: "1" } : null, helix: async () => ({ data: [stream] }) },
    dependencies: {
      has: (x) => !!deps[x],
      call: async (x, route, body) => { if (!deps[x] || !deps[x].isShared.has("POST " + route)) throw new Error("pas partagée"); return (await deps[x].r["POST " + route]({ json: body })).json; },
    },
    on: (e, fn) => { handlers[e] = fn; },
  };
  delete require.cache[require.resolve(`../plugins/${id}/main.js`)];
  const plugin = require(`../plugins/${id}/main.js`);
  plugin.start(h);
  return { S, f, r, handlers, said, sent, home, isShared, plugin,
    get: async (x) => (await r["GET " + x]({ query: {} })).json, post: (x, json) => r["POST " + x]({ json }),
    alerts: () => sent.filter(([e]) => e === "alert").map(([, d]) => d), skips: () => sent.filter(([e]) => e === "skip").length };
}

(async () => {
  const plugin = require("../plugins/tipeee/main.js");
  plugin.start(hark);
  await sleep(30);
  check("sans clé : en attente de la clé, aucune connexion", sockets.length === 0 && (await routes["GET /etat"]({})).json.state === "idle");

  const bad = await routes["POST /cle"]({ json: { apiKey: "pas une clé !" } });
  check("clé mal formée refusée", bad.status === 400);
  const wrong = await routes["POST /cle"]({ json: { apiKey: "autreCle0123456789abcdef", service: "tipeeestream" } });
  check("clé refusée par TipeeeStream", wrong.status === 400 && /refuse/.test(wrong.text));

  const ok = await routes["POST /cle"]({ json: { apiKey: KEY, service: "tipeeestream" } });
  check("bonne clé enregistrée, pseudo retrouvé", ok.json && ok.json.configured && ok.json.username === "harkhenon", JSON.stringify(ok.json));
  check("la clé n'est pas renvoyée au panel", !JSON.stringify(ok.json).includes(KEY) && ok.json.hint === "••••cdef");
  check("clé rangée dans un fichier .secret.json", JSON.parse(files["cle-api.secret.json"]).apiKey === KEY);
  await sleep(60);
  let ws = sockets[sockets.length - 1];
  check("WebSocket vers sso-cf, protocole récent", ws && ws.url.startsWith("wss://sso-cf.tipeeestream.com/socket.io/?EIO=4&transport=websocket&access_token="));
  const join = ws.sent.find((s) => s.startsWith("42"));
  check("join-room avec la clé et le pseudo", join && JSON.stringify(JSON.parse(join.slice(2))) === JSON.stringify(["join-room", { room: KEY, username: "harkhenon" }]), String(join));
  check("état « connecté »", (await routes["GET /etat"]({})).json.state === "connected");

  const donation = { appKey: "x", event: { id: 359821, type: "donation", parameters: { username: "lilelulo", amount: 5, currency: "EUR", message: "take my <b>money</b>" }, formattedAmount: "€5.00" } };
  ws.recv("42" + JSON.stringify(["new-event", donation]));
  await sleep(20);
  let alerts = broadcasts.filter((b) => b.e === "alert").map((b) => b.d);
  check("don → alerte", alerts.length === 1 && alerts[0].type === "donation" && alerts[0].name === "lilelulo" && alerts[0].amount === "€5.00" && alerts[0].value === 5, JSON.stringify(alerts));
  check("message sans HTML", alerts[0] && alerts[0].message === "take my money");
  ws.recv("42" + JSON.stringify(["new-event", donation]));
  ws.recv("42" + JSON.stringify(["new-event", { event: { id: 2, type: "inconnu", parameters: {} } }]));
  await sleep(20);
  check("doublon et type inconnu ignorés", broadcasts.filter((b) => b.e === "alert").length === 1);
  ws.recv("2");
  await sleep(10);
  check("ping du serveur → pong", ws.sent.includes("3"));

  // Serveur à l'ancien protocole : repli sur EIO=3.
  server.eio4 = false;
  const before = sockets.length;
  await routes["POST /reconnecter"]({});
  await sleep(80);
  const tries = sockets.slice(before);
  check("1er essai en EIO=4 refusé", tries[0] && tries[0].eio === 4);
  // Le nouvel essai attend 5 s : on accélère en relançant la connexion à la main.
  await routes["POST /reconnecter"]({});
  await sleep(80);
  ws = sockets[sockets.length - 1];
  check("repli en EIO=3, connecté", ws.eio === 3 && ws.sent.some((s) => s.startsWith('42["join-room"')) && !ws.sent.includes("40"));

  // --- Tipeee (fr.tipeee.com) : adresse du widget collée ---
  server.eio4 = true;
  const notTipeee = await routes["POST /cle"]({ json: { input: "https://example.com/widgets/abc?api_key=" + KEY } });
  check("adresse d'un autre site refusée", notTipeee.status === 400);
  const noKey = await routes["POST /cle"]({ json: { input: "https://fr.tipeee.com/widgets/AbCdEf123" } });
  check("adresse sans clé refusée", noKey.status === 400 && /Copier/.test(noKey.text));
  const tp = await routes["POST /cle"]({ json: { input: "https://fr.tipeee.com/widgets/AbCdEf123?api_key=" + KEY } });
  check("adresse du widget Tipeee acceptée, projet retrouvé", tp.json && tp.json.service === "tipeee" && tp.json.username === "harkhenon", JSON.stringify(tp.json || tp.text));
  check("clé tirée de l'adresse", JSON.parse(files["cle-api.secret.json"]).apiKey === KEY && JSON.parse(files["cle-api.secret.json"]).widget === "AbCdEf123");
  await sleep(80);
  ws = sockets[sockets.length - 1];
  check("Tipeee : sso.tipeee.com en EIO=3, sans join-room", ws.url.startsWith("wss://sso.tipeee.com/socket.io/?EIO=3&transport=websocket&access_token=") && !ws.sent.some((x) => x.includes("join-room")));
  check("Tipeee : connecté", (await routes["GET /etat"]({})).json.state === "connected");
  const n0 = broadcasts.filter((b) => b.e === "alert").length;
  const tip = (extra, params) => ws.recv("42" + JSON.stringify(["new-event", { event: { id: Math.random(), parameters: { username: "Jonas", amount: 10, message: "Coucou", publicMessage: true, ...params }, ...extra } }]));
  tip({ donation_type: "PER_MONTH" }, {});
  tip({}, { publicMessage: false, username: "Discret" });
  tip({ private_tips: true }, { username: "Prive" });
  tip({ simulation: true }, { username: "Simu" });
  await sleep(30);
  const tips = broadcasts.filter((b) => b.e === "alert").slice(n0).map((b) => b.d);
  check("tip mensuel → alerte « 10,00 € par mois »", tips[0] && tips[0].type === "donation" && tips[0].name === "Jonas" && /^10,00\s€$/.test(tips[0].amount) && tips[0].periode === " par mois" && tips[0].message === "Coucou", JSON.stringify(tips[0]));
  check("message privé non affiché", tips[1] && tips[1].name === "Discret" && tips[1].message === "");
  check("tip privé ignoré", !tips.some((t) => t.name === "Prive"));
  check("simulation du tableau de bord → alerte de test", tips.some((t) => t.name === "Simu" && t.test === true));
  const dons = (await routes["GET /donations"]({})).json;
  check("dons gardés pour Objectifs (sans les tests ni les tips privés)", dons.donations.length === 3 && dons.total === 25 && dons.biggest.amount === 10 && dons.last.name === "Discret", JSON.stringify(dons));
  check("route /donations partagée, rangée dans dons.json", shared.includes("/donations") && JSON.parse(files["dons.json"]).length === 3);
  server.acceptKey = false;
  const refused = await routes["POST /cle"]({ json: { input: "https://fr.tipeee.com/widgets/AbCdEf123?api_key=" + KEY } });
  check("clé refusée par Tipeee", refused.status === 400 && /refuse/.test(refused.text));
  server.acceptKey = true;

  // La clé ne sort jamais vers les pages ni le journal.
  const outside = JSON.stringify({ logs, cards, broadcasts });
  check("clé absente du journal, des cartes et des diffusions", !outside.includes(KEY));

  const cleared = await routes["POST /cle"]({ json: { clear: true } });
  check("« Effacer la clé »", cleared.json.configured === false && !JSON.parse(files["cle-api.secret.json"]).apiKey);

  plugin.stop();

  // --- File des alertes (plugin Alertes) ---------------------------------------------------------------
  const fs = require("fs"), path = require("path");
  const read = (x) => fs.readFileSync(path.join(__dirname, "..", x), "utf8");
  check("queue.js identique dans Alertes et Tipeee", read("plugins/alertes/queue.js") === read("plugins/tipeee/queue.js"));
  Object.assign(require("../plugins/alertes/queue.js").T, { gap: 30, claim: 300, stale: 400, poll: 10 });
  Object.assign(require("../plugins/tipeee/queue.js").T, { gap: 30, claim: 300, stale: 400, poll: 10 });

  let al = fakeHark("alertes", { settings: { subEnabled: false } });
  const follow = (n, x = al) => x.handlers["twitch:channel.follow"]({ user_name: n });
  follow("A"); follow("B");
  const seen = (await al.get("/carte"));
  check("carte de l'accueil : alerte à l'écran, attente et dernière alerte", seen.playing && seen.waiting === 1 && seen.alert.name === "A" && seen.last.name === "A" && seen.alert.type === "follow", JSON.stringify(seen));
  check("une alerte à la fois, la suivante attend", al.alerts().map((a) => a.name).join() === "A" && (await al.get("/file")).waiting === 1);
  al.handlers["twitch:channel.subscribe"]({ user_name: "S", tier: "1000" });
  await sleep(20);
  const cur = await al.get("/en-cours");
  check("overlay rechargé : l'alerte en cours, son identifiant et le temps écoulé", cur.alert?.name === "A" && cur.id && cur.id === al.alerts()[0].playId && cur.elapsed >= 10 && cur.elapsed < 2000 && cur.left > 1000, JSON.stringify(cur));
  await al.post("/file", { action: "skip" });
  check("alerte passée : rien à reprendre", (await al.get("/en-cours")).alert === null);
  check("passer : la page est prévenue", al.skips() === 1);
  await sleep(60);
  check("puis la suivante arrive", al.alerts().map((a) => a.name).join() === "A,B");
  await al.post("/file", { action: "pause" });
  await al.post("/file", { action: "skip" });
  await sleep(60);
  follow("C");
  let q = await al.get("/file");
  check("en pause : les alertes attendent", q.paused && q.waiting === 2 && al.alerts().length === 2 && (await al.get("/carte")).paused, JSON.stringify(q));
  await al.post("/test", { type: "raid" });
  check("un test passe même en pause", al.alerts().at(-1).type === "raid");
  await al.post("/file", { action: "skip" });
  await sleep(60);
  await al.post("/file", { action: "resume" });
  check("reprise : une alerte désactivée ne fait pas attendre les autres", al.alerts().slice(-2).map((a) => a.name).join() === "S,C", JSON.stringify(al.alerts()));
  follow("D"); follow("E");
  await al.post("/file", { action: "clear" });
  check("vider : seules celles qui attendent sont oubliées", (await al.get("/file")).waiting === 0 && (await al.get("/file")).playing);
  check("action inconnue refusée", (await al.post("/file", { action: "rm" })).status === 400);
  al.plugin.stop();

  // --- File commune -----------------------------------------------------------------------------------------
  const don = (h, name, amount, extra = {}) => h.receive({ event: { id: Math.random(), parameters: { username: name, amount, message: extra.message || "", publicMessage: !extra.secret }, ...extra } });
  // Un don arrive comme en vrai : par la connexion (clé déjà enregistrée).
  async function tipeee(opts = {}) {
    server.eio4 = true;
    const n = sockets.length;
    const h = fakeHark("tipeee", { ...opts, files: { "cle-api.secret.json": { service: "tipeee", apiKey: KEY }, ...opts.files } });
    while (sockets.length === n) await sleep(5);
    const sock = sockets.at(-1);
    while ((await h.get("/etat")).state !== "connected") await sleep(5);
    h.receive = async (d) => { sock.onmessage({ data: "42" + JSON.stringify(["new-event", d]) }); await sleep(40); };
    return h;
  }
  // Un tip qui attend la fin d'une alerte Twitch : compté dans l'attente, et « Vider » l'oublie partout.
  al = fakeHark("alertes");
  const tp0 = await tipeee({ deps: { alertes: al } });
  follow("Avant");
  await don(tp0, "Tip0", 5);
  check("tip qui attend son tour : compté, et « Vider » proposé", (await tp0.get("/file")).waiting === 1 && tp0.home.at(-1)[0].buttons.some((b) => b.action === "clear"));
  await tp0.post("/file", { action: "clear" });
  await sleep(60);
  check("« Vider » l'oublie aussi dans la file commune", (await tp0.get("/file")).waiting === 0 && (await al.get("/file")).waiting === 0 && (await al.get("/file")).playing);
  await al.post("/file", { action: "skip" });
  await sleep(120);
  check("un tip oublié ne s'affiche jamais", tp0.alerts().length === 0);
  tp0.plugin.stop();
  al.plugin.stop();

  al = fakeHark("alertes");
  let tp2 = await tipeee({ deps: { alertes: al } });
  // Les deux à la même milliseconde : elles ont le même identifiant, et le tip doit quand même attendre.
  const realNow = Date.now, frozen = realNow();
  Date.now = () => frozen;
  follow("Follow1");
  const tip1 = don(tp2, "Tip1", 5);
  Date.now = realNow;
  await tip1;
  follow("Follow2");
  check("file commune : le tip attend l'alerte Twitch", tp2.alerts().length === 0 && (await al.get("/file")).waiting === 2);
  await tp2.post("/file", { action: "skip" });
  check("« Passer » de Tipeee ne touche pas l'alerte de Twitch", al.skips() === 0);
  await al.post("/file", { action: "skip" });
  await sleep(80);
  check("puis c'est à lui, et Follow2 attend", tp2.alerts().length === 1 && al.alerts().length === 1 && (await al.get("/file")).playing);
  await al.post("/file", { action: "skip" });
  await sleep(120);
  check("alerte Tipeee passée depuis Alertes", tp2.skips() === 1 && al.alerts().at(-1).name === "Follow2");
  await tp2.handlers["home:action"]("pause");
  await don(tp2, "Tip2", 5);
  await al.post("/file", { action: "skip" });
  await sleep(80);
  follow("Follow3");
  check("Tipeee en pause : ne bloque pas Alertes", tp2.alerts().length === 1 && al.alerts().at(-1).name === "Follow3");
  al.plugin.stop();
  await tp2.post("/file", { action: "resume" });
  al.isShared.clear(); // Alertes ne répond plus
  await sleep(60);
  check("Alertes absent : le tip s'affiche quand même", tp2.alerts().at(-1).name === "Tip2");
  tp2.plugin.stop();

  // --- Paliers, voix, filtre, chat --------------------------------------------------------------------------
  tp2 = await tipeee({ settings: { tier1Enabled: true, tier3Enabled: true, tier3Duration: 20, ttsEnabled: true, ttsMin: 5, blockedWords: "idiot, Zu*", chatEnabled: true, chatMin: 2, chatText: "Merci {name} : {amount} !{si live >= 10} Déjà {live} €{fin}" },
    stream: { started_at: new Date(Date.now() - 3600000).toISOString() },
    files: { "dons.json": [{ at: new Date(Date.now() - 2 * 3600000).toISOString(), name: "Avant", amount: 100, currency: "EUR" }] } });
  const last = async (...a) => { await don(tp2, ...a); await tp2.post("/file", { action: "skip" }); await sleep(50); return tp2.alerts().at(-1); };
  let a = await last("Léa", 6, { message: "Va voir https://exemple.fr/x siiiiiiiiiii bien" });
  check("message lu à voix haute, adresse et répétitions raccourcies", a.speak && /^Léa donne 6,00\s€\. Va voir lien siii bien$/.test(a.speak.text) && a.speak.max > 2000, JSON.stringify(a.speak));
  check("remerciement dans le chat", /^Merci Léa : 6,00\s€ !$/.test(tp2.said[0]), tp2.said);
  a = await last("Tom", 4.5, { message: "Bonjour" });
  check("sous le minimum : pas lu", !a.speak && a.message === "Bonjour" && /Déjà 10,50 €$/.test(tp2.said[1]), tp2.said);
  a = await last("Tom", 10, { message: "Espèce d'ÏDIOT !" });
  check("mot bloqué (accents, majuscules) : ni lu ni affiché", !a.speak && a.message === "");
  a = await last("Zut_alors", 10, { message: "Les idiots" });
  check("pseudo bloqué : Anonyme, à l'écran et dans le chat ; « idiots » n'est pas « idiot »", a.name === "Anonyme" && a.message === "Les idiots" && /Merci Anonyme/.test(tp2.said.at(-1)));
  a = await last("Muet", 10, { message: "chut", secret: true });
  check("message privé : jamais lu", !a.speak && a.message === "");
  const n1 = tp2.said.length;
  await last("Petit", 1);
  await last("Simu", 50, { simulation: true });
  check("pas de merci sous le minimum, ni pour un test", tp2.said.length === n1);

  // --- Totaux, historique, rejouer ---------------------------------------------------------------------------
  let h1 = await tp2.get("/historique");
  check("totaux : live (début lu sur Twitch), en tout ; tests exclus", h1.totals.live === 41.5 && h1.totals.total === 141.5 && h1.count === 7, JSON.stringify(h1.totals));
  const d = await tp2.get("/donations");
  check("variables pour Commandes", d.vars.live === "41,50" && /^Petit \(1,00\s€\)$/.test(d.vars.dernier) && /^Avant \(100,00\s€\)$/.test(d.vars.record), JSON.stringify(d.vars));
  check("messages absents de la route partagée", !JSON.stringify(d).includes("Bonjour") && h1.donations.some((x) => x.message === "Bonjour"));
  h1 = (await tp2.post("/depuis", { date: "2020-01-01" })).json;
  check("total depuis une date ; date fausse refusée", h1.totals.since === 141.5 && (await tp2.post("/depuis", { date: "hier" })).status === 400 && tp2.f["depuis.json"].date === "2020-01-01");
  const before2 = tp2.said.length;
  await tp2.post("/rejouer", { id: h1.donations.find((x) => x.name === "Léa").id });
  h1 = await tp2.get("/historique");
  check("rejouer : à l'écran seulement", tp2.alerts().at(-1).name === "Léa" && h1.count === 7 && tp2.said.length === before2);
  check("ancien don sans identifiant : rejouable par sa date", !(await tp2.post("/rejouer", { id: h1.donations.at(-1).at })).status && (await tp2.post("/rejouer", { id: "x" })).status === 404);
  tp2.handlers["twitch:stream.offline"]({});
  tp2.handlers["twitch:stream.online"]({ started_at: new Date().toISOString() });
  check("coupure de quelques minutes : même live", (await tp2.get("/historique")).totals.live === 41.5);
  tp2.f["live.json"].endedAt = null;
  tp2.handlers["twitch:stream.online"]({ started_at: new Date(Date.now() + 5000).toISOString() });
  check("nouveau live : total à zéro", (await tp2.get("/historique")).totals.live === 0);
  const s3 = (await tp2.r["GET /sample"]({ query: { type: "tier3" } })).json;
  check("exemple d'un palier : montant = son minimum", s3.tier === "tier3" && s3.value === 50 && s3.test);
  check("accueil : Vider proposé seulement quand des alertes Tipeee attendent", tp2.home.every((h) => !h[0] || h[0].buttons.some((b) => b.action === "clear") === /en attente/.test(h[0].sub)) && tp2.home.some((h) => h[0]?.buttons.some((b) => b.action === "clear")));
  check("accueil : état et dernier don", tp2.home.at(-1)[0].value === "Connecté" && /Dernier : Petit/.test(tp2.home.at(-1)[0].sub), JSON.stringify(tp2.home.at(-1)));
  const etat = await tp2.get("/etat");
  check("connexion d'un coup d'œil : dernier signe et dernier événement", Date.now() - Date.parse(etat.heardAt) < 10000 && etat.last.name === "Simu" && etat.last.test === true);
  tp2.plugin.stop();

  // --- Pages --------------------------------------------------------------------------------------------------
  const icons = read("server/assets/core/icons.css");
  const used = [...["plugins/tipeee/public/panel.html", "plugins/tipeee/public/panel.js", "plugins/alertes/public/accueil.html", "server/assets/core/alerts-panel.js"].map(read).join("").matchAll(/data-icon"?[=:] ?"([\w-]+)"/g)].map((m) => m[1]);
  check("icônes des panels présentes dans le cœur", used.length >= 6 && used.every((i) => icons.includes(`"${i}"`)), used.join());
  finish();
})().catch(interrupted);
