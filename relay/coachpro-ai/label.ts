/**
 * Étiquette et balance : ce que deux lectures d'une même photo, faites de deux façons, permettent d'affirmer. Rien n'est estimé ni complété
 * ici : un tableau n'est « sûr » que si ses chiffres se prouvent entre eux (proofOf) ; sinon la personne vérifie, les chiffres douteux sous les
 * yeux. Pur, sans réseau : se teste sur de vraies lectures (label.test.ts).
 *
 * Mesuré le 27/12/2026 sur 1 003 photos d'étiquettes de produits différents, prises par des gens dans des magasins et des cuisines, choisies parce
 * qu'un tableau s'y lit. 742 déclarées sûres (74 %) : leurs calories sont toutes justes, deux ont un macro décalé de 0,1 g au plus pour 100 g ; les
 * 261 autres sont montrées « à vérifier ». Les 270 dernières, jamais vues avant que la règle soit écrite : 196 sûres, calories toutes justes, trois
 * macros décalés de 0,07, 0,1 et 0,3 g ; ce dernier passe maintenant « à vérifier ». Vérité : la fiche publique du produit quand elle dit pareil,
 * sinon l'étiquette relue à l'œil.
 */
import { checkVocabulary } from "./safety.ts";
import { line, type RawLook, type RawTable } from "./schemas.ts";

export type LabelKey = "kcal" | "protein" | "carbs" | "fat";
export const LABEL_KEYS: readonly LabelKey[] = ["kcal", "protein", "carbs", "fat"];
type Values = Record<LabelKey, number | null>;

/** Un tableau lu. `twin` : la photo en montre deux, c'est le premier. `per` : ces valeurs sont pour 100 g (ou 100 ml), ou pour une portion dont le poids n'est pas écrit. */
export interface LabelOut {
  kind: "etiquette";
  name: string;
  unit: "g" | "ml";
  per: "100" | "portion";
  values: Values;
  portion: number | null;
  /** Ce que l'emballage appelle une portion, quand elle se compte : « 1 biscuit ». */
  piece?: string;
  net: number | null;
  sure: boolean;
  twin?: boolean;
  /** Les chiffres à vérifier d'abord : illisibles, ou lus différemment. */
  doubt: LabelKey[];
}
export interface ScaleOut {
  kind: "balance";
  g: number;
  unit: "g" | "ml";
  name: string;
  sure: boolean;
}
export type LookOut = LabelOut | ScaleOut | { kind: "repas" } | { kind: "rien" };

/** Nombre imprimé : « 1 850 », « 12,5 », « < 0,5 », « traces » ; null : rien de lisible. */
export function printed(s: string): number | null {
  if (/^\s*(?:traces?|néant|neant|n[ée]gligeables?|-+|—|–)\s*$/i.test(s)) return 0;
  const m = /\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?/.exec(s);
  return m ? Number(m[0].replace(/[ \u00a0\u202f]/g, "").replace(",", ".")) : null;
}
/** « < 0,5 g » veut dire « presque rien », comme « 0 g » : l'étiquetage européen permet les deux. */
const small = (s: string) => /<|inf[ée]rieur/i.test(s);
const amount = (s: string): number | null => { const n = printed(s); return n !== null && small(s) && n <= 1 ? 0 : n; };

