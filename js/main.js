(function () {
  "use strict";

  var REPO_RELEASES_API =
    "https://api.github.com/repos/flashanaaya18/servidor-de-velox-play-asi-/releases?per_page=10";

  // Número solo usado en el enlace de WhatsApp (nunca expuesto en texto visible en la página)
  var WHATSAPP_TARGET = ["52", "5616", "840524"].join("");

  var PRICING = {
    1: {
      hint: "Plan para <strong>1 dispositivo</strong>: úsalo en tu Móvil, Tablet o Android TV.",
      mensual: { price: "$59", sub: "30 días · Sin renovación automática" },
      trimestral: { price: "$159", sub: "$53 al mes · Ahorras $18 MXN" },
      semestral: { price: "$299", sub: "$50 al mes · Ahorras $55 MXN" },
      anual: { price: "$549", sub: "$46 al mes · Ahorras $159 MXN" }
    },
    2: {
      hint: "Plan para <strong>2 dispositivos simultáneos</strong>: combínalos como quieras entre Móvil, Tablet y Android TV.",
      mensual: { price: "$89", sub: "30 días · Sin renovación automática" },
      trimestral: { price: "$239", sub: "$80 al mes · Ahorras $28 MXN" },
      semestral: { price: "$449", sub: "$75 al mes · Ahorras $85 MXN" },
      anual: { price: "$799", sub: "$67 al mes · Ahorras $269 MXN" }
    },
    3: {
      hint: "Plan familiar para <strong>3 dispositivos simultáneos</strong>: comparte entre Móviles, Tablets y Android TV.",
      mensual: { price: "$119", sub: "30 días · Sin renovación automática" },
      trimestral: { price: "$319", sub: "$106 al mes · Ahorras $38 MXN" },
      semestral: { price: "$599", sub: "$100 al mes · Ahorras $115 MXN" },
      anual: { price: "$1,049", sub: "$87 al mes · Ahorras $379 MXN" }
    }
  };

  var PERIOD_LABELS = {
    mensual: "Mensual (30 días)",
    trimestral: "Trimestral (90 días)",
    semestral: "Semestral (180 días)",
    anual: "Anual (365 días)"
  };

  var selectedDevices = 2;

  function openWhatsApp(message) {
    var url = "https://wa.me/" + WHATSAPP_TARGET + "?text=" + encodeURIComponent(message);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function updatePricingUi(deviceCount) {
    selectedDevices = deviceCount;
    var plan = PRICING[deviceCount] || PRICING[2];

    var hintEl = document.getElementById("devicesHint");
    if (hintEl) hintEl.innerHTML = plan.hint;

    document.querySelectorAll(".switcher-btn").forEach(function (btn) {
      var isCurrent = Number(btn.getAttribute("data-devices")) === deviceCount;
      btn.classList.toggle("is-active", isCurrent);
      btn.setAttribute("aria-selected", isCurrent ? "true" : "false");
    });

    ["mensual", "trimestral", "semestral", "anual"].forEach(function (period) {
      var priceEl = document.querySelector('[data-price="' + period + '"]');
      var subEl = document.querySelector('[data-sub="' + period + '"]');
      if (priceEl && plan[period]) {
        priceEl.innerHTML = plan[period].price + " <span>MXN</span>";
      }
      if (subEl && plan[period]) {
        subEl.textContent = plan[period].sub;
      }
    });
  }

  function cleanVersion(tag) {
    return String(tag || "")
      .replace(/^v/i, "")
      .split("-")[0] || "4.4";
  }

  function formatMb(bytes) {
    if (!bytes || bytes <= 0) return "";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function syncLatestApksFromGitHub() {
    fetch(REPO_RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" }
    })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (releases) {
        if (!Array.isArray(releases)) return;

        var latestMobile = null;
        var latestTv = null;

        for (var i = 0; i < releases.length; i++) {
          var rel = releases[i];
          if (!rel || rel.draft || !Array.isArray(rel.assets)) continue;
          var tagLow = String(rel.tag_name || "").toLowerCase();
          var apkAsset = rel.assets.find(function (a) {
            return a && typeof a.name === "string" && a.name.toLowerCase().endsWith(".apk");
          });
          if (!apkAsset || !apkAsset.browser_download_url) continue;

          if (!latestMobile && (tagLow.indexOf("movil") !== -1 || tagLow.indexOf("mobile") !== -1)) {
            latestMobile = { tag: rel.tag_name, asset: apkAsset };
          }
          if (!latestTv && (tagLow.indexOf("-tv") !== -1 || tagLow.endsWith("tv"))) {
            latestTv = { tag: rel.tag_name, asset: apkAsset };
          }
          if (latestMobile && latestTv) break;
        }

        if (latestMobile) {
          var vMob = cleanVersion(latestMobile.tag);
          var sMob = formatMb(latestMobile.asset.size);
          var btnMob = document.getElementById("btnDownloadMobile");
          var metaMob = document.getElementById("metaMobile");
          if (btnMob) btnMob.href = latestMobile.asset.browser_download_url;
          if (metaMob) {
            metaMob.textContent = "Android 6 a 16+ · v" + vMob + (sMob ? " · " + sMob : "");
          }
        }

        if (latestTv) {
          var vTv = cleanVersion(latestTv.tag);
          var sTv = formatMb(latestTv.asset.size);
          var btnTv = document.getElementById("btnDownloadTv");
          var metaTv = document.getElementById("metaTv");
          if (btnTv) btnTv.href = latestTv.asset.browser_download_url;
          if (metaTv) {
            metaTv.textContent = "Android TV / Google TV / Fire TV · v" + vTv + (sTv ? " · " + sTv : "");
          }
        }

        var statusText = document.getElementById("releaseStatusText");
        if (statusText && (latestMobile || latestTv)) {
          var refVer = cleanVersion((latestMobile || latestTv).tag);
          statusText.textContent = "Última versión oficial v" + refVer + " sincronizada en vivo desde GitHub";
        }
      })
      .catch(function () {
        // Mantiene los enlaces directos v4.4 de respaldo si GitHub limita peticiones
      });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var yearEl = document.getElementById("currentYear");
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    // Menú móvil
    var menuToggle = document.getElementById("menuToggle");
    var mainNav = document.getElementById("mainNav");
    if (menuToggle && mainNav) {
      menuToggle.addEventListener("click", function () {
        var open = mainNav.classList.toggle("is-open");
        menuToggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      mainNav.querySelectorAll("a").forEach(function (link) {
        link.addEventListener("click", function () {
          mainNav.classList.remove("is-open");
          menuToggle.setAttribute("aria-expanded", "false");
        });
      });
    }

    // Selector de dispositivos en planes
    document.querySelectorAll(".switcher-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        updatePricingUi(Number(btn.getAttribute("data-devices")) || 2);
      });
    });

    // Botones "Solicitar por WhatsApp" de cada plan
    document.querySelectorAll(".plan-cta").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var period = btn.getAttribute("data-period") || "trimestral";
        var planObj = PRICING[selectedDevices] && PRICING[selectedDevices][period];
        var priceTxt = planObj ? planObj.price + " MXN" : "";
        var devLabel = selectedDevices === 1 ? "1 dispositivo" : selectedDevices + " dispositivos";
        var msg =
          "Hola, quiero activar Velox Play VIP — Plan " +
          (PERIOD_LABELS[period] || period) +
          " para " +
          devLabel +
          (priceTxt ? " (" + priceTxt + ")" : "") +
          ".";
        openWhatsApp(msg);
      });
    });

    // Contacto directo WhatsApp
    var btnWa = document.getElementById("btnWhatsappDirect");
    if (btnWa) {
      btnWa.addEventListener("click", function () {
        openWhatsApp("Hola, quiero información y soporte de Velox Play (Móvil / Android TV).");
      });
    }

    // Modal de Seguridad y Privacidad
    var modal = document.getElementById("privacyModal");
    var btnOpenPrivacy = document.getElementById("btnPrivacyFooter");
    var btnClosePrivacy = document.getElementById("btnClosePrivacy");
    var btnAcceptPrivacy = document.getElementById("btnAcceptPrivacy");

    function closeModal() {
      if (modal) modal.hidden = true;
    }

    if (btnOpenPrivacy && modal) {
      btnOpenPrivacy.addEventListener("click", function () {
        modal.hidden = false;
      });
    }
    if (btnClosePrivacy) btnClosePrivacy.addEventListener("click", closeModal);
    if (btnAcceptPrivacy) btnAcceptPrivacy.addEventListener("click", closeModal);
    if (modal) {
      modal.addEventListener("click", function (ev) {
        if (ev.target === modal) closeModal();
      });
    }

    updatePricingUi(2);
    syncLatestApksFromGitHub();
  });
})();
