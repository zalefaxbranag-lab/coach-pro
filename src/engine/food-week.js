// @ts-check
/**
 * Les repas d'un élève sur la semaine, et le conseil du jour : un seul, tiré de ce qu'il a noté, jamais une leçon. Rien à dire : rien.
 * Une règle : on pousse à ajouter (des protéines, un légume, un verre d'eau), jamais à retirer. Manger trop peu passe avant tout le reste.
 */
import { joinFr, num, plural } from "../lib/format.js";
import { dietOk } from "../domain/meal-ideas.js";
import { agenda } from "./agenda.js";
import { careOf } from "./care.js";
import { isPlant, plantKey, plantName } from "./food.js";
import { coachNutrition, mealsOf, nutritionFor, totalOf } from "./nutrition.js";
import { coachDaysOf } from "./shared.js";
import { trackedOn } from "./trackers.js";
import { clientOf, daysOf, dn, hasCounted, kn, programFor, rulesOf, todayOf, tzOf } from "./util.js";

/** @typedef {import("../lib/types.js").World} World */
/** @typedef {{ date:string, meals:number, kcal:number, protein:number, carbs:number, fat:number }} FoodDay */
/** @typedef {ReturnType<typeof foodWeek>} FoodWeek */
/** @typedef {{ id:string, icon:string, tone:'accent'|'leaf'|'sky'|'gold'|'flame'|'rose', title:string, text:string, go?:'photo'|'idees'|'suivis'|'messages' }} Tip */

/** Combien de repas font une journée complète : trois, deux si sa journée type n'en compte que deux. @param {import("../lib/types.js").Client|null|undefined} c */
export const mealsGoal = c => (c && c.mealPlan && c.mealPlan.meals.length === 2 ? 2 : 3);
/** Sept jours finissant ce jour-là, le plus ancien d'abord ; `avg` sur les journées complètes (`goal` repas), sans aujourd'hui ; `plants` : végétaux différents.
 * `known` : la part des repas dont on connaît les aliments (0 à 1) : sans eux, on ne sait rien des végétaux.
 * @param {World} w @param {string} clientId @param {string} to @param {Record<string, any>} [seen] les journées à lire (celles que le coach voit)
 * @param {string} [open] la journée pas encore finie (`to` ; "" pour une semaine passée) */
export function foodWeek(w, clientId, to, seen, open = to) {
  const days = seen || daysOf(w, clientId), end = dn(to), goal = mealsGoal(clientOf(w, clientId));
  /** @type {FoodDay[]} */
  const list = Array.from({ length: 7 }, (_, i) => { const date = kn(end - 6 + i), l = mealsOf(days[date]); return { date, meals: l.length, ...totalOf(l) }; });
  /** @type {Map<string, string>} */
  const plants = new Map(), all = list.flatMap(d => mealsOf(days[d.date]));
  for (const m of all) for (const f of m.foods || []) if (isPlant(f) && !plants.has(plantKey(f.name))) plants.set(plantKey(f.name), plantName(f.name));
  const full = list.filter(d => d.meals >= goal && d.kcal > 0 && d.date !== open), mean = (/** @type {"kcal"|"protein"|"carbs"|"fat"} */ k) => (full.length ? Math.round(full.reduce((s, d) => s + d[k], 0) / full.length) : null);
  return { days: list, goal, logged: list.filter(d => d.meals > 0).length, full: full.length, avg: { kcal: mean("kcal"), protein: mean("protein"), carbs: mean("carbs"), fat: mean("fat") }, plants: [...plants.values()], known: all.length ? all.filter(m => m.foods && m.foods.length).length / all.length : 0 };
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

/** De quoi ajouter des protéines. @type {[string, string][]} */
const PROTEIN = [["oeuf", "deux œufs"], ["skyr", "un skyr"], ["thon", "une boîte de thon"], ["poulet", "du poulet"], ["tofu", "du tofu"], ["lentilles", "des lentilles"], ["pois-chiches", "des pois chiches"]];
/**
 * Ce que la semaine d'un élève dit à son coach : une phrase, et un mot prêt à lui envoyer (il le relit avant). Il faut trois journées complètes :
 * un repas pas noté ne dit rien. null : rien de sûr, pas partagé, ou manger est compliqué en ce moment (care.js) : alors aucun chiffre.
 * @param {World} w @param {string} clientId @param {number} now
 * @returns {{ id:'peu'|'beaucoup'|'proteines'|'vegetaux'|'bien', tone:'warn'|'info'|'ok', icon:string, text:string, ask:string }|null}
 */
export function foodSay(w, clientId, now) {
  const c = clientOf(w, clientId), nu = c && coachNutrition(w, clientId, now);
  if (!c || !nu || !nu.target || (nu.mode !== "macros" && nu.mode !== "calories") || nu.coachNote) return null;
  const wk = foodWeek(w, clientId, todayOf(c, now), coachDaysOf(w, clientId)), a = wk.avg, t = nu.target, about = t.about ? "environ " : "";
  if (wk.full < 3 || !a.kcal) return null;
  const k = a.kcal / t.kcal, p = nu.mode === "macros" && t.protein && a.protein ? a.protein / t.protein : null, kcal = `${num(a.kcal, 0)}\u00a0kcal par jour en moyenne, pour un repère de ${about}${num(t.kcal, 0)}`;
  if (k < 0.75) return { id: "peu", tone: "warn", icon: "triangle-alert", text: `Journées légères\u00a0: ${kcal}.`, ask: "Tes journées sont un peu légères en ce moment. Comment va l'appétit ? On ajuste ensemble si besoin." };
  if (p !== null && p < 0.8) return { id: "proteines", tone: "info", icon: "egg", text: `Protéines\u00a0: ${num(a.protein || 0, 0)}\u00a0g par jour en moyenne, pour un repère de ${about}${num(t.protein || 0, 0)}\u00a0g.`, ask: `Idée de la semaine : ajouter une source de protéines à un repas. Par exemple ${joinFr(PROTEIN.filter(x => dietOk(x[0], c.diet)).slice(0, 3).map(x => x[1]), "ou")}. Tu choisis quoi ?` };
  if (k > 1.2) return { id: "beaucoup", tone: "info", icon: "utensils", text: `Au-dessus du repère\u00a0: ${kcal}.`, ask: "Comment tu te sens avec tes repas en ce moment ? Si ton repère est trop juste, dis-le-moi et on le revoit." };
  if (wk.plants.length < 8 && wk.known >= 0.8) return { id: "vegetaux", tone: "info", icon: "leaf", text: `${plural(wk.plants.length, "végétal différent", "végétaux différents")} en sept jours.`, ask: "Défi de la semaine : un légume ou un fruit que tu n'as pas mangé depuis longtemps. Tu prends lequel ?" };
  if (k > 0.88 && k < 1.12) return { id: "bien", tone: "ok", icon: "circle-check", text: `Dans ses repères\u00a0: ${num(a.kcal, 0)}\u00a0kcal${p !== null ? ` et ${num(a.protein || 0, 0)}\u00a0g de protéines` : ""} par jour en moyenne.`, ask: "Belle semaine côté repas, tes repères sont tenus. Bravo !" };
  return null;
}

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
