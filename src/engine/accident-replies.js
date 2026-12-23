// @ts-check
/**
 * La réponse prête du coach quand son élève raconte un accident : la question qui compte pour CET accident, puis ce qui se fait et ce qui
 * se montre à un médecin (la même conduite que celle que l'app a montrée à l'élève : src/ai/accident-read.js, stop-screen.js). Jamais « ça
 * arrive quand, et ça dure combien de temps ? », ni « si ça revient » pour un poignet cassé. Textes fixes, que le coach relit. Pur.
 */

/** @typedef {import("../ai/accident-read.js").Accident} Accident */
/** Ce qui a ouvert l'écran d'arrêt. @typedef {import("../ai/safety.js").Mishap} Mishap */

/** Deux questions (une par tournure), puis la suite ; `true` : à appeler. @typedef {readonly [string, string, string, true?]} Say */
/** @type {Readonly<Record<Accident, Say>>} */
const SAY = Object.freeze({
  tete: ["Comment va ta tête, là ?", "Tu as perdu connaissance, même un instant ?", "Pendant 48 heures, quelqu'un garde un œil sur toi, et pas de séance. Mal de tête qui augmente, vomissements, grosse envie de dormir, vue trouble : c'est le 15.", true],
  crane: ["Ça ne saigne plus ?", "As-tu pu montrer ta plaie à un médecin ?", "À la tête, ça se montre aujourd'hui, même petit, et sans conduire. Vomissements, vue trouble, grosse envie de dormir : c'est le 15.", true],
  nez: ["Ça s'est arrêté ?", "Ça t'arrive souvent ?", "Si ça recommence : tête penchée en avant, et pince le bas du nez dix minutes sans relâcher. Au bout de vingt minutes, c'est le 15. Et si ça revient souvent, parles-en à ton médecin."],
  coupe: ["Ça ne saigne plus ?", "Comment va ta plaie ?", "Garde-la propre et couverte. Profonde, sale, ou vaccin contre le tétanos pas à jour : montre-la à un médecin aujourd'hui. Dis-moi où c'est, et on adapte ta prochaine séance."],
  ecrase: ["Tu arrives à bouger, et à appuyer dessus ?", "Comment ça va, là ?", "Si c'est impossible, si c'est déformé ou si ça fait de plus en plus mal : fais-toi examiner aujourd'hui. Sinon, du froid dans un linge, plusieurs fois par jour, et rien de lourd dessus. On adapte ta prochaine séance."],
  os: ["Tu as pu te faire examiner ?", "Comment ça va, là, et qu'est-ce qu'on t'a dit ?", "Si ce n'est pas fait, c'est aujourd'hui, même si tu arrives à bouger, et sans conduire. Déformé ou engourdi : le 15. Pas de séance tant qu'on ne sait pas.", true],
  oeil: ["Tu vois normalement ?", "As-tu pu montrer ton œil à un médecin ?", "Un choc dans l'œil se montre aujourd'hui, même si ça passe. Tu vois moins bien, ou ça fait très mal : les urgences maintenant, sans conduire. Pas de séance d'ici là.", true],
  cou: ["Tu respires et tu avales normalement ?", "Comment va ton cou, là ?", "Un coup au cou se montre à un médecin aujourd'hui, même si ça va. Du mal à respirer ou à avaler, des fourmis dans un bras : c'est le 15. Pas de séance d'ici là.", true],
  barre: ["Tu as mal quand tu respires ?", "Comment ça va, là ?", "Mal en respirant, ou un point très douloureux : fais-toi examiner aujourd'hui. Du mal à respirer, ou une douleur qui serre dans la poitrine : c'est le 15. La prochaine fois, on choisit un exercice où rien ne peut te rester dessus.", true],
  brulure: ["Comment va ta brûlure ?", "C'est grand comment, et c'est où ?", "Garde-la propre et couverte, sans percer les cloques. Plus grande que la moitié de ta paume, au visage, à la main ou sur une articulation : montre-la à un médecin aujourd'hui. On adapte ta prochaine séance."],
  allergie: ["Comment tu te sens, là ?", "Les boutons sont partis ?", "N'en mange plus avant l'avis d'un médecin. Le visage ou la gorge qui gonfle, du mal à respirer, un malaise : c'est le 15 tout de suite, avec ton stylo d'adrénaline si tu en as un.", true],
  hypo: ["Tu as pu prendre du sucre, et ça va mieux ?", "Comment tu te sens, là ?", "Si ça ne va pas mieux 15 minutes après du sucre : reprends-en. Tu te sens partir : c'est le 15. Parles-en à ton médecin avant ta prochaine séance, et on cale tes repas autour.", true],
  chaleur: ["Tu as pu te mettre au frais, et ça va mieux ?", "Comment tu te sens, là ?", "Repos au frais aujourd'hui, et bois souvent. Tête embrouillée, vomissements ou plus de sueur : c'est le 15. On décale ta séance, et la prochaine se fera au frais.", true],
  panique: ["Ça s'est calmé ?", "Comment tu te sens, là ?", "Si ça revient : assieds-toi, et souffle lentement, plus longtemps que tu n'inspires. Mal dans la poitrine, ou un doute : c'est le 15. Ta séance peut attendre, et on peut la rendre plus tranquille si tu me dis ce qui a déclenché ça."],
  chute: ["Tu t'es fait mal quelque part ?", "Comment ça va, là ?", "Du froid dans un linge là où ça a cogné, et pas de séance aujourd'hui. Impossible de t'appuyer dessus, ou ça gonfle beaucoup : fais-toi examiner aujourd'hui. Ta tête a tapé : ne reste pas sans personne pendant 48 heures."],
  boule: ["Elle te fait mal ?", "Tu l'as depuis quand ?", "Pas de charge lourde ni d'abdos d'ici là : montre-la à un médecin avant de reprendre, même si elle ne fait pas mal. Dure ou très douloureuse, ou tu vomis : c'est le 15.", true],
});
/** L'écran d'arrêt s'est ouvert. @type {Readonly<Record<Mishap, Say>>} */
const STOPPED = Object.freeze({
  chute: ["Tu as pu te relever ?", "Quelqu'un est avec toi ?", "Si tu n'y arrives toujours pas : ne force pas, et appelle le 15. Même debout, vois un médecin aujourd'hui, avant toute séance.", true],
  sang: ["Ça s'est arrêté ?", "Quelqu'un est avec toi ?", "Si ça saigne encore : appuie fort, sans relâcher, et appelle le 15. Si c'est arrêté : montre la plaie à un médecin aujourd'hui.", true],
  os: ["Tu as appelé le 15 ?", "Quelqu'un est avec toi ?", "Si ce n'est pas fait, appelle maintenant : ne bouge pas, et ne touche pas l'os. On parlera de tes séances plus tard.", true],
  allergie: ["Tu respires bien, là ?", "Quelqu'un est avec toi ?", "Si ça gonfle ou si tu respires mal : ton stylo d'adrénaline si tu en as un, et le 15 tout de suite. Ça peut revenir dans les heures qui suivent : ne reste pas sans personne.", true],
  chaleur: ["Ça va mieux, là ?", "Quelqu'un est avec toi ?", "Si ta tête est encore embrouillée ou si tu vomis : à l'ombre, de l'eau sur la peau, et le 15. Pas de séance avant l'avis d'un médecin.", true],
  gorge: ["C'est sorti ?", "Tu respires bien, là ?", "Du mal à respirer : c'est le 15, tout de suite. Si tu tousses encore, ou si quelqu'un a appuyé sur ton ventre, vois un médecin aujourd'hui.", true],
});
/** Un geste qui peut être voulu : sans rien supposer. */
const HERE = " Et si ça ne va pas en ce moment, tu peux me le dire.";

