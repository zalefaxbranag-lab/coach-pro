// @ts-check
/* Mentions, confidentialité et crédits. Texte simple, sans jargon. */
import { html } from "../../lib/html.js";
import { APP_NAME, VERSION } from "../../config.js";
import { TopBar } from "../../ui/components.js";

export function Legal() {
  return html`<div class="shell-main">
    <${TopBar} title="Mentions et confidentialité" fallback="/" />
    <div class="scroll"><article class="page prose">
      <h2>Ce qu'est ${APP_NAME}</h2>
      <p>${APP_NAME} est une version de démonstration (V${VERSION}) d'une app pour les coachs sportifs indépendants et
        leurs élèves. Elle sert à recueillir l'avis de coachs. Elle n'est pas commercialisée.</p>
      <h2>La démo</h2>
      <p>Le coach et les élèves de la démo sont <strong>fictifs</strong>. Toute ressemblance avec des personnes réelles
        serait fortuite. La démo est stockée sur cet appareil uniquement et se renouvelle chaque jour.</p>
      <h2>Tes données</h2>
      <ul>
        <li>Ce que tu saisis reste <strong>sur cet appareil</strong> (stockage du navigateur). Il n'y a ni compte, ni serveur
          de données, ni publicité, ni pisteur.</li>
        <li>Quand tu utilises une fonction d'<strong>IA</strong> (import d'un programme, dictée, brouillon de message, résumé
          de bilan, question à l'assistant), le texte ou le fichier concerné est envoyé à notre relais, puis à Anthropic
          (États-Unis) qui produit la réponse. Le relais ne conserve rien. N'y mets pas d'informations dont tu n'as pas
          besoin.</li>
        <li>Le questionnaire santé, les douleurs, le cycle et les photos restent sur l'appareil. En mode élève, c'est toi
          qui choisis ce que ton coach peut voir.</li>
        <li>Pour tout effacer : « Repartir de zéro » dans la démo, « Effacer mes données » dans les réglages, ou
          l'effacement des données du site dans ton navigateur.</li>
      </ul>
      <h2>Intelligence artificielle</h2>
      <p>Les textes produits par l'IA sont signalés par la mention « Rédigé par l'IA » ou « Brouillon IA ». Un brouillon
        relu et envoyé par le coach devient son message. L'IA ne s'appelle jamais « coach » : côté élève, c'est
        « l'assistant » de son coach.</p>
      <h2>Santé</h2>
      <p>${APP_NAME} n'est pas un dispositif médical et ne remplace pas un professionnel de santé. En cas de douleur dans la
        poitrine, de malaise ou d'essoufflement anormal : arrête l'effort et appelle le 15 ou le 112. En cas d'idées
        noires : appelle le 3114 (gratuit, 24 h/24).</p>
      <h2>Crédits</h2>
      <p>Polices Inter et Inter Tight (licence SIL Open Font), icônes Lucide (licence ISC), Preact (licence MIT),
        htm (licence Apache 2.0).</p>
    </article></div>
  </div>`;
}
