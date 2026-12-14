// The only place that turns TypeScript into JavaScript for the browser. It uses
// Node's built-in type stripping, so the project needs no installed packages.
// To move to a bundler later, replace this file and the two tools that use it.

import { stripTypeScriptTypes } from 'node:module';

export function toJavaScript(source: string): string {
  return stripTypeScriptTypes(source);
}

/** Points relative imports at the built .js files instead of the .ts sources. */
export function useJsImports(source: string): string {
  return source.replace(
    /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\.ts\2/g,
    '$1$2$3.js$2',
  );
}
