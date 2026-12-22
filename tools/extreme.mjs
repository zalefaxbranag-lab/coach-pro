// La démo poussée aux extrêmes, pour le robot (--monde extreme) : ce qu'un vrai fichier d'élèves finit toujours par contenir et
// que la démo ne montre pas. Des prénoms et des noms très longs, un objectif qui tient en trois lignes, des programmes au nom
// interminable, des sommes à cinq chiffres, un message sans un seul espace, et chaque état d'un suivi (invitation à envoyer,
// envoyée, app sur un autre téléphone, en pause avec et sans date, terminé, sans programme, sans prix).
// La fonction est exécutée DANS la page : elle n'utilise rien d'extérieur à elle-même.

/** @param {string} base adresse de l'app @returns {Promise<string[]>} les élèves à visiter, dans l'ordre */
export async function toExtreme(base) {
  const { store } = await import(`${base}src/lib/store.js`);
  const E = await import(`${base}src/engine/index.js`);
  const D = await import(`${base}src/views/coach/invite-data.js`);
  const now = Date.now(), day = 86400000;
  const FIRST = ["Marie-Charlotte-Élisabeth", "Jean-Christophe-Emmanuel", "Maximilienne-Alexandra", "Abdelrahmane-Souleymane", "Wilhelmina-Gwendolyn"];
  const LAST = ["de La Rochefoucauld-Montmorency", "Vandenbroucke-Lefebvre-Dumortier", "Rakotomalala-Andrianarivelo", "Papadopoulos-Christodoulou", "Schwarzenberger-Wittgenstein"];
  const GOAL = "Retrouver de l'énergie, perdre dix kilos avant l'été et courir le semi-marathon en moins de deux heures sans douleur";
  const PLAN = "Préparation physique générale : accumulation bas du corps, tirage vertical et gainage";
  const DAY = "Haut du corps : poussée lourde, tirage vertical et finition des épaules";
  const MOVE = "Développé incliné haltères prise neutre avec pause de deux secondes en bas";
  const LINK = "https://www.exemple.fr/" + "ma-video-de-squat-filmee-de-cote-".repeat(5) + "?t=12s";
  const NOTE = `Vu en visio : ${LINK} — préfère le matin, déteste les fentes, genou droit opéré en 2019, chaussures plates seulement.`;

  let w = structuredClone(store.get());
  w.coach = { ...w.coach, firstName: "Marie-Charlotte", lastName: "Vandenbroucke-de La Rochefoucauld", replyDelay: "sous 48 h en semaine, le week-end pour les urgences seulement" };
  w.clients = w.clients.map((c, i) => ({
    ...c, firstName: FIRST[i % FIRST.length], lastName: `${LAST[(i * 3) % LAST.length]}${i >= 5 ? ` ${i}` : ""}`, goal: { ...c.goal, label: GOAL },
    tags: ["compétition régionale", "prépa mentale", "soir et week-end", ...(c.tags || [])],
    billing: c.billing ? { ...c.billing, price: 12345.67, payments: (c.billing.payments || []).map((p, n) => ({ ...p, amount: n ? 9876.5 : 12345.67 })) } : c.billing,
  }));
  w.programs = w.programs.map(p => ({
    ...p, name: PLAN,
    sessions: (p.sessions || []).map((s, n) => ({ ...s, name: `${DAY} ${n + 1}`, blocks: (s.blocks || []).map((b, k) => (k === 1 ? { ...b, items: (b.items || []).map((x, j) => (j ? x : { ...x, name: MOVE })) } : b)) })),
  }));
  for (const id of ["julie", "antoine", "ines"]) {
    w = E.addNote(w, { clientId: id, text: NOTE }, now);
    w.messages = [...w.messages,
      { id: `x1_${id}`, clientId: id, from: "eleve", kind: "texte", at: now - 7200000, text: `Regarde ma vidéo ${LINK}` },
      { id: `x2_${id}`, clientId: id, from: "coach", kind: "texte", at: now - 3600000, text: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA 💪🏽💪🏽💪🏽👩‍👩‍👧‍👦" }];
  }

  // Chaque état d'un suivi, avec les commandes de l'app.
  const form = (/** @type {number} */ i, /** @type {any} */ more) => ({ firstName: FIRST[i], lastName: `${LAST[i]} bis`, level: "complet", format: "distance", goal: "perte_poids", place: "salle", formula: "mensuel", price: 12345.67, sessions: 10,
    templateId: "tpl-haut-bas", phone: "+41 79 123 45 67", welcome: "", note: NOTE, ...more });
  const ids = [];
  const add = (/** @type {number} */ i, /** @type {string} */ id, /** @type {any} */ more, /** @type {(x: any) => any} */ then) => {
    w = D.createInvite(w, form(i, more), id, now - 3 * day);
    const c = w.clients.find(x => x.id === id);
    if (!c) throw new Error(`monde extrême : ${id} n'a pas été créé`);
    w = then(w);
    ids.push(id);
  };
  const invite = (/** @type {string} */ id, /** @type {any} */ patch) => (/** @type {any} */ x) => ({ ...x, clients: x.clients.map(c => { if (c.id !== id) return c; const { toSend, ...rest } = c.invite; return { ...c, invite: { ...rest, ...patch } }; }) });
  add(0, "x_a_envoyer", {}, x => x);
  add(1, "x_envoyee", { formula: "forfait" }, invite("x_envoyee", { sentAt: now - 2 * day, by: "whatsapp" }));
  add(2, "x_ailleurs", {}, invite("x_ailleurs", { sentAt: now - 2 * day, joinedAt: now - day, away: true }));
  add(3, "x_presentiel", { format: "presentiel", formula: "seance" }, invite("x_presentiel", { sentAt: now - 2 * day, joinedAt: now - day, away: true }));
  add(4, "x_sans_rien", { templateId: "", price: 0, phone: "", note: "" }, invite("x_sans_rien", { sentAt: now - 2 * day, joinedAt: now - day }));
  w = E.setClientStatus(w, { clientId: "camille", status: "en_pause", until: new Date(now + 20 * day).toISOString().slice(0, 10) }, now);
  w = E.setClientStatus(w, { clientId: "thomas", status: "en_pause" }, now);
  w = E.setClientStatus(w, { clientId: "sarah", status: "termine" }, now);
  await store.init(E.syncWorld ? E.syncWorld(w, now) : w);
  return ["julie", "antoine", "ines", "sophie", "gerard", "emilie", "nina", "mehdi", "camille", "thomas", "sarah", ...ids];
}