/** Grammes (ou millilitres) d'une portion ou d'un paquet : « 1 biscuit = 12,5 g », « 4 x 125 g », « 1,5 L ». */
export function gramsIn(s: string): number | null {
  const t = s.toLowerCase().replace(/(\d)[ \u00a0\u202f](\d{3})(?!\d)/g, "$1$2");
  const many = /(\d+)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|dl|l)\b/.exec(t), one = /(\d+(?:[.,]\d+)?)\s*(kg|g|gr|grammes?|ml|cl|dl|l|litres?)\b/.exec(t);
  const m = many ? [many[0], String(Number(many[1]) * Number(many[2].replace(",", "."))), many[3]] : one;
  if (!m) return null;
  const n = Number(m[1].replace(",", ".")), u = m[2], g = u === "kg" || u === "l" || u.startsWith("litre") ? n * 1000 : u === "cl" ? n * 10 : u === "dl" ? n * 100 : n;
  return g > 0 && g <= 20_000 ? Math.round(g * 10) / 10 : null;
}
/** « 1 biscuit (12,5 g) » se compte à la pièce ; « une portion de 30 g » se pèse. */
export function pieceIn(s: string): string {
  const m = /\b(1|un|une)\s+(biscuits?|galettes?|tranches?|barres?|pots?|yaourts?|sachets?|carr[ée]s?|cookies?|madeleines?|cr[eê]pes?|steaks?|burgers?|briques?|bouteilles?|canettes?|dosettes?|bouch[ée]es?|b[âa]tonnets?|gourdes?|wraps?|pains?|brioches?|gaufres?|saucisses?|nuggets?|portions individuelles)\b/i.exec(s);
  return m ? `1 ${m[2].toLowerCase()}` : "";
}

/** Les lignes d'un tableau, par leur intitulé (les emballages d'ici parlent souvent quatre langues). Les parties avant leur tout. */
type Field = "sat" | "sugars" | "fat" | "carbs" | "fiber" | "protein" | "salt";
const ROWS: readonly [Field, RegExp][] = [
  ["sat", /satur|ges[äa]ttigt|verzadigd/i], ["sugars", /sucres?(?![a-zà-ÿ])|sugars?|a[çzc][úu]cares|zuccheri|zucker|suikers/i], ["fat", /grasses?(?![a-zà-ÿ])|lipides?|l[íi]pidos|graisses?|gras[ao]s?(?![a-zà-ÿ])|gorduras|\bfat\b|\bfett|\bvet(?:ten)?\b|grassi/i],
  ["carbs", /glucides?|carbohydrates?|carbohidratos|kohlenhydrate|koolhydraten|carboidrati|hidratos/i], ["fiber", /fibres?|fibers?|ballaststoffe|vezels|\bfibra/i], ["protein", /prot[ée]ines?|prote[ií]nas?|proteins?|eiwei|eiwit/i], ["salt", /(?:^|[^a-zà-ÿ])sel(?![a-zà-ÿ])|\bsalt\b|\bsalz\b|\bzout\b/i],
];
const OTHER_FATS = /insatur|unsatur|unges[äa]ttigt|onverzadigd|mono|poly|polin|trans/i, HOT = /[ée]nerg|k?cal(?![a-z])|kj(?![a-z])|brennwert|valeur\s+[ée]n/i;
const NUM = String.raw`<?\s*\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?`;
const numbersIn = (cell: string): string[] => cell.match(new RegExp(String.raw`<?\s*\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?\s*(?:g|mg)?(?![a-z])`, "gi")) ?? [];
/** Énergie d'une cellule : « 1041 kJ / 247 kcal », ou un nombre seul dont l'unité est dans l'intitulé. */
function energyIn(text: string, cell: string): { kj: string; kcal: string } {
  const kj = new RegExp(`(${NUM})\\s*kj`, "i").exec(cell)?.[1] ?? "", kcal = new RegExp(`(${NUM})\\s*k?cal`, "i").exec(cell.replace(new RegExp(`${NUM}\\s*kj`, "gi"), " "))?.[1] ?? "";
  if (kj || kcal || !/\d/.test(cell)) return { kj: kj.trim(), kcal: kcal.trim() };
  return /kcal|calori/i.test(text) && !/kj/i.test(text) ? { kj: "", kcal: cell } : /kj/i.test(text) && !/kcal/i.test(text) ? { kj: cell, kcal: "" } : { kj: "", kcal: "" };
}

