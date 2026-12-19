// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Plugin « Jeux des viewers » : roue de la fortune, tirage au sort, dés, duel, pile ou face, machine à sous, roulette, course et
// dernier survivant, lancés depuis le chat, le panel, l'accueil ou une récompense (plugin Points de chaîne).
//  - Le résultat est tiré ici (tirages.js), puis envoyé à l'overlay qui l'anime ; le chat ne l'apprend qu'à la fin.
//  - Une animation à la fois : les autres attendent (« shows »).
//  - Jeux à plusieurs (roulette, course, survie) : inscriptions ouvertes quelques secondes (« round »), puis c'est parti.
//  - Jetons : points fictifs, sans aucune valeur, gagnés en parlant dans le chat et misés dans les jeux.
// Les messages de test de l'accueil jouent à l'écran, mais n'écrivent pas dans le chat et ne touchent pas aux jetons.

const G = require("./tirages.js");
const DEFAULTS = require("./plugin.json").settings;

const NAMES = { roue: "Roue de la fortune", des: "Dés", duel: "Duel", piece: "Pile ou face", slot: "Machine à sous", roulette: "Roulette", course: "Course", survie: "Dernier survivant", tirage: "Tirage au sort" };
const ICONS = { roue: "🎡", des: "🎲", duel: "⚔️", piece: "🪙", slot: "🎰", roulette: "🎯", course: "🏁", survie: "💀", tirage: "🎁" };
const ROUNDS = ["roulette", "course", "survie"]; // jeux à plusieurs
const MAX_PLAYERS = { roulette: 100, course: 12, survie: 30 };
// Durée des animations (ms), les mêmes que dans l'overlay ; modifiables par les tests.
const T = { roue: 6500, des: 2400, duel: 3200, piece: 2600, slot: 4200, roulette: 7500, course: 13000, survieStep: 2600, tirage: 7000, save: 3000, publish: 250, refuse: 10000 };
const MAX_SHOWS = 8, ACCOUNTS_MAX = 20000, WHEELS_MAX = 20, SEGMENTS_MAX = 24, ENTRIES_MAX = 20000;
const ROBOTS = ["🤖 Robert", "🤖 Bip-Bip", "🤖 Grille-pain"];
const SAMPLE_WHEEL = { id: "fortune", name: "Fortune", segments: [
  { label: "+50 jetons", weight: 3, tokens: 50 }, { label: "Raconte une blague", weight: 3, tokens: 0 }, { label: "+100 jetons", weight: 2, tokens: 100 },
  { label: "Rien du tout 😅", weight: 3, tokens: 0 }, { label: "Choisis un emoji, on le spamme", weight: 2, tokens: 0 }, { label: "-20 jetons", weight: 2, tokens: -20 },
  { label: "Un compliment au chat", weight: 3, tokens: 0 }, { label: "JACKPOT +500", weight: 1, tokens: 500 },
] };

const clean = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const int = (v, min, max, def = min) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const has = (badges, ...ids) => (badges || []).some((b) => ids.includes(b.set_id));
const uid = () => Date.now().toString(36) + G.R.int(1e6).toString(36);

let stopFn = null;

