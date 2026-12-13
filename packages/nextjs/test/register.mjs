// Permite a `node --test` importar el código del frontend tal como lo escribe Next.js: alias `~~/` y sin extensión.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = pathToFileURL(fileURLToPath(new URL("../", import.meta.url))).href;

registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith("~~/")
      ? new URL(specifier.slice(3), root)
      : specifier.startsWith(".") && context.parentURL?.startsWith("file:")
        ? new URL(specifier, context.parentURL)
        : undefined;
    const match = url && [".ts", ".tsx", "/index.ts"].map(ext => url.href + ext).find(u => existsSync(new URL(u)));
    return next(match ?? specifier, context);
  },
});
