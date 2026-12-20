// @ts-check
/* Largeur de la fenêtre (pour proposer le mode présentation). */
import { useEffect, useState } from "../../lib/html.js";
export function useWindowWidth() {
  const [w, setW] = useState(typeof innerWidth === "number" ? innerWidth : 390);
  useEffect(() => {
    const on = () => setW(innerWidth);
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  return w;
}