module.exports = {
  T,
  start(hark) {
    const S = () => hark.settings.get();
    let stopped = false;
    let open = hark.storage.read("etat.json", {})?.open !== false;
    let accounts = hark.storage.read("jetons.json", {}) || {}; // { id: { n: pseudo, t: jetons, w: parties gagnées, at } }
    let wheels = hark.storage.read("roues.json", null) || { active: SAMPLE_WHEEL.id, list: [SAMPLE_WHEEL] };
    let history = hark.storage.read("historique.json", []) || [];
    let gift = hark.storage.read("tirage.json", null); // { title, who, subWeight, endsAt, open, auto, entries: [{ id, name, w }], winners: [{ id, name, at, seen }] }
    let round = null, roundTimer = null, lastRound = 0;
    let current = null, showTimer = null; // animation à l'écran
    const shows = [], challenges = new Map(), cooldowns = new Map(), presence = new Map(), known = new Map(); // known : pseudo → viewer vu dans le chat

    // --- Messages --------------------------------------------------------------------------------------
    const say = (text, test) => {
      text = clean(text, 500);
      if (!text || stopped) return;
      if (test) return hark.log("Test : message non envoyé :", text);
      Promise.resolve(hark.chat.send(text)).catch((err) => hark.log("Message impossible :", err.message));
    };
    const fill = (key, vars) => hark.template.fill(String(S()[key] ?? ""), vars).trim();
    let lastRefusal = 0;
    // Refus (pas assez de jetons, délai…) : un message toutes les 10 secondes au plus, pour ne pas inonder le chat.
    function refuse(u, text) {
      if (!S().sayRefusals || Date.now() - lastRefusal < T.refuse) return;
      lastRefusal = Date.now();
      say(`@${u.name} ${text}`, u.test);
    }

    // --- Jetons ------------------------------------------------------------------------------------------
    const tokensOn = () => S().tokens !== false;
    const startTokens = () => int(S().startTokens, 0, 1e6, 100);
    const balance = (u) => (u.test ? Infinity : accounts[u.id]?.t ?? startTokens());
    let saveTimer = null;
    const saveNow = () => { clearTimeout(saveTimer); saveTimer = null; hark.storage.write("jetons.json", accounts); };
    function give(u, amount, won = false) {
      if (u.test || !u.id || !tokensOn()) return;
      const a = (accounts[u.id] ??= { n: u.name, t: startTokens(), w: 0, at: 0 });
      a.n = u.name;
      a.t = Math.min(1e9, Math.max(0, a.t + Math.round(amount)));
      a.at = Date.now();
      if (won) a.w = (a.w || 0) + 1;
      const ids = Object.keys(accounts);
      if (ids.length > ACCOUNTS_MAX) delete accounts[ids.reduce((x, y) => (accounts[y].at < accounts[x].at ? y : x))]; // le plus ancien
      saveTimer ||= setTimeout(saveNow, T.save);
    }
    // Mise demandée (« 50 », « tout », vide = mise minimale). Erreur lisible si elle est refusée.
    function stake(u, text) {
      if (!tokensOn()) return 0;
      const min = int(S().minBet, 1, 1e6), max = Math.max(min, int(S().maxBet, 1, 1e6)), have = balance(u);
      const all = /^(tout|all|tapis)$/i.test(text || "");
      if (text && !all && !/^\d{1,9}$/.test(text)) throw new Error(`mise illisible : un nombre de ${min} à ${max}, ou « tout ».`);
      const n = all ? Math.min(have, max) : text ? Number(text) : min;
      if (have < min) throw new Error(`il te faut au moins ${min} jetons (tu en as ${have}).`);
      if (n < min || n > max) throw new Error(`mise de ${min} à ${max} jetons.`);
      if (n > have) throw new Error(`tu n'as que ${have} jetons.`);
      return n;
    }
    const ranking = (n) => Object.entries(accounts).map(([id, a]) => ({ id, name: a.n, tokens: a.t, wins: a.w || 0 })).sort((a, b) => b.tokens - a.tokens).slice(0, n);

    // --- Animations, l'une après l'autre ---------------------------------------------------------------------
    // show : { game, ms, test, … } ; message : clé du réglage ; vars : variables du message ; after : à la fin de l'animation.
    function play(show, message, vars, after) {
      shows.push({ show: { id: uid(), icon: ICONS[show.game], ...show }, message, vars: { jeu: NAMES[show.game], ...vars }, after });
      next();
    }
    function next() {
      if (current || stopped) return publish();
      current = shows.shift() || null;
      if (!current) return publish();
      const it = current, { show } = it;
      show.startedAt = Date.now();
      show.hold = int(S().holdSeconds, 2, 30, 5) * 1000;
      hark.broadcast("show", show);
      publish();
      showTimer = setTimeout(() => { reveal(it); showTimer = setTimeout(finishShow, show.hold); }, show.ms);
    }
    function reveal(it) {
      if (it.revealed) return;
      it.revealed = true;
      it.after?.();
      const text = fill(it.message, it.vars);
      say(text, it.show.test);
      if (it.show.test) return;
      const line = text || hark.template.fill(DEFAULTS[it.message], it.vars);
      history = [{ at: Date.now(), game: it.show.game, text: clean(line, 300) }, ...history].slice(0, 50);
      hark.storage.write("historique.json", history);
    }
    function finishShow() { clearTimeout(showTimer); current = null; next(); }
    // Passer l'animation : le résultat compte quand même.
    function skip() { if (!current) return; clearTimeout(showTimer); reveal(current); hark.broadcast("skip", {}); finishShow(); }
    const busy = () => shows.length >= MAX_SHOWS;

    // --- Jeux d'un seul viewer ---------------------------------------------------------------------------------
    const money = (n) => `${n} jeton${Math.abs(n) > 1 ? "s" : ""}`;
    function playWheel(u, name) {
      const list = wheels.list;
      const w = (name && list.find((x) => x.name.toLowerCase() === name.toLowerCase() || x.id === name)) || list.find((x) => x.id === wheels.active) || list[0];
      const index = w ? G.weighted(w.segments.map((s) => s.weight)) : -1;
      if (index < 0) throw new Error("cette roue est vide.");
      const seg = w.segments[index];
      const tokens = tokensOn() ? seg.tokens : 0;
      give(u, tokens, tokens > 0);
      play({ game: "roue", ms: T.roue, user: u.name, test: u.test, title: w.name, segments: w.segments.map((s) => ({ label: s.label, weight: s.weight })), index, at: (15 + G.R.int(70)) / 100, good: tokens >= 0 },
        "msgWheel", { user: u.name, resultat: seg.label, gain: tokens, roue: w.name });
    }
    function playDice(u, text) {
      const d = G.parseDice(text);
      if (!d) throw new Error("exemples : 1 dé, « 2d6 », « d20 » (5 dés et 100 faces au plus).");
      const rolls = G.roll(d.count, d.sides), total = G.sum(rolls);
      play({ game: "des", ms: T.des, user: u.name, test: u.test, sides: d.sides, rolls, total, good: total === d.count * d.sides },
        "msgDice", { user: u.name, resultat: rolls.length > 1 ? `${rolls.join(" + ")} = ${total}` : String(total), total, max: d.count * d.sides, des: `${d.count}d${d.sides}` });
    }
    // Mise retirée et gain versé tout de suite : un plantage pendant l'animation ne fait rien perdre.
    const settle = (u, bet, gain) => give(u, gain - bet, gain > bet);
    function playCoin(u, choice, text) {
      const bet = stake(u, text), side = G.R.int(2) ? "face" : "pile", won = side === choice, gain = won ? bet * 2 : 0;
      settle(u, bet, gain);
      play({ game: "piece", ms: T.piece, user: u.name, test: u.test, side, choice, bet, gain, good: won }, "msgCoin", { user: u.name, resultat: side, choix: choice, gagne: won ? 1 : 0, mise: bet, gain });
    }
    function playSlot(u, text, free) {
      const bet = !free ? stake(u, text) : tokensOn() ? int(S().minBet, 1, 1e6) : 0, r = G.slot(), gain = bet * r.pay;
      settle(u, free ? 0 : bet, gain);
      play({ game: "slot", ms: T.slot, user: u.name, test: u.test, reels: r.reels, pay: r.pay, bet, gain, good: r.pay > 1 },
        "msgSlot", { user: u.name, resultat: r.reels.map((i) => G.SYMBOLS[i]).join(" "), gagne: r.pay > 1 ? 1 : 0, mise: bet, gain });
    }

    // --- Duel -----------------------------------------------------------------------------------------------------
    function challenge(u, args) {
      const login = String(args[0] || "").replace(/^@/, "").toLowerCase(), target = known.get(login);
      if (!login) throw new Error(`écris ${S().duelCommand} @pseudo${tokensOn() ? " 50" : ""}`);
      if (login === u.login) throw new Error("te battre contre toi-même ? Personne ne gagnerait.");
      if (!target) throw new Error("je n'ai pas encore vu cette personne dans le chat.");
      const old = challenges.get(target.id);
      if (old && old.until > Date.now()) throw new Error(`${target.name} a déjà un duel en attente.`);
      const bet = stake(u, args[1]);
      challenges.set(target.id, { from: u, to: target, bet, until: Date.now() + 60000 });
      say(fill("msgChallenge", { user: u.name, cible: target.name, mise: bet, oui: S().acceptCommand, non: S().refuseCommand }), u.test);
    }
    function answer(u, yes) {
      const c = challenges.get(u.id);
      if (!c || c.until < Date.now()) return;
      challenges.delete(u.id);
      if (!yes) return say(`${u.name} refuse le duel de ${c.from.name}. 🐔`, u.test || c.from.test);
      if (busy()) throw new Error("trop de jeux en attente, réessaie dans un instant.");
      if (c.bet > balance(u)) throw new Error(`il te faut ${money(c.bet)} (tu en as ${balance(u)}).`);
      if (c.bet > balance(c.from)) throw new Error(`${c.from.name} n'a plus assez de jetons.`);
      const r = G.duel(), both = [c.from, u], win = both[r.winner], lose = both[1 - r.winner], test = !!(u.test || c.from.test);
      if (!test) { give(win, c.bet, true); give(lose, -c.bet); }
      play({ game: "duel", ms: T.duel, test, names: both.map((x) => x.name), rolls: [r.a, r.b], winner: r.winner, bet: c.bet, good: true },
        "msgDuel", { user: win.name, perdant: lose.name, resultat: [G.sum(r.a), G.sum(r.b)].sort((a, b) => b - a).join(" à "), mise: c.bet, gain: c.bet });
    }

    // --- Jeux à plusieurs -------------------------------------------------------------------------------------------
    // Inscrits et mises gardés sur le disque : si Hark! s'arrête avant le départ, les mises sont rendues au démarrage.
    const saveRound = () => { hark.storage.write("manche.json", round); if (saveTimer) saveNow(); };
    const joinCommand = (game) => (game === "roulette" ? S().betCommand : S()[game + "Command"]);
    const entry = () => (tokensOn() ? int(S().entryCost, 0, 1e6) : 0);
    function openRound(game, test) {
      if (round) throw new Error(`les inscriptions sont déjà ouvertes : ${NAMES[round.game]}.`);
      if (busy()) throw new Error("trop de jeux en attente, réessaie dans un instant.");
      const seconds = int(S().joinSeconds, 10, 600, 45);
      round = { game, endsAt: Date.now() + seconds * 1000, startedAt: Date.now(), players: [], cost: game === "roulette" ? 0 : entry(), test: !!test };
      saveRound();
      clearTimeout(roundTimer);
      roundTimer = setTimeout(startRound, seconds * 1000);
      say(fill("msgOpen", { jeu: NAMES[game], commande: joinCommand(game) + (game === "roulette" ? ` rouge${tokensOn() ? " 10" : ""}` : ""), secondes: seconds, mise: round.cost }), test);
      publish();
    }
    function join(u, args = [], free) {
      const game = round.game, mine = round.players.filter((p) => p.id === u.id);
      if (!u.test && round.test) { round.test = false; round.players = []; } // un vrai viewer arrive : les joueurs de test s'en vont
      if (u.test && !round.test) return;
      const p = { id: u.id, name: u.name, test: u.test, bet: 0 };
      if (game === "roulette") {
        let [choice, bet] = args;
        if (bet && G.rouletteChoice(bet) && (!G.rouletteChoice(choice) || !/^\d+$/.test(bet))) [choice, bet] = [bet, choice]; // « 50 rouge »
        p.choice = G.rouletteChoice(choice);
        if (!p.choice) throw new Error(`parie sur rouge, noir, pair, impair, 1-18, 19-36 ou un numéro : ${S().betCommand} rouge 20`);
        if (mine.length >= 5) throw new Error("5 paris par tour au plus.");
        p.bet = stake(u, bet);
      } else {
        if (mine.length) return;
        p.bet = free ? 0 : round.cost;
        if (p.bet > balance(u)) throw new Error(`il faut ${money(p.bet)} pour participer (tu en as ${balance(u)}).`);
      }
      if (round.players.length >= MAX_PLAYERS[game]) throw new Error("c'est complet, au prochain tour !");
      round.players.push(p);
      give(u, -p.bet);
      saveRound();
      publish();
    }
    function endRound() { clearTimeout(roundTimer); const r = round; round = null; lastRound = Date.now(); hark.storage.write("manche.json", null); return r; }
    function cancelRound(quiet) {
      if (!round) return;
      const r = endRound();
      for (const p of r.players) give(p, p.bet);
      if (!quiet) say(`${ICONS[r.game]} ${NAMES[r.game]} : annulé${r.players.some((p) => p.bet) ? ", mises rendues" : ""}.`, r.test);
      publish();
    }
    function startRound() {
      if (!round) return;
      if (!round.players.length) return cancelRound(round.test);
      const r = endRound(), test = r.test;
      if (r.game === "roulette") {
        const number = G.R.int(37), won = new Map();
        const bets = r.players.map((p) => {
          const gain = p.bet * G.roulettePay(p.choice, number), ok = G.roulettePay(p.choice, number) > 0;
          if (ok) { won.set(p.name, (won.get(p.name) || 0) + gain); give(p, gain, true); }
          return { name: p.name, choice: p.choice, bet: p.bet, gain, won: ok };
        }).sort((a, b) => b.won - a.won || b.gain - a.gain || b.bet - a.bet);
        const color = number === 0 ? "vert" : G.RED.has(number) ? "rouge" : "noir";
        const list = [...won].slice(0, 5).map(([n, g]) => (g ? `${n} (+${g})` : n)).join(", ") + (won.size > 5 ? ` et ${won.size - 5} de plus` : "");
        return play({ game: "roulette", ms: T.roulette, test, number, color, bets: bets.slice(0, 8), more: Math.max(0, bets.length - 8), good: won.size > 0 },
          "msgRoulette", { resultat: `${number} ${color}`, gagnants: list, nombre: won.size, joueurs: new Set(r.players.map((p) => p.id)).size });
      }
      // Seul en piste : des robots complètent.
      const players = r.players.length > 1 ? r.players : [...r.players, ...ROBOTS.slice(0, r.game === "course" ? 3 : 2).map((name) => ({ name, robot: true }))];
      const names = players.map((p) => p.name);
      const g = r.game === "course" ? G.race(names) : G.survival(names), win = players[g.winner];
      const pot = r.cost * players.length; // les robots misent aussi
      if (!win.robot) give(win, pot, true);
      play(r.game === "course" ? { game: "course", ms: T.course, test, ...g, pot, good: true } : { game: "survie", ms: T.survieStep * (g.steps.length + 1), step: T.survieStep, test, names, ...g, pot, good: true },
        r.game === "course" ? "msgRace" : "msgSurvival", { user: win.name, gain: win.robot ? 0 : pot, joueurs: r.players.length });
    }

    // --- Tirage au sort -----------------------------------------------------------------------------------------------
    let giftTimer = null;
    const saveGift = () => { hark.storage.write("tirage.json", gift); publish(); };
    function scheduleGift() {
      clearTimeout(giftTimer);
      if (gift?.open && gift.endsAt) giftTimer = setTimeout(() => { closeGift(); if (gift.auto && gift.entries.length) try { draw(); } catch (err) { hark.log("Tirage :", err.message); } }, Math.max(0, gift.endsAt - Date.now()));
    }
    function openGift(o) {
      const title = clean(o.title, 80);
      if (!title) throw new Error("Écris ce qu'il y a à gagner");
      if (gift?.open) throw new Error("Un tirage est déjà ouvert");
      const minutes = Math.min(600, Math.max(0, Number(o.minutes) || 0));
      gift = { title, who: ["followers", "subs"].includes(o.who) ? o.who : "all", subWeight: int(o.subWeight, 1, 20), open: true, auto: o.auto !== false, startedAt: Date.now(), endsAt: minutes ? Date.now() + minutes * 60000 : null, entries: [], winners: [] };
      saveGift();
      scheduleGift();
      say(fill("msgGiftOpen", { lot: title, commande: S().giftCommand, minutes, qui: { all: "tout le monde", followers: "les followers", subs: "les abonnés" }[gift.who] }));
    }
    function closeGift() { if (!gift) return; gift.open = false; clearTimeout(giftTimer); saveGift(); }
    async function enter(u) {
      const g = gift;
      if (!g?.open || u.test || g.entries.some((x) => x.id === u.id)) return;
      if (g.entries.length >= ENTRIES_MAX) return;
      if (g.who === "subs" && !u.sub && !u.mod) throw new Error("ce tirage est réservé aux abonnés.");
      if (g.who === "followers" && !u.sub && !u.mod) {
        let f = null;
        try { f = (await hark.twitch.helix("GET", `/channels/followers?broadcaster_id=${hark.twitch.broadcaster.id}&user_id=${encodeURIComponent(u.id)}`))?.data?.[0]; }
        catch (err) { hark.log("Follow non vérifié :", err.message); throw new Error("impossible de vérifier ton follow, réessaie."); }
        if (!f) throw new Error("ce tirage est réservé aux followers.");
        if (gift !== g || !g.open || g.entries.some((x) => x.id === u.id)) return; // la réponse de Twitch a pris du temps
      }
      g.entries.push({ id: u.id, name: u.name, w: u.sub ? g.subWeight : 1 });
      saveGiftSoon();
    }
    let giftSave = null;
    const saveGiftSoon = () => { giftSave ||= setTimeout(() => { giftSave = null; saveGift(); }, T.publish); };
    function draw() {
      if (!gift) throw new Error("Aucun tirage");
      const left = gift.entries.filter((x) => !gift.winners.some((w) => w.id === x.id));
      const win = left[G.weighted(left.map((x) => x.w))];
      if (!win) throw new Error(gift.entries.length ? "Tous les participants ont déjà gagné" : "Personne n'a encore participé");
      if (busy()) throw new Error("Trop de jeux en attente");
      if (gift.open) closeGift();
      const g = gift, w = { id: win.id, name: win.name, at: 0, seen: false };
      g.winners.push(w);
      saveGift();
      const others = G.shuffle(left.filter((x) => x.id !== win.id)).slice(0, 30).map((x) => x.name);
      play({ game: "tirage", ms: T.tirage, title: g.title, names: others, user: win.name, count: g.entries.length, good: true },
        "msgGift", { user: win.name, lot: g.title, participants: g.entries.length }, () => { w.at = Date.now(); if (gift === g) saveGift(); });
    }

    // --- État envoyé aux pages --------------------------------------------------------------------------------------------
    const top3 = (list) => list.slice(-12).map((p) => ({ name: p.name, choice: p.choice, bet: p.bet }));
    function view() {
      return {
        open, waiting: shows.length, playing: current ? { game: current.show.game, name: NAMES[current.show.game] } : null,
        lobby: round && { game: round.game, name: NAMES[round.game], icon: ICONS[round.game], endsAt: round.endsAt, startedAt: round.startedAt, cost: round.cost, command: joinCommand(round.game), count: round.players.length, max: MAX_PLAYERS[round.game], players: top3(round.players) },
        gift: gift && { title: gift.title, open: gift.open, who: gift.who, endsAt: gift.endsAt, command: S().giftCommand, count: gift.entries.length, winners: gift.winners.filter((w) => w.at).map(({ name, at, seen }) => ({ name, at, seen })) },
      };
    }
    let publishTimer = null;
    function publish() {
      if (stopped || publishTimer) return;
      publishTimer = setTimeout(() => { publishTimer = null; hark.broadcast("state", view()); home(); }, T.publish);
    }
    function home() {
      const v = view(), cards = [];
      const b = (label, title, action) => ({ label, title, action });
      if (v.lobby) {
        cards.push({ icon: v.lobby.icon, label: v.lobby.name + " : inscriptions", value: `${v.lobby.count} ${v.lobby.game === "roulette" ? "pari" : "joueur"}${v.lobby.count > 1 ? "s" : ""}`, sub: `${v.lobby.command} dans le chat`, highlight: true,
          buttons: [b("Lancer", "Fermer les inscriptions et lancer", "start"), b("Annuler", "Annuler et rendre les mises", "cancel")] });
      } else {
        cards.push({ icon: "🎲", label: "Jeux des viewers", value: v.playing ? v.playing.name : open ? "Ouverts" : "Fermés", sub: v.waiting ? `${v.waiting} en attente` : notice || (open ? "Les viewers peuvent jouer dans le chat" : "Les commandes du chat ne répondent plus"), highlight: !!v.playing,
          buttons: v.playing ? [b("Passer", "Passer l'animation (le résultat compte)", "skip")]
            : [b("Roue", "Tourner la roue", "play:roue"), b("Course", "Ouvrir une course", "play:course"), b("Roulette", "Ouvrir les paris", "play:roulette"), open ? b("Fermer", "Les viewers ne peuvent plus lancer de jeu", "close") : b("Ouvrir", "Les viewers peuvent lancer des jeux", "open")] });
      }
      if (v.gift) {
        const last = v.gift.winners.at(-1);
        cards.push({ icon: "🎁", label: v.gift.open ? "Tirage au sort ouvert" : "Tirage au sort", value: last ? last.name : `${v.gift.count} participant${v.gift.count > 1 ? "s" : ""}`, sub: v.gift.title + (last ? (last.seen ? " · a répondu" : " · pas encore répondu") : ""), highlight: v.gift.open,
          buttons: [b(last ? "Retirer" : "Tirer", last ? "Tirer un autre gagnant" : "Fermer les inscriptions et tirer un gagnant", "draw"), b("Terminer", "Effacer ce tirage", "gift-end")] });
      }
      hark.home.set(cards);
    }
    function setOpen(on) { open = on; hark.storage.write("etat.json", { open }); publish(); }

    // --- Lancer (panel, accueil, récompense) ---------------------------------------------------------------------------------
    const host = () => ({ id: "", login: "", name: hark.twitch.broadcaster?.name || hark.twitch.broadcaster?.login || "Le streamer" });
    function launch(game, o = {}) {
      if (game === "roue") return playWheel(host(), clean(o.wheel, 40));
      if (game === "des") return playDice(host(), clean(o.dice, 8) || "2d6");
      if (ROUNDS.includes(game)) return openRound(game);
      throw new Error("Jeu inconnu");
    }
    let notice = "";
    function act(action) {
      if (action === "open" || action === "close") setOpen(action === "open");
      else if (action === "start") startRound();
      else if (action === "cancel") cancelRound();
      else if (action === "skip") skip();
      else if (action === "draw") draw();
      else if (action === "gift-close") closeGift();
      else if (action === "gift-end") { clearTimeout(giftTimer); gift = null; saveGift(); }
      else if (String(action).startsWith("play:")) launch(action.slice(5));
      else throw new Error("Action inconnue");
    }
    hark.on("home:action", (action) => { notice = ""; try { act(action); } catch (err) { notice = err.message; publish(); } });

    // --- Chat ----------------------------------------------------------------------------------------------------------------
    // Délai entre deux parties, par viewer et par jeu. Vrai si elle peut commencer (et le délai repart).
    function cooled(u, game, seconds) {
      const key = game + ":" + u.id, until = cooldowns.get(key) || 0;
      if (!u.test && !u.owner && until > Date.now()) throw new Error(`encore ${Math.ceil((until - Date.now()) / 1000)} s avant de rejouer.`);
      if (cooldowns.size > 5000) for (const [k, t] of cooldowns) if (t < Date.now()) cooldowns.delete(k);
      return () => cooldowns.set(key, Date.now() + seconds * 1000);
    }
    const ready = () => { if (busy()) throw new Error("trop de jeux en attente, réessaie dans un instant."); };
    function solo(u, game, seconds, run) { ready(); const done = cooled(u, game, seconds); run(); done(); }

    async function command(u, cmd, args) {
      const s = S(), is = (key) => cmd === String(s[key] || "").trim().toLowerCase() && cmd !== "";
      if (is("giftCommand")) return enter(u);
      if (tokensOn() && is("tokensCommand")) {
        if (u.mod && args.length > 1) { // modo : « !jetons @pseudo +50 »
          const t = known.get(args[0].replace(/^@/, "").toLowerCase()), n = /^[+-]?\d{1,7}$/.test(args[1]) ? Number(args[1]) : 0;
          if (!t || !n || u.test) return;
          give(t, n);
          return say(`${t.name} a maintenant ${money(balance(t))}.`);
        }
        const done = cooled(u, "jetons", 15);
        done();
        return say(u.test ? `@${u.name} jetons illimités (test)` : fill("msgTokens", { user: u.name, solde: balance(u), gagnees: accounts[u.id]?.w || 0 }), u.test);
      }
      if (tokensOn() && is("topCommand")) {
        cooled({ id: "" }, "top", 20)();
        return say("🏆 " + (ranking(5).map((x, i) => `${i + 1}. ${x.name} (${x.tokens})`).join(" · ") || "personne pour l'instant"), u.test);
      }
      // Répondre à un duel, ou rejoindre un jeu ouvert par le streamer : possible même quand les jeux sont fermés.
      if (is("acceptCommand") || is("refuseCommand")) return answer(u, is("acceptCommand"));
      if (round && cmd === String(joinCommand(round.game)).toLowerCase()) return join(u, args);
      if (!open && !u.mod && !u.test) return;
      if (s.wheelOn && is("wheelCommand")) {
        if ((s.wheelWho === "mods" && !u.mod && !u.test) || (s.wheelWho === "subs" && !u.sub && !u.mod && !u.test)) return;
        return solo(u, "roue", int(s.wheelCooldown, 0, 86400), () => playWheel(u, args.join(" ")));
      }
      const wait = int(s.userCooldown, 0, 3600);
      if (s.diceOn && is("diceCommand")) return solo(u, "des", wait, () => playDice(u, args[0]));
      if (s.slotOn && is("slotCommand")) return solo(u, "slot", wait, () => playSlot(u, args[0]));
      if (s.coinOn && (is("headsCommand") || is("tailsCommand"))) return solo(u, "piece", wait, () => playCoin(u, is("headsCommand") ? "pile" : "face", args[0]));
      if (s.duelOn && is("duelCommand")) return solo(u, "duel", wait, () => challenge(u, args));
      const game = ROUNDS.find((g) => s[g + "On"] && (is(g + "Command") || (g === "roulette" && is("betCommand"))));
      if (game && !round) {
        if (s.roundWho === "mods" && !u.mod && !u.test) return;
        const left = Math.ceil((lastRound + int(s.roundCooldown, 0, 3600) * 1000 - Date.now()) / 1000);
        if (left > 0 && !u.mod && !u.test) throw new Error(`prochain jeu à plusieurs dans ${left} s.`);
        if (game === "roulette" && is("betCommand") && !args.some(G.rouletteChoice)) return;
        openRound(game, u.test);
        if (game !== "roulette" || args.length) join(u, args); // celui qui ouvre participe
      }
    }
    hark.on("twitch:channel.chat.message", async (e) => {
      const text = String(e.message?.text || "").trim(), id = String(e.chatter_user_id || "");
      const owner = has(e.badges, "broadcaster"), mod = owner || has(e.badges, "moderator");
      const u = { id, login: String(e.chatter_user_login || e.chatter_user_name || "").toLowerCase(), name: String(e.chatter_user_name || e.chatter_user_login || "?"), test: !!e._test, owner, mod, sub: has(e.badges, "subscriber", "founder") };
      if (!u.test && String(S().ignored || "").toLowerCase().split(/[\s,;]+/).some((x) => x && x.replace(/^@/, "") === u.login)) return; // autres bots
      if (!u.test && id) {
        known.delete(u.login);
        known.set(u.login, { id, login: u.login, name: u.name });
        if (known.size > 3000) known.delete(known.keys().next().value);
        const w = gift?.winners.find((x) => x.id === id && x.at && !x.seen);
        if (w) { w.seen = true; saveGift(); }
        const gain = int(S().chatTokens, 0, 1000), last = presence.get(id) || 0;
        if (gain && Date.now() - last > 5 * 60000) { presence.set(id, Date.now()); if (presence.size > 5000) presence.delete(presence.keys().next().value); give(u, gain); }
      }
      if (!text.startsWith("!")) return;
      const [cmd, ...args] = text.split(/\s+/);
      try { await command(u, cmd.toLowerCase(), args.slice(0, 5)); } catch (err) { refuse(u, err.message); }
    });

    function announce() {
      const s = S(), list = [];
      const add = (on, key, description, permission = "everyone") => { if (on && s[key]) list.push({ name: s[key], description, permission }); };
      const rounds = s.roundWho === "mods" ? "moderator" : "everyone";
      add(s.wheelOn, "wheelCommand", "Tourner la roue de la fortune", { mods: "moderator", subs: "subscriber" }[s.wheelWho] || "everyone");
      add(s.diceOn, "diceCommand", "Lancer des dés (2d6, d20…)");
      add(s.coinOn, "headsCommand", "Parier sur pile"); add(s.coinOn, "tailsCommand", "Parier sur face");
      add(s.slotOn, "slotCommand", "Jouer à la machine à sous");
      add(s.duelOn, "duelCommand", "Défier quelqu'un aux dés"); add(s.duelOn, "acceptCommand", "Accepter un duel"); add(s.duelOn, "refuseCommand", "Refuser un duel");
      add(s.rouletteOn, "rouletteCommand", "Ouvrir la roulette", rounds); add(s.rouletteOn, "betCommand", "Parier à la roulette");
      add(s.courseOn, "courseCommand", "Lancer ou rejoindre une course", rounds);
      add(s.survieOn, "survieCommand", "Lancer ou rejoindre le dernier survivant", rounds);
      add(true, "giftCommand", "Participer au tirage au sort");
      add(s.tokens !== false, "tokensCommand", "Voir ses jetons"); add(s.tokens !== false, "topCommand", "Classement des jetons");
      hark.chat.commands?.(list);
    }
    hark.on("settings", () => { announce(); publish(); });
    announce();

    // --- Routes ------------------------------------------------------------------------------------------------------------------
    const full = () => ({ ...view(), wheels, history, top: ranking(50), players: Object.keys(accounts).length });
    const route = (fn) => (req) => { try { fn(req.json || {}); return { json: full() }; } catch (err) { return { status: 400, text: err.message }; } };
    hark.http.get("/state", () => ({ json: full() }));
    hark.http.get("/screen", () => ({ json: { ...view(), show: current?.show || null } })); // page OBS ouverte en cours de route
    hark.http.post("/action", route((b) => act(String(b.action || ""))));
    hark.http.post("/launch", route((b) => launch(b.game, b)));
    hark.http.post("/gift", route(openGift));
    hark.http.post("/wheel/save", route((b) => {
      const name = clean(b.name, 40);
      const segments = (Array.isArray(b.segments) ? b.segments : []).slice(0, SEGMENTS_MAX).map((s) => ({ label: clean(s?.label, 60), weight: int(s?.weight, 1, 1000), tokens: int(s?.tokens, -1e6, 1e6, 0) })).filter((s) => s.label);
      if (!name) throw new Error("Donne un nom à la roue");
      if (segments.length < 2) throw new Error("Il faut au moins 2 cases");
      const i = wheels.list.findIndex((w) => w.id === b.id);
      if (wheels.list.some((w, j) => j !== i && w.name.toLowerCase() === name.toLowerCase())) throw new Error("Une autre roue porte déjà ce nom");
      if (i < 0 && wheels.list.length >= WHEELS_MAX) throw new Error(`${WHEELS_MAX} roues au plus`);
      const w = { id: i >= 0 ? wheels.list[i].id : uid(), name, segments };
      if (i >= 0) wheels.list[i] = w; else wheels.list.push(w);
      hark.storage.write("roues.json", wheels);
    }));
    hark.http.post("/wheel/use", route((b) => { if (wheels.list.some((w) => w.id === b.id)) { wheels.active = b.id; hark.storage.write("roues.json", wheels); } }));
    hark.http.post("/wheel/delete", route((b) => {
      if (wheels.list.length < 2) throw new Error("Garde au moins une roue");
      wheels.list = wheels.list.filter((w) => w.id !== b.id);
      if (!wheels.list.some((w) => w.id === wheels.active)) wheels.active = wheels.list[0].id;
      hark.storage.write("roues.json", wheels);
    }));
    hark.http.post("/tokens/set", route((b) => {
      const a = Object.hasOwn(accounts, String(b.id)) && accounts[b.id];
      if (!a) throw new Error("Viewer inconnu");
      a.t = int(b.tokens, 0, 1e9);
      saveNow();
    }));
    hark.http.post("/tokens/reset", route(() => { accounts = {}; saveNow(); }));
    // Récompense de Points de chaîne : { user_id, user_name, game, tokens, input, test } → { ok, reason }. La partie est offerte.
    hark.http.post("/play", async (req) => {
      const b = req.json || {};
      const u = { id: String(b.user_id || ""), login: clean(b.user_name, 60).toLowerCase(), name: clean(b.user_name, 60) || "?", test: !!b.test, sub: false, mod: false };
      try {
        if (!u.id && !u.test) throw new Error("viewer inconnu");
        if (b.game === "jetons") { if (!tokensOn()) throw new Error("les jetons sont désactivés"); give(u, int(b.tokens, 1, 1e6)); }
        else if (b.game === "tirage") { if (!gift?.open) throw new Error("aucun tirage ouvert"); if (!u.test) await enter(u); }
        else if (ROUNDS.includes(b.game)) {
          if (round && round.game !== b.game) throw new Error(`un autre jeu est en cours : ${NAMES[round.game]}`);
          if (b.game !== "roulette" && round && (round.players.some((p) => p.id === u.id) || round.players.length >= MAX_PLAYERS[b.game])) throw new Error("déjà inscrit, ou complet");
          if (b.game === "roulette" && round) throw new Error("la roulette est déjà ouverte");
          if (!round) openRound(b.game, u.test);
          if (b.game !== "roulette") join(u, [], true);
        } else {
          ready();
          if (b.game === "roue") playWheel(u, clean(b.input, 40));
          else if (b.game === "des") playDice(u, G.parseDice(b.input) ? b.input : "2d6");
          else if (b.game === "slot") playSlot(u, "", true);
          else throw new Error("jeu inconnu");
        }
        return { json: { ok: true } };
      } catch (err) { return { json: { ok: false, reason: err.message } }; }
    }, { shared: true });

    // --- Démarrage ------------------------------------------------------------------------------------------------------------------
    const lost = hark.storage.read("manche.json", null);
    if (lost?.players?.length) {
      for (const p of lost.players) give(p, p.bet || 0);
      hark.log(`${NAMES[lost.game]} interrompu par l'arrêt de Hark! : mises rendues.`);
    }
    if (lost) { saveNow(); hark.storage.write("manche.json", null); }
    for (const w of gift?.winners || []) w.at ||= Date.now();
    scheduleGift();
    publish();
    stopFn = () => {
      if (round) cancelRound(true);
      stopped = true;
      for (const t of [roundTimer, showTimer, giftTimer, publishTimer, giftSave]) clearTimeout(t);
      if (giftSave) hark.storage.write("tirage.json", gift);
      if (saveTimer) saveNow();
    };
  },
  stop() { stopFn?.(); },
};
