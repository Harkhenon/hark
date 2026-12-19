// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tirages des jeux : tout le hasard est ici, décidé d'avance ; l'overlay ne fait qu'animer le résultat.

const crypto = require("crypto");

const R = { int: (n) => crypto.randomInt(n) }; // entier de 0 à n - 1 (remplacé par les tests)
const pick = (list) => list[R.int(list.length)];
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = R.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// Indice tiré selon des poids entiers (0 = jamais).
function weighted(weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  if (!total) return -1;
  let n = R.int(total);
  return weights.findIndex((w) => (n -= w) < 0);
}

// « 2d20 », « d6 », « 3 » (dés à 6 faces), vide = 1 dé à 6 faces. null : illisible.
function parseDice(text) {
  const m = /^(\d{0,2})(?:d(\d{1,3}))?$/i.exec(String(text || "").trim());
  if (!m) return null;
  const count = m[1] === "" ? 1 : Number(m[1]), sides = m[2] ? Number(m[2]) : 6;
  return count >= 1 && count <= 5 && sides >= 2 && sides <= 100 ? { count, sides } : null;
}
const roll = (count, sides) => Array.from({ length: count }, () => 1 + R.int(sides));
const sum = (list) => list.reduce((a, b) => a + b, 0);

// Duel : 2 dés chacun, relancés en cas d'égalité.
function duel() {
  let a, b;
  do { a = roll(2, 6); b = roll(2, 6); } while (sum(a) === sum(b));
  return { a, b, winner: sum(a) > sum(b) ? 0 : 1 };
}

// Machine à sous : 6 symboles. Trois pareils = mise × gain ; deux pareils = mise rendue. Sur la durée, elle rend 95 % des mises.
const SYMBOLS = ["🍒", "🍋", "🍇", "🔔", "💎", "7️⃣"];
const SLOT_PAY = [8, 10, 12, 15, 25, 45];
function slot() {
  const reels = [0, 0, 0].map(() => R.int(SYMBOLS.length));
  const [a, b, c] = reels;
  return { reels, pay: a === b && b === c ? SLOT_PAY[a] : a === b || b === c || a === c ? 1 : 0 };
}

// Roulette européenne (un seul zéro).
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const CHOICES = { rouge: "rouge", red: "rouge", noir: "noir", black: "noir", pair: "pair", impair: "impair", manque: "1-18", "1-18": "1-18", passe: "19-36", "19-36": "19-36", vert: "0", green: "0" };
function rouletteChoice(text) {
  const t = String(text || "").toLowerCase();
  if (CHOICES[t]) return CHOICES[t];
  return /^\d{1,2}$/.test(t) && Number(t) <= 36 ? String(Number(t)) : null;
}
// Ce que rapporte un pari : mise × résultat (0 = perdu).
function roulettePay(choice, n) {
  const won = { rouge: RED.has(n), noir: n > 0 && !RED.has(n), pair: n > 0 && n % 2 === 0, impair: n % 2 === 1, "1-18": n >= 1 && n <= 18, "19-36": n >= 19 }[choice];
  if (won === undefined) return Number(choice) === n ? 36 : 0;
  return won ? 2 : 0;
}

// Course : le gagnant est tiré d'abord (tous ont la même chance), puis les trajets sont inventés pour y arriver.
// pts : position (0 à 1) à chaque étape ; ev : incident à une étape (« 🍌 » ralentit, « 🚀 » accélère).
const ANIMALS = ["🐌", "🦆", "🐢", "🐷", "🦀", "🐸", "🦔", "🐧", "🐔", "🦄", "🐙", "🦖", "🐹", "🐝", "🦥", "🐑"];
const STEPS = 12;
function race(names) {
  const winner = R.int(names.length);
  const emojis = shuffle(ANIMALS);
  const racers = names.map((name, i) => {
    const steps = Array.from({ length: STEPS }, () => 30 + R.int(70));
    const ev = {};
    const trip = R.int(STEPS - 3) + 1, boost = R.int(STEPS - 3) + 1;
    if (R.int(3) > 0) { steps[trip] = 4; ev[trip] = pick(["🍌", "💤", "🌀", "🍕"]); }
    if (boost !== trip && R.int(2)) { steps[boost] = 190; ev[boost] = "🚀"; }
    const end = i === winner ? 1 : 0.74 + R.int(22) / 100, total = sum(steps);
    let x = 0;
    return { name, emoji: emojis[i % emojis.length], ev, pts: [0, ...steps.map((s) => Math.round(((x += s) / total) * end * 1000) / 1000)] };
  });
  return { racers, winner };
}

// Dernier survivant : à chaque étape, quelques-uns sortent, avec une raison idiote.
const FATES = [
  "{a} glisse sur une peau de banane", "{a} a voulu caresser un cactus", "{a} part chercher du pain et ne revient pas", "{a} s'endort sur son clavier",
  "{a} se fait enlever par des extraterrestres", "{a} a oublié de payer Internet", "{a} est emporté par une mouette", "{a} tombe dans un trou en regardant son téléphone",
  "{a} a mis de l'ananas sur la pizza de trop", "{a} éternue et s'envole", "{a} ouvre la mauvaise porte", "{a} rage quit",
  "{b} pousse {a} dans la piscine", "{b} chatouille {a} jusqu'à l'abandon", "{b} lance une tarte : {a} est touché en pleine tête", "{b} mange le goûter de {a}, qui part bouder",
  "{b} raconte une blague : {a} meurt de rire", "{b} débranche la manette de {a}",
];
const GROUP_FATES = ["Une vague de canards emporte {a}", "Le plancher s'écroule sous {a}", "Pluie de tartes : {a} sont éliminés", "Un mammouth éternue sur {a}", "Coupure de courant : {a} se perdent dans le noir"];
function survival(names) {
  const order = shuffle(names.map((_, i) => i)); // le dernier de la liste gagne
  const winner = order.at(-1), out = order.slice(0, -1), steps = [];
  let fates = shuffle(FATES);
  const rounds = Math.min(8, out.length);
  for (let r = 0, done = 0; r < rounds; r++) {
    const size = Math.ceil((out.length - done) / (rounds - r));
    const gone = out.slice(done, done + size);
    done += size;
    const alive = order.slice(done);
    const who = gone.slice(0, 3).map((i) => names[i]);
    const list = gone.length > 3 ? `${who.join(", ")} et ${gone.length - 3} de plus` : who.length > 1 ? `${who.slice(0, -1).join(", ")} et ${who.at(-1)}` : who[0];
    if (!fates.length) fates = shuffle(FATES);
    const other = names[pick(alive)];
    const text = (gone.length > 1 ? pick(GROUP_FATES) : fates.pop()).replace(/\{([ab])\}/g, (_, k) => (k === "a" ? list : other));
    steps.push({ text, out: gone });
  }
  return { steps, winner };
}

module.exports = { R, pick, shuffle, weighted, parseDice, roll, sum, duel, slot, SYMBOLS, SLOT_PAY, rouletteChoice, roulettePay, RED, race, survival };
