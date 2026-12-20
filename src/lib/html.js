// @ts-check
/** Point d'entrée unique du rendu : Preact + htm (échappement par défaut). Jamais d'innerHTML. */
import { h, render, Fragment, createContext, Component } from "../../vendor/preact.mjs";
import { useState, useEffect, useMemo, useRef, useCallback, useContext, useReducer, useLayoutEffect, useErrorBoundary } from "../../vendor/hooks.mjs";
import htm from "../../vendor/htm.mjs";

/** @type {(strings: TemplateStringsArray, ...values: any[]) => any} */
export const html = htm.bind(h);
export { h, render, Fragment, createContext, Component, useState, useEffect, useMemo, useRef, useCallback, useContext, useReducer, useLayoutEffect, useErrorBoundary };
