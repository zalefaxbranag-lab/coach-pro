// @ts-check
/* Envoyer un texte hors de l'app : WhatsApp ou SMS, destinataire choisi dans l'app qui s'ouvre (l'app ne connaît
   aucun numéro). `sms:?&body=` marche sur iPhone et sur Android. */

/** @param {string} text */
export const outsideLinks = text => ({ whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`, sms: `sms:?&body=${encodeURIComponent(text)}` });
