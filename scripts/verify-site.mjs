import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_FILES = [
  'index.html',
  'peliculas.html',
  'series.html',
  'detalles.html',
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

console.log('1) Auditoría de seguridad y limpieza de APKs en todas las páginas...');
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
if (!failed) console.log('   [OK] 11 archivos auditados: cero claves expuestas, cero /rest/v1/ y cero APKs.');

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
  console.log('3) Verificando pasarela Edge v2 en vivo (CORS, catálogo, detalles película y serie)...');
  const api = 'https://iqebalrrvjmbtemlrigt.supabase.co/functions/v1/velox-web-api';

  const hRes = await fetch(`${api}/health`, {
    headers: { Origin: 'https://flashanaaya18.github.io' },
  });
  const hBody = await hRes.json();
  if (hRes.status !== 200 || hBody.status !== 'ok') {
    console.error('   [FAIL] /health falló:', hRes.status, hBody);
    failed = true;
  } else {
    console.log(`   [OK] /health -> 200 OK (tmdb_enrichment=${hBody.tmdb_enrichment})`);
  }

  const badOrigin = await fetch(`${api}/catalog`, {
    headers: { Origin: 'https://evil-scraper.example' },
  });
  if (badOrigin.status !== 403) {
    console.error('   [FAIL] Origen no autorizado no fue bloqueado:', badOrigin.status);
    failed = true;
  } else {
    console.log('   [OK] Bloqueo CORS de origen no autorizado -> 403 FORBIDDEN_ORIGIN');
  }

  const cRes = await fetch(`${api}/catalog`, {
    headers: { Origin: 'https://flashanaaya18.github.io' },
  });
  const cData = await cRes.json();
  if (cRes.status !== 200 || !cData?.counts?.total) {
    console.error('   [FAIL] /catalog inválido:', cRes.status);
    failed = true;
  } else {
    console.log(
      `   [OK] /catalog -> ${cData.counts.movies} películas, ${cData.counts.series} series`,
    );
  }

  const sampleMovie = cData?.items?.find((i) => i.type === 'movie');
  if (sampleMovie) {
    const mRes = await fetch(`${api}/item/movie/${encodeURIComponent(sampleMovie.id)}?country=MX`, {
      headers: { Origin: 'https://flashanaaya18.github.io' },
    });
    const mData = await mRes.json();
    const rawText = JSON.stringify(mData);
    if (mRes.status !== 200 || !Array.isArray(mData.servers) || rawText.includes('archive.org/download')) {
      console.error('   [FAIL] /item/movie inválido o fugó URL cruda:', mRes.status);
      failed = true;
    } else {
      console.log(
        `   [OK] /item/movie/${sampleMovie.id} ("${mData.title}") -> ${mData.servers.length} servidor(es), ${mData.related.length} relacionados`,
      );
    }
  }

  const sampleSeries = cData?.items?.find((i) => i.type === 'tv');
  if (sampleSeries) {
    const sRes = await fetch(`${api}/item/tv/${encodeURIComponent(sampleSeries.id)}?country=MX`, {
      headers: { Origin: 'https://flashanaaya18.github.io' },
    });
    const sData = await sRes.json();
    const rawText = JSON.stringify(sData);
    if (sRes.status !== 200 || !Array.isArray(sData.seasons) || rawText.includes('archive.org/download')) {
      console.error('   [FAIL] /item/tv inválido o fugó URL cruda:', sRes.status);
      failed = true;
    } else {
      console.log(
        `   [OK] /item/tv/${sampleSeries.id} ("${sData.title}") -> ${sData.seasons.length} temporada(s), ${sData.servers.length} servidor(es)`,
      );
    }
  }
}

if (failed) process.exit(1);
console.log('TODAS LAS VERIFICACIONES PASARON.');
