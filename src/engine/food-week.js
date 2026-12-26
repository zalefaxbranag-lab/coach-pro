// @ts-check
/**
 * Les repas d'un élève sur la semaine, et le conseil du jour : un seul, tiré de ce qu'il a noté, jamais une leçon. Rien à dire : rien.
 * Une règle : on pousse à ajouter (des protéines, un légume, un verre d'eau), jamais à retirer. Manger trop peu passe avant tout le reste.
 */
import { num, plural } from "../lib/format.js";
import { agenda } from "./agenda.js";
import { careOf } from "./care.js";
import { isPlant, plantKey } from "./food.js";
import { mealsOf, nutritionFor, totalOf } from "./nutrition.js";
import { trackedOn } from "./trackers.js";
import { clientOf, daysOf, dn, hasCounted, kn, programFor, rulesOf, todayOf, tzOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {{ date:string, meals:number, kcal:number, protein:number, carbs:number, fat:number }} FoodDay */
/** @typedef {{ id:string, icon:string, tone:'accent'|'leaf'|'sky'|'gold'|'flame'|'rose', title:string, text:string, go?:'photo'|'idees'|'suivis'|'messages' }} Tip */

/** Sept jours finissant ce jour-là, le plus ancien d'abord ; `avg` sur les jours où trois repas au moins sont notés ; `plants` : végétaux différents.
 * @param {World} w @param {string} clientId @param {string} to @param {Record<string, any>} [seen] les journées à lire (celles que le coach voit) */
export function foodWeek(w, clientId, to, seen) {
  const days = seen || daysOf(w, clientId), end = dn(to);
  /** @type {FoodDay[]} */
  const list = Array.from({ length: 7 }, (_, i) => { const date = kn(end - 6 + i), l = mealsOf(days[date]); return { date, meals: l.length, ...totalOf(l) }; });
  /** @type {Map<string, string>} */
  const plants = new Map();
  for (const d of list) for (const m of mealsOf(days[d.date])) for (const f of m.foods || []) if (isPlant(f) && !plants.has(plantKey(f.name))) plants.set(plantKey(f.name), f.name);
  const full = list.filter(d => d.meals >= 3 && d.kcal > 0 && d.date !== to), mean = (/** @type {"kcal"|"protein"|"carbs"|"fat"} */ k) => (full.length ? Math.round(full.reduce((s, d) => s + d[k], 0) / full.length) : null);
  return { days: list, logged: list.filter(d => d.meals > 0).length, full: full.length, avg: { kcal: mean("kcal"), protein: mean("protein"), carbs: mean("carbs"), fat: mean("fat") }, plants: [...plants.values()] };
}

/** Des repères de tous les jours, quand rien de plus précis n'est à dire. @type {[string, string, string][]} */
const EVERGREEN = [
  ["utensils", "L'assiette simple", "La moitié de légumes, un quart de protéines, un quart de féculents."],
  ["hand", "Ta paume, c'est ta mesure", "Une paume de viande, de poisson ou de tofu : environ 25 g de protéines."],
  ["leaf", "Les surgelés comptent", "Des légumes surgelés valent les frais, et ils t'attendent."],
  ["repeat", "Cuisine une fois, mange deux", "Double les quantités ce soir : le déjeuner de demain est prêt."],
  ["heart", "Rien n'est interdit", "Un aliment n'est ni bon ni mauvais tout seul. C'est la semaine qui compte."],
  ["droplet", "L'huile se cache en photo", "Une cuillère à soupe, c'est environ 100 kcal. Dis-le à l'app, elle l'ajoute."],
  ["apple", "Un creux dans l'après-midi ?", "Un fruit avec un laitage ou quelques amandes tient souvent mieux qu'un fruit seul."],
  ["camera", "Au restaurant", "Photographie avant de commencer, puis profite."],
  ["sun", "Le petit-déjeuner, si tu as faim", "Il n'est pas obligatoire. Ce qui compte, c'est ta journée."],
  ["droplet", "Boire", "Ta soif est un bon repère. Un peu plus les jours de séance ou de chaleur."],
];

/** Heure de l'élève. @param {string} tz @param {number} now */
const hour = (tz, now) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(now));

/**
 * Le conseil du jour, le plus utile d'abord. null : l'espace est coupé, ou manger est compliqué en ce moment (care.js) : on n'ajoute rien.
 * @param {World} w @param {string} clientId @param {number} now @returns {Tip|null}
 */
