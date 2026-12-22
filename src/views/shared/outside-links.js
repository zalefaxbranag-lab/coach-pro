// @ts-check
/* Envoyer un texte hors de l'app : WhatsApp ou SMS. Avec un numéro, la bonne conversation s'ouvre ; sans numéro, le
   destinataire se choisit dans l'app qui s'ouvre (l'app ne lit jamais les contacts du téléphone). */
import { homeCode, phoneOf, smsHref, whatsappHref } from "../../lib/phone.js";
import { phoneTz } from "../../lib/dates.js";
import { coachTzOf } from "../../engine/index.js";

/** @param {string} text @param {string|null} [phone] numéro déjà propre @param {string} [code] pays où il se compose sans indicatif (`homeOf`) */
export const outsideLinks = (text, phone, code) => ({ whatsapp: whatsappHref(text, phone, code), sms: smsHref(text, phone) });

/** Le pays des numéros écrits sans indicatif dans ce monde, « » s'il n'est pas sûr. @param {import("../../lib/types.js").World} w */
export const homeOf = w => homeCode(phoneOf(w.coach), coachTzOf(w), phoneTz());

/** Les mêmes, vers quelqu'un (un élève, ou le coach) : son numéro s'il est noté. @param {import("../../lib/types.js").World} w @param {{ phone?: unknown }|null|undefined} person @param {string} text */
export const linksTo = (w, person, text) => outsideLinks(text, phoneOf(person), homeOf(w));
