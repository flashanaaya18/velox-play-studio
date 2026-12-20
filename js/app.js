(function initVeloxStudioApp() {
  'use strict';

  // Pasarela Edge segura: cero claves de base de datos ni tokens en el navegador.
  const GATEWAY_ORIGIN = atob('aHR0cHM6Ly9pcWViYWxycnZqbWJ0ZW1scmlndC5zdXBhYmFzZS5jby9mdW5jdGlvbnMvdjEvdmVsb3gtd2ViLWFwaQ==');
  const SESSION_CACHE_KEY = 'vx_live_catalog_v2';
  const SESSION_CACHE_TTL_MS = 120_000;
  const PAGE_SIZE = 36;

  const FALLBACK_POSTER =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 342 513"><rect width="342" height="513" fill="#121926"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="18">Velox Play</text></svg>',
    );

  const FALLBACK_AVATAR =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><rect width="88" height="88" fill="#202C42"/><circle cx="44" cy="34" r="14" fill="#64748B"/><path d="M18 78c4-15 16-22 26-22s22 7 26 22" fill="#64748B"/></svg>',
    );

  const pageMode = document.body.dataset.page || 'home';
  let catalogAbort = null;

  function formatRating(val) {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? n.toFixed(1) : 'N/A';
  }

  function detailUrlFor(item) {
    return `./detalles.html?type=${encodeURIComponent(item.type)}&id=${encodeURIComponent(item.id)}`;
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
      // Modo privado / sin cuota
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
      throw new Error(data?.error?.message || `Error HTTP ${res.status}`);
    }
    return data;
  }

  function createPosterCard(item) {
    const col = document.createElement('div');
    col.className = 'col';

    const link = document.createElement('a');
    link.href = detailUrlFor(item);
    link.className = 'vx-card';
    link.setAttribute('aria-label', `Ver detalles de ${item.title}`);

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
    metaEl.innerHTML = `<span>${item.year || '—'}</span><span>Ver detalles <i class="bi bi-chevron-right small"></i></span>`;
    body.appendChild(metaEl);

    link.append(posterWrap, body);
    col.appendChild(link);
    return col;
  }

  function renderSkeletons(container, count = 12) {
    if (!container) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const col = document.createElement('div');
      col.className = 'col';
      col.innerHTML = '<div class="vx-skeleton-card"><div class="vx-skeleton-poster"></div></div>';
      frag.appendChild(col);
    }
    container.replaceChildren(frag);
  }

  async function initWasmBadge() {
    const pill = document.getElementById('wasmStatusPill');
    const info = await window.VeloxEngine.init('./wasm/velox_engine.wasm');
    if (!pill) return;
    if (info.mode === 'wasm') {
      pill.innerHTML = `<i class="bi bi-cpu-fill"></i><span>Rust WASM v${(info.version / 100).toFixed(1)}</span>`;
    } else {
      pill.innerHTML = '<i class="bi bi-cpu"></i><span>Motor JS</span>';
    }
  }

  /* =====================================================================
   * PÁGINAS DE CATÁLOGO: index.html (home), peliculas.html (movies), series.html (series)
   * ===================================================================== */
  function initCatalogPage() {
    const lockedType = pageMode === 'movies' ? 'movie' : pageMode === 'series' ? 'tv' : null;

    const state = {
      allItems: [],
      items: [],
      genres: [],
      counts: { total: 0, movies: 0, series: 0 },
      filtered: [],
      visibleCount: PAGE_SIZE,
      tab: lockedType || 'all',
      genre: 'all',
      sortBy: 'rust',
      query: '',
    };

    const els = {
      liveStatsPill: document.getElementById('liveStatsPill'),
      heroBackdrop: document.getElementById('heroBackdrop'),
      heroBadge: document.getElementById('heroBadge'),
      heroMeta: document.getElementById('heroMeta'),
      heroRating: document.getElementById('heroRating'),
      heroTitle: document.getElementById('heroTitle'),
      heroOverview: document.getElementById('heroOverview'),
      heroPosterImg: document.getElementById('heroPosterImg'),
      heroDetailBtn: document.getElementById('heroDetailBtn'),
      homeShowcase: document.getElementById('homeShowcase'),
      homeMoviesRow: document.getElementById('homeMoviesRow'),
      homeSeriesRow: document.getElementById('homeSeriesRow'),
      searchForm: document.getElementById('searchForm'),
      searchInput: document.getElementById('searchInput'),
      clearSearchBtn: document.getElementById('clearSearchBtn'),
      typeSelect: document.getElementById('typeSelect'),
      sortSelect: document.getElementById('sortSelect'),
      refreshCatalogBtn: document.getElementById('refreshCatalogBtn'),
      tabButtons: Array.from(document.querySelectorAll('[data-tab]')),
      catalogHeading: document.getElementById('catalogHeading'),
      catalogSummary: document.getElementById('catalogSummary'),
      genreFilterRow: document.getElementById('genreFilterRow'),
      catalogAlert: document.getElementById('catalogAlert'),
      catalogGrid: document.getElementById('catalogGrid'),
      loadMoreWrap: document.getElementById('loadMoreWrap'),
      loadMoreBtn: document.getElementById('loadMoreBtn'),
    };

    function showAlert(msg, isError = false) {
      if (!els.catalogAlert) return;
      if (!msg) {
        els.catalogAlert.classList.add('d-none');
        els.catalogAlert.textContent = '';
        return;
      }
      els.catalogAlert.className = `alert vx-alert mb-4 ${isError ? 'border-danger text-danger-emphasis' : ''}`;
      els.catalogAlert.textContent = msg;
      els.catalogAlert.classList.remove('d-none');
    }

    function renderHero(item) {
      if (!item || !els.heroBackdrop) return;
      const backdrop = item.backdrop || item.poster || FALLBACK_POSTER;
      els.heroBackdrop.style.backgroundImage = `url("${backdrop}")`;

      if (pageMode !== 'home') return;

      if (els.heroPosterImg) {
        els.heroPosterImg.src = item.poster || FALLBACK_POSTER;
        els.heroPosterImg.alt = `Portada de ${item.title}`;
      }
      if (els.heroBadge) {
        els.heroBadge.textContent = item.badge || (item.top ? 'Destacado Top' : 'Estreno en catálogo');
      }
      if (els.heroMeta) {
        els.heroMeta.textContent = `${item.type === 'tv' ? 'Serie' : 'Película'}${item.year ? ` · ${item.year}` : ''}`;
      }
      if (els.heroRating) {
        if (item.rating > 0) {
          els.heroRating.innerHTML = `<i class="bi bi-star-fill"></i> ${formatRating(item.rating)}`;
          els.heroRating.classList.remove('d-none');
        } else {
          els.heroRating.classList.add('d-none');
        }
      }
      if (els.heroTitle) els.heroTitle.textContent = item.title;
      if (els.heroOverview) {
        els.heroOverview.textContent =
          item.overview || 'Abre la ficha completa para consultar servidores, reparto, tráilers y disponibilidad oficial.';
      }
      if (els.heroDetailBtn) {
        els.heroDetailBtn.href = detailUrlFor(item);
      }
    }

    function computeGenresForCurrentScope(items) {
      const counts = new Map();
      for (const it of items) {
        for (const g of it.genres || []) {
          counts.set(g, (counts.get(g) || 0) + 1);
        }
      }
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 14)
        .map(([g]) => g);
    }

    function renderGenreFilters() {
      if (!els.genreFilterRow) return;
      const frag = document.createDocumentFragment();
      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = `vx-genre-pill${state.genre === 'all' ? ' active' : ''}`;
      allBtn.dataset.genre = 'all';
      allBtn.textContent = 'Todos los géneros';
      frag.appendChild(allBtn);

      for (const g of state.genres) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vx-genre-pill${state.genre === g ? ' active' : ''}`;
        btn.dataset.genre = g;
        btn.textContent = g;
        frag.appendChild(btn);
      }
      els.genreFilterRow.replaceChildren(frag);
    }

    function renderHomeShowcases() {
      if (pageMode !== 'home' || !els.homeMoviesRow || !els.homeSeriesRow) return;
      const movies = state.allItems.filter((i) => i.type === 'movie').slice(0, 6);
      const series = state.allItems.filter((i) => i.type === 'tv').slice(0, 6);

      const mFrag = document.createDocumentFragment();
      for (const m of movies) mFrag.appendChild(createPosterCard(m));
      els.homeMoviesRow.replaceChildren(mFrag);

      const sFrag = document.createDocumentFragment();
      for (const s of series) sFrag.appendChild(createPosterCard(s));
      els.homeSeriesRow.replaceChildren(sFrag);
    }

    function computeFiltered() {
      const engine = window.VeloxEngine;
      const q = state.query.trim();
      const scored = [];

      for (const item of state.items) {
        if (state.tab === 'movie' && item.type !== 'movie') continue;
        if (state.tab === 'tv' && item.type !== 'tv') continue;
        if (state.tab === 'top' && !item.top && item.rating < 7.5) continue;

        if (state.genre !== 'all') {
          if (!Array.isArray(item.genres) || !item.genres.includes(state.genre)) continue;
        }

        let searchScore = 1;
        if (q) {
          const text = `${item.overview || ''} ${(item.genres || []).join(' ')}`;
          searchScore = engine.scoreSearch(q, item.title, text, item.rating, item.year, item.top);
          if (searchScore <= 0) continue;
        }

        const rustRank = engine.rankItem(item.rating, item.year, item.top);
        scored.push({ item, searchScore, rustRank });
      }

      scored.sort((a, b) => {
        if (q && b.searchScore !== a.searchScore) return b.searchScore - a.searchScore;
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

    function renderGrid(resetPagination = true) {
      if (resetPagination) state.visibleCount = PAGE_SIZE;
      computeFiltered();

      if (els.homeShowcase) {
        els.homeShowcase.classList.toggle('d-none', Boolean(state.query));
      }

      if (els.catalogHeading) {
        if (state.query) {
          els.catalogHeading.textContent = `Resultados para "${state.query}"`;
        } else if (pageMode === 'movies' || state.tab === 'movie') {
          els.catalogHeading.textContent = 'Películas disponibles';
        } else if (pageMode === 'series' || state.tab === 'tv') {
          els.catalogHeading.textContent = 'Series disponibles';
        } else if (state.tab === 'top') {
          els.catalogHeading.textContent = 'Títulos destacados';
        } else {
          els.catalogHeading.textContent = 'Explorar todo el catálogo';
        }
      }

      const engineLabel = window.VeloxEngine.isWasm() ? 'ranking Rust WASM' : 'ranking local';
      const genreLabel = state.genre !== 'all' ? ` · ${state.genre}` : '';
      if (els.catalogSummary) {
        els.catalogSummary.textContent = `${state.filtered.length} títulos${genreLabel} · ${engineLabel}`;
      }

      if (state.filtered.length === 0) {
        showAlert('No se encontraron títulos con esos filtros. Limpia el buscador o cambia de género.');
        els.catalogGrid.replaceChildren();
        els.loadMoreWrap?.classList.add('d-none');
        return;
      }

      showAlert('');
      const slice = state.filtered.slice(0, state.visibleCount);
      const frag = document.createDocumentFragment();
      for (const item of slice) frag.appendChild(createPosterCard(item));
      els.catalogGrid.replaceChildren(frag);

      const remaining = state.filtered.length - slice.length;
      if (els.loadMoreWrap && els.loadMoreBtn) {
        if (remaining > 0) {
          els.loadMoreBtn.textContent = `Cargar más títulos (${remaining} restantes)`;
          els.loadMoreWrap.classList.remove('d-none');
        } else {
          els.loadMoreWrap.classList.add('d-none');
        }
      }
    }

    function applyCatalogData(data) {
      state.allItems = Array.isArray(data.items) ? data.items : [];
      state.counts = data.counts || {
        total: state.allItems.length,
        movies: state.allItems.filter((i) => i.type === 'movie').length,
        series: state.allItems.filter((i) => i.type === 'tv').length,
      };

      state.items = lockedType
        ? state.allItems.filter((i) => i.type === lockedType)
        : state.allItems;
      state.genres = computeGenresForCurrentScope(state.items);

      if (els.liveStatsPill) {
        const label =
          pageMode === 'movies'
            ? `${state.counts.movies} películas en vivo`
            : pageMode === 'series'
              ? `${state.counts.series} series en vivo`
              : `${state.counts.movies} películas · ${state.counts.series} series`;
        els.liveStatsPill.innerHTML = `<span class="vx-live-dot" aria-hidden="true"></span><span>${label}</span>`;
      }

      renderGenreFilters();
      renderHomeShowcases();

      const heroCandidate =
        state.items.find((i) => i.top && i.backdrop) ||
        state.items.find((i) => i.backdrop && i.overview) ||
        state.items[0];
      if (heroCandidate) renderHero(heroCandidate);

      renderGrid(true);
    }

    async function loadLiveCatalog(force = false) {
      if (!force) {
        const cached = readSessionCatalog();
        if (cached) {
          applyCatalogData(cached);
          return;
        }
      }

      if (catalogAbort) catalogAbort.abort();
      catalogAbort = new AbortController();

      renderSkeletons(els.catalogGrid, 12);
      if (els.homeMoviesRow) renderSkeletons(els.homeMoviesRow, 6);
      if (els.homeSeriesRow) renderSkeletons(els.homeSeriesRow, 6);
      showAlert('');

      try {
        const data = await requestGateway('/catalog?type=all', catalogAbort.signal);
        writeSessionCatalog(data);
        applyCatalogData(data);
      } catch (err) {
        if (err.name === 'AbortError') return;
        if (els.liveStatsPill) {
          els.liveStatsPill.innerHTML = '<i class="bi bi-exclamation-triangle-fill text-warning"></i><span>Sin conexión</span>';
        }
        els.catalogGrid.replaceChildren();
        showAlert(`No se pudo cargar el catálogo en vivo (${err.message}). Intenta actualizar.`, true);
      }
    }

    function syncTab(tab) {
      if (lockedType) return;
      state.tab = tab;
      if (els.typeSelect) els.typeSelect.value = tab;
      for (const b of els.tabButtons) {
        b.classList.toggle('active', b.dataset.tab === tab);
      }
    }

    for (const btn of els.tabButtons) {
      btn.addEventListener('click', () => {
        syncTab(btn.dataset.tab || 'all');
        renderGrid(true);
      });
    }

    els.typeSelect?.addEventListener('change', () => {
      syncTab(els.typeSelect.value || 'all');
      renderGrid(true);
    });

    els.sortSelect?.addEventListener('change', () => {
      state.sortBy = els.sortSelect.value || 'rust';
      renderGrid(true);
    });

    els.genreFilterRow?.addEventListener('click', (event) => {
      const btn = event.target.closest('.vx-genre-pill');
      if (!btn) return;
      state.genre = btn.dataset.genre || 'all';
      for (const pill of els.genreFilterRow.querySelectorAll('.vx-genre-pill')) {
        pill.classList.toggle('active', pill === btn);
      }
      renderGrid(true);
    });

    let debounce = null;
    els.searchInput?.addEventListener('input', () => {
      const val = els.searchInput.value.trim();
      els.clearSearchBtn?.classList.toggle('d-none', val.length === 0);
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        state.query = val;
        renderGrid(true);
      }, 110);
    });

    els.clearSearchBtn?.addEventListener('click', () => {
      els.searchInput.value = '';
      els.clearSearchBtn.classList.add('d-none');
      state.query = '';
      renderGrid(true);
    });

    els.searchForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      state.query = els.searchInput.value.trim();
      els.clearSearchBtn?.classList.toggle('d-none', state.query.length === 0);
      if (els.typeSelect) syncTab(els.typeSelect.value || 'all');
      renderGrid(true);
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
    });

    els.loadMoreBtn?.addEventListener('click', () => {
      state.visibleCount += PAGE_SIZE;
      renderGrid(false);
    });

    els.refreshCatalogBtn?.addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_CACHE_KEY);
      loadLiveCatalog(true);
    });

    const params = new URLSearchParams(window.location.search);
    const q = (params.get('q') || '').trim();
    if (q && els.searchInput) {
      state.query = q;
      els.searchInput.value = q;
      els.clearSearchBtn?.classList.remove('d-none');
    }

    initWasmBadge().then(() => loadLiveCatalog(false));
  }

  /* =====================================================================
   * PÁGINA DEDICADA DE DETALLES: detalles.html?type=movie|tv&id=...
   * ===================================================================== */
  function initDetailsPage() {
    const params = new URLSearchParams(window.location.search);
    const mediaType = params.get('type') === 'tv' ? 'tv' : 'movie';
    const itemId = (params.get('id') || '').trim();

    const els = {
      navMoviesLink: document.getElementById('navMoviesLink'),
      navSeriesLink: document.getElementById('navSeriesLink'),
      detailCountrySelect: document.getElementById('detailCountrySelect'),
      crumbSectionLink: document.getElementById('crumbSectionLink'),
      crumbTitle: document.getElementById('crumbTitle'),
      backButton: document.getElementById('backButton'),
      detailErrorAlert: document.getElementById('detailErrorAlert'),
      detailBackdrop: document.getElementById('detailBackdrop'),
      detailPosterImg: document.getElementById('detailPosterImg'),
      detailTypeBadge: document.getElementById('detailTypeBadge'),
      detailYearBadge: document.getElementById('detailYearBadge'),
      detailRuntimeBadge: document.getElementById('detailRuntimeBadge'),
      detailStatusBadge: document.getElementById('detailStatusBadge'),
      detailRatingBadge: document.getElementById('detailRatingBadge'),
      detailHeading: document.getElementById('detailHeading'),
      detailOriginalTitle: document.getElementById('detailOriginalTitle'),
      detailTagline: document.getElementById('detailTagline'),
      detailGenresRow: document.getElementById('detailGenresRow'),
      detailOverviewText: document.getElementById('detailOverviewText'),
      trailerActionBtn: document.getElementById('trailerActionBtn'),
      tmdbOfficialBtn: document.getElementById('tmdbOfficialBtn'),
      shareDetailBtn: document.getElementById('shareDetailBtn'),
      serversCountBadge: document.getElementById('serversCountBadge'),
      serversList: document.getElementById('serversList'),
      serverSelectedNote: document.getElementById('serverSelectedNote'),
      tmdbSpecsList: document.getElementById('tmdbSpecsList'),
      providersCountryCode: document.getElementById('providersCountryCode'),
      providersTmdbLink: document.getElementById('providersTmdbLink'),
      watchProvidersBox: document.getElementById('watchProvidersBox'),
      trailersSection: document.getElementById('trailersSection'),
      trailersButtonsRow: document.getElementById('trailersButtonsRow'),
      seasonsSection: document.getElementById('seasonsSection'),
      detailSeasonSelect: document.getElementById('detailSeasonSelect'),
      detailEpisodesGrid: document.getElementById('detailEpisodesGrid'),
      castSection: document.getElementById('castSection'),
      castGrid: document.getElementById('castGrid'),
      relatedSection: document.getElementById('relatedSection'),
      relatedGrid: document.getElementById('relatedGrid'),
      trailerModalEl: document.getElementById('trailerModal'),
      trailerModalTitle: document.getElementById('trailerModalTitle'),
      trailerIframe: document.getElementById('trailerIframe'),
    };

    const sectionHref = mediaType === 'tv' ? './series.html' : './peliculas.html';
    const sectionLabel = mediaType === 'tv' ? 'Series' : 'Películas';
    if (els.crumbSectionLink) {
      els.crumbSectionLink.href = sectionHref;
      els.crumbSectionLink.textContent = sectionLabel;
    }
    if (els.backButton) els.backButton.href = sectionHref;
    if (mediaType === 'tv') {
      els.navSeriesLink?.classList.add('active');
    } else {
      els.navMoviesLink?.classList.add('active');
    }

    let trailerModalInstance = null;

    function openTrailer(trailer) {
      if (!trailer?.key || !els.trailerModalEl || !els.trailerIframe) return;
      if (!trailerModalInstance) {
        trailerModalInstance = new bootstrap.Modal(els.trailerModalEl);
        els.trailerModalEl.addEventListener('hidden.bs.modal', () => {
          els.trailerIframe.src = '';
        });
      }
      els.trailerModalTitle.textContent = trailer.name || 'Tráiler oficial';
      els.trailerIframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.key)}?autoplay=1&rel=0`;
      trailerModalInstance.show();
    }

    function renderServers(servers) {
      els.serversList.replaceChildren();
      if (!Array.isArray(servers) || servers.length === 0) {
        els.serversCountBadge.textContent = '0 opciones';
        els.serversList.innerHTML =
          '<p class="small text-secondary mb-0">Aún no hay servidores registrados para este título.</p>';
        els.serverSelectedNote.textContent = '';
        return;
      }

      els.serversCountBadge.textContent = `${servers.length} ${servers.length === 1 ? 'opción' : 'opciones'}`;

      servers.forEach((srv, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vx-server-card${idx === 0 ? ' active' : ''}`;
        btn.innerHTML = `
          <div>
            <div class="fw-bold">${srv.name}</div>
            <div class="small text-secondary">${srv.language} · ${srv.quality}</div>
          </div>
          <span class="vx-server-status"><i class="bi bi-check-circle-fill"></i>En línea</span>
        `;
        btn.addEventListener('click', () => {
          for (const el of els.serversList.querySelectorAll('.vx-server-card')) {
            el.classList.remove('active');
          }
          btn.classList.add('active');
          els.serverSelectedNote.textContent = `Seleccionado: ${srv.name} (${srv.language} · ${srv.quality}). La reproducción privada está reservada para la app oficial Velox Play.`;
        });
        els.serversList.appendChild(btn);
      });

      const first = servers[0];
      els.serverSelectedNote.textContent = `Seleccionado: ${first.name} (${first.language} · ${first.quality}). La reproducción privada está reservada para la app oficial Velox Play.`;
    }

    function renderTmdbSpecs(data) {
      const tmdb = data.tmdb || {};
      const rows = [
        ['Tipo', data.type === 'tv' ? 'Serie de TV' : 'Película'],
        ['ID TMDB', data.tmdb_id ? `#${data.tmdb_id}` : 'No vinculado'],
        ['Año', data.year || '—'],
        ['Calificación TMDB', data.rating > 0 ? `${formatRating(data.rating)} / 10${tmdb.vote_count ? ` (${tmdb.vote_count.toLocaleString('es-MX')} votos)` : ''}` : 'N/A'],
        ['Duración', tmdb.runtime ? `${tmdb.runtime} min` : 'Consultar en TMDB'],
        ['Estado', tmdb.status || 'Publicado'],
      ];
      if (data.type === 'tv') {
        const seasonsCount = tmdb.number_of_seasons || (data.seasons?.length || 0);
        if (seasonsCount) rows.push(['Temporadas', String(seasonsCount)]);
      }

      els.tmdbSpecsList.replaceChildren();
      for (const [label, value] of rows) {
        const dt = document.createElement('dt');
        dt.className = 'col-5 text-secondary fw-normal';
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.className = 'col-7 mb-1 fw-semibold text-end';
        dd.textContent = String(value);
        els.tmdbSpecsList.append(dt, dd);
      }
    }

    function renderWatchProviders(data) {
      const country = data.country || els.detailCountrySelect.value || 'MX';
      els.providersCountryCode.textContent = country;
      els.watchProvidersBox.replaceChildren();

      if (data.tmdb_url) {
        els.providersTmdbLink.href = data.tmdb_url;
        els.providersTmdbLink.classList.remove('d-none');
      }

      const providers = data.tmdb?.watch_providers || [];
      if (providers.length === 0) {
        const note = document.createElement('div');
        note.className = 'small text-secondary';
        note.innerHTML = data.tmdb
          ? `No hay plataformas registradas para ${country} en TMDB todavía. Puedes revisar otros países en el enlace oficial de TMDB.`
          : `Consulta las plataformas legales disponibles en ${country} directamente desde la ficha oficial de TMDB.`;
        els.watchProvidersBox.appendChild(note);
        return;
      }

      const groups = [
        { key: 'flatrate', label: 'Incluido con suscripción' },
        { key: 'rent', label: 'Alquiler digital' },
        { key: 'buy', label: 'Compra digital' },
      ];

      for (const g of groups) {
        const list = providers.filter((p) => p.type === g.key);
        if (list.length === 0) continue;

        const block = document.createElement('div');
        block.className = 'mb-3';

        const title = document.createElement('div');
        title.className = 'small text-secondary fw-semibold mb-2';
        title.textContent = g.label;

        const row = document.createElement('div');
        row.className = 'd-flex flex-wrap gap-2';

        for (const p of list) {
          const a = document.createElement('a');
          a.href = p.link || data.tmdb_url || 'https://www.themoviedb.org/';
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.className = 'vx-provider-link';

          if (p.logo_url) {
            const img = document.createElement('img');
            img.src = p.logo_url;
            img.alt = p.provider_name;
            img.className = 'vx-provider-logo';
            img.loading = 'lazy';
            a.appendChild(img);
          }

          const span = document.createElement('span');
          span.textContent = p.provider_name;
          a.appendChild(span);
          row.appendChild(a);
        }

        block.append(title, row);
        els.watchProvidersBox.appendChild(block);
      }
    }

    function renderSeasons(seasons) {
      if (!Array.isArray(seasons) || seasons.length === 0) {
        els.seasonsSection.classList.add('d-none');
        return;
      }
      els.seasonsSection.classList.remove('d-none');
      els.detailSeasonSelect.replaceChildren();

      seasons.forEach((s, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `${s.name} (${s.episodes.length} episodios)`;
        els.detailSeasonSelect.appendChild(opt);
      });

      const drawSeason = (idx) => {
        const season = seasons[idx] || seasons[0];
        els.detailEpisodesGrid.replaceChildren();
        for (const ep of season.episodes || []) {
          const card = document.createElement('div');
          card.className = 'vx-episode-card';

          const top = document.createElement('div');
          top.className = 'd-flex align-items-center justify-content-between gap-2';
          const num = document.createElement('span');
          num.className = 'vx-episode-num';
          num.textContent = `Episodio ${String(ep.number).padStart(2, '0')}`;
          top.appendChild(num);

          const srvCount = Array.isArray(ep.servers) ? ep.servers.length : 0;
          if (srvCount > 0) {
            const pill = document.createElement('span');
            pill.className = 'vx-server-status';
            pill.innerHTML = `<i class="bi bi-hdd-fill"></i>${srvCount} srv`;
            top.appendChild(pill);
          }

          const title = document.createElement('div');
          title.className = 'fw-semibold small';
          title.textContent = ep.title || `Episodio ${ep.number}`;

          card.append(top, title);

          if (srvCount > 0) {
            const tags = document.createElement('div');
            tags.className = 'd-flex flex-wrap gap-1 mt-auto pt-1';
            for (const sv of ep.servers.slice(0, 3)) {
              const chip = document.createElement('span');
              chip.className = 'vx-genre-chip';
              chip.textContent = `${sv.language} · ${sv.quality}`;
              tags.appendChild(chip);
            }
            card.appendChild(tags);
          }

          els.detailEpisodesGrid.appendChild(card);
        }
      };

      els.detailSeasonSelect.onchange = () => drawSeason(Number(els.detailSeasonSelect.value) || 0);
      drawSeason(0);
    }

    function renderDetail(data) {
      document.title = `${data.title} (${data.year || 'Ficha'}) — Velox Play Studio`;
      els.crumbTitle.textContent = data.title;

      const poster = data.poster || FALLBACK_POSTER;
      const backdrop = data.backdrop || poster;
      els.detailBackdrop.style.backgroundImage = `url("${backdrop}")`;
      els.detailPosterImg.src = poster;
      els.detailPosterImg.alt = `Portada de ${data.title}`;

      els.detailTypeBadge.textContent = data.type === 'tv' ? 'Serie' : 'Película';
      els.detailYearBadge.textContent = data.year ? String(data.year) : '—';
      els.detailRatingBadge.innerHTML = `<i class="bi bi-star-fill"></i> ${formatRating(data.rating)}`;

      const tmdb = data.tmdb || null;
      if (tmdb?.runtime) {
        els.detailRuntimeBadge.textContent = `${tmdb.runtime} min`;
        els.detailRuntimeBadge.classList.remove('d-none');
      } else if (data.type === 'tv' && data.seasons?.length) {
        els.detailRuntimeBadge.textContent = `${data.seasons.length} ${data.seasons.length === 1 ? 'temporada' : 'temporadas'}`;
        els.detailRuntimeBadge.classList.remove('d-none');
      } else {
        els.detailRuntimeBadge.classList.add('d-none');
      }

      if (tmdb?.status) {
        els.detailStatusBadge.textContent = tmdb.status;
        els.detailStatusBadge.classList.remove('d-none');
      } else {
        els.detailStatusBadge.classList.add('d-none');
      }

      els.detailHeading.textContent = data.title;
      if (tmdb?.original_title && tmdb.original_title !== data.title) {
        els.detailOriginalTitle.textContent = `Título original: ${tmdb.original_title}`;
        els.detailOriginalTitle.classList.remove('d-none');
      } else {
        els.detailOriginalTitle.classList.add('d-none');
      }

      if (tmdb?.tagline) {
        els.detailTagline.textContent = `"${tmdb.tagline}"`;
        els.detailTagline.classList.remove('d-none');
      } else {
        els.detailTagline.classList.add('d-none');
      }

      els.detailGenresRow.replaceChildren();
      for (const g of data.genres || []) {
        const chip = document.createElement('span');
        chip.className = 'vx-genre-chip';
        chip.textContent = g;
        els.detailGenresRow.appendChild(chip);
      }

      els.detailOverviewText.textContent = data.overview || 'Sin sinopsis registrada.';

      if (data.tmdb_url) {
        els.tmdbOfficialBtn.href = data.tmdb_url;
        els.tmdbOfficialBtn.classList.remove('d-none');
      } else {
        els.tmdbOfficialBtn.classList.add('d-none');
      }

      // Tráilers
      const trailers = tmdb?.trailers || [];
      if (trailers.length > 0) {
        els.trailerActionBtn.classList.remove('d-none');
        els.trailerActionBtn.onclick = () => openTrailer(trailers[0]);

        els.trailersButtonsRow.replaceChildren();
        for (const tr of trailers) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'vx-btn-ghost py-2 px-3';
          btn.innerHTML = '<i class="bi bi-youtube text-danger"></i>';
          btn.appendChild(document.createTextNode(tr.name || 'Tráiler oficial'));
          btn.addEventListener('click', () => openTrailer(tr));
          els.trailersButtonsRow.appendChild(btn);
        }
        els.trailersSection.classList.remove('d-none');
      } else {
        els.trailerActionBtn.classList.add('d-none');
        els.trailersSection.classList.add('d-none');
      }

      renderServers(data.servers || []);
      renderTmdbSpecs(data);
      renderWatchProviders(data);
      renderSeasons(data.seasons || []);

      // Reparto (TMDB)
      const cast = tmdb?.cast || [];
      if (cast.length > 0) {
        els.castGrid.replaceChildren();
        for (const member of cast) {
          const col = document.createElement('div');
          col.className = 'col';
          const card = document.createElement('div');
          card.className = 'vx-cast-card';

          const img = document.createElement('img');
          img.className = 'vx-cast-avatar';
          img.src = member.profile_url || FALLBACK_AVATAR;
          img.alt = member.name;
          img.loading = 'lazy';
          img.onerror = () => {
            img.onerror = null;
            img.src = FALLBACK_AVATAR;
          };

          const info = document.createElement('div');
          info.innerHTML = `<div class="fw-bold small">${member.name}</div><div class="small text-secondary">${member.character || ''}</div>`;
          card.append(img, info);
          col.appendChild(card);
          els.castGrid.appendChild(col);
        }
        els.castSection.classList.remove('d-none');
      } else {
        els.castSection.classList.add('d-none');
      }

      // Relacionados
      const related = data.related || [];
      if (related.length > 0) {
        const frag = document.createDocumentFragment();
        for (const r of related) frag.appendChild(createPosterCard(r));
        els.relatedGrid.replaceChildren(frag);
        els.relatedSection.classList.remove('d-none');
      } else {
        els.relatedSection.classList.add('d-none');
      }
    }

    async function loadDetail() {
      if (!itemId) {
        els.detailErrorAlert.textContent = 'No se especificó ningún título. Regresa al catálogo para elegir una película o serie.';
        els.detailErrorAlert.classList.remove('d-none');
        return;
      }
      els.detailErrorAlert.classList.add('d-none');
      const country = els.detailCountrySelect?.value || 'MX';
      try {
        const data = await requestGateway(
          `/item/${mediaType}/${encodeURIComponent(itemId)}?country=${encodeURIComponent(country)}&lang=es-MX`,
        );
        renderDetail(data);
      } catch (err) {
        els.detailErrorAlert.textContent = `No se pudieron cargar los detalles (${err.message}).`;
        els.detailErrorAlert.classList.remove('d-none');
      }
    }

    els.detailCountrySelect?.addEventListener('change', loadDetail);

    els.shareDetailBtn?.addEventListener('click', async () => {
      try {
        if (navigator.share) {
          await navigator.share({ title: document.title, url: window.location.href });
        } else {
          await navigator.clipboard.writeText(window.location.href);
          els.shareDetailBtn.innerHTML = '<i class="bi bi-check2"></i>Enlace copiado';
          setTimeout(() => {
            els.shareDetailBtn.innerHTML = '<i class="bi bi-share-fill"></i>Compartir ficha';
          }, 2000);
        }
      } catch {
        // Cancelado por usuario
      }
    });

    initWasmBadge();
    loadDetail();
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (pageMode === 'details') {
      initDetailsPage();
    } else {
      initCatalogPage();
    }
  });
})();
