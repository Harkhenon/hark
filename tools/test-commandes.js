// Hark! — Copyright (c) 2026 Harkhenon
// Licence CC BY-NC-SA 4.0 + autorisation pour les lives monétisés : voir LICENSE et NOTICE.

// Tests du moteur des réponses du plugin Commandes : variables et conditions ({si}…{sinon si}…{sinon}…{fin}).
//   node tools/test-commandes.js

const { template } = require("../plugins/commandes/main.js");
const { check, finish } = require("./test-lib");

const V = { user: "Bob", count: "12", role: "modo", 1: "pile", 2: "", musique: "", game: "Elden Ring", viewers: "8", live: "oui" };
function run(text, values = V) {
  const { nodes, errors } = template.parse(text);
  const out = template.render(nodes, (name, arg) => {
    if (name === "compteur") return arg === "morts" ? "3" : "";
    if (arg !== null) return undefined;
    return name in values ? values[name] : undefined;
  });
  return { out, errors };
}
const is = (name, text, expected, values) => { const r = run(text, values); check(name, r.out === expected && !r.errors.length, r); };

is("variables simples", "Salut {user}, {1} !", "Salut Bob, pile !");
is("variable inconnue gardée telle quelle", "{inconnue} {pas une variable}", "{inconnue} {pas une variable}");
is("condition vraie / fausse", "{si count > 10}A{sinon}B{fin}{si viewers > 10}C{sinon}D{fin}", "AD");
is("comparaison de nombres, pas de texte", "{si viewers < 10}moins{fin}", "moins");
is("égalité sans majuscules, guillemets", '{si game = "elden ring"}ok{fin}{si role = MODO}ok{fin}', "okok");
is("différent, contient", "{si role != vip}a{fin}{si game contient ring}b{fin}", "ab");
is("variable vide ou 0 : fausse ; non", "{si musique}x{sinon}vide{fin} {si non musique}silence{fin}", "vide silence");
is("mots après la commande : mot1, mot2", "{si mot1 = pile}gagné{fin}{si mot2}?{sinon}!{fin}", "gagné!");
is("sinon si", "{si role = vip}V{sinon si role = modo}M{sinon}X{fin}", "M");
is("et / ou (« et » d'abord)", "{si role = vip ou role = modo et count >= 12}oui{fin}{si role = vip et count > 0 ou live}2{fin}", "oui2");
is("imbriquées", "{si live}{si viewers > 5}beaucoup{sinon}peu{fin} en live{sinon}hors ligne{fin}", "beaucoup en live");
is("variable avec argument dans une condition", "{si compteur:morts >= 3}aïe{fin} {compteur:morts}", "aïe 3");
is("sans {sinon}, condition fausse : rien", "a{si musique}b{fin}c", "ac");
check("{si} sans {fin} : signalé", run("{si count}x").errors.join() === "{si} sans {fin}");
check("{fin} ou {sinon} sans {si} : signalés, gardés tels quels", run("x{fin}{sinon}").errors.length === 2 && run("x{fin}").out === "x{fin}");
check("{si} sans condition : signalé", /sans condition/.test(run("{si }x{fin}").errors.join()));
const used = template.vars(template.parse("{si compteur:morts > 2 et musique}{user}{fin}{viewers}").nodes).map((v) => v.name + (v.arg ? ":" + v.arg : "")).sort().join();
check("variables citées, conditions comprises (pour ne lire que ce qui sert)", used === "compteur:morts,musique,user,viewers", used);
finish();