/** Un texte suivi : « Énergie : 923 kJ, 219 kcal, mat. grasses : 5,8 g dont acides gras saturés : 3,7 g… » → ses lignes. */
function proseRows(text: string): { text: string; values: string[] }[] {
  const e = energyIn("", text), rows = e.kj || e.kcal ? [{ text: "Énergie", values: [`${e.kj ? `${e.kj} kJ` : ""} ${e.kcal ? `${e.kcal} kcal` : ""}`.trim()] }] : [];
  const marks = ROWS.flatMap(([key, re]) => { const m = re.exec(text); return m ? [{ key, from: m.index, to: m.index + m[0].length }] : []; }).sort((a, b) => a.from - b.from);
  marks.forEach((m, i) => {
    const cell = numbersIn(text.slice(m.to, marks[i + 1]?.from ?? text.length))[0];
    if (cell) rows.push({ text: text.slice(m.from, m.to), values: [cell.trim()] });
  });
  return rows;
}

/** Le tableau recopié ligne par ligne, rangé comme la première lecture. La colonne « pour 100 » est choisie sur son titre, jamais à l'œil. */
export function fromTable(t: RawTable): RawLook {
  const out: RawLook = { kind: t.kind, columns: t.columns.join(" | "), per: "", kj: "", kcal: "", fat: "", sat: "", carbs: "", sugars: "", fiber: "", protein: "", salt: "", portion: t.portion, portion_kcal: "", net: t.net, name: t.name, weight: t.weight, unit: t.unit, tables: t.tables };
  const cols = t.columns.map((c) => c.toLowerCase()), hundred = cols.findIndex((c) => /(?:^|\D)100\s*(?:g|ml|gr)/.test(c)), served = cols.findIndex((c, i) => i !== hundred && !/%|\bar\b|\bvnr\b|\bri\b/.test(c) && /\d|portion|par|pour|per|por/.test(c));
  const at = hundred >= 0 ? hundred : served >= 0 ? served : 0, single = cols.length <= 1;
  const prose = t.rows.flatMap((r) => { const all = `${r.text} ${r.values.join(" ")}`; return numbersIn(r.text.replace(/100\s*(?:g|ml|gr)/gi, "")).length > 2 && ROWS.filter(([, re]) => re.test(all)).length > 3 ? proseRows(r.text) : []; });
  const rows = prose.length > 3 ? prose : t.rows, said = `${cols.join(" ")} ${t.rows.map((r) => r.text).join(" ")}`;
  out.per = !rows.length ? "" : hundred >= 0 || (served < 0 && /100\s*(?:g|ml|gr)/i.test(said)) ? (/100\s*ml/i.test(hundred >= 0 ? cols[hundred] : said) ? "100ml" : "100g") : served >= 0 ? "portion" : "100g";
  const set = (k: Field, v: string) => { if (v && !out[k]) out[k] = v; };
  let hot = false, slid = false;
  const beside: number[] = [];
  for (const r of rows) {
    const cell = r.values[at] ?? "";
    // Des grammes sans intitulé : une ligne a glissé, tout ce qui suit est décalé.
    if (!r.text.trim() && /\d\s*g(?![a-z])/i.test(cell)) slid = true;
    if (HOT.test(r.text) || (!r.text.trim() && hot)) {
      hot = true;
      const e = energyIn(r.text, single ? r.values.join(" / ") : cell), side = !single && served >= 0 && served !== at ? energyIn(r.text, r.values[served] ?? "") : { kj: "", kcal: "" };
      out.kj ||= e.kj; out.kcal ||= e.kcal; out.portion_kcal ||= side.kcal;
      if (!single) r.values.forEach((v, i) => { const n = i === at ? null : printed(energyIn(r.text, v).kcal); if (n) beside.push(n); });
      continue;
    }
    hot = false;
    if (OTHER_FATS.test(r.text)) continue;
    const key = ROWS.find(([, re]) => re.test(r.text))?.[0];
    if (!key) continue;
    // « Graisses dont acides gras saturés : 0,6 g, 0,2 g » : l'intitulé commence par le tout, sa partie suit.
    const whole: Field | null = key === "sat" && /^\W*(?:mat|lip|grais|gras|fett|vet|fat|gord)/i.test(r.text) && /dont|of which|davon|waarvan|cuales|quais|cui/i.test(r.text) ? "fat" : key === "sugars" && /^\W*(?:gluc|hidrat|carbo|kohlen|koolh)/i.test(r.text) ? "carbs" : null;
    if (whole && !out[whole]) {
      const two = numbersIn(cell);
      set(whole, two.length > 1 ? two[0].trim() : cell);
      set(key, two.length > 1 ? two[1].trim() : single && r.values.length > 1 ? r.values[at + 1] ?? "" : "");
    } else set(key, cell);
  }
  return { ...out, way: "lignes", ...(slid ? { slid } : {}), ...(beside.length ? { beside } : {}) };
}

