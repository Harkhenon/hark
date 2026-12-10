// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Lecteur Chillhop (source OBS « Lecteur ») : joue le morceau en cours de la radio choisie, à la bonne
// position, comme l'application Chillhop. Le serveur de Hark! envoie le programme (événement « now ») ;
// cette page ne fait que suivre : pause / lecture avec fondu, volume, morceau suivant, resynchronisation.
//
// ?monitor=1 : écoute dans l'onglet du panel (pré-écoute), pilotée par l'onglet, jamais envoyée au live.
(function () {
  const params = new URLSearchParams(location.search);
  const MONITOR = params.get("monitor") === "1";
  if (MONITOR) document.body.classList.add("monitor");

  const audio = new Audio();
  audio.preload = "auto";
  window.chillhopAudio = audio; // diagnostic (console)
  const info = document.getElementById("info");
  const startBox = document.getElementById("start");

  let S = null; // réglages
  let now = null; // dernier état reçu du serveur
  let skew = 0; // horloge du serveur - horloge de la page
  let loadedKey = null;
  let usingFallback = false;
  let gain = 0; // fondu, de 0 à 1
  let fadeTimer = null;
  let monitorOn = false;
  let monitorVolume = 0.5;

  const serverNow = () => Date.now() + skew;
  const keyOf = (t) => (t ? t.id + "@" + t.startTime : null);
  const position = (t) => (serverNow() - t.startTime) / 1000;
  const volume = () => (MONITOR ? monitorVolume : Math.max(0, Math.min(100, Number(S?.volume ?? 50))) / 100);
  const fadeSeconds = () => Math.max(0, Math.min(10, Number(S?.fadeSeconds ?? 2)));
  const shouldPlay = () => !!(now && now.playing && now.track && (!MONITOR || monitorOn));

  function setGain(g) {
    gain = Math.max(0, Math.min(1, g));
    audio.volume = Math.max(0, Math.min(1, gain * volume()));
  }

  // setInterval plutôt que requestAnimationFrame : une page cachée (onglet en arrière-plan) continue son fondu.
  function fadeTo(target, seconds, done) {
    clearInterval(fadeTimer);
    const from = gain;
    const ms = seconds * 1000;
    if (ms <= 0 || from === target) { setGain(target); if (done) done(); return; }
    const t0 = performance.now();
    fadeTimer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      setGain(from + (target - from) * k);
      if (k >= 1) { clearInterval(fadeTimer); if (done) done(); }
    }, 40);
  }

  function showInfo() {
    if (!MONITOR) return;
    const t = now && now.track;
    info.textContent = !now ? "Connexion…" : now.error && !t ? now.error
      : !now.playing ? "⏸ En pause dans le panel"
      : !monitorOn ? "🔇 Pré-écoute coupée"
      : t ? "♪ " + t.title + " — " + t.artists : "Chargement du programme…";
  }

  function play(fadeIn) {
    const p = audio.play();
    if (!p) return;
    p.then(() => {
      startBox.classList.remove("show");
      if (fadeIn) fadeTo(1, fadeSeconds());
      else fadeTo(1, 0);
    }).catch((err) => {
      if (err && err.name === "NotAllowedError") startBox.classList.add("show");
    });
  }

  function load(track, fadeIn) {
    loadedKey = keyOf(track);
    usingFallback = false;
    audio.src = track.streamUrl;
    const seek = () => {
      audio.removeEventListener("loadedmetadata", seek);
      if (keyOf(now && now.track) !== keyOf(track)) return;
      const pos = position(track);
      if (pos > 1) audio.currentTime = Math.min(pos, Math.max(0, (audio.duration || track.duration) - 0.5));
      play(fadeIn);
    };
    audio.addEventListener("loadedmetadata", seek);
    audio.load();
  }

  function sync() {
    showInfo();
    if (!S || !now) return;
    if (!shouldPlay()) {
      if (!audio.paused) fadeTo(0, fadeSeconds(), () => audio.pause());
      return;
    }
    const t = now.track;
    if (keyOf(t) !== loadedKey) {
      // Nouveau morceau : enchaîné tel quel s'il suit le précédent, avec un fondu si on repart de la pause.
      const fadeIn = audio.paused || gain < 0.99;
      if (fadeIn) setGain(0);
      load(t, fadeIn);
    } else if (audio.paused) {
      // Reprise après une pause : on rejoint la radio là où elle en est.
      setGain(0);
      const pos = position(t);
      if (Number.isFinite(audio.duration) && pos < audio.duration - 0.5) audio.currentTime = Math.max(0, pos);
      play(true);
    } else {
      fadeTo(1, Math.min(0.6, fadeSeconds())); // volume changé, ou fondu de pause interrompu
    }
  }

  function receive(state) {
    if (!state) return;
    if (Number.isFinite(state.serverNow)) skew = state.serverNow - Date.now();
    now = state;
    sync();
  }

  const refresh = () => Hark.api("now").then(receive).catch(() => {});

  // Fin du morceau : le suivant s'il est déjà connu, sinon on redemande le programme.
  audio.addEventListener("ended", () => {
    const next = now && now.next;
    if (next && next.startTime <= serverNow() + 3000) {
      now = { ...now, track: next, next: null };
      sync();
    }
    setTimeout(refresh, 800);
  });

  // MP3 illisible : lien de secours de Chillhop, puis nouvel essai.
  audio.addEventListener("error", () => {
    const t = now && now.track;
    if (!t || keyOf(t) !== loadedKey) return;
    if (!usingFallback && t.fallbackUrl && t.fallbackUrl !== t.streamUrl) {
      usingFallback = true;
      const pos = position(t);
      audio.src = t.fallbackUrl;
      audio.addEventListener("loadedmetadata", function seek() {
        audio.removeEventListener("loadedmetadata", seek);
        if (pos > 1) audio.currentTime = pos;
        play(false);
      });
      return;
    }
    loadedKey = null;
    setTimeout(refresh, 5000);
  });

  // Resynchronisation douce (ordinateur en veille, coupure réseau…).
  setInterval(() => {
    if (!shouldPlay() || audio.paused || audio.seeking || !now.track || keyOf(now.track) !== loadedKey) return;
    const pos = position(now.track);
    if (Math.abs(audio.currentTime - pos) > 4 && pos < (audio.duration || now.track.duration) - 1) audio.currentTime = Math.max(0, pos);
  }, 5000);
  setInterval(refresh, 60000);

  startBox.addEventListener("click", () => { startBox.classList.remove("show"); sync(); play(true); });

  if (MONITOR) {
    window.addEventListener("message", (e) => {
      if (e.source !== window.parent || e.origin !== location.origin || !e.data || e.data.type !== "monitor") return;
      monitorOn = !!e.data.on;
      if (Number.isFinite(e.data.volume)) monitorVolume = Math.max(0, Math.min(1, e.data.volume));
      setGain(gain);
      sync();
    });
  }

  Hark.on("settings", (s) => { S = s; setGain(gain); sync(); });
  Hark.on("now", receive);
  refresh();
})();
