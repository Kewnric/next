/* Build the app into www/: the web version (GitHub Pages) and what the Android
   app packs. One bundle for the app (Firebase split off, loaded after the first
   paint), one for the Google sign-in page, the fonts copied from @fontsource.
   NEXT_VERSION (set by the workflow) is shown in Settings and checked for updates. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'www');
const VERSION = process.env.NEXT_VERSION || 'dev';

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });

await esbuild.build({
  entryPoints: { app: path.join(ROOT, 'src/main.js'), link: path.join(ROOT, 'src/link.js') },
  outdir: OUT,
  bundle: true,
  splitting: true,
  format: 'esm',
  chunkNames: 'chunks/[name]-[hash]',
  minify: true,
  sourcemap: false,
  target: ['es2020', 'chrome90'],
  define: { __VERSION__: JSON.stringify(VERSION) },
  legalComments: 'none',
  logLevel: 'warning',
});

const copy = (from, to) => fs.copyFileSync(path.join(ROOT, from), path.join(OUT, to || path.basename(from)));
['src/index.html', 'src/link.html', 'src/style.css', 'src/icon.svg', 'src/manifest.webmanifest'].forEach(f => copy(f));
copy('src/vendor/ambient-scenes.js', 'ambient-scenes.js');
fs.writeFileSync(path.join(OUT, 'sw.js'), fs.readFileSync(path.join(ROOT, 'src/sw.js'), 'utf8').replace('BUILD', VERSION + '-' + Date.now().toString(36)));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

// Fonts (SIL Open Font License): Chakra Petch for the words, JetBrains Mono for the numbers.
const FONTS = [
  ['chakra-petch', 'Chakra Petch', [400, 500, 600, 700]],
  ['jetbrains-mono', 'JetBrains Mono', [500, 600]],
];
let css = '/* Chakra Petch and JetBrains Mono, from @fontsource (SIL Open Font License 1.1). */\n';
for (const [pkg, family, weights] of FONTS) {
  for (const w of weights) {
    const file = `${pkg}-latin-${w}-normal.woff2`;
    fs.copyFileSync(path.join(ROOT, 'node_modules/@fontsource', pkg, 'files', file), path.join(OUT, 'fonts', file));
    css += `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:swap;src:url(fonts/${file}) format('woff2');}\n`;
  }
  fs.copyFileSync(path.join(ROOT, 'node_modules/@fontsource', pkg, 'LICENSE'), path.join(OUT, 'fonts', pkg + '-LICENSE.txt'));
}
fs.writeFileSync(path.join(OUT, 'fonts.css'), css);

const size = f => (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + ' KB';
const chunks = fs.readdirSync(path.join(OUT, 'chunks')).map(f => f + ' ' + size('chunks/' + f));
console.log('Built www/ (' + VERSION + '): app.js ' + size('app.js') + ', link.js ' + size('link.js') + '; ' + chunks.join(', '));