const valuesOf = (d: RawLook): Values => ({ kcal: printed(d.kcal), protein: amount(d.protein), carbs: amount(d.carbs), fat: amount(d.fat) });

/** Une demi-unité du dernier chiffre imprimé : ce que l'arrondi a pu cacher. */
const half = (s: string) => { const m = /\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,](\d+))?/.exec(s); return m ? 0.5 * 10 ** -(m[1]?.length ?? 0) : 0; };
/** Ce que l'étiquette dit d'elle-même. `kcal`, `kj` : écart de chaque somme, compté en arrondis attendus. `pair` : écart entre les kcal et les kJ ; `gap` : entre les kcal et les nutriments, en kcal. */
interface Proof { kcal: number; kj: number | null; pair: number | null; gap: number }
/**
 * La preuve que l'étiquette porte sur elle : le règlement européen calcule les kcal (4 P + 4 G + 9 L + 2 fibres) ET les kJ (17, 17, 37, 8) des
 * mêmes grammes. Un chiffre lu de travers fausse au moins une des trois égalités. null : il manque un des quatre chiffres.
 */
export function proofOf(d: RawLook): Proof | null {
  const { kcal, protein, carbs, fat } = valuesOf(d);
  if (kcal === null || protein === null || carbs === null || fat === null) return null;
  const fiber = amount(d.fiber) ?? 0, kj = printed(d.kj), P = half(d.protein), G = half(d.carbs), L = half(d.fat), F = half(d.fiber);
  const off = (gap: number, a: number, b: number, c: number, floor: number) => Math.abs(gap) / Math.max(floor, Math.hypot(a * P, a * G, b * L, c * F, 0.5) / Math.sqrt(3));
  const inKcal = 4 * protein + 4 * carbs + 9 * fat + 2 * fiber, inKj = 17 * protein + 17 * carbs + 37 * fat + 8 * fiber;
  // Le fabricant passe des kJ aux kcal par le calcul ou par 4,184 ; parfois par 4,18 ou 4,2, alors à l'arrondi près.
  const pair = kj === null ? null : Math.min(...[inKj ? inKcal / inKj : 1 / 4.184, 1 / 4.184].map((k) => Math.abs(kcal - kj * k)), ...[4.18, 4.2].map((k) => Math.abs(kcal - kj / k) + 0.35));
  return { kcal: off(kcal - inKcal, 4, 9, 2, 0.5), kj: kj === null ? null : off(kj - inKj, 17, 37, 8, 2), pair, gap: Math.abs(kcal - inKcal) };
}
/**
 * « juste » : les chiffres se prouvent entre eux. « à part » : ce tableau ne suit pas le calcul (bonbons, alcool, fibres non écrites), mais ses kJ
 * et ses kcal disent la même chose. « doute » : un chiffre est sans doute lu de travers, ou manque.
 */
export function fits(d: RawLook, by = 2.4): "juste" | "à part" | "doute" {
  const p = proofOf(d), kcal = printed(d.kcal) ?? 0;
  if (!p) return "doute";
  if (p.kj === null || p.pair === null) return p.kcal <= by / 2 ? "juste" : "doute";
  if (p.kcal <= by && p.pair <= 1) return "juste";
  return p.kcal > 2.4 && p.kj > 2.4 && p.pair <= Math.max(1, 0.006 * kcal) && p.gap <= 0.25 * kcal ? "à part" : "doute";
}

