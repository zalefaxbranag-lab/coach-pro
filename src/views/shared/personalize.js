// @ts-check
/* « Ta démo à ton nom » : en 10 secondes, prénom, nom et couleur du coach. La démo est régénérée à ce nom. */
import { html, useEffect, useSeeded, useState } from "../../lib/html.js";
import { ACCENTS, DEFAULT_ACCENT } from "../../config.js";
import { clean, initials } from "../../lib/format.js";
import { logError } from "../../lib/store.js";
import { deNom } from "../../lib/elision.js";
import { Sheet } from "../../ui/sheet.js";
import { Button, Field, Input } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { applyAccent, isHex } from "../../ui/theme.js";
import { demoProfile, saveDemoProfile } from "./kept.js";
import { useToast } from "../../ui/screen.js";
import { haptic } from "../../lib/haptics.js";

/** @param {{ open: boolean, onClose: () => void, onDone: () => void, title?: string }} props */
export function PersonalizeSheet({ open, onClose, onDone, title = "Ta démo à ton nom" }) {
  const toast = useToast();
  const [first, setFirst] = useSeeded(open, () => demoProfile()?.firstName || "");
  const [last, setLast] = useSeeded(open, () => demoProfile()?.lastName || "");
  const [color, setColor] = useSeeded(open, () => demoProfile()?.color || DEFAULT_ACCENT);
  const [busy, setBusy] = useSeeded(open, () => false);
  // Aperçu en direct de la couleur ; on revient à la couleur d'avant si on ferme sans valider.
  useEffect(() => { if (open) applyAccent(color); }, [open, color]);
  // Première ouverture avec peu de réseau : la fabrique de démo arrive après l'accueil (ui/lazy.js) ; le bouton dit ce qu'on attend.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!busy) { setLate(false); return undefined; }
    const t = setTimeout(() => setLate(true), 2000);
    return () => clearTimeout(t);
  }, [busy]);
  const close = () => { applyAccent(demoProfile()?.color || DEFAULT_ACCENT); onClose(); };
  const name = `${clean(first, 30) || "Léa"} ${clean(last, 30) || (clean(first, 30) ? "" : "Martin")}`.trim();
  const go = async () => {
    if (busy) return;
    setBusy(true);
    const f = clean(first, 30);
    saveDemoProfile(f ? { firstName: f, lastName: clean(last, 30), color } : null);
    /** @type {typeof import("./spaces.js")} */
    let spaces;
    // Pas venue (réseau coupé) : l'espace coach s'ouvre quand même et le dit, avec « Réessayer » ; il fera la démo au nom choisi.
    try { spaces = await import("./spaces.js"); } catch (e) { logError("personnaliser", e); onDone(); return; }
    try {
      await spaces.makeDemo();
      haptic("success");
      onDone();
    } catch (e) {
      logError("personnaliser", e);
      toast("La démo n'a pas pu être créée. Réessaie.", { tone: "danger" });
      setBusy(false);
    }
  };
  return html`<${Sheet} open=${open} onClose=${close} title=${title}
    footer=${html`<${Button} kind="primary" size="l" block loading=${busy} icon="arrow-right" onClick=${go}>${late ? "Ça se télécharge…" : first.trim() ? `Entrer, ${clean(first, 30)}` : "Entrer avec Léa Martin"}<//>`}>
    <div class="stack" style="--gap:16px">
      <p class="sub" style="margin:0">Ton prénom et ta couleur : tes 18 élèves fictifs te parlent à ton nom et leur app prend tes couleurs.</p>
      <div class="grid2">
        <${Field} label="Prénom"><${Input} value=${first} onInput=${setFirst} placeholder="Léa" maxLength=${30} enterKeyHint="next" autoComplete="given-name" /><//>
        <${Field} label="Nom (facultatif)"><${Input} value=${last} onInput=${setLast} placeholder="Martin" maxLength=${30} enterKeyHint="go" onEnter=${go} autoComplete="family-name" /><//>
      </div>
      <div class="field">
        <span class="label" id="perso-color">Ta couleur</span>
        <div class="swatches" role="group" aria-labelledby="perso-color">
          ${ACCENTS.map(a => html`<button type="button" key=${a.color} class="swatch" style=${`--sw:${a.color}`} aria-pressed=${String(a.color.toLowerCase() === color.toLowerCase())}
            aria-label=${a.name} title=${a.name} onClick=${() => { haptic("tick"); setColor(a.color); }}></button>`)}
          <label class="swatch custom" title="Autre couleur" aria-pressed=${String(!ACCENTS.some(a => a.color.toLowerCase() === color.toLowerCase()))} style=${`--sw:${color}`}>
            <span class="sr-only">Autre couleur</span>
            <input type="color" value=${color} onInput=${(/** @type {any} */ e) => { const v = e.currentTarget.value; if (isHex(v)) setColor(v); }} />
          </label>
        </div>
      </div>
      <div class="preview-card" aria-hidden="true">
        <div class="app-logo s" style="font-size:13px">${initials(clean(first, 30) || "Léa", clean(last, 30) || (clean(first, 30) ? "" : "Martin"))}</div>
        <div class="grow"><div class="strong clamp1">Espace ${deNom(name)}</div><div class="small muted">Vu par tes élèves : « Ton coach ${name.split(" ")[0]} »</div></div>
        <${Icon} name="badge-check" style="color:var(--accent-text)" />
      </div>
    </div>
  <//>`;
}
