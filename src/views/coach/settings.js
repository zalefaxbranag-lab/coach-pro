// @ts-check
/* Moi (onglet coach) : une liste courte. Chaque ligne ouvre sa page, `${base}/moi/<id>`, et « Retour » ramène ici.
   Ajouter une page = ajouter une ligne à `LINES` ; rien d'autre à toucher. Les pages : profil et marque
   (settings-brand.js), façon de coacher (settings-rules.js), tarifs (settings-prices.js), données (settings-data.js) ;
   copilote, affichage et aide sont assez courtes pour tenir ici. « Mon compte » (vrai espace) a la sienne : shared/account-page.js. */
import { html, useState } from "../../lib/html.js";
import { useNav } from "../../lib/nav.js";
import { store, useWorld } from "../../lib/store.js";
import { APP_NAME, FLAGS } from "../../config.js";
import { initials, plural } from "../../lib/format.js";
import { PageHead, TopBar, Card, Segmented, List, Row, ToggleRow, Collapsible, Empty } from "../../ui/components.js";
import { Icon } from "../../ui/icons.js";
import { useToast } from "../../ui/screen.js";
import { themePref, setThemePref } from "../../ui/theme.js";
import { BrandPage } from "./settings-brand.js";
import { RulesPage } from "./settings-rules.js";
import { PricesPage } from "./settings-prices.js";
import { DataPage } from "./settings-data.js";
import { InstallSheet, installWhy, useInstallWay } from "../shared/install.js";
import { VersionLine } from "../shared/version-line.js";
import { showPrices, setShowPrices } from "./settings-pricing.js";
import { nb } from "./activity-data.js";
import { autoBilans, setAutoBilans } from "./queue-ai.js";
import { ELAN, teamNow } from "./elan.js";

/** @typedef {import("../../lib/types.js").World} World */
/** @typedef {import("../../lib/types.js").Coach} Coach */
/** Ce que chaque page reçoit : l'adresse de l'espace, le monde, le profil du coach. @typedef {{ base: string, w: World, coach: Coach }} PageProps */
/**
 * Une ligne de « Moi » : `title` (le titre de sa page aussi), `sub` (une phrase courte, ou l'état du réglage), `view` (la page),
 * `part` : 1 = le métier, 2 = l'app ; `bar` : titre plus court pour la barre du haut. `show` faux : la ligne n'existe pas ici.
 * `to` : la page vit ailleurs, à cette adresse de l'espace.
 * @typedef {{ id: string, part: 1|2, icon: string, tone?: string, title: string, bar?: string, sub: (w: World) => string, view?: (p: PageProps) => any, to?: string, show?: () => boolean }} Line
 */

const THEMES = { auto: "Comme ton appareil", clair: "Toujours clair", sombre: "Toujours sombre" };

/** Les lignes de « Moi », dans l'ordre où elles se lisent. @type {Line[]} */
export const LINES = [
  { id: "profil", part: 1, icon: "user", title: "Mon profil et ma marque", bar: "Profil et marque", sub: () => "", view: BrandPage },
  { id: "elan", part: 1, icon: "trending-up", tone: "leaf", title: ELAN, sub: w => { const n = teamNow(w, Date.now()).totals.sessions; return n ? `${plural(n, "séance")} depuis le début` : "La semaine, les records, les paliers"; }, to: "/elan" },
  { id: "facon", part: 1, icon: "sliders-horizontal", title: "Ma façon de coacher", bar: "Façon de coacher", sub: () => "Séance manquée, charges, douleur", view: RulesPage },
  { id: "copilote", part: 1, icon: "sparkles", tone: "sky", title: "Mon copilote", sub: () => (autoBilans() ? "Il prépare tes bilans" : "Rien ne part sans ton geste"), view: CopilotPage, show: () => !!FLAGS.ai },
  { id: "tarifs", part: 1, icon: "euro", tone: "gold", title: "Mes tarifs", sub: w => `Ce que paie chaque ${(w.coach && w.coach.word) || "élève"}`, view: PricesPage },
  { id: "compte", part: 2, icon: "lock", title: "Mon compte", sub: () => "Connexion, notifications, appareils", to: "/compte", show: () => store.ns === "pro" },
  { id: "donnees", part: 2, icon: "download", title: "Mes données", sub: w => (w.ns === "pro" ? "En garder une copie" : "Sauvegarder, restaurer"), view: DataPage },
  { id: "affichage", part: 2, icon: "sun", title: "Affichage", sub: () => THEMES[themePref()], view: DisplayPage },
  { id: "aide", part: 2, icon: "circle-help", title: "Aide et mentions", sub: () => "Où trouver quoi, confidentialité", view: HelpPage },
];

