// @ts-check
/* Mentions, confidentialité et crédits. Texte simple, sans jargon. Ce qui part à l'IA est dit exactement : quand
   (toujours après un geste, sauf le réglage « Bilans préparés »), quoi, et ce qui ne part jamais. */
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
        serait fortuite. La démo est stockée sur cet appareil uniquement et se renouvelle chaque jour, sauf si tu gardes
        tes changements.</p>
      <h2>Tes données</h2>
      <ul>
        <li>Ce que tu saisis reste <strong>sur cet appareil</strong> (stockage du navigateur). Il n'y a ni compte, ni serveur
          de données, ni publicité, ni pisteur.</li>
        <li>Rien ne part à l'<strong>IA</strong> sans un geste de ta part : importer un programme, dicter, toucher « Écrire
          avec ton copilote », « Réécrire » ou « Résumer avec ton copilote », poser une question à l'assistant. Seule
          exception : le réglage « Bilans préparés », si le coach l'allume dans Moi (chaque bilan ouvert part alors
          à l'IA, pour préparer le résumé et le brouillon).</li>
        <li>Ce qui part passe par notre relais, qui ne garde rien, puis par l'IA d'<strong>Anthropic (États-Unis)</strong>,
          qui produit la réponse. Anthropic peut le garder <strong>jusqu'à 30 jours</strong>, sans s'en servir pour
          apprendre. N'écris que ce qui est utile.</li>
        <li>Pour un bilan ou un brouillon de message, le copilote du coach envoie : les prénoms, l'objectif, les chiffres que
          l'élève partage avec son coach (séances, records, forme, poids, mensurations, et seulement « une gêne
          signalée », sans zone ni date), ses réponses au bilan et les derniers messages de leur fil, tels qu'ils sont écrits.
          Jamais : le nom de famille, le numéro de téléphone noté sur la fiche, l'âge, le questionnaire santé, le cycle, les
          photos, les alertes, les notes privées du coach ni les paiements.</li>
        <li>Un message qui parle d'un signe grave, de violences, de repas sautés, de règles absentes, d'alcool ou de mal-être
          ne part pas à l'IA quand l'app le reconnaît : la réponse est écrite sur le téléphone. Elle ne reconnaît pas toutes les
          façons de le dire.</li>
        <li>Les numéros de téléphone notés dans l'app servent à ouvrir l'appel, le SMS ou la conversation WhatsApp, quand tu
          touches le bouton. Celui du coach, noté dans son profil, est dans le lien de ses invitations.</li>
        <li>Quand l'analyse se fait sur ton téléphone, l'app l'indique (« Analysé sur ton téléphone. ») : rien ne part.</li>
        <li>Le questionnaire santé, le cycle et les photos restent sur l'appareil. En mode élève, c'est toi qui choisis ce
          que ton coach peut voir ; ce que tu partages peut être résumé par le copilote de ton coach, à sa
          demande.</li>
        <li>Pour tout effacer : « Effacer mes données » dans tes réglages (Moi), ou dans le menu de la démo « Repartir de
          zéro » (« Effacer et recommencer » si tu viens d'un lien de ton coach). Ces boutons
          n'effacent qu'${APP_NAME}.</li>
      </ul>
      <h2>Intelligence artificielle</h2>
      <p>Les textes produits par l'IA sont signalés : « Brouillon IA » (message proposé au coach), « Résumé par ton
        copilote » (bilan) ou « Rédigé par l'IA » (programme importé, dictée, réponse de l'assistant). Un brouillon relu et envoyé
        par le coach devient son message. Rien n'est noté sans ton accord : tu relis ce que l'IA propose avant que ce soit
        enregistré. L'IA ne s'appelle jamais « coach » : côté coach, c'est « ton copilote » ; côté élève, c'est
        « l'assistant » de son coach.</p>
      <h2>Santé</h2>
      <p>${APP_NAME} n'est pas un dispositif médical et ne remplace pas un professionnel de santé. En cas de douleur dans la
        poitrine, de malaise ou d'essoufflement anormal : arrête l'effort et appelle le 15 ou le 112. En cas d'idées
        noires : appelle le 3114 (gratuit, 24 h/24).</p>
      <h2>Hébergement</h2>
      <p>L'app est hébergée par GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107,
        États-Unis). Le relais d'IA tourne chez Supabase, sur des serveurs situés à Paris.</p>
      <h2>Crédits</h2>
      <p>Polices Inter et Inter Tight (licence SIL Open Font), icônes Lucide (licence ISC), Preact (licence MIT),
        htm (licence Apache 2.0).</p>
    </article></div>
  </div>`;
}
