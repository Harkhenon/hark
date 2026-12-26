// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Overlay des jeux. Le plugin envoie un « show » dont le résultat est déjà connu ; chaque jeu est une fonction qui prépare son
// décor et renvoie draw(t), appelée à chaque image avec le temps écoulé (ms). Une page ouverte en cours de route est donc juste.
// Classes pour le CSS personnalisé : .box (#game, #lobby, #gift), .head, .who, .body, .result, .done, .good, .wait, .cmd.
(() => {
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.get("preview") === "1" || Hark.example, MUTE = params.get("muet") === "1";
  if (PREVIEW && !Hark.example) document.documentElement.classList.add("preview-bg");
  const $ = (id) => document.getElementById(id);
  const box = $("game");
  let S = {};

  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter((k) => k != null)); return n; };
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const ease = (x, p = 4) => 1 - Math.pow(1 - clamp(x), p);
  const any = (list) => list[Math.floor(Math.random() * list.length)]; // décor seulement : le résultat vient du plugin
  const coins = (n) => `${n} jeton${Math.abs(n) > 1 ? "s" : ""}`;
  const em = () => parseFloat(getComputedStyle(document.body).fontSize) || 26;

  // --- Sons fabriqués sur place (aucun fichier) ------------------------------------------------------------
  let audio = null, quiet = PREVIEW; // aperçu : sons seulement quand on clique sur un jeu, pas à chaque boucle
  function note(freq, at = 0, length = .1, type = "triangle", level = .3, slide = 0) {
    if (MUTE || quiet || S.sounds === false || !Number(S.volume)) return;
    try {
      audio ||= new AudioContext();
      if (audio.state === "suspended") audio.resume().catch(() => {});
      const t = audio.currentTime + at, o = audio.createOscillator(), g = audio.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + length);
      g.gain.setValueAtTime(level * Math.min(100, S.volume) / 100, t);
      g.gain.exponentialRampToValueAtTime(.0001, t + length);
      o.connect(g).connect(audio.destination);
      o.start(t); o.stop(t + length);
    } catch {}
  }
  const tick = () => note(900, 0, .04, "square", .12);
  const win = () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * .11, .3));
  const fail = () => [392, 370, 349, 262].forEach((f, i) => note(f, i * .2, i === 3 ? .6 : .2, "sawtooth", .14));
  const whoops = () => note(700, 0, .45, "sine", .3, 120);
  // Un son à chaque changement de valeur (case de la roue, symbole…), sans rattraper ceux d'avant l'ouverture de la page.
  const onChange = (fn) => { let last = null; return (v) => { if (last !== null && v !== last) fn(v); last = v; }; };

  // --- Roues dessinées -----------------------------------------------------------------------------------------
  const PALETTE = ["#ff4fa3", "#7c4dff", "#00b8d4", "#ffb300", "#43a047", "#ff7043", "#3f7cff", "#d81b60"];
  function canvas(size) {
    const px = size * em(), k = Math.min(3, devicePixelRatio || 1), c = el("canvas");
    c.width = c.height = Math.round(px * k);
    c.style.width = c.style.height = px + "px";
    const g = c.getContext("2d");
    g.scale(k, k);
    return { c, g, px, r: px / 2 };
  }
  const TAU = Math.PI * 2;

  const GAMES = {
    roue(show, body) {
      const { c, g, px, r } = canvas(17), total = show.segments.reduce((s, x) => s + x.weight, 0), R = r * .9;
      body.append(c);
      let a = 0;
      const parts = show.segments.map((s, i, all) => {
        const size = (s.weight / total) * TAU, p = { from: a, size, label: s.label, color: PALETTE[(i === all.length - 1 && i % PALETTE.length === 0 ? 3 : i) % PALETTE.length] };
        a += size;
        return p;
      });
      const hit = parts[show.index], target = TAU * 7 - (hit.from + hit.size * show.at); // la case gagnante finit sous la flèche
      const step = onChange(tick);
      const family = getComputedStyle(document.body).fontFamily;
      return (t) => {
        const turn = target * ease(t / show.ms, 4), done = t >= show.ms;
        g.clearRect(0, 0, px, px);
        g.save();
        g.translate(r, r);
        g.rotate(turn - Math.PI / 2);
        for (const p of parts) {
          g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, p.from, p.from + p.size); g.closePath();
          g.globalAlpha = done && p !== hit ? .35 : 1;
          g.fillStyle = p.color; g.fill();
          g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,.7)"; g.stroke();
          g.save();
          g.rotate(p.from + p.size / 2);
          let font = Math.min(px * .045, Math.max(px * .022, p.size * R * .45));
          g.font = `800 ${font}px ${family}`;
          const room = R * .7, wide = g.measureText(p.label).width; // trop long : plus petit, puis coupé
          if (wide > room) { font = Math.max(px * .027, (font * room) / wide); g.font = `800 ${font}px ${family}`; }
          g.fillStyle = "#fff"; g.textAlign = "right"; g.textBaseline = "middle";
          g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 4;
          let text = p.label;
          while (text.length > 2 && g.measureText(text).width > room + 1) text = [...text].slice(0, -2).join("") + "…";
          g.fillText(text, R * .85, 0);
          g.restore();
        }
        g.restore();
        g.globalAlpha = 1;
        g.beginPath(); g.arc(r, r, R, 0, TAU); g.lineWidth = px * .025; g.strokeStyle = S.winColor || "#ffd166"; g.stroke();
        for (let i = 0; i < 20; i++) { // ampoules
          const b = (i / 20) * TAU, lit = (i + Math.floor(t / (done ? 120 : 260))) % 2;
          g.beginPath(); g.arc(r + Math.cos(b) * R, r + Math.sin(b) * R, px * .011, 0, TAU); g.fillStyle = lit ? "#fff" : "#8a5a00"; g.fill();
        }
        g.beginPath(); g.arc(r, r, px * .05, 0, TAU); g.fillStyle = "#fff"; g.fill();
        g.beginPath(); g.moveTo(r, px * .11); g.lineTo(r - px * .032, px * .005); g.lineTo(r + px * .032, px * .005); g.closePath();
        g.fillStyle = "#fff"; g.strokeStyle = "#221a30"; g.lineWidth = 3; g.stroke(); g.fill();
        const under = (((-turn) % TAU) + TAU) % TAU;
        step(parts.findIndex((p) => under >= p.from && under < p.from + p.size));
      };
    },

    roulette(show, body) {
      const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
      const { c, g, px, r } = canvas(13), n = ORDER.length, slice = TAU / n, R = r * .95;
      const bets = el("div", "bets", ...show.bets.map((b) => el("div", b.won ? "won" : "lost", el("span", "", b.name), el("span", "", (/^\d+$/.test(b.choice) ? "n° " : "") + b.choice + (b.bet ? " · " + b.bet : "")))), show.more ? el("div", "", `et ${show.more} de plus`) : null);
      body.append(el("div", "table", c, bets));
      const pocket = ORDER.indexOf(show.number) * slice;
      const step = onChange(tick);
      return (t) => {
        const x = clamp(t / show.ms), wheel = -ease(x, 2) * TAU * 1.5, ball = wheel + pocket - Math.PI / 2 + (1 - ease(x, 3)) * TAU * 9;
        const drop = clamp((x - .55) / .35), hop = Math.abs(Math.sin(drop * 14)) * (1 - drop) * .06; // la bille descend en rebondissant
        g.clearRect(0, 0, px, px);
        g.beginPath(); g.arc(r, r, R, 0, TAU); g.fillStyle = "#5b3416"; g.fill();
        g.save(); g.translate(r, r); g.rotate(wheel - Math.PI / 2);
        ORDER.forEach((num, i) => {
          g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R * .86, (i - .5) * slice, (i + .5) * slice); g.closePath();
          g.fillStyle = i === 0 ? "#15803d" : i % 2 ? "#c81e3a" : "#1b1b22"; g.fill();
          g.strokeStyle = "rgba(255,220,140,.6)"; g.lineWidth = 1; g.stroke();
          g.save(); g.rotate(i * slice); g.translate(R * .76, 0); g.rotate(Math.PI / 2);
          g.fillStyle = "#fff"; g.font = `800 ${px * .038}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(num, 0, 0); g.restore();
        });
        g.beginPath(); g.arc(0, 0, R * .5, 0, TAU); g.fillStyle = "#3d2310"; g.fill();
        g.beginPath(); g.arc(0, 0, R * .12, 0, TAU); g.fillStyle = S.winColor || "#ffd166"; g.fill();
        g.restore();
        const br = R * (.93 - drop * .33 + hop);
        g.beginPath(); g.arc(r + Math.cos(ball) * br, r + Math.sin(ball) * br, px * .02, 0, TAU); g.fillStyle = "#fff"; g.shadowColor = "#000"; g.shadowBlur = 6; g.fill(); g.shadowBlur = 0;
        step(x < 1 ? Math.floor((ball - wheel) / slice / 4) : 0);
      };
    },

    des(show, body) { const d = dice(show.rolls, show.sides, show.ms); body.append(d.node); return d.draw; },

    duel(show, body) {
      const d = show.rolls.map((r) => dice(r, 6, show.ms));
      const side = (i) => el("div", "side" + (i === show.winner ? "" : " lost"), el("div", "name", show.names[i]), d[i].node);
      body.append(el("div", "versus", side(0), el("div", "vs", "VS"), side(1)));
      return (t) => d.forEach((x) => x.draw(t));
    },

    piece(show, body) {
      const coin = el("div", "coin", el("i", "", el("u", "", "👑"), "PILE"), el("i", "", el("u", "", "😎"), "FACE"));
      body.append(coin);
      const end = 360 * 8 + (show.side === "face" ? 180 : 0), step = onChange(tick);
      return (t) => {
        const x = clamp(t / show.ms), a = end * ease(x, 2);
        coin.style.transform = `perspective(30em) translateY(${-Math.sin(x * Math.PI) * 1.4}em) scale(${1 + Math.sin(x * Math.PI) * .25}) rotateX(${a}deg)`;
        step(Math.floor(a / 180));
      };
    },

    slot(show, body) {
      const SYM = ["🍒", "🍋", "🍇", "🔔", "💎", "7️⃣"];
      const reels = show.reels.map((hit, i) => {
        const n = 18 + i * 8, strip = el("div", "strip");
        for (let k = 0; k < n; k++) strip.append(el("span", "", any(SYM)));
        strip.append(el("span", "", SYM[hit]));
        return { strip, n, stop: show.ms * (.5 + i * .23), step: onChange(tick), stopped: onChange(() => note(220, 0, .15, "square", .25)) };
      });
      body.append(el("div", "reels", ...reels.map((r) => el("div", "reel", r.strip))));
      return (t) => reels.forEach((r) => {
        const x = clamp(t / r.stop), pos = r.n * ease(x, 2.4);
        r.strip.style.transform = `translateY(${-(pos / (r.n + 1)) * 100}%)`;
        if (x < 1) r.step(Math.round(pos));
        r.stopped(x >= 1);
      });
    },

    course(show, body) {
      const lanes = show.racers.map((r, i) => {
        const bubble = el("em", ""), animal = el("b", "", r.emoji), runner = el("div", "runner", bubble, animal);
        return { r, runner, animal, bubble, lane: el("div", "lane" + (i === show.winner ? " first" : ""), el("span", "label", r.name), runner) };
      });
      const track = el("div", "track", ...lanes.map((l) => l.lane));
      if (lanes.length > 8) track.style.fontSize = ".8em";
      body.append(track);
      const said = onChange((v) => { if (v) whoops(); });
      return (t) => {
        // D'abord, les animaux trépignent sur la ligne de départ.
        const go = show.ms * .08, x = clamp((t - go) / (show.ms - go)), steps = show.racers[0].pts.length - 1, at = x * steps, k = Math.min(steps - 1, Math.floor(at));
        const width = track.clientWidth - lanes[0].runner.offsetWidth - em() * .5;
        let slips = 0;
        lanes.forEach(({ r, runner, animal, bubble }, i) => {
          const p = r.pts[k] + (r.pts[k + 1] - r.pts[k]) * (at - k), ev = x > 0 && x < 1 ? r.ev[k] : null;
          const run = x < 1 ? Math.abs(Math.sin(t / 90 + i)) : 0, slip = ev && ev !== "🚀";
          if (slip) slips++;
          runner.style.transform = `translateX(${p * width}px)`;
          animal.style.transform = `translateY(${-run * .18}em) scaleX(-1) rotate(${slip ? Math.sin(t / 70) * 35 : 0}deg)`;
          bubble.textContent = ev || "";
          bubble.style.opacity = ev ? 1 : 0;
        });
        said(slips);
      };
    },

    survie(show, body) {
      const fate = el("div", "fate", "Qui restera le dernier ?"), chips = show.names.map((n) => el("span", "", n));
      body.append(fate, el("div", "crowd", ...chips));
      const outAt = new Map(show.steps.flatMap((s, i) => s.out.map((p) => [p, i])));
      const step = onChange(whoops);
      return (t) => {
        const k = Math.floor(t / show.step) - 1, s = show.steps[Math.min(k, show.steps.length - 1)]; // 1er temps : présentation
        fate.textContent = s ? s.text : "Qui restera le dernier ?";
        chips.forEach((c, i) => { c.classList.toggle("out", outAt.has(i) && outAt.get(i) <= k); c.classList.toggle("king", i === show.winner && t >= show.ms); });
        step(Math.min(k, show.steps.length - 1));
      };
    },

    tirage(show, body) {
      const base = show.names.length ? show.names : [show.user], names = [];
      for (let i = 0; i < 46; i++) names.push(base[i % base.length]);
      const hit = el("span", "hit", show.user), strip = el("div", "", ...names.map((n) => el("span", "", n)), hit, el("span", "", any(base)), el("span", "", any(base)));
      body.append(el("div", "drum", strip, el("div", "aim")));
      const total = names.length + 3, step = onChange(tick);
      return (t) => {
        const pos = names.length * ease(t / show.ms, 4);
        // Une ligne = 3em, la fenêtre en montre trois : celle du milieu est la bonne.
        strip.style.transform = `translateY(calc(3em - ${(pos / total) * 100}%))`;
        step(Math.round(pos));
      };
    },
  };

  // Dés : cubes en 3D à 6 faces, sinon une pierre où défilent les nombres.
  const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const FACE = { 1: "", 2: "rotateY(90deg)", 3: "rotateX(90deg)", 4: "rotateX(-90deg)", 5: "rotateY(-90deg)", 6: "rotateY(180deg)" };
  const SHOW = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] }; // rotation X, Y qui montre cette face
  function dice(rolls, sides, ms) {
    const step = onChange(() => note(180 + Math.random() * 160, 0, .06, "square", .2));
    const all = rolls.map((v, i) => {
      const stop = ms * (.7 + (.3 * (i + 1)) / rolls.length);
      if (sides !== 6) {
        const num = el("span", "", "?"), gem = el("div", "gem", num);
        return { node: gem, draw(t) {
          const x = clamp(t / stop);
          num.textContent = x >= 1 ? v : 1 + (Math.floor(t / 70) * 7 + i * 3) % sides;
          gem.style.transform = `translateY(${-Math.abs(Math.sin(x * 9)) * (1 - x) * 2}em) rotate(${(1 - ease(x, 2)) * 900}deg)`;
        } };
      }
      const cube = el("div", "cube");
      for (let f = 1; f <= 6; f++) {
        const face = el("i");
        for (const p of PIPS[f]) { const dot = el("b"); dot.style.gridArea = `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}`; face.append(dot); }
        face.style.transform = `${FACE[f]} translateZ(1.5em)`;
        cube.append(face);
      }
      const [rx, ry] = SHOW[v];
      return { node: cube, draw(t) {
        const x = clamp(t / stop), left = 1 - ease(x, 2.2);
        // Légèrement de biais à l'arrivée, pour garder le relief.
        cube.style.transform = `translateY(${-Math.abs(Math.sin(x * 9.4)) * (1 - x) * 2.4}em) rotateX(${-12 + left * 1080}deg) rotateY(${14 + left * 900}deg) rotateX(${rx}deg) rotateY(${ry}deg)`;
      } };
    });
    return { node: el("div", "dice", ...all.map((d) => d.node)), draw(t) { all.forEach((d) => d.draw(t)); if (t < ms) step(Math.floor(t / 240)); } };
  }

  // --- Titre et résultat de chaque jeu ------------------------------------------------------------------------------
  const TITLES = {
    roue: (s) => s.title, des: (s) => "lance les dés", piece: (s) => `parie sur ${s.choice}`, slot: () => "tente sa chance",
    duel: (s) => "Duel" + (s.bet ? ` pour ${coins(s.bet)}` : ""), roulette: () => "Rien ne va plus !", course: () => "La grande course", survie: () => "Dernier survivant", tirage: (s) => s.title,
  };
  const RESULTS = {
    roue: (s) => s.segments[s.index].label,
    des: (s) => (s.rolls.length > 1 ? `${s.rolls.join(" + ")} = ${s.total}` : String(s.total)),
    piece: (s) => `${s.side === "pile" ? "Pile" : "Face"} : ${s.good ? "gagné" + (s.gain ? ` ! +${coins(s.gain - s.bet)}` : " !") : "perdu…"}`,
    slot: (s) => (s.good ? "GAGNÉ !" + (s.gain ? ` +${coins(s.gain - s.bet)}` : "") : s.pay ? (s.bet ? "Mise récupérée" : "Presque !") : "Dommage…"),
    duel: (s) => `${s.names[s.winner]} l'emporte !`,
    roulette: (s) => { const w = s.bets.filter((b) => b.won); return `${s.number} ${s.color}` + (w.length ? ` : bravo ${[...new Set(w.map((b) => b.name))].slice(0, 3).join(", ")} !` : " : la banque gagne"); },
    course: (s) => `${s.racers[s.winner].emoji} ${s.racers[s.winner].name} gagne !` + (s.pot ? ` +${coins(s.pot)}` : ""),
    survie: (s) => `👑 ${s.names[s.winner]} a survécu !` + (s.pot ? ` +${coins(s.pot)}` : ""),
    tirage: (s) => `🎉 Bravo ${s.user} !`,
  };

  function confetti() {
    if (S.confetti === false) return;
    box.style.setProperty("--fall", box.offsetHeight + 30 + "px");
    for (let i = 0; i < 70; i++) {
      const c = el("i", "confetti");
      c.style.cssText = `left:${Math.random() * 100}%;background:${PALETTE[i % PALETTE.length]};animation-delay:${Math.random() * .8}s`;
      c.addEventListener("animationend", () => c.remove());
      box.append(c);
    }
  }

  // --- Déroulement ------------------------------------------------------------------------------------------------------
  let show = null, draw = null, frame = 0, state = null;
  function start(s) {
    if (!GAMES[s?.game] || Date.now() > s.startedAt + s.ms + s.hold) return;
    show = s;
    const body = el("div", "body");
    const solo = s.user && s.game !== "tirage";
    box.className = "box g-" + s.game + (s.good ? " good" : "");
    box.replaceChildren(el("div", "head", el("span", "", s.icon), solo ? el("span", "who", s.user) : null, el("span", "", (solo && s.game === "roue" ? "· " : "") + TITLES[s.game](s))), body,
      el("div", "result", RESULTS[s.game](s)), s.game === "tirage" ? el("div", "small", `${s.count} participant${s.count > 1 ? "s" : ""}`) : "");
    box.hidden = false;
    draw = GAMES[s.game](s, body);
    draw(Math.max(0, Date.now() - s.startedAt));
    waiting();
    fit();
    void box.offsetWidth;
    box.classList.add("on");
    cancelAnimationFrame(frame);
    loop();
  }
  function loop() {
    if (!show) return;
    const t = Math.max(0, Date.now() - show.startedAt);
    if (t > show.ms + show.hold) return stop();
    draw(t);
    if (t >= show.ms && !box.classList.contains("done")) {
      box.classList.add("done");
      if (t < show.ms + 1500) { if (show.good) { win(); confetti(); } else fail(); }
    }
    frame = requestAnimationFrame(loop);
  }
  function stop() {
    cancelAnimationFrame(frame);
    show = draw = null;
    box.classList.remove("on");
    setTimeout(() => { if (show) return; box.hidden = true; box.replaceChildren(); waiting(); }, 350);
  }

  // Inscriptions d'un jeu à plusieurs, et tirage ouvert : cachés pendant une animation.
  function card(node, on, build) {
    if (!on) { node.classList.remove("on"); node.hidden = true; return; }
    node.replaceChildren(...build());
    const fresh = node.hidden;
    node.hidden = false;
    if (fresh) void node.offsetWidth;
    node.classList.add("on");
  }
  const left = (ends) => { const s = Math.max(0, Math.ceil((ends - Date.now()) / 1000)); return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}` : s + " s"; };
  function waiting() {
    const l = state?.lobby, g = state?.gift, free = !show && S.showLobby !== false;
    card($("lobby"), free && l, () => {
      const bar = el("i");
      bar.style.transform = `scaleX(${clamp((l.endsAt - Date.now()) / (l.endsAt - l.startedAt))})`;
      return [el("div", "", `${l.icon} ${l.name}`), el("div", "", "écris ", el("span", "cmd", l.command + (l.game === "roulette" ? " rouge" : ""))),
        el("div", "small", `${l.cost ? coins(l.cost) + " · " : ""}départ dans ${left(l.endsAt)} · ${l.count} ${l.game === "roulette" ? "pari" : "joueur"}${l.count > 1 ? "s" : ""}`),
        el("div", "people", l.players.map((p) => p.name + (p.choice ? ` (${p.choice})` : "")).join(", ")), el("div", "time", bar)];
    });
    card($("gift"), free && g?.open, () => [el("div", "", "🎁 " + g.title), el("div", "", "écris ", el("span", "cmd", g.command)), el("div", "small", `${g.count} participant${g.count > 1 ? "s" : ""}${g.endsAt ? " · fin dans " + left(g.endsAt) : ""}`)]);
    fit();
  }
  setInterval(() => { if (!show && state && (state.lobby || state.gift?.open)) waiting(); }, 500);

  // Toujours en entier dans la source, quelle que soit sa taille.
  function fit() {
    const n = $("fit"), k = Math.min(1, innerWidth / n.offsetWidth, innerHeight / n.offsetHeight);
    n.style.transform = k < 1 ? `scale(${k})` : "";
    n.style.flex = "none";
    n.style.transformOrigin = { haut: "top", bas: "bottom" }[S.position] || "center";
  }
  addEventListener("resize", fit);

  function apply(s) {
    S = s || {};
    const r = document.documentElement.style;
    Hark.paint({ ...S, cardColor: S.cardColor || "#15101f" }, "cardColor", "card", Number(S.cardOpacity) || 0);
    Hark.paint({ ...S, accentColor: S.accentColor || "#ff4fa3" }, "accentColor", "accent");
    r.setProperty("--win", S.winColor || "#ffd166");
    r.setProperty("--text", S.textColor || "#ffffff");
    r.setProperty("--size", (Number(S.textSize) || 26) + "px");
    r.setProperty("--font", `"${S.fontFamily || "Segoe UI"}"`);
    Hark.look(S, "600;700;800");
    document.body.className = "pos-" + (S.position || "centre");
    waiting();
  }

  if (!PREVIEW) {
    const catchUp = () => Hark.api("screen").then((v) => { state = v; waiting(); if (v.show && !show) start(v.show); }).catch(() => {});
    Hark.overlay(apply);
    Hark.on("settings", catchUp); // envoyés à chaque connexion : page ouverte en cours de partie, ou après une coupure
    Hark.on("state", (v) => { state = v; waiting(); });
    Hark.on("show", start);
    Hark.on("skip", () => { if (show) stop(); });
    return;
  }

  // --- Aperçu : parties d'exemple, en boucle -----------------------------------------------------------------------------------
  const N = ["Luna", "Karim", "Zoé_22", "MaxLeChat", "Biscotte", "Théo", "Nina", "Pixel"];
  const DEMO = {
    roue: () => ({ ms: 6500, user: "Luna", title: "Fortune", at: .5, index: 2, good: true, segments: [["+50 jetons", 3], ["Raconte une blague", 3], ["+100 jetons", 2], ["Rien du tout 😅", 3], ["On spamme un emoji", 2], ["-20 jetons", 2], ["Compliment au chat", 3], ["JACKPOT", 1]].map(([label, weight]) => ({ label, weight })) }),
    des: () => ({ ms: 2400, user: "Karim", sides: 6, rolls: [6, 6, 5], total: 17, good: true }),
    duel: () => ({ ms: 3200, names: ["Luna", "Karim"], rolls: [[6, 4], [3, 2]], winner: 0, bet: 50, good: true }),
    piece: () => ({ ms: 2600, user: "Nina", side: "face", choice: "pile", bet: 20, gain: 0, good: false }),
    slot: () => ({ ms: 4200, user: "Pixel", reels: [4, 4, 4], pay: 25, bet: 10, gain: 250, good: true }),
    roulette: () => ({ ms: 7500, number: 17, color: "noir", more: 0, good: true, bets: [["Luna", "noir", 50, 1], ["Zoé_22", "17", 10, 1], ["Théo", "rouge", 100, 0], ["Nina", "pair", 20, 0]].map(([name, choice, bet, won]) => ({ name, choice, bet, won: !!won })) }),
    course: () => ({ ms: 13000, winner: 2, pot: 60, good: true, racers: ["🐌", "🦆", "🐢", "🦄", "🐸", "🦖"].map((emoji, i) => {
      let x = 0; const ev = { [2 + i]: i % 2 ? "🚀" : "🍌" }, steps = Array.from({ length: 12 }, (_, k) => (ev[k] ? (i % 2 ? 190 : 4) : 40 + ((i * 37 + k * 53) % 60))), total = steps.reduce((a, b) => a + b);
      return { name: N[i], emoji, ev, pts: [0, ...steps.map((s) => ((x += s) / total) * (i === 2 ? 1 : .78 + i * .03))] };
    }) }),
    survie: () => ({ ms: 13000, step: 2600, names: N.slice(0, 5), winner: 3, pot: 50, good: true, steps: [{ text: "Luna glisse sur une peau de banane", out: [0] }, { text: "Théo… non, Karim rage quit", out: [1] }, { text: "MaxLeChat pousse Biscotte dans la piscine", out: [4] }, { text: "Zoé_22 se fait enlever par des extraterrestres", out: [2] }] }),
    tirage: () => ({ ms: 7000, title: "Une clé de jeu", user: "Biscotte", names: N.filter((n) => n !== "Biscotte"), count: 42, good: true }),
  };
  const ICON = { roue: "🎡", des: "🎲", duel: "⚔️", piece: "🪙", slot: "🎰", roulette: "🎯", course: "🏁", survie: "💀", tirage: "🎁" };
  let demo = params.get("show") || "roue";
  function runDemo() {
    cancelAnimationFrame(frame);
    show = null;
    if (demo === "inscriptions") {
      const now = Date.now();
      box.hidden = true;
      state = { lobby: { game: "course", icon: "🏁", name: "Course", command: "!course", cost: 10, startedAt: now, endsAt: now + 45000, count: 3, players: N.slice(0, 3).map((name) => ({ name })) }, gift: { title: "Une clé de jeu", command: "!participer", open: true, count: 42, endsAt: now + 300000 } };
      return waiting();
    }
    state = null;
    start({ game: demo, icon: ICON[demo], startedAt: Date.now(), hold: 4000, ...DEMO[demo]?.() });
  }
  Hark.overlay((s) => { apply(s); }).then(runDemo);
  Hark.fromPanel("demo", (m) => { demo = DEMO[m.game] || m.game === "inscriptions" ? m.game : "roue"; quiet = false; runDemo(); });
  setInterval(() => { if (!show && box.hidden && demo !== "inscriptions") { quiet = true; runDemo(); } }, 1500);
})();
