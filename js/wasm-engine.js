/**
 * Cargador del motor WebAssembly compilado en Rust (./wasm/velox_engine.wasm).
 * Incluye normalización de acentos antes de puntuar y respaldo automático en JS.
 */
(function initVeloxWasmEngine(global) {
  'use strict';

  const encoder = new TextEncoder();
  let wasmExports = null;
  let wasmReady = false;
  let wasmVersion = 0;

  function stripAccents(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function allocUtf8(str) {
    const bytes = encoder.encode(stripAccents(str));
    if (bytes.length === 0) return { ptr: 0, len: 0 };
    const ptr = wasmExports.vx_alloc(bytes.length);
    if (!ptr) return { ptr: 0, len: 0 };
    new Uint8Array(wasmExports.memory.buffer, ptr, bytes.length).set(bytes);
    return { ptr, len: bytes.length };
  }

  function freeUtf8(ref) {
    if (ref.ptr && ref.len > 0) {
      wasmExports.vx_dealloc(ref.ptr, ref.len);
    }
  }

  function jsScoreSearch(query, title, overview, ratingX10, year, isTop) {
    const q = stripAccents(query).trim().toLowerCase();
    if (!q) return 0;
    const t = stripAccents(title).toLowerCase();
    const o = stripAccents(overview).toLowerCase();
    let score = 0;

    const pos = t.indexOf(q);
    if (pos !== -1) {
      if (pos === 0 && t.length === q.length) score += 1400;
      else if (pos === 0) score += 1000;
      else score += 700;
    } else {
      let hits = 0;
      for (const tok of q.split(/\s+/)) {
        if (tok.length < 2) continue;
        if (t.includes(tok)) {
          hits += 1;
          score += 260;
        } else if (o.includes(tok)) {
          hits += 1;
          score += 95;
        }
      }
      if (hits === 0 && o.includes(q)) score += 240;
    }

    if (score === 0) return 0;
    return (
      score +
      Math.min(ratingX10, 100) +
      Math.min(Math.max(year - 1990, 0), 45) +
      (isTop ? 80 : 0)
    );
  }

  function jsRankItem(ratingX10, year, isTop) {
    return (
      Math.min(ratingX10, 100) * 14 +
      Math.min(Math.max(year - 1975, 0), 60) * 6 +
      (isTop ? 220 : 0)
    );
  }

  async function init(wasmUrl = './wasm/velox_engine.wasm') {
    if (wasmReady) return { mode: 'wasm', version: wasmVersion };
    if (typeof WebAssembly === 'undefined') {
      return { mode: 'js-fallback', version: 100 };
    }
    try {
      const response = await fetch(wasmUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let instance;
      if (typeof WebAssembly.instantiateStreaming === 'function') {
        try {
          const res = await WebAssembly.instantiateStreaming(response.clone());
          instance = res.instance;
        } catch {
          const buf = await response.arrayBuffer();
          const res = await WebAssembly.instantiate(buf);
          instance = res.instance;
        }
      } else {
        const buf = await response.arrayBuffer();
        const res = await WebAssembly.instantiate(buf);
        instance = res.instance;
      }

      wasmExports = instance.exports;
      wasmVersion = Number(wasmExports.engine_version());
      wasmReady = true;
      return { mode: 'wasm', version: wasmVersion };
    } catch {
      wasmReady = false;
      return { mode: 'js-fallback', version: 100 };
    }
  }

  function scoreSearch(query, title, overview, rating, year, isTop) {
    const ratingX10 = Math.round(Math.max(0, Number(rating) || 0) * 10);
    const yr = Math.max(0, Number.parseInt(String(year || 0), 10) || 0);
    const topFlag = isTop ? 1 : 0;

    if (!wasmReady || !wasmExports) {
      return jsScoreSearch(query, title, overview, ratingX10, yr, topFlag);
    }

    const qRef = allocUtf8(query.trim());
    const tRef = allocUtf8(title);
    const oRef = allocUtf8(overview);
    try {
      return Number(
        wasmExports.score_search(
          qRef.ptr,
          qRef.len,
          tRef.ptr,
          tRef.len,
          oRef.ptr,
          oRef.len,
          ratingX10,
          yr,
          topFlag,
        ),
      );
    } finally {
      freeUtf8(qRef);
      freeUtf8(tRef);
      freeUtf8(oRef);
    }
  }

  function rankItem(rating, year, isTop) {
    const ratingX10 = Math.round(Math.max(0, Number(rating) || 0) * 10);
    const yr = Math.max(0, Number.parseInt(String(year || 0), 10) || 0);
    const topFlag = isTop ? 1 : 0;

    if (!wasmReady || !wasmExports) {
      return jsRankItem(ratingX10, yr, topFlag);
    }
    return Number(wasmExports.rank_catalog_item(ratingX10, yr, topFlag));
  }

  global.VeloxEngine = {
    init,
    isWasm: () => wasmReady,
    getVersion: () => wasmVersion,
    scoreSearch,
    rankItem,
  };
})(window);
