// @ts-check
/* L'appareil et la façon dont l'app est ouverte. Pur (lit seulement `navigator` et `matchMedia`). */

/** L'app est-elle ouverte depuis l'écran d'accueil (et non dans le navigateur) ? */
export function isStandalone() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  try { if (window.matchMedia?.("(display-mode: standalone)").matches) return true; } catch { /* rien */ }
  return /** @type {any} */ (navigator).standalone === true;
}

/**
 * L'app de l'écran d'accueil d'un iPhone ou d'un iPad : la seule à ne rien voir de ce qui est rangé dans le navigateur.
 * (Sur Android et sur ordinateur, l'app installée partage le stockage du navigateur : rien à y faire passer.)
 */
export const isIosHomeApp = () => isIos() && isStandalone();

/** Un iPhone ou un iPad, quel que soit le navigateur. iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile. */
export function isIos() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
}

/** Safari 17.2 ou plus : l'icône ajoutée reçoit ses cookies (lib/link.js). Un autre navigateur, ou un iOS d'avant : on ne le promet pas. */
export function iconFollows() {
  if (!isIos() || isStandalone()) return false;
  const ua = navigator.userAgent || "", v = /Version\/(\d+)\.(\d+)/.exec(ua);
  return !!v && !inAppBrowser() && (+v[1] > 17 || (+v[1] === 17 && +v[2] >= 2));
}

/**
 * Le navigateur caché dans une autre app (un lien touché dans Instagram, Messenger…) : ce qu'on y range se perd, et l'icône ne s'y ajoute
 * pas. Rend le nom de cette app (« cette app » si elle ne le dit pas), pour dire à la personne d'où sortir. « » : un vrai navigateur.
 */
export function inAppBrowser() {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent || "";
  const m = /(Instagram|FBAN|FBAV|FB_IAB|Messenger|LinkedInApp|Snapchat|TikTok|musical_ly|BytedanceWebview|Line\/|GSA\/|Twitter|Telegram)/i.exec(ua);
  // Une app qui ne dit pas son nom : sur iPhone, tout vrai navigateur écrit « Safari/ » ; sur Android, une page dans une app porte « wv ».
  if (!m) return !isStandalone() && ((isIos() && /AppleWebKit/.test(ua) && !/Safari\//.test(ua)) || /Android.*; wv\)/.test(ua)) ? "cette app" : "";
  const k = m[1].toLowerCase();
  return k.startsWith("fb") ? "Facebook" : k === "linkedinapp" ? "LinkedIn" : k === "musical_ly" || k === "bytedancewebview" ? "TikTok" : k === "gsa/" ? "Google" : k === "line/" ? "LINE" : k === "twitter" ? "X" : m[1];
}
