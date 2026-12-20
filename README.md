# Velox Play Studio — Catálogo Oficial de Películas y Series

Sitio web en **HTML5, Bootstrap 5.3, CSS3, JavaScript puro, Rust WebAssembly y SEO**, conectado en tiempo real con **Supabase** a través de una pasarela Edge segura (`velox-web-api`) sin exponer ninguna clave ni tabla directa en el frontend.

- **Sitio en vivo**: https://flashanaaya18.github.io/velox-play-studio/

## Arquitectura y seguridad

- **Cero claves expuestas en el navegador**: el código público en GitHub Pages no contiene `SUPABASE_ANON_KEY`, `service_role`, tokens de TMDB ni rutas `/rest/v1/`.
- **Pasarela Edge (`velox-web-api`)**: valida `Origin` (`https://flashanaaya18.github.io`), aplica rate limiting por IP (`60 req/min`), caché en el Edge (`Cache-Control` + `X-Cache: HIT|MISS`) y optimiza portadas (`w342` / `w780`).
- **Motor Rust WebAssembly (`rust-engine/` -> `wasm/velox_engine.wasm`)**: búsqueda insensible a acentos y ranking instantáneo sin peticiones extra al teclear.
- **SEO completo**: `sitemap.xml`, `robots.txt`, `manifest.webmanifest`, Open Graph, Twitter Card, `canonical` y datos estructurados JSON-LD (`WebSite` + `SearchAction`).

## Verificación local

```bash
node scripts/verify-site.mjs
```
