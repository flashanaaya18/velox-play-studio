import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_FILES = [
  'index.html',
  '404.html',
  'css/styles.css',
  'js/app.js',
  'js/wasm-engine.js',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
];

const FORBIDDEN_PATTERNS = [
  { name: 'JWT / Supabase key', re: /eyJhbGci/i },
  { name: 'service_role reference', re: /service_role/i },
  { name: 'direct REST v1 table endpoint', re: /\/rest\/v1\//i },
  { name: 'APK link or reference', re: /\.apk\b|descargar\s+apk/i },
  { name: 'TMDB token leak', re: /TMDB_ACCESS_TOKEN/i },
];

let failed = false;

console.log('1) Auditoría de seguridad y limpieza de APKs en frontend...');
for (const rel of SCAN_FILES) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    console.error(`   [FAIL] Falta archivo requerido: ${rel}`);
    failed = true;
    continue;
  }
  const content = fs.readFileSync(full, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(content)) {
      console.error(`   [FAIL] ${rel} contiene patrón prohibido: ${rule.name}`);
      failed = true;
    }
  }
}
if (!failed) console.log('   [OK] Cero claves expuestas, cero /rest/v1/ y cero enlaces APK.');

console.log('2) Verificando módulo Rust WebAssembly (wasm/velox_engine.wasm)...');
const wasmBuf = fs.readFileSync(path.join(ROOT, 'wasm/velox_engine.wasm'));
const { instance } = await WebAssembly.instantiate(wasmBuf);
const exp = instance.exports;
const ver = exp.engine_version();
const rank = exp.rank_catalog_item(82, 2026, 1);
if (ver !== 100 || rank <= 0) {
  console.error(`   [FAIL] WASM devolvió valores inválidos: ver=${ver}, rank=${rank}`);
  failed = true;
} else {
  console.log(`   [OK] Rust WASM v${(ver / 100).toFixed(1)} activo (rank_catalog_item=${rank}).`);
}

if (process.argv.includes('--live')) {
  console.log('3) Verificando pasarela Edge en vivo (CORS, caché, catálogo y detalle)...');
  const api = 'https://iqebalrrvjmbtemlrigt.supabase.co/functions/v1/velox-web-api';

  const hRes = await fetch(`${api}/health`, {
    headers: { Origin: 'https://flashanaaya18.github.io' },
  });
  const hBody = await hRes.json();
  if (hRes.status !== 200 || hBody.status !== 'ok') {
    console.error('   [FAIL] /health no respondió OK:', hRes.status, hBody);
    failed = true;
  } else {
    console.log('   [OK] /health -> 200 OK');
  }

  const badOrigin = await fetch(`${api}/catalog`, {
    headers: { Origin: 'https://evil-scraper.example' },
  });
  if (badOrigin.status !== 403) {
    console.error('   [FAIL] Origen no autorizado no fue bloqueado (esperado 403):', badOrigin.status);
    failed = true;
  } else {
    console.log('   [OK] Bloqueo CORS de origen no autorizado -> 403 FORBIDDEN_ORIGIN');
  }

  const c1 = await fetch(`${api}/catalog`, {
    headers: { Origin: 'https://flashanaaya18.github.io' },
  });
  const cData = await c1.json();
  if (c1.status !== 200 || !cData?.counts?.total) {
    console.error('   [FAIL] /catalog inválido:', c1.status);
    failed = true;
  } else {
    console.log(
      `   [OK] /catalog -> ${cData.counts.movies} películas, ${cData.counts.series} series (X-Cache: ${c1.headers.get('X-Cache')})`,
    );
  }

  const sampleSeries = cData?.items?.find((i) => i.type === 'tv');
  if (sampleSeries) {
    const dRes = await fetch(`${api}/item/tv/${encodeURIComponent(sampleSeries.id)}`, {
      headers: { Origin: 'https://flashanaaya18.github.io' },
    });
    const dData = await dRes.json();
    if (dRes.status !== 200 || !Array.isArray(dData.seasons)) {
      console.error('   [FAIL] /item/tv detalle inválido:', dRes.status);
      failed = true;
    } else {
      console.log(
        `   [OK] /item/tv/${sampleSeries.id} ("${dData.title}") -> ${dData.seasons.length} temporada(s)`,
      );
    }
  }
}

if (failed) process.exit(1);
console.log('TODAS LAS VERIFICACIONES PASARON.');
