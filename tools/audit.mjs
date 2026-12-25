// Contrôles d'un écran, partagés par les robots (crawl.mjs : chaque écran ; deep.mjs : chaque bouton, feuille dans feuille).
export const SUSPICIOUS = /\bundefined\b|\bNaN\b|\[object Object\]|\bInfinity\b|\bnull\b|PROVISOIRE|\bTODO\b|lorem ipsum|\{\{|\$\{/;

/** Contrôles d'un écran, dans la page. */
export async function audit(page) {
  return page.evaluate(SUSPICIOUS_SRC => {
    const SUSP = new RegExp(SUSPICIOUS_SRC);
    const vw = innerWidth, vh = innerHeight;
    const out = { overflow: [], suspicious: [], small: [], clipped: [], brokenImg: [], stolen: [] };
    const vis = el => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
    const desc = el => {
      const t = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 60);
      return `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${t ? ` « ${t} »` : ""}`;
    };
    const clippedBy = el => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (["auto", "scroll", "hidden", "clip"].includes(s.overflowX)) return true;
        if (s.transform !== "none") return true; // téléphone mis à l'échelle, feuilles qui glissent
      }
      return false;
    };
    const se = document.scrollingElement;
    if (se && se.scrollWidth > vw + 1) out.overflow.push(`la page dépasse l'écran : ${se.scrollWidth}px pour ${vw}px`);
    const root = document.querySelector("#app") || document.body;
    // Une zone qui coupe ce qui dépasse, décalée toute seule : l'écran remonte et laisse un vide en bas (clavier, focus).
    for (const el of [se, ...root.querySelectorAll("*")]) if (el && (el.scrollTop > 1 || el.scrollLeft > 1) && (el === se || getComputedStyle(el).overflowY === "hidden")) out.overflow.push(`${el === se ? "la page" : desc(el)} a glissé de ${Math.round(el.scrollTop || el.scrollLeft)} px`);
    // Une feuille ouverte dans un bloc posé (barre d'écriture, carte) se mesure sur lui et non sur l'écran : écrasée, ou cachée sous les onglets.
    for (const el of root.querySelectorAll(".sheet:not(.gone)")) {
      const veil = el.previousElementSibling, host = veil && veil.classList.contains("backdrop") ? veil.getBoundingClientRect().height : 0, sc = el.closest(".screen"), full = sc ? sc.getBoundingClientRect().height : vh;
      const inSheet = !!el.parentElement.closest(".sheet"), bd = el.querySelector(".sheet-body");
      if (host && host < full * 0.6 && !inSheet) out.overflow.push(`feuille enfermée : ${desc(el).slice(0, 80)} s'ouvre dans un bloc de ${Math.round(host)}px, l'écran en fait ${Math.round(full)}`);
      else if (bd && bd.clientHeight < Math.min(bd.scrollHeight, 96) - 1) out.overflow.push(`feuille écrasée : ${desc(el).slice(0, 80)} montre ${bd.clientHeight}px sur ${bd.scrollHeight}`);
    }
    for (const el of root.querySelectorAll("*")) {
      if (!vis(el)) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if ((b.right > vw + 1 || b.left < -1) && !clippedBy(el)) out.overflow.push(`${desc(el)} sort de l'écran (${Math.round(b.left)}→${Math.round(b.right)})`);
    }
    // Un graphique qui coupe ses propres textes : « 10,5 min » se lisait « 0,5 min » sur l'axe.
    for (const t of root.querySelectorAll("svg text")) {
      const s = t.closest("svg").getBoundingClientRect(), b = t.getBoundingClientRect();
      if (b.width && (b.left < s.left - 1 || b.right > s.right + 1)) out.overflow.push(`graphique : « ${t.textContent} » coupé de ${Math.round(Math.max(s.left - b.left, b.right - s.right))} px`);
    }
    // Un mot écrasé à rien (un nom dans une colonne que les autres ont mangée) : il est là, personne ne le lit.
    for (const el of root.querySelectorAll("*")) {
      const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue || "").join("").trim();
      if (own.length < 4 || el.closest(".sr-only, svg, option") || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el), w = el.getBoundingClientRect().width;
      if (cs.visibility === "hidden" || cs.display === "inline" || w >= parseFloat(cs.fontSize) * 1.6) continue;
      if (cs.position === "absolute" && w <= 2) continue; // caché exprès (lecteur d'écran)
      out.overflow.push(`${desc(el)} écrasé : ${Math.round(w)} px de large, illisible`);
    }
    // Un texte plus large que sa carte : il finit sous le bord, ou sur la carte d'à côté (« 113 579,84 € » sur petit écran).
    for (const el of root.querySelectorAll("*")) {
      if (el.closest("svg, .sr-only, option, textarea") || ![...el.childNodes].some(n => n.nodeType === 3 && (n.nodeValue || "").trim()) || !vis(el)) continue;
      const card = el.closest(".card, .notice, .sheet, .toast, .bubble");
      if (!card) continue;
      const range = document.createRange(); range.selectNodeContents(el);
      const t = range.getBoundingClientRect(), c = card.getBoundingClientRect();
      if (!t.width || (t.right <= c.right + 0.5 && t.left >= c.left - 0.5)) continue;
      let cut = false;
      for (let p = el; p && p !== card.parentElement; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") { cut = true; break; }
      if (!cut) out.overflow.push(`texte ${desc(el)} sort de sa carte (${Math.round(t.left)}→${Math.round(t.right)} dans ${Math.round(c.left)}→${Math.round(c.right)})`);
    }
    const text = root.innerText || "";
    for (const line of text.split("\n")) if (SUSP.test(line)) out.suspicious.push(line.trim().slice(0, 120));
    // Un nombre écrit en dur devant un pluriel : « 1 séances », « Voir les 1 autres », « 0 records ».
    const flat = text.replace(/\s+/g, " "), INVARIABLE = /^(fois|mois|repas|dos|bras|pas|plus|temps|poids|corps|cours|jus|sans|dans|vers|puis|depuis|après|très|dès|des|les|tes|ses|mes|nos|vos|ces|sous|moins|jamais|toujours|alors|avis|suis|tapis|abdos|dips|burpees|gros|bas|frais|trois|dehors)$/;
    for (const m of flat.matchAll(/(?<![\p{L}\p{N}.,:×/–−-])(?<!\p{N} )[01] (\p{Ll}{2,}s)(?!\p{L})/gu)) if (!INVARIABLE.test(m[1])) out.suspicious.push(`accord : « ${flat.slice(Math.max(0, m.index - 24), m.index + 30).trim()} »`);
    // Tout ce qui se lit à l'écran, sous-titres et textes préremplis compris : --textes les garde pour la relecture.
    out.text = [text, ...[...root.querySelectorAll("textarea, input:not([type=hidden])")].map(e => e.value || e.placeholder || ""), ...[...root.querySelectorAll("[aria-label]")].map(e => e.getAttribute("aria-label") || "")];
    const CTRL = "button, a[href], [role=button], [role=tab], [role=switch], [role=checkbox], input:not([type=hidden]), select, textarea";
    for (const el of root.querySelectorAll(CTRL)) {
      if (!vis(el) || el.closest(".sr-only")) continue;
      // Un tap sur la partie visible d'un contrôle doit lui revenir, jamais à la zone agrandie (pseudo-élément) d'un voisin.
      const rr = el.getBoundingClientRect();
      // Un bouton plus large que la page qui défile de haut en bas : son texte est coupé au bord, sans rien pour le voir.
      // (Une rangée qui défile de côté, elle, est faite pour ça.)
      if (el.classList.contains("chip") && rr.height > 50) {
        const cs = getComputedStyle(el.parentElement);
        if (cs.flexWrap === "nowrap" && cs.overflowX !== "visible") out.overflow.push(`${desc(el)} écrasé sur plusieurs lignes dans une rangée qui défile (${Math.round(rr.width)} × ${Math.round(rr.height)} px)`);
      }
      // Le texte d'un bouton ne touche pas ses bords : il passe à la ligne ou le bouton grandit.
      if (el.classList.contains("btn") && !el.classList.contains("icon-only")) {
        const range = document.createRange(); range.selectNodeContents(el);
        const t = range.getBoundingClientRect();
        if (t.width && (t.right > rr.right - 3 || t.left < rr.left + 3)) out.overflow.push(`${desc(el)} : le texte touche le bord du bouton (${Math.round(t.left - rr.left)} et ${Math.round(rr.right - t.right)} px)`);
      }
      const page = el.closest(".scroll, .sheet-body, .page"), row = [];
      for (let p = el.parentElement; p && p !== page; p = p.parentElement) if (p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== "visible") row.push(p);
      if (page && !row.length && rr.width && rr.height) {
        const pr = page.getBoundingClientRect();
        if (rr.right > pr.right + 1 || rr.left < pr.left - 1) out.overflow.push(`${desc(el)} coupé au bord de la page (${Math.round(rr.left)}→${Math.round(rr.right)} dans ${Math.round(pr.left)}→${Math.round(pr.right)})`);
      }
      // parties du contrôle réellement visibles : hors des conteneurs qui le coupent (défilement), rien à vérifier
      const clips = [];
      for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX !== "visible" || s.overflowY !== "visible") clips.push(p.getBoundingClientRect());
      }
      // À moitié caché par le défilement : personne ne vise le bout qui dépasse, on fait défiler d'abord.
      const cutOff = clips.some(c => rr.top < c.top - 1 || rr.bottom > c.bottom + 1);
      // Boutons d'un message qui vient d'arriver : inactifs un instant, exprès (le second toucher d'un doigt pressé ne fait pas « Annuler »).
      const asleep = getComputedStyle(el).pointerEvents === "none";
      const inBox = (r, x, y, m = 0) => x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
      for (const [fx, fy] of cutOff || asleep ? [] : [[.5, .5], [.15, .5], [.85, .5], [.5, .15], [.5, .85]]) {
        const x = rr.left + rr.width * fx, y = rr.top + rr.height * fy;
        if (!rr.width || !rr.height || x < 0 || y < 0 || x >= vw || y >= vh) continue;
        if (clips.some(c => !inBox(c, x, y, -1))) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || el.contains(hit)) continue;
        const other = hit.closest(CTRL);
        if (!other || other === el || other.contains(el)) continue;
        if (inBox(other.getBoundingClientRect(), x, y, 1)) continue; // recouvrement réel (feuille, barre collante)
        // La page a défilé : la pastille de la démo flotte par-dessus, et déborde un peu pour le doigt.
        if (other.matches(".demo-ribbon") && [...root.querySelectorAll(".scroll")].some(s => s.scrollTop > 0)) continue;
        // Glissé sous une barre qui reste en place (titre, onglets, pastille de la démo) : c'est elle qu'on touche, exprès.
        let bar = null;
        for (let p = other; p && p !== root; p = p.parentElement) if (["sticky", "fixed", "absolute"].includes(getComputedStyle(p).position) && !p.contains(el)) { bar = p; break; }
        if (bar && (bar === other || inBox(bar.getBoundingClientRect(), x, y, 1))) continue;
        // Sans ce voisin, on ne toucherait pas « el » non plus : il est passé sous la barre du haut.
        const under = document.elementsFromPoint(x, y).find(n => !other.contains(n) && !n.contains(other));
        if (under && !el.contains(under) && !under.contains(el)) continue;
        out.stolen.push(`${desc(other)} prend le tap de ${desc(el)}`);
        break;
      }
      const r0 = el.getBoundingClientRect();
      const b = { width: r0.width, height: r0.height, top: r0.top, bottom: r0.bottom };
      if (!b.width || !b.height || b.bottom < 0 || b.top > vh) continue;
      const inline = el.tagName === "A" && getComputedStyle(el).display === "inline";
      // zone de tap agrandie par un pseudo-élément absolu à marges négatives (::before ou ::after)
      let gw = 0, gh = 0;
      for (const ps of ["::before", "::after"]) {
        const cs = getComputedStyle(el, ps);
        if (cs.content === "none" || cs.position !== "absolute") continue;
        const ext = v => Math.max(0, -(parseFloat(v) || 0));
        gw = Math.max(gw, ext(cs.left) + ext(cs.right)); gh = Math.max(gh, ext(cs.top) + ext(cs.bottom));
      }
      b.width += gw; b.height += gh;
      if (!inline && Math.min(b.width, b.height) < 32 && !el.closest(".livebar")) out.small.push(`${desc(el)} ${Math.round(b.width)}×${Math.round(b.height)}`);
      for (const t of [el, ...el.querySelectorAll("*")]) {
        const s = getComputedStyle(t);
        if ((s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none") && (t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1)) { out.clipped.push(desc(el)); break; }
      }
    }
    // Un texte coupé par « … » hors des boutons (badge, titre de carte) : à lire, souvent voulu (extrait), parfois une information perdue.
    for (const el of root.querySelectorAll("*")) {
      if (el.closest(CTRL) || el.closest("svg, .sr-only") || !vis(el)) continue;
      const s = getComputedStyle(el);
      if ((s.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && s.overflowX !== "visible") || (s.webkitLineClamp !== "none" && el.scrollHeight > el.clientHeight + 1)) out.clipped.push(desc(el));
    }
    for (const img of root.querySelectorAll("img")) if (img.complete && img.naturalWidth === 0 && vis(img)) out.brokenImg.push(img.getAttribute("src") || "");
    for (const k of Object.keys(out)) if (k !== "text") out[k] = [...new Set(out[k])].slice(0, 25);
    return out;
  }, SUSPICIOUS.source);
}

