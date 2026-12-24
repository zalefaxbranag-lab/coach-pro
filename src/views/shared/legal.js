// @ts-check
/* Mentions, confidentialité et crédits. Texte simple, sans jargon. Ce qui part, où, et qui peut le lire est dit exactement : d'un
   téléphone à l'autre (vrais comptes), et vers l'IA (toujours après un geste, sauf le réglage « Bilans préparés »). */
import { html } from "../../lib/html.js";
import { APP_NAME, VERSION } from "../../config.js";
import { TopBar } from "../../ui/components.js";

export function Legal() {
  return html`<div class="shell-main">
    <${TopBar} title="Mentions et confidentialité" fallback="/" />
    <div class="scroll"><article class="page prose">
      <h2>Ce qu'est ${APP_NAME}</h2>
      <p>${APP_NAME} est une version d'essai (V${VERSION}) d'une app pour les coachs sportifs indépendants et leurs élèves.
        Elle n'est pas commercialisée.</p>
      <h2>Avec un compte</h2>
      <ul>
        <li>Ce que tu notes est <strong>chiffré sur ton téléphone</strong>, puis gardé sur notre serveur. Le serveur ne peut pas le
          lire : seules les personnes concernées ont la clé, le coach et l'élève.</li>
        <li>L'élève choisit ce que son coach voit. Ce qui n'est pas partagé est chiffré à part : le coach n'en a pas la clé.
          Les notes privées et les paiements du coach n'arrivent jamais sur le téléphone de l'élève.</li>
        <li>Le serveur voit seulement : coach ou élève, le type d'appareil (« iPhone »), qui est relié à qui (des numéros, jamais des noms),
          les dates de passage et la taille de ce qui passe. Ton e-mail n'y est pas écrit en clair. Comme pour tout site, l'hébergeur
          note quelques jours l'adresse IP des connexions dans ses journaux techniques.</li>
        <li>Si tu actives les notifications, elles passent par le service de ton téléphone (Apple ou Google), <strong>chiffrées</strong> :
          il ne peut pas les lire. Ta santé n'y est jamais écrite. Tu les coupes quand tu veux : Moi, puis Mon compte.</li>
        <li>Le lien envoyé à un élève est une clé : il ouvre son suivi. Ne l'envoie qu'à la bonne personne.</li>
        <li>Mot de passe perdu ? Personne ne peut te le redonner, même nous. Garde un code de secours : Moi, puis Mon compte.</li>
        <li>« Effacer mon compte » (Moi, puis Mon compte) efface tout du serveur, tout de suite. Ses copies de sécurité disparaissent
          au bout de 7 jours.</li>
        <li>Ni publicité, ni pisteur, ni revente.</li>
      </ul>
      <h2>La démo, et l'app sans coach</h2>
      <p>Tout reste <strong>sur cet appareil</strong>. Le coach et les élèves de la démo sont <strong>fictifs</strong> : toute ressemblance
        avec des personnes réelles serait fortuite. La démo se renouvelle chaque jour, sauf si tu gardes tes changements. Pour tout
        effacer : « Effacer mes données » dans tes réglages (Moi), ou « Repartir de zéro » dans le menu de la démo. Ces
        boutons n'effacent qu'${APP_NAME}.</p>
      <h2>Intelligence artificielle</h2>
      <ul>
        <li>Rien ne part à l'<strong>IA</strong> sans un geste de ta part : importer un programme, dicter, toucher « Écrire
          avec ton copilote », « Réécrire » ou « Résumer avec ton copilote », poser une question à l'assistant. Seule
          exception : le réglage « Bilans préparés », si le coach l'allume dans Moi (chaque bilan ouvert part alors
          à l'IA, pour préparer le résumé et le brouillon).</li>
        <li>Ce qui part passe par notre relais, qui ne garde rien, puis par l'IA d'<strong>Anthropic (États-Unis)</strong>,
          qui produit la réponse. Anthropic peut le garder <strong>jusqu'à 30 jours</strong>, sans s'en servir pour
          apprendre. N'écris que ce qui est utile.</li>
        <li>Pour un bilan ou un brouillon de message, le copilote du coach envoie : les prénoms, l'objectif, les chiffres que
          l'élève partage avec son coach (séances, records, forme, poids, mensurations, et seulement « une gêne
          signalée », sans zone ni date), ses réponses au bilan et leurs derniers messages, tels qu'ils sont écrits.
          Jamais : le nom de famille, le numéro de téléphone noté sur la fiche, l'âge, le questionnaire santé, le cycle, les
          photos, les alertes, les notes privées du coach ni les paiements.</li>
        <li>Un message qui parle d'un signe grave, de violences, de repas sautés, de règles absentes, d'alcool ou de mal-être
          ne part pas à l'IA quand l'app le reconnaît : la réponse est écrite sur le téléphone. Elle ne reconnaît pas toutes les
          façons de le dire.</li>
        <li>Quand l'analyse se fait sur ton téléphone, l'app l'indique (« Analysé sur ton téléphone. ») : rien ne part.</li>
        <li>Les textes produits par l'IA sont signalés : « Brouillon IA » (message proposé au coach), « Résumé par ton
          copilote » (bilan) ou « Rédigé par l'IA » (programme importé, dictée, réponse de l'assistant). Un brouillon relu et envoyé
          par le coach devient son message. Rien n'est noté sans ton accord : tu relis ce que l'IA propose avant que ce soit
          enregistré.</li>
        <li>L'IA ne s'appelle jamais « coach » : côté coach, c'est « ton copilote » ; côté élève, c'est
          « l'assistant » de son coach.</li>
      </ul>
      <h2>Téléphone</h2>
      <p>Les numéros notés dans l'app servent à ouvrir l'appel, le SMS ou la conversation WhatsApp, quand tu
        touches le bouton. L'élève voit celui que le coach a noté dans son profil.</p>
      <h2>Santé</h2>
      <p>${APP_NAME} n'est pas un dispositif médical et ne remplace pas un professionnel de santé. En cas de douleur dans la
        poitrine, de malaise ou d'essoufflement anormal : arrête l'effort et appelle le 15 ou le 112. En cas d'idées
        noires : appelle le 3114 (gratuit, 24 h/24).</p>
      <h2>Hébergement</h2>
      <p>L'app est hébergée par GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107,
        États-Unis). Les données des comptes, chiffrées, sont gardées chez Supabase, sur des serveurs situés à Paris. Le relais d'IA
        tourne aussi chez Supabase.</p>
      <h2>Crédits</h2>
      <p>Polices Inter et Inter Tight (licence SIL Open Font), icônes Lucide (licence ISC), Preact (licence MIT),
        htm (licence Apache 2.0).</p>
    </article></div>
  </div>`;
}
