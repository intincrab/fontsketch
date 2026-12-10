// Inlines ../../public/matcher.wasm (built by `npm run wasm` at the repo root)
// into wasm.js as base64.
import { readFileSync, writeFileSync } from 'node:fs';
const wasm = readFileSync(new URL('../../public/matcher.wasm', import.meta.url));
writeFileSync(new URL('./wasm.js', import.meta.url), `// Generated from public/matcher.wasm by build-wasm-js.mjs.\nexport default '${wasm.toString('base64')}';\n`);
console.log(`wasm.js: ${wasm.length} bytes of wasm`);