/**
 * L'écran va-t-il jusqu'au bord, et se lit-il jusqu'en bas ? À lancer sur un écran posé : descend tout en bas, puis rend ce qui cloche.
 * Une app installée remplit l'écran ; la barre d'onglets flotte dessus et ne cache jamais la dernière ligne ni le dernier bouton.
 * @param {any} page @param {number} [bottom] zone sûre du bas (px) @returns {Promise<string[]>}
 */
export async function edges(page, bottom = 0) {
  return page.evaluate(async low => {
    const H = innerHeight, W = innerWidth, out = [];
    const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > .05; };
    const said = e => (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    const scr = document.querySelector(".screen"), box = scr.getBoundingClientRect();
    if (Math.abs(box.bottom - H) > 1 || box.top > 1) out.push(`l'écran va de ${Math.round(box.top)} à ${Math.round(box.bottom)} au lieu de remplir ${H}`);
    if (document.scrollingElement.scrollHeight > H + 1) out.push(`la page entière défile (${document.scrollingElement.scrollHeight} pour ${H})`);
    const main = document.querySelector(".shell-main"), bar = document.querySelector(".tabbar"), tab = bar && vis(bar) ? bar.getBoundingClientRect().top : 0;
    if (main && Math.abs(main.getBoundingClientRect().bottom - H) > 1) out.push(`la vue s'arrête à ${Math.round(main.getBoundingClientRect().bottom)} : bande vide dessous`);
    const rolls = () => [...document.querySelectorAll("*")].filter(e => /^(auto|scroll)$/.test(getComputedStyle(e).overflowY) && vis(e) && e.scrollHeight > e.clientHeight + 1);
    for (let i = 0; i < 2; i++) { for (const e of rolls()) e.scrollTop = 1e6; await new Promise(r => setTimeout(r, 90)); }
    const skip = e => e.closest(".tabbar, .sidebar, .demo-top, .toasts, .sr-only, [aria-hidden=true], [inert], script, style"), floor = tab || H - Math.min(low, 20);
    let end = 0, who = ""; const walk = document.createTreeWalker(scr, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement; if (!e || !n.data.trim() || skip(e) || !vis(e)) continue;
      const g = document.createRange(); g.selectNodeContents(n); const q = g.getBoundingClientRect();
      if (q.width >= 1 && q.bottom > end) { end = q.bottom; who = said(e); }
    }
    if (end > floor + .5) out.push(`« ${who} » finit à ${Math.round(end)}, sous ${tab ? "la barre" : "le bord"} (${Math.round(floor)})`);
    if (tab && !rolls().every(e => e.clientHeight < H * .5) && tab - end > 130) out.push(`${Math.round(tab - end)} px de vide au-dessus de la barre`);
    const last = [...scr.querySelectorAll("button, a[href], input, select, textarea, [role=button], [role=switch], [role=radio]")].filter(e => !skip(e) && vis(e) && e.getBoundingClientRect().top < H && e.getBoundingClientRect().bottom > H * .4)
      .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
    if (last) {
      const q = last.getBoundingClientRect(), hit = document.elementFromPoint(Math.min(W - 2, Math.max(2, q.left + q.width / 2)), Math.min(q.bottom - 6, q.top + q.height * .8));
      if (!hit || !(last.contains(hit) || hit.contains(last) || hit.closest("label")?.contains(last))) out.push(`le dernier bouton, « ${said(last)} », est couvert par ${hit ? said(hit) || hit.className : "rien"}`);
    }
    return out;
  }, bottom);
}