/** Une impossibilité dans ce tableau, en deux mots ; null : aucune. Une partie ne dépasse pas son tout, la colonne de la portion correspond… */
export function offLabel(d: RawLook): string | null {
  const { kcal, protein, carbs, fat } = valuesOf(d);
  if (kcal === null || protein === null || carbs === null || fat === null) return "incomplet";
  if (kcal > 905 && d.per !== "portion") return "énergie impossible";
  if (d.per !== "portion" && protein + carbs + fat > 101) return "plus de 100 g";
  const sat = printed(d.sat), sugars = printed(d.sugars), kj = printed(d.kj);
  if (sat !== null && sat > (printed(d.fat) ?? 0) + 0.11 && !/kg/i.test(d.sat)) return "saturés au-dessus des lipides";
  if (sugars !== null && sugars > (printed(d.carbs) ?? 0) + 0.11) return "sucres au-dessus des glucides";
  if (kj !== null && Math.abs(kj - kcal * 4.184) > Math.max(6, 0.025 * kj)) return "kJ et kcal";
  const g = gramsIn(d.portion), pk = printed(d.portion_kcal);
  if (d.per !== "portion" && g && pk !== null && pk >= 20 && Math.abs(pk - (kcal * g) / 100) > Math.max(4, 0.12 * pk)) return "colonnes";
  return null;
}