/** `page` : l'identifiant d'une ligne (« moi/tarifs ») ; vide : la liste. @param {{ base: string, page?: string, mode?: 'demo'|'solo' }} props */
export function CoachSettings({ base, page = "" }) {
  const w = useWorld();
  const nav = useNav();
  const coach = w.coach;
  if (!coach) return html`<div class="scroll"><div class="page"><${PageHead} title="Moi" /><${Empty} icon="user" title="Aucun coach dans cet espace" /></div></div>`;
  const lines = LINES.filter(l => !l.show || l.show());
  const at = lines.find(l => l.view && l.id === page);
  if (at) return html`<div class="scroll">
    <${TopBar} title=${at.bar || at.title} fallback=${`${base}/moi`} />
    <div class="page wrap-rows cc-moi cc-moi-page"><${at.view} base=${base} w=${w} coach=${coach} /></div>
  </div>`;
  /** @param {string} id */
  const open = id => nav.go(`${base}/moi/${id}`);
  const me = lines[0], name = `${coach.firstName} ${coach.lastName}`.trim();
  return html`<div class="scroll"><div class="page wrap-rows cc-moi">
    <${PageHead} title="Moi" />
    <button type="button" class="card interactive cc-me" onClick=${() => open(me.id)}>
      <${CoachAvatar} coach=${coach} />
      <span class="grow stack" style="--gap:3px"><span class="h2 wrap-any">${name}</span><span class="small sub">${me.title}</span></span>
      <${Icon} name="chevron-right" class="chev" />
    </button>
    ${[1, 2].map(part => html`<${List} key=${part}>
      ${lines.filter(l => l !== me && l.part === part).map(l => html`<${Row} key=${l.id} icon=${l.icon} tone=${l.tone || (part === 1 ? "accent" : "neutral")}
        title=${l.title} sub=${nb(l.sub(w))} onClick=${() => (l.to ? nav.go(`${base}${l.to}`) : open(l.id))} />`)}
    <//>`)}
    <${VersionLine} class="cc-version" note=${store.ns === "demo" ? " · démo" : ""} />
  </div></div>`;
}

/** Initiales du coach sur sa couleur (encre lisible quelle que soit la couleur). @param {{ coach: Coach, size?: 'l'|'xl' }} p */
function CoachAvatar({ coach, size = "l" }) {
  return html`<span class="cc-ink"><span class=${`avatar ${size}`} style="background:var(--accent)" aria-hidden="true">${initials(coach.firstName, coach.lastName)}</span></span>`;
}

/** Mon copilote : un seul réglage (éteint, rien ne part sans un geste) ; ce qui part à l'IA, derrière une ligne. */
function CopilotPage() {
  const toast = useToast();
  const [auto, setAuto] = useState(() => autoBilans());
  /** @param {boolean} v */
  const toggle = v => {
    setAutoBilans(v); setAuto(autoBilans());
    toast(v ? "Ton copilote préparera chaque bilan dès son ouverture." : "Ton copilote n'écrit plus rien sans que tu le demandes.", { icon: "sparkles" });
  };
  return html`
    <p class="sub cc-page-lead">${auto ? "Ton copilote prépare chaque bilan que tu ouvres." : "Ton copilote n'écrit qu'à ta demande."}</p>
    <${List}><${ToggleRow} icon="sparkles" title="Bilans préparés" sub="Résumé et réponse déjà prêts." checked=${auto} onChange=${toggle} /><//>
    <${Collapsible} title="Ce qui part à l'IA">
      <p class="small sub cc-lead">${nb(`Allumé : chaque bilan que tu ouvres part à l'IA (ses chiffres partagés, ses réponses et vos derniers messages). Éteint : rien ne part tant que tu ne touches pas « Résumer avec ton copilote » ou « Réécrire ».`)}</p>
    <//>`;
}

