/**
 * Un code-barres → la fiche publique du produit (Open Food Facts, base libre remplie par des particuliers, licence ODbL). Sans IA, sans clé,
 * sans dépense. Ne part d'ici que le code du produit : rien sur la personne. Mesuré le 27/12/2026 sur 389 produits vendus en France, fiche
 * contre étiquette photographiée : l'énergie est la même à 1 % près pour 87 % d'entre eux, à plus de 10 % pour 5 %. Une fiche se montre donc
 * toujours « à comparer au paquet », jamais comme exacte.
 */
import { checkVocabulary } from "./safety.ts";
import { line } from "./schemas.ts";
import { gramsIn, LABEL_KEYS, type LabelKey, pieceIn } from "./label.ts";

export interface ProductOut {
  found: true;
  code: string;
  name: string;
  brand: string;
  unit: "g" | "ml";
  /** Pour 100 g ou 100 ml ; null : la fiche ne le dit pas. */
  values: Record<LabelKey, number | null>;
  portion: number | null;
  piece?: string;
  net: number | null;
  /** Les quatre valeurs y sont, et elles se tiennent entre elles. */
  holds: boolean;
}
export type ProductResult = ProductOut | { found: false; code: string };

export const PRODUCT_DOWN = "La base des produits ne répond pas. Prends plutôt en photo le tableau des valeurs, au dos.";
const FIELDS = "code,product_name,product_name_fr,generic_name_fr,brands,quantity,product_quantity,product_quantity_unit,serving_size,serving_quantity,serving_quantity_unit,nutriments";
export const PRODUCT_URL = (code: string) => `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`;
/** Nom de client générique : aucune adresse, aucun compte. */
export const PRODUCT_AGENT = "Elan/1.0 (application de suivi sportif)";
const FOUND_MS = 24 * 3600_000, MISSING_MS = 3600_000, WAIT_MS = 7_000, KEEP = 2000;

/** Un vrai code de produit (EAN-13, EAN-8, UPC-A), clé de contrôle comprise ; sur 13 chiffres pour un UPC. null : ce n'en est pas un. */
export function productCode(v: unknown): string | null {
  const s = typeof v === "string" ? v.replace(/\s+/g, "") : "";
  if (!/^(?:\d{8}|\d{12}|\d{13})$/.test(s)) return null;
  let sum = 0;
  for (let i = s.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(s[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(s[s.length - 1]) ? (s.length === 12 ? `0${s}` : s) : null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const number = (v: unknown): number | null => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN; return Number.isFinite(n) && n >= 0 ? n : null; };
const clean = (v: unknown, max: number) => { const t = line(v, max); return t && checkVocabulary(t).ok ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
const tenth = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

/** La fiche, nettoyée. null : pas de quoi s'en servir (ni nom, ni valeurs). */
export function productOf(code: string, raw: unknown): ProductOut | null {
  const p = isObj(raw) && isObj(raw.product) ? raw.product : null;
  if (!p) return null;
  const n = isObj(p.nutriments) ? p.nutriments : {}, kj = number(n["energy-kj_100g"]) ?? number(n.energy_100g);
  const values: ProductOut["values"] = {
    kcal: number(n["energy-kcal_100g"]) ?? (kj === null ? null : Math.round(kj / 4.184)), protein: tenth(number(n.proteins_100g)), carbs: tenth(number(n.carbohydrates_100g)), fat: tenth(number(n.fat_100g)),
  };
  if (values.kcal !== null) values.kcal = Math.round(values.kcal * 10) / 10;
  const name = clean(p.product_name_fr, 60) || clean(p.product_name, 60) || clean(p.generic_name_fr, 60), brand = clean(typeof p.brands === "string" ? p.brands.split(",")[0] : "", 40);
  if (!name && LABEL_KEYS.every((k) => values[k] === null)) return null;
  const size = line(p.serving_size, 80), quantity = line(p.quantity, 80), said = `${line(p.product_quantity_unit, 8)} ${line(p.serving_quantity_unit, 8)}`;
  const unit = /\bm?l\b/i.test(said) || /\d\s*(?:ml|cl|dl|l|litres?)\b/i.test(quantity) || /\d\s*(?:ml|cl|dl)\b/i.test(size) ? "ml" : "g";
  const portion = gramsIn(size) ?? number(p.serving_quantity), net = gramsIn(quantity) ?? number(p.product_quantity), piece = pieceIn(size);
  const { kcal, protein, carbs, fat } = values, fiber = number(n.fiber_100g) ?? 0;
  const holds = kcal !== null && protein !== null && carbs !== null && fat !== null && kcal <= 905 && protein + carbs + fat <= 101 &&
    Math.abs(4 * protein + 4 * carbs + 9 * fat + 2 * fiber - kcal) <= Math.max(12, 0.12 * kcal) && (kj === null || Math.abs(kj - kcal * 4.184) <= Math.max(8, 0.04 * kj));
  return {
    found: true, code, name: name || "Produit", brand, unit, values, portion: portion && portion >= 1 && portion <= 2000 ? portion : null,
    ...(piece ? { piece } : {}), net: net && net >= 1 && net <= 20_000 ? net : null, holds,
  };
}

/** Le chercheur de produits d'une instance : garde un jour ce qu'il a trouvé, une heure ce qui n'existe pas. */
export function createProducts(o: { fetch?: typeof fetch; now?: () => number; waitMs?: number } = {}) {
  const now = o.now ?? (() => Date.now());
  const kept = new Map<string, { at: number; value: ProductResult }>();
  return {
    async find(input: unknown, signal?: AbortSignal): Promise<ProductResult | "bad" | "down"> {
      const code = productCode(input);
      if (!code) return "bad";
      const old = kept.get(code);
      if (old && now() - old.at < (old.value.found ? FOUND_MS : MISSING_MS)) return old.value;
      const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, o.waitMs ?? WAIT_MS);
      signal?.addEventListener("abort", stop, { once: true });
      try {
        const res = await (o.fetch ?? fetch)(PRODUCT_URL(code), { headers: { "user-agent": PRODUCT_AGENT, accept: "application/json" }, signal: ctl.signal, redirect: "follow" });
        const text = await res.text();
        if (!res.ok && res.status !== 404) return "down";
        let raw: unknown = null;
        try { raw = JSON.parse(text); } catch { if (res.status !== 404) return "down"; }
        const got = res.status === 404 ? null : productOf(code, raw), value: ProductResult = got ?? { found: false, code };
        kept.delete(code);
        kept.set(code, { at: now(), value });
        while (kept.size > KEEP) kept.delete(kept.keys().next().value as string);
        return value;
      } catch {
        return "down";
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stop);
      }
    },
  };
}
