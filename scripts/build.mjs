import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('web', 'dist', { recursive: true });
await build({ entryPoints: ['web/app.js'], bundle: true, outfile: 'dist/app.js', format: 'esm', target: 'es2022' });
console.log('Built Netlify frontend. Netlify bundles netlify/functions/api.mjs during deployment.');
