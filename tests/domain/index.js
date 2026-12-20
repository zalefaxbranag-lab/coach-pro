// Point d'entrée de `node --test tests/domain/` : sous Node 22, un dossier passé à --test est chargé comme un module,
// donc ce fichier. Il importe tous les fichiers *.test.js du dossier (sans effet quand on les lance directement).
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
for (const f of readdirSync(dir).filter(n => n.endsWith(".test.js")).sort()) await import(new URL(f, import.meta.url).href);