export function tipOf(w, clientId, now) {
  const c = clientOf(w, clientId), nu = c && nutritionFor(w, clientId, now);
  if (!c || !nu || nu.mode === "aucune") return null;
  const today = todayOf(c, now), days = daysOf(w, clientId), day = days[today], care = careOf(c, days, today, {});
  if (care && care.kind === "alimentaire") return null;
  const wk = foodWeek(w, clientId, today), h = hour(tzOf(c), now), numbers = nu.mode === "macros" || nu.mode === "calories", t = numbers ? nu.target : null;
  const coach = w.coach ? w.coach.firstName || "ton coach" : "";
  // Trop peu, plusieurs jours de suite où tout est noté : avant tout le reste.
  if (t && wk.full >= 3 && wk.avg.kcal !== null && wk.avg.kcal < t.floorKcal * 0.9) return { id: "peu", icon: "heart", tone: "rose", title: "C'est peu", text: `${num(wk.avg.kcal, 0)} kcal par jour en moyenne. S'il manque des repas, ajoute-les. Si c'est tout ce que tu manges, ce n'est pas assez pour toi : ${coach ? `parles-en à ${coach}` : "parles-en à un professionnel de santé"}.`, ...(coach ? { go: "messages" } : {}) };
  const ag = agenda(c, programFor(w, c.id), days, rulesOf(w, c.id), now, { decisions: w.decisions }), done = hasCounted(day), due = !done && ag.today.kind === "seance";
  if (done && t && t.protein && nu.left.protein >= 20 && h < 23) return { id: "apres", icon: "dumbbell", tone: "accent", title: "Séance faite", text: `Au prochain repas, vise 25 g de protéines : elles aident tes muscles à récupérer.`, go: "idees" };
  if (due && h >= 6 && h < 17) return { id: "avant", icon: "zap", tone: "flame", title: "Séance aujourd'hui", text: "Un repas avec des féculents 2 à 3 heures avant : riz, pâtes, pain ou pommes de terre. De quoi tenir jusqu'au bout.", go: "idees" };
  const cy = day && day.cycle, period = !!(c.cycle && c.cycle.enabled && cy && cy.flow === "abondant");
  if (period) return { id: "fer", icon: "droplet", tone: "rose", title: "Règles abondantes", text: "Pense au fer : lentilles, bœuf ou œufs, avec un fruit. Si c'est comme ça chaque mois, parles-en à un médecin ou à une sage-femme." };
  if (t && t.protein && wk.full >= 3 && wk.avg.protein !== null && wk.avg.protein < t.protein * 0.8) return { id: "proteines", icon: "egg", tone: "accent", title: "Un peu plus de protéines", text: `${num(wk.avg.protein, 0)} g par jour en moyenne, pour un repère de ${num(t.protein, 0)} g. Le plus simple : en mettre dès le matin, avec un skyr ou deux œufs.`, go: "idees" };
  const three = wk.days.slice(-3), foods = three.flatMap(d => mealsOf(days[d.date])).filter(m => m.foods && m.foods.length);
  if (foods.length >= 5 && foods.filter(m => (m.foods || []).some(isPlant)).length <= foods.length * 0.34) return { id: "vegetaux", icon: "leaf", tone: "leaf", title: "Un légume de plus", text: "Peu de fruits et légumes ces trois derniers jours. Une poignée au prochain repas suffit pour commencer.", go: "idees" };
  const water = trackedOn(w, clientId, today).find(x => x.icon === "droplet" && x.goal && !x.max);
  if (water && h >= 15 && h < 22 && water.share < 0.5) return { id: "eau", icon: "droplet", tone: "sky", title: "Un verre maintenant ?", text: `${plural(water.value || 0, water.unit || "verre")} sur ${num(water.goal || 0, 0)} aujourd'hui.`, go: "suivis" };
  if (h >= 14 && !mealsOf(day).length && wk.logged > 0) return { id: "reprendre", icon: "camera", tone: "accent", title: "Juste le prochain repas", text: "Une photo, cinq secondes. Le reste de la journée n'a pas besoin d'être rattrapé.", go: "photo" };
  if (wk.plants.length >= 10) return { id: "variete", icon: "leaf", tone: "leaf", title: `${wk.plants.length} végétaux différents`, text: "En sept jours. Varier les couleurs, c'est exactement ça." };
  const [icon, title, text] = EVERGREEN[dn(today) % EVERGREEN.length];
  return { id: "repere", icon, tone: "accent", title, text };
}
