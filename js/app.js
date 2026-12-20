(function initVeloxCatalogApp() {
  'use strict';

  // Pasarela Edge segura: cero claves de base de datos ni tokens en el navegador.
  const GATEWAY_ORIGIN = atob('aHR0cHM6Ly9pcWViYWxycnZqbWJ0ZW1scmlndC5zdXBhYmFzZS5jby9mdW5jdGlvbnMvdjEvdmVsb3gtd2ViLWFwaQ==');
  const SESSION_CACHE_KEY = 'vx_live_catalog_v1';
  const SESSION_CACHE_TTL_MS = 120_000; // 2 minutos
  const PAGE_SIZE = 36;

  const FALLBACK_POSTER =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 342 513"><rect width="342" height="513" fill="#121926"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="18">Velox Play</text></svg>',
    );

  const detailCache = new Map();
  let catalogAbortController = null;
  let detailModal = null;

  const state = {
    items: [],
    genres: [],
    counts: { total: 0, movies: 0, series: 0 },
    filtered: [],
    visibleCount: PAGE_SIZE,
    tab: 'all', // all | movie | tv | top
    genre: 'all',
    sortBy: 'rust', // rust | recent | rating | year | title
    query: '',
    featured: null,
  };

  const els = {
    navTabButtons: Array.from(document.querySelectorAll('[data-nav-tab]')),
    tabButtons: Array.from(document.querySelectorAll('[data-tab]')),
    liveStatsPill: document.getElementById('liveStatsPill'),
    wasmStatusPill: document.getElementById('wasmStatusPill'),
    heroBackdrop: document.getElementById('heroBackdrop'),
    heroBadge: document.getElementById('heroBadge'),
    heroMeta: document.getElementById('heroMeta'),
    heroRating: document.getElementById('heroRating'),
    heroTitle: document.getElementById('heroTitle'),
    heroOverview: document.getElementById('heroOverview'),
    heroPosterImg: document.getElementById('heroPosterImg'),
    heroDetailBtn: document.getElementById('heroDetailBtn'),
    searchForm: document.getElementById('searchForm'),
    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    typeSelect: document.getElementById('typeSelect'),
    sortSelect: document.getElementById('sortSelect'),
    refreshCatalogBtn: document.getElementById('refreshCatalogBtn'),
    catalogHeading: document.getElementById('catalogHeading'),
    catalogSummary: document.getElementById('catalogSummary'),
    genreFilterRow: document.getElementById('genreFilterRow'),
    catalogAlert: document.getElementById('catalogAlert'),
    catalogGrid: document.getElementById('catalogGrid'),
    loadMoreWrap: document.getElementById('loadMoreWrap'),
    loadMoreBtn: document.getElementById('loadMoreBtn'),
    // Modal detalle
    detailModalEl: document.getElementById('itemDetailModal'),
    detailHeroBg: document.getElementById('detailHeroBg'),
    detailPoster: document.getElementById('detailPoster'),
    detailType: document.getElementById('detailType'),
    detailYear: document.getElementById('detailYear'),
    detailRating: document.getElementById('detailRating'),
    detailTitle: document.getElementById('detailTitle'),
    detailGenres: document.getElementById('detailGenres'),
    detailOverview: document.getElementById('detailOverview'),
    detailTmdbLink: document.getElementById('detailTmdbLink'),
    detailSeasonsWrap: document.getElementById('detailSeasonsWrap'),
    seasonSelect: document.getElementById('seasonSelect'),
    episodesList: document.getElementById('episodesList'),
  };

  function formatRating(val) {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? n.toFixed(1) : 'N/A';
  }

  function showAlert(msg, isError = false) {
    if (!msg) {
      els.catalogAlert.classList.add('d-none');
      els.catalogAlert.textContent = '';
      return;
    }
    els.catalogAlert.className = `alert vx-alert mb-4 ${isError ? 'border-danger text-danger-emphasis' : ''}`;
    els.catalogAlert.textContent = msg;
    els.catalogAlert.classList.remove('d-none');
  }

  function renderSkeletons(count = 18) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const col = document.createElement('div');
      col.className = 'col';
      col.innerHTML =
        '<div class="vx-skeleton-card"><div class="vx-skeleton-poster"></div></div>';
      frag.appendChild(col);
    }
    els.catalogGrid.replaceChildren(frag);
    els.loadMoreWrap.classList.add('d-none');
  }

  function readSessionCatalog() {
    try {
      const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() > parsed.expiresAt || !Array.isArray(parsed.data?.items)) {
        sessionStorage.removeItem(SESSION_CACHE_KEY);
        return null;
      }
      return parsed.data;
    } catch {
      return null;
    }
  }

  function writeSessionCatalog(data) {
    try {
      sessionStorage.setItem(
        SESSION_CACHE_KEY,
        JSON.stringify({ expiresAt: Date.now() + SESSION_CACHE_TTL_MS, data }),
      );
    } catch {
      // Ignorar cuota llena en modo privado
    }
  }

  async function requestGateway(path, signal) {
    const res = await fetch(`${GATEWAY_ORIGIN}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data?.error?.message || `Error HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  function renderHero(item) {
    if (!item) return;
    state.featured = item;
    const poster = item.poster || FALLBACK_POSTER;
    const backdrop = item.backdrop || poster;

    els.heroBackdrop.style.backgroundImage = `url("${backdrop}")`;
    els.heroPosterImg.src = poster;
    els.heroPosterImg.alt = `Portada de ${item.title}`;
    els.heroPosterImg.onerror = () => {
      els.heroPosterImg.onerror = null;
      els.heroPosterImg.src = FALLBACK_POSTER;
    };

    els.heroBadge.textContent = item.badge || (item.top ? 'Destacado Top' : 'En catálogo en vivo');
    els.heroMeta.textContent = `${item.type === 'tv' ? 'Serie' : 'Película'}${item.year ? ` · ${item.year}` : ''}`;

    if (item.rating > 0) {
      els.heroRating.innerHTML = `<i class="bi bi-star-fill"></i> ${formatRating(item.rating)}`;
      els.heroRating.classList.remove('d-none');
    } else {
      els.heroRating.classList.add('d-none');
    }

    els.heroTitle.textContent = item.title;
    els.heroOverview.textContent =
      item.overview || 'Abre la ficha completa para ver sinopsis, géneros y episodios disponibles.';
    els.heroDetailBtn.disabled = false;
  }

  function renderGenreFilters() {
    const frag = document.createDocumentFragment();
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `vx-genre-pill${state.genre === 'all' ? ' active' : ''}`;
    allBtn.dataset.genre = 'all';
    allBtn.textContent = 'Todos los géneros';
    frag.appendChild(allBtn);

    for (const genre of state.genres) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `vx-genre-pill${state.genre === genre ? ' active' : ''}`;
      btn.dataset.genre = genre;
      btn.textContent = genre;
      frag.appendChild(btn);
    }
    els.genreFilterRow.replaceChildren(frag);
  }

  function computeFilteredItems() {
    const engine = window.VeloxEngine;
    const q = state.query.trim();
    const scored = [];

    for (const item of state.items) {
      if (state.tab === 'movie' && item.type !== 'movie') continue;
      if (state.tab === 'tv' && item.type !== 'tv') continue;
      if (state.tab === 'top' && !item.top && item.rating < 7.5) continue;

      if (state.genre !== 'all') {
        const genres = Array.isArray(item.genres) ? item.genres : [];
        if (!genres.includes(state.genre)) continue;
      }

      let searchScore = 1;
      if (q) {
        const searchableText = `${item.overview || ''} ${(item.genres || []).join(' ')}`;
        searchScore = engine.scoreSearch(
          q,
          item.title,
          searchableText,
          item.rating,
          item.year,
          item.top,
        );
        if (searchScore <= 0) continue;
      }

      const rustRank = engine.rankItem(item.rating, item.year, item.top);
      scored.push({ item, searchScore, rustRank });
    }

    scored.sort((a, b) => {
      if (q && b.searchScore !== a.searchScore) {
        return b.searchScore - a.searchScore;
      }
      if (state.sortBy === 'recent') {
        return String(b.item.created_at || '').localeCompare(String(a.item.created_at || ''));
      }
      if (state.sortBy === 'rating') {
        return (b.item.rating || 0) - (a.item.rating || 0) || b.rustRank - a.rustRank;
      }
      if (state.sortBy === 'year') {
        return (b.item.year || 0) - (a.item.year || 0) || b.rustRank - a.rustRank;
      }
      if (state.sortBy === 'title') {
        return a.item.title.localeCompare(b.item.title, 'es');
      }
      return b.rustRank - a.rustRank;
    });

    state.filtered = scored.map((s) => s.item);
  }

  function createCardElement(item) {
    const col = document.createElement('div');
    col.className = 'col';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vx-card';
    btn.setAttribute('aria-label', `Abrir ficha de ${item.title}`);

    const posterWrap = document.createElement('div');
    posterWrap.className = 'vx-card-poster-wrap';

    const img = document.createElement('img');
    img.className = 'vx-card-poster';
    img.src = item.poster || FALLBACK_POSTER;
    img.alt = `Portada de ${item.title}`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = () => {
      img.onerror = null;
      img.src = FALLBACK_POSTER;
    };

    const typeTag = document.createElement('span');
    typeTag.className = 'vx-card-type';
    typeTag.textContent = item.type === 'tv' ? 'Serie' : 'Película';

    posterWrap.append(img, typeTag);

    if (item.rating > 0) {
      const ratingTag = document.createElement('span');
      ratingTag.className = 'vx-card-rating';
      ratingTag.innerHTML = `<i class="bi bi-star-fill"></i> ${formatRating(item.rating)}`;
      posterWrap.appendChild(ratingTag);
    }

    if (item.badge) {
      const ribbon = document.createElement('span');
      ribbon.className = 'vx-card-ribbon';
      ribbon.textContent = item.badge;
      posterWrap.appendChild(ribbon);
    }

    const body = document.createElement('div');
    body.className = 'vx-card-body';

    const titleEl = document.createElement('h3');
    titleEl.className = 'vx-card-title';
    titleEl.textContent = item.title;

    body.appendChild(titleEl);

    if (Array.isArray(item.genres) && item.genres.length > 0) {
      const genresEl = document.createElement('div');
      genresEl.className = 'vx-card-genres';
      genresEl.textContent = item.genres.slice(0, 2).join(' · ');
      body.appendChild(genresEl);
    }

    const metaEl = document.createElement('div');
    metaEl.className = 'vx-card-meta';
    metaEl.innerHTML = `<span>${item.year || '—'}</span><span>Ver ficha</span>`;
    body.appendChild(metaEl);

    btn.append(posterWrap, body);
    btn.addEventListener('click', () => openItemDetail(item));
    col.appendChild(btn);
    return col;
  }

  function renderGrid(resetPagination = true) {
    if (resetPagination) {
      state.visibleCount = PAGE_SIZE;
    }

    computeFilteredItems();

    if (state.query) {
      els.catalogHeading.textContent = `Resultados para "${state.query}"`;
    } else if (state.tab === 'movie') {
      els.catalogHeading.textContent = 'Películas en catálogo';
    } else if (state.tab === 'tv') {
      els.catalogHeading.textContent = 'Series en catálogo';
    } else if (state.tab === 'top') {
      els.catalogHeading.textContent = 'Títulos destacados';
    } else {
      els.catalogHeading.textContent = 'Películas y series en vivo';
    }

    const engineText = window.VeloxEngine.isWasm()
      ? 'ranking Rust WebAssembly'
      : 'ranking local';
    const genreText = state.genre !== 'all' ? ` · Género ${state.genre}` : '';
    els.catalogSummary.textContent = `${state.filtered.length} títulos disponibles${genreText} · ${engineText}`;

    if (state.filtered.length === 0) {
      showAlert('No encontramos títulos con esos filtros. Limpia la búsqueda o elige otro género.');
      els.catalogGrid.replaceChildren();
      els.loadMoreWrap.classList.add('d-none');
      return;
    }

    showAlert('');
    const slice = state.filtered.slice(0, state.visibleCount);
    const frag = document.createDocumentFragment();
    for (const item of slice) {
      frag.appendChild(createCardElement(item));
    }
    els.catalogGrid.replaceChildren(frag);

    const remaining = state.filtered.length - slice.length;
    if (remaining > 0) {
      els.loadMoreBtn.textContent = `Cargar más títulos (${remaining} restantes)`;
      els.loadMoreWrap.classList.remove('d-none');
    } else {
      els.loadMoreWrap.classList.add('d-none');
    }

    if (!state.featured && state.filtered.length > 0) {
      renderHero(state.filtered[0]);
    }
  }

  function syncTabUi(tab) {
    state.tab = tab;
    els.typeSelect.value = tab;
    for (const btn of els.tabButtons) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    for (const navBtn of els.navTabButtons) {
      navBtn.classList.toggle('active', navBtn.dataset.navTab === tab);
    }
  }

  function applyCatalogPayload(data) {
    state.items = Array.isArray(data.items) ? data.items : [];
    state.genres = Array.isArray(data.genres) ? data.genres : [];
    state.counts = data.counts || {
      total: state.items.length,
      movies: state.items.filter((i) => i.type === 'movie').length,
      series: state.items.filter((i) => i.type === 'tv').length,
    };

    els.liveStatsPill.innerHTML = `<span class="vx-live-dot" aria-hidden="true"></span><span>${state.counts.movies} películas · ${state.counts.series} series</span>`;
    renderGenreFilters();

    const preferredHero =
      state.items.find((i) => i.top && i.backdrop) ||
      state.items.find((i) => i.backdrop && i.overview) ||
      state.items[0];
    if (preferredHero) renderHero(preferredHero);

    renderGrid(true);
  }

  async function loadLiveCatalog(forceRefresh = false) {
    if (!forceRefresh) {
      const cached = readSessionCatalog();
      if (cached) {
        applyCatalogPayload(cached);
        return;
      }
    }

    if (catalogAbortController) catalogAbortController.abort();
    catalogAbortController = new AbortController();

    renderSkeletons(18);
    showAlert('');
    try {
      const data = await requestGateway('/catalog?type=all', catalogAbortController.signal);
      writeSessionCatalog(data);
      applyCatalogPayload(data);
    } catch (err) {
      if (err.name === 'AbortError') return;
      els.liveStatsPill.innerHTML = '<i class="bi bi-exclamation-triangle-fill text-warning"></i><span>Sin conexión</span>';
      els.catalogGrid.replaceChildren();
      showAlert(
        `No se pudo cargar el catálogo en vivo (${err.message}). Presiona el botón de actualizar para reintentar.`,
        true,
      );
    }
  }

  function renderSeasonEpisodes(seasons, selectedIndex = 0) {
    const season = seasons[selectedIndex];
    els.episodesList.replaceChildren();
    if (!season || !Array.isArray(season.episodes) || season.episodes.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'small vx-section-sub mb-0';
      empty.textContent = 'Sin episodios registrados en esta temporada.';
      els.episodesList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const ep of season.episodes) {
      const row = document.createElement('div');
      row.className = 'vx-episode-item';
      const num = document.createElement('span');
      num.className = 'vx-episode-num';
      num.textContent = `E${String(ep.number).padStart(2, '0')}`;
      row.append(num, document.createTextNode(ep.title || `Episodio ${ep.number}`));
      frag.appendChild(row);
    }
    els.episodesList.replaceChildren(frag);
  }

  function fillDetailModal(item) {
    const poster = item.poster || FALLBACK_POSTER;
    const backdrop = item.backdrop || poster;

    els.detailHeroBg.style.backgroundImage = `url("${backdrop}")`;
    els.detailPoster.src = poster;
    els.detailPoster.alt = `Portada de ${item.title}`;
    els.detailType.textContent = item.type === 'tv' ? 'Serie' : 'Película';
    els.detailYear.textContent = item.year ? String(item.year) : '—';
    els.detailRating.innerHTML = `<i class="bi bi-star-fill"></i> ${formatRating(item.rating)}`;
    els.detailTitle.textContent = item.title;
    els.detailOverview.textContent = item.overview || 'Sin sinopsis registrada.';

    els.detailGenres.replaceChildren();
    for (const g of item.genres || []) {
      const chip = document.createElement('span');
      chip.className = 'vx-genre-chip';
      chip.textContent = g;
      els.detailGenres.appendChild(chip);
    }

    if (item.tmdb_url) {
      els.detailTmdbLink.href = item.tmdb_url;
      els.detailTmdbLink.classList.remove('d-none');
    } else {
      els.detailTmdbLink.classList.add('d-none');
    }

    if (item.type === 'tv' && Array.isArray(item.seasons) && item.seasons.length > 0) {
      els.seasonSelect.replaceChildren();
      item.seasons.forEach((s, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `${s.name} (${s.episodes.length} eps.)`;
        els.seasonSelect.appendChild(opt);
      });
      els.seasonSelect.onchange = () => {
        renderSeasonEpisodes(item.seasons, Number(els.seasonSelect.value) || 0);
      };
      renderSeasonEpisodes(item.seasons, 0);
      els.detailSeasonsWrap.classList.remove('d-none');
    } else {
      els.detailSeasonsWrap.classList.add('d-none');
    }
  }

  async function openItemDetail(summaryItem) {
    if (!detailModal) {
      detailModal = new bootstrap.Modal(els.detailModalEl);
    }
    fillDetailModal(summaryItem);
    detailModal.show();

    const cacheKey = `${summaryItem.type}:${summaryItem.id}`;
    if (detailCache.has(cacheKey)) {
      fillDetailModal(detailCache.get(cacheKey));
      return;
    }

    try {
      const full = await requestGateway(
        `/item/${summaryItem.type}/${encodeURIComponent(summaryItem.id)}`,
      );
      detailCache.set(cacheKey, full);
      fillDetailModal(full);
    } catch {
      // Mantener los datos ya visibles sin interrumpir al usuario
    }
  }

  function bindEvents() {
    for (const btn of els.tabButtons) {
      btn.addEventListener('click', () => {
        syncTabUi(btn.dataset.tab || 'all');
        renderGrid(true);
      });
    }

    for (const navBtn of els.navTabButtons) {
      navBtn.addEventListener('click', () => {
        syncTabUi(navBtn.dataset.navTab || 'all');
        renderGrid(true);
        document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
      });
    }

    els.typeSelect.addEventListener('change', () => {
      syncTabUi(els.typeSelect.value || 'all');
      renderGrid(true);
    });

    els.sortSelect.addEventListener('change', () => {
      state.sortBy = els.sortSelect.value || 'rust';
      renderGrid(true);
    });

    els.genreFilterRow.addEventListener('click', (event) => {
      const btn = event.target.closest('.vx-genre-pill');
      if (!btn) return;
      state.genre = btn.dataset.genre || 'all';
      for (const pill of els.genreFilterRow.querySelectorAll('.vx-genre-pill')) {
        pill.classList.toggle('active', pill === btn);
      }
      renderGrid(true);
    });

    let debounceTimer = null;
    els.searchInput.addEventListener('input', () => {
      const value = els.searchInput.value.trim();
      els.clearSearchBtn.classList.toggle('d-none', value.length === 0);
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        state.query = value;
        renderGrid(true);
      }, 110);
    });

    els.clearSearchBtn.addEventListener('click', () => {
      els.searchInput.value = '';
      els.clearSearchBtn.classList.add('d-none');
      state.query = '';
      renderGrid(true);
    });

    els.searchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      state.query = els.searchInput.value.trim();
      els.clearSearchBtn.classList.toggle('d-none', state.query.length === 0);
      syncTabUi(els.typeSelect.value || 'all');
      renderGrid(true);
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
    });

    els.heroDetailBtn.addEventListener('click', () => {
      if (state.featured) openItemDetail(state.featured);
    });

    els.loadMoreBtn.addEventListener('click', () => {
      state.visibleCount += PAGE_SIZE;
      renderGrid(false);
    });

    els.refreshCatalogBtn.addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
      detailCache.clear();
      loadLiveCatalog(true);
    });
  }

  async function start() {
    const params = new URLSearchParams(window.location.search);
    const q = (params.get('q') || '').trim();
    if (q) {
      state.query = q;
      els.searchInput.value = q;
      els.clearSearchBtn.classList.remove('d-none');
    }

    bindEvents();

    const engineInfo = await window.VeloxEngine.init('./wasm/velox_engine.wasm');
    if (engineInfo.mode === 'wasm') {
      els.wasmStatusPill.innerHTML = `<i class="bi bi-cpu-fill"></i><span>Rust WASM v${(engineInfo.version / 100).toFixed(1)}</span>`;
    } else {
      els.wasmStatusPill.innerHTML = '<i class="bi bi-cpu"></i><span>Motor JS</span>';
    }

    await loadLiveCatalog(false);
  }

  document.addEventListener('DOMContentLoaded', start);
})();
