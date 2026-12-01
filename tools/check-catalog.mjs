// Verifica el catálogo de shaders (window.SHADER_MANIFEST en shaders.js).
// Checks the shader catalog (window.SHADER_MANIFEST in shaders.js).
//
// Uso / usage:
//   node tools/check-catalog.mjs <shaders.js>                          valida el catálogo
//   node tools/check-catalog.mjs <shaders.js> --repo <nombre> --dir .  además compara con un pack
//
// Con --repo, cada .shader del pack debe estar en el catálogo bajo ese repo, y cada archivo
// que el catálogo asigna a ese repo debe existir. Los .shader que no deben aparecer en el
// dock se listan, uno por línea, en .catalog-ignore en la raíz del pack.
// With --repo, every .shader in the pack must be listed under that repo, and every file the
// catalog assigns to that repo must exist. Shaders that must not appear in the dock go in
// .catalog-ignore (one per line) at the pack root.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import vm from 'node:vm';

const args = process.argv.slice(2);
const src = args[0];
const opt = (name) => { const i = args.indexOf(name); return i > 0 ? args[i + 1] : undefined; };
const repo = opt('--repo');
const dir = opt('--dir') || '.';
if (!src) { console.error('Uso: node tools/check-catalog.mjs <shaders.js> [--repo <nombre> --dir <ruta>]'); process.exit(2); }

const errors = [];
const err = (m) => errors.push(m);

const ctx = { window: {} };
try { vm.runInNewContext(readFileSync(src, 'utf8'), ctx); } catch (e) { console.error(`No se pudo leer ${src}: ${e.message}`); process.exit(2); }
const list = ctx.window.SHADER_MANIFEST;
if (!Array.isArray(list)) { console.error(`${src} no define window.SHADER_MANIFEST`); process.exit(2); }

// 1. Estructura del catálogo / catalog structure
const TYPES = new Set(['sequence', 'continuous', 'stinger', 'corners']);
const owner = new Map(); // archivo → repo
list.forEach((e, i) => {
  const at = `entrada ${i + 1} (${e.label ?? '?'})`;
  if (!e.repo || typeof e.repo !== 'string') err(`${at}: falta "repo"`);
  if (!e.label || typeof e.label !== 'string') err(`${at}: falta "label"`);
  if (!TYPES.has(e.type)) err(`${at}: "type" inválido: ${e.type}`);
  if (e.type === 'sequence' && !(e.duration > 0)) err(`${at}: una "sequence" necesita "duration" > 0`);
  const files = e.files ?? [], kinds = e.kinds ?? [];
  if (!files.length && !kinds.length) err(`${at}: necesita "files" o "kinds"`);
  for (const f of files) {
    if (!f.endsWith('.shader') || f.includes('/')) err(`${at}: nombre de archivo inválido: ${f}`);
    if (owner.has(f)) err(`${at}: ${f} ya aparece en otra entrada (${owner.get(f)})`);
    owner.set(f, e.repo);
  }
});

// 2. Comparación con un pack / compare with a pack
if (repo) {
  const walk = (d) => readdirSync(d).flatMap((n) => {
    if (n === '.git' || n === 'node_modules' || n.startsWith('.catalog')) return [];
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
  const present = new Set(walk(dir).filter((p) => p.endsWith('.shader')).map((p) => basename(p)));
  const ignoreFile = join(dir, '.catalog-ignore');
  const ignored = new Set(existsSync(ignoreFile)
    ? readFileSync(ignoreFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    : []);

  for (const f of present) {
    if (ignored.has(f)) continue;
    if (!owner.has(f)) err(`${f} no está en el catálogo (agrégalo a obs-shader-dock/shaders.js o a .catalog-ignore)`);
    else if (owner.get(f) !== repo) err(`${f} está en el catálogo bajo "${owner.get(f)}", no bajo "${repo}"`);
  }
  for (const [f, r] of owner) {
    if (r === repo && !present.has(f)) err(`el catálogo lista ${f} en ${repo}, pero el archivo no existe`);
  }
  console.log(`${repo}: ${present.size} shaders, ${ignored.size} ignorados`);
}

if (errors.length) {
  for (const m of errors) console.log(`::error::${m}`);
  process.exit(1);
}
console.log(`Catálogo correcto: ${list.length} entradas`);