const cleanName = (s: string) => { const t = line(s, 60).replace(/^[\s:.,-]+|[\s:.,-]+$/g, ""); return t && checkVocabulary(t).ok ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
const unitOf = (d: RawLook): "g" | "ml" => (d.per === "100ml" || (d.per === "portion" && /\d\s*(?:ml|cl|l)\b/i.test(d.portion)) ? "ml" : "g");
const sameValues = (a: Values, b: Values) => LABEL_KEYS.every((k) => a[k] !== null && a[k] === b[k]);
const base = (d: RawLook) => (d.per === "portion" ? "portion" : "100");
const agree = (a: RawLook, b: RawLook) => base(a) === base(b) && sameValues(valuesOf(a), valuesOf(b));
/** Tout est pareil, jusqu'aux kJ, aux sucres, aux saturés, aux fibres et au sel. */
const sameAll = (a: RawLook, b: RawLook) => sameValues(valuesOf(a), valuesOf(b)) && (["kj", "sat", "sugars", "fiber", "salt"] as const).every((k) => amount(a[k]) === amount(b[k]));
/** Le même nombre sur deux lignes voisines : souvent une ligne lue deux fois. */
const twice = (d: RawLook) => { const v = [d.sugars, d.fiber, d.protein, d.salt].map((x) => amount(x) ?? 0); return v.some((x, i) => i > 0 && x > 0.5 && x === v[i - 1]); };
const odd = (d: RawLook) => !!d.slid || twice(d);
/**
 * Un tableau dont les sommes ne tombent pas juste, et dont UN chiffre changé les remettrait d'aplomb : c'est sans doute ce chiffre qui est mal lu. Seulement les
 * fautes qui arrivent vraiment : le premier chiffre, caché par un pli ou une déchirure (« 2,2 » pour « 3,2 »), ou deux chiffres qui se ressemblent.
 */
const ALIKE = ["08", "06", "68", "56", "38", "17", "39", "49", "69"];
const misread = (d: RawLook): LabelKey[] => (["protein", "carbs", "fat"] as const).filter((k) => {
  // « < 0,5 g » : le signe dit déjà « presque rien », personne ne l'a inventé.
  if (small(d[k])) return false;
  const first = d[k].search(/\d/);
  return [...d[k]].some((c, i) => /\d/.test(c) && [..."0123456789"].some((n) => {
    if (n === c || !(i === first || ALIKE.some((p) => p.includes(c) && p.includes(n)))) return false;
    const p = proofOf({ ...d, [k]: d[k].slice(0, i) + n + d[k].slice(i + 1) });
    return !!p && p.kcal <= 1.2 && (p.kj ?? 9) <= 1.2;
  }));
});
/** Deux lectures d'accord, mais rien ne le prouve : les chiffres à regarder d'abord. Vide : aucun plus qu'un autre. */
const suspects = (d: RawLook): LabelKey[] => {
  const p = proofOf(d);
  // Les kJ et les nutriments disent la même énergie, les kcal une autre : ce sont elles.
  if (p && p.kj !== null && p.kj <= 1.2 && p.kcal > 1.2) return ["kcal"];
  const digit = misread(d);
  return digit.length ? digit : odd(d) ? ["protein"] : [];
};
/**
 * Deux lectures d'accord suffisent-elles ? Oui si leurs chiffres se prouvent entre eux, de près quand une ligne semble avoir glissé. Pour un
 * tableau qui ne suit pas le calcul, il faut deux lectures pareilles sur toutes les lignes.
 */
const holds = (a: RawLook, b: RawLook) => {
  if ([a, b].some((d) => offLabel(d) !== null)) return false;
  if ([a, b].some(odd)) return [a, b].some((d) => fits(d, 1) === "juste");
  // Les kcal tombent juste, pas les kJ, et un seul chiffre qui se ressemble remet tout d'aplomb (« 5,6 » pour « 5,9 ») : à vérifier.
  return [a, b].some((d) => fits(d) === "juste" && ((proofOf(d)?.kj ?? 0) <= 2.4 || !misread(d).length)) || (fits(a) === "à part" && sameAll(a, b) && !misread(a).length);
};
/** Deux lectures en désaccord, dont une seule se prouve, et de près : c'est la bonne. */
const proven = (looks: readonly RawLook[]): RawLook | null => {
  const right = looks.filter((d) => printed(d.kj) !== null && !odd(d) && offLabel(d) === null && fits(d, 1.2) === "juste" && (proofOf(d)?.kj ?? 9) <= 1.2);
  if (!right.length || right.some((d) => !agree(d, right[0]))) return null;
  // Une autre colonne se prouve aussi bien : les lectures doivent déjà partager deux des quatre chiffres. Et chaque chiffre lu autrement
  // ailleurs, remis à sa place, doit casser la preuve : sinon elle ne tranche rien.
  const [one] = right, near = (d: RawLook) => LABEL_KEYS.filter((k) => valuesOf(d)[k] === valuesOf(one)[k]).length >= 2, broken = (d: RawLook, k: LabelKey) => valuesOf(d)[k] === null || valuesOf(d)[k] === valuesOf(one)[k] || fits({ ...one, [k]: d[k] }) !== "juste";
  return looks.every((d) => base(d) === base(one) && near(d) && LABEL_KEYS.every((k) => broken(d, k))) ? one : null;
};
/** Deux lectures faites pareil se trompent pareil : seul compte l'accord de deux méthodes. */
const crossed = (a: RawLook, b: RawLook) => (a.way ?? "champs") !== (b.way ?? "champs");

/** Ce qu'on rend d'une lecture retenue. `other` : l'autre lecture, pour savoir quoi vérifier. */
function labelOf(d: RawLook, other: RawLook | null, agreed: boolean): LabelOut {
  const twin = [d, other].some((x) => (printed(x?.tables ?? "") ?? 0) > 1), sure = agreed && !twin, mine = valuesOf(d), its = other ? valuesOf(other) : null, portion = gramsIn(d.portion) ?? (other ? gramsIn(other.portion) : null), piece = pieceIn(d.portion);
  let values = mine, per: "100" | "portion" = base(d);
  // Seulement une colonne « par portion », de poids connu : ramenée à 100 g.
  if (per === "portion" && portion) {
    values = Object.fromEntries(LABEL_KEYS.map((k) => [k, mine[k] === null ? null : Math.round(((mine[k] as number) * 1000) / portion) / 10])) as Values;
    per = "100";
  }
  const split = LABEL_KEYS.filter((k) => mine[k] === null || (its && its[k] !== null && its[k] !== mine[k])), doubt = sure ? [] : split.length ? split : suspects(d);
  return { kind: "etiquette", name: cleanName(d.name) || (other ? cleanName(other.name) : ""), unit: unitOf(d), per, values, portion, ...(piece ? { piece } : {}), net: gramsIn(d.net) ?? (other ? gramsIn(other.net) : null), sure: sure && per === "100", ...(twin ? { twin } : {}), doubt };
}

const GRAMS: Readonly<Record<string, number>> = { g: 1, ml: 1, kg: 1000, oz: 28.35, lb: 453.59 };
/** Poids affiché, en grammes. null : illisible, négatif ou hors d'une balance de cuisine. */
export function weightOf(d: RawLook): number | null {
  const n = printed(d.weight), u = d.unit.trim().toLowerCase();
  if (n === null || /^\s*[-−–]/.test(d.weight)) return null;
  const g = n * (GRAMS[u] ?? 1);
  return g >= 1 && g <= 15_000 ? Math.round(g * 10) / 10 : null;
}

/** Le verdict. Un tableau est sûr quand il se prouve (holds, proven) ; un poids, quand deux lectures lisent le même nombre et la même unité. */
export function judge(looks: readonly (RawLook | null)[]): LookOut {
  const got = looks.filter((x): x is RawLook => !!x), of = (kind: RawLook["kind"]) => got.filter((x) => x.kind === kind);
  const labels = of("etiquette"), scales = of("balance");
  if (labels.length) {
    const pairs = labels.flatMap((a, i) => labels.slice(i + 1).filter((b) => crossed(a, b) && agree(a, b)).map((b) => [a, b] as const));
    const held = pairs.filter(([a, b]) => holds(a, b)), pair = held[0] ?? pairs[0];
    // Deux accords qui se contredisent n'en font aucun.
    if (held.length && held.every(([a]) => agree(a, held[0][0]))) return labelOf(pair[0], pair[1], true);
    const alone = labels.some((d) => crossed(d, labels[0])) ? proven(labels) : null;
    if (alone) return labelOf(alone, null, true);
    if (pair) return labelOf(pair[0], pair[1], false);
    // Aucun accord : la lecture qui se tient, sinon la plus complète, à vérifier.
    const full = (d: RawLook) => LABEL_KEYS.filter((k) => valuesOf(d)[k] !== null).length;
    // Une lecture qui a pris les chiffres d'une autre colonne du tableau recopié passe après lui.
    const best = labels.find((d) => fits(d) === "juste" && !labels.some((x) => x.beside?.includes(printed(d.kcal) ?? -1))) ?? labels.find((d) => fits(d) === "juste") ?? labels.find((d) => offLabel(d) === null) ?? [...labels].sort((x, y) => full(y) - full(x))[0];
    return full(best) ? labelOf(best, labels.find((d) => d !== best) ?? null, false) : { kind: of("repas").length ? "repas" : "rien" };
  }
  if (scales.length) {
    const read = scales.map((d) => ({ d, g: weightOf(d) })).filter((x): x is { d: RawLook; g: number } => x.g !== null);
    const pair = read.find((x) => read.some((y) => y !== x && y.g === x.g && y.d.unit.trim().toLowerCase() === x.d.unit.trim().toLowerCase())), one = pair ?? read[0];
    if (one) return { kind: "balance", g: one.g, unit: one.d.unit.trim().toLowerCase() === "ml" ? "ml" : "g", name: cleanName(one.d.name) || read.map((x) => cleanName(x.d.name)).find(Boolean) || "", sure: !!pair && one.d.unit.trim() !== "" };
    return { kind: "repas" };
  }
  return { kind: got.length && of("rien").length === got.length ? "rien" : "repas" };
}
