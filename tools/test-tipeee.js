// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du plugin Tipeee (plugins/tipeee/main.js) avec un faux TipeeeStream (fetch et socket.io simulés) :
// connexion (protocole récent, et repli sur l'ancien), don reçu → alerte, doublon ignoré, clé refusée, et la clé API
// jamais dans le journal, les cartes de l'accueil ni ce qui part vers les pages.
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
  finish();
})().catch(interrupted);