/** Affichage : clair, sombre, ou comme l'appareil ; dans la démo, le prix d'Élan se cache pour une présentation. */
function DisplayPage() {
  const toast = useToast();
  const [theme, setTheme] = useState(themePref());
  const [prices, setPrices] = useState(showPrices());
  /** @param {'auto'|'clair'|'sombre'} p */
  const pick = p => { setThemePref(p); setTheme(p); };
  /** @param {boolean} v */
  const toggle = v => { setShowPrices(v); setPrices(v); toast(v ? `Le prix ${nb(`d'${APP_NAME}`)} s'affiche dans « Mes tarifs ».` : "Prix masqué pour la démo.", { icon: v ? "eye" : "eye-off" }); };
  return html`
    <${Card}><div class="stack" style="--gap:10px">
      <span class="strong">Thème</span>
      <${Segmented} label="Thème" value=${theme} onChange=${pick}
        options=${[{ value: "auto", label: "Auto", icon: "smartphone" }, { value: "clair", label: "Clair", icon: "sun" }, { value: "sombre", label: "Sombre", icon: "moon" }]} />
      <span class="small sub">${theme === "auto" ? "Suit le réglage de ton appareil." : theme === "clair" ? "Toujours clair." : "Toujours sombre, plus doux le soir."}</span>
    </div><//>
    ${store.ns === "demo" && html`<${List}>
      <${ToggleRow} icon="euro" tone="neutral" title=${`Afficher le prix d'${APP_NAME}`} sub="Visible dans « Mes tarifs »."
        checked=${prices} onChange=${toggle} />
    <//>`}`;
}

/** Aide : les questions qu'on se pose, chacune mène au bon endroit ; puis les mentions. @param {PageProps} p */
function HelpPage({ base, coach }) {
  const nav = useNav(), way = useInstallWay();
  const [icon, setIcon] = useState(false);
  const word = coach.word || "élève";
  /** @type {[string, string, string, string][]} icône, question, réponse, adresse */
  const asks = [
    ["user-plus", `Ajouter un ${word}`, "Un lien à lui envoyer.", "/inviter"],
    ["file-up", "Reprendre mes programmes", "Un PDF, une photo ou un texte.", "/importer"],
    ["wallet", "Noter un paiement reçu", "Dans « Paiements ».", "/activite"],
    ["circle-pause", "Mettre un suivi en pause", "Dans sa fiche, bouton « ⋯ ».", "/eleves"],
  ];
  return html`
    <section class="section" aria-labelledby="cc-aide"><div class="section-head"><h2 class="h3" id="cc-aide">Je veux…</h2></div>
      <${List}>${asks.map(([icon, title, sub, to]) => html`<${Row} key=${to} icon=${icon} title=${title} sub=${nb(sub)} onClick=${() => nav.go(`${base}${to}`)} />`)}
        ${nav.root === "/" && way !== "deja" && html`<${Row} icon="smartphone" title=${`Mettre ${APP_NAME} sur mon écran d'accueil`} sub=${nb(installWhy("pro", null, word))} onClick=${() => setIcon(true)} />`}<//>
    </section>
    <${InstallSheet} open=${icon} onClose=${() => setIcon(false)} coach=${null} />
    ${nav.root === "/" && html`<${List}><${Row} icon="file-text" tone="neutral" title="Mentions et confidentialité" sub="Tes données, l'IA, les crédits." onClick=${() => nav.go("/mentions")} /><//>`}`;
}