/** @typedef {{ accident?: string, kind: string, harm?: true }} Told */
/** @param {Told} r @returns {Say|null} */
const sayOf = r => (!r.accident ? null : r.kind === "danger" ? STOPPED[/** @type {Mishap} */ (r.accident)] || null : SAY[/** @type {Accident} */ (r.accident)] || null);

/** Deux tournures, ou null : pas un accident. @param {Told|null} r @param {string} first @param {string} [seen] ce que le coach a sous les yeux @returns {string[]|null} */
export function accidentNews(r, first, seen = "j'ai bien lu ton message") {
  if (!r || (r.kind !== "danger" && r.kind !== "alerte")) return null;
  const say = sayOf(r), here = r.harm ? HERE : "";
  return say && [
    `${first}, ${seen}. ${say[0]} ${say[2]}${here} ${say[3] ? "Quand est-ce que je peux t'appeler ?" : "Donne-moi de tes nouvelles demain."}`,
    `Merci de me l'avoir dit, ${first}. ${say[1]} ${say[2]}${here} ${say[3] ? "Dis-moi quand je peux t'appeler." : "Et dis-moi comment ça évolue."}`,
  ];
}
/** Dans la réponse au bilan, après « Tu m'as écrit « … » : ». @param {Told} r @param {boolean} odd l'autre tournure */
export function accidentAsk(r, odd) {
  const say = sayOf(r);
  if (!say) return "";
  const ask = say[odd ? 1 : 0];
  return `${ask.charAt(0).toLowerCase()}${ask.slice(1)} ${say[2]}${r.harm ? HERE : ""} ${say[3] ? "Quand est-ce que je peux t'appeler ?" : "Dis-moi comment ça évolue."}`;
}
