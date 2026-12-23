/**
 * ==============================================================================
 * SHINEMART SEASONAL THEME ENGINE (js/seasonal-theme.js)
 * Shared between index.html (Storefront) and admin.html (Live Preview).
 * Themes: default, ramadhan, natal, kemerdekaan
 * Persisted via Supabase table `store_settings` (id: 'website_theme')
 * ==============================================================================
 */
(function (global) {
  "use strict";

  const CACHE_KEY = "shinemart_website_theme_v1";

  const PRESETS = {
    default: {
      id: "default",
      label: "Default Shinemart",
      shortLabel: "Default",
      desc: "Warna Cyan Sky & Hot Pink asli tanpa efek musiman.",
      swatch: ["#38b6ff", "#ff66c4"],
      bodyClass: "",
      noticeBadge: "INFO TOKO",
      noticeText: "⚡ Buka Setiap Hari 07.00 - 22.00 WIB | Pesan Multi-Item via WhatsApp dikirim cepat!",
      noticeGradient: "linear-gradient(90deg, #38b6ff 0%, #ff66c4 100%)",
      primary: "#0077d6",
      accent: "#ff66c4",
      surfaceBg: "#f8fafc",
      headerBg: "rgba(255, 255, 255, 0.94)",
      headerBorder: "rgba(226, 232, 240, 0.8)",
      heroGradient: "linear-gradient(125deg, #071e46 0%, #0284c7 58%, #38b6ff 100%)",
      heroTitle: "Belanja Harian Hemat & Lengkap",
      particleLabel: "Tanpa Efek Partikel",
      hasFireworks: false
    },
    ramadhan: {
      id: "ramadhan",
      label: "Ramadhan & Idul Fitri",
      shortLabel: "Ramadhan",
      desc: "Hijau zamrud & emas, lentera bergoyang, kilau bintang emas.",
      swatch: ["#047857", "#d97706"],
      bodyClass: "theme-ramadhan",
      noticeBadge: "RAMADHAN KAREEM",
      noticeText: "🌙 Marhaban ya Ramadhan! Promo Sahur, Takjil & Parsel Lebaran hemat di Shinemart.",
      noticeGradient: "linear-gradient(90deg, #064e3b 0%, #047857 55%, #b45309 100%)",
      primary: "#047857",
      accent: "#d97706",
      surfaceBg: "#f2f9f5",
      headerBg: "rgba(255, 253, 246, 0.95)",
      headerBorder: "#a7f3d0",
      heroGradient: "linear-gradient(125deg, #022c22 0%, #047857 58%, #d97706 100%)",
      heroTitle: "Berkah Ramadhan, Belanja Hemat!",
      particleLabel: "Kilau Bintang Emas",
      hasFireworks: false
    },
    natal: {
      id: "natal",
      label: "Natal & Tahun Baru",
      shortLabel: "Natal",
      desc: "Garland lampu Natal kelap-kelip, salju turun & kembang api.",
      swatch: ["#b91c1c", "#15803d"],
      bodyClass: "theme-natal",
      noticeBadge: "NATAL & TAHUN BARU",
      noticeText: "🎄 Selamat Natal & Tahun Baru! Promo Pesta Frozen, Minuman & Perawatan Diskon s/d 25%.",
      noticeGradient: "linear-gradient(90deg, #7f1d1d 0%, #b91c1c 48%, #15803d 100%)",
      primary: "#b91c1c",
      accent: "#15803d",
      surfaceBg: "#f4f7fb",
      headerBg: "rgba(255, 255, 255, 0.95)",
      headerBorder: "#fecaca",
      heroGradient: "linear-gradient(125deg, #450a0a 0%, #b91c1c 52%, #15803d 100%)",
      heroTitle: "Pesta Natal & Tahun Baru Hemat!",
      particleLabel: "Salju Turun",
      hasFireworks: true
    },
    kemerdekaan: {
      id: "kemerdekaan",
      label: "Kemerdekaan RI",
      shortLabel: "17 Agustus",
      desc: "Merah-Putih, bunting bendera segitiga & konfeti melayang.",
      swatch: ["#dc2626", "#f8fafc"],
      bodyClass: "theme-kemerdekaan",
      noticeBadge: "DIRGAHAYU RI",
      noticeText: "🇮🇩 Merdeka! Semarak 17 Agustus: Promo Serba Hemat & Tebus Murah di Shinemart.",
      noticeGradient: "linear-gradient(90deg, #991b1b 0%, #dc2626 60%, #b91c1c 100%)",
      primary: "#dc2626",
      accent: "#b45309",
      surfaceBg: "#fdf6f6",
      headerBg: "rgba(255, 255, 255, 0.96)",
      headerBorder: "#fca5a5",
      heroGradient: "linear-gradient(125deg, #7f1d1d 0%, #dc2626 55%, #f59e0b 100%)",
      heroTitle: "Belanja Merdeka, Harga Hemat!",
      particleLabel: "Konfeti Merah-Putih",
      hasFireworks: false
    }
  };

  const VALID_INTENSITIES = ["low", "medium", "high"];

  function normalizeConfig(raw) {
    let parsed = raw;
    if (typeof raw === "string") {
      try {
        parsed = JSON.parse(raw);
      } catch (_) {
        parsed = {};
      }
    }
    if (!parsed || typeof parsed !== "object") parsed = {};

    const theme = PRESETS[parsed.theme] ? parsed.theme : "default";
    const intensity = VALID_INTENSITIES.includes(parsed.intensity) ? parsed.intensity : "medium";

    return {
      theme: theme,
      intensity: intensity,
      enable_particles: parsed.enable_particles !== false,
      enable_ornaments: parsed.enable_ornaments !== false,
      enable_fireworks: parsed.enable_fireworks !== false,
      notice_badge: typeof parsed.notice_badge === "string" ? parsed.notice_badge.trim() : "",
      notice_text: typeof parsed.notice_text === "string" ? parsed.notice_text.trim() : "",
      start_date: typeof parsed.start_date === "string" ? parsed.start_date.trim() : "",
      end_date: typeof parsed.end_date === "string" ? parsed.end_date.trim() : ""
    };
  }

  function getTodayLocalDateStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function isWithinSchedule(cfg) {
    if (!cfg || (!cfg.start_date && !cfg.end_date)) return true;
    const today = getTodayLocalDateStr();
    if (cfg.start_date && today < cfg.start_date) return false;
    if (cfg.end_date && today > cfg.end_date) return false;
    return true;
  }

  function getEffectiveThemeId(cfg) {
    if (!cfg || !PRESETS[cfg.theme] || cfg.theme === "default") return "default";
    return isWithinSchedule(cfg) ? cfg.theme : "default";
  }

  function renderOrnamentsMarkup(themeId, isMobile) {
    if (themeId === "natal") {
      const bulbColors = ["#fde047", "#ef4444", "#38b6ff", "#fb923c", "#ffffff"];
      const count = isMobile ? 10 : 22;
      let bulbs = "";
      for (let i = 0; i < count; i++) {
        const x = 24 + (i * (1152 / count));
        const sag = Math.sin(((i % 4) / 3) * Math.PI) * 14;
        const color = bulbColors[i % bulbColors.length];
        const cls = i % 2 === 0 ? "seasonal-bulb-a" : "seasonal-bulb-b";
        bulbs += `<circle cx="${x.toFixed(1)}" cy="${(16 + sag).toFixed(1)}" r="5" fill="${color}" style="color:${color}" class="${cls}"/>`;
      }
      return `
        <svg viewBox="0 0 1200 68" preserveAspectRatio="none" class="w-full h-11 sm:h-14 block">
          <path d="M0 10 Q150 38 300 10 Q450 38 600 10 Q750 38 900 10 Q1050 38 1200 10" fill="none" stroke="#14532d" stroke-width="11" stroke-linecap="round" opacity="0.9"/>
          <path d="M0 10 Q150 38 300 10 Q450 38 600 10 Q750 38 900 10 Q1050 38 1200 10" fill="none" stroke="#16a34a" stroke-width="4.5" stroke-dasharray="10 8" stroke-linecap="round"/>
          ${bulbs}
        </svg>
      `;
    }

    if (themeId === "ramadhan") {
      return `
        <div class="flex justify-between px-3 sm:px-8 w-full max-w-7xl mx-auto">
          <svg class="seasonal-sway-a w-10 h-16 sm:w-12 sm:h-20 drop-shadow-md" viewBox="0 0 48 80">
            <line x1="24" y1="0" x2="24" y2="22" stroke="#d97706" stroke-width="2"/>
            <path d="M18 22 L30 22 L34 30 L14 30 Z" fill="#b45309"/>
            <rect x="14" y="30" width="20" height="24" rx="4" fill="#065f46" stroke="#fbbf24" stroke-width="2"/>
            <rect x="19" y="34" width="10" height="16" rx="2" fill="#fde68a" opacity="0.92"/>
            <path d="M14 54 L34 54 L24 66 Z" fill="#d97706"/>
            <circle cx="24" cy="69" r="2.5" fill="#fbbf24"/>
          </svg>
          <svg class="seasonal-sway-b w-11 h-16 sm:w-14 sm:h-20 drop-shadow-md" viewBox="0 0 56 80">
            <line x1="28" y1="0" x2="28" y2="18" stroke="#d97706" stroke-width="2"/>
            <path d="M36 22 A16 16 0 1 0 36 52 A12.5 12.5 0 1 1 36 22 Z" fill="#fbbf24" stroke="#b45309" stroke-width="1"/>
            <polygon points="36,30 37.6,34.8 42.6,34.8 38.5,37.8 40,42.5 36,39.6 32,42.5 33.5,37.8 29.4,34.8 34.4,34.8" fill="#fef08a"/>
          </svg>
        </div>
      `;
    }

    if (themeId === "kemerdekaan") {
      const count = isMobile ? 12 : 26;
      const step = 1200 / count;
      let flags = "";
      for (let i = 0; i < count; i++) {
        const x1 = i * step + 2;
        const x2 = (i + 1) * step - 2;
        const xm = (x1 + x2) / 2;
        const fill = i % 2 === 0 ? "#dc2626" : "#ffffff";
        const stroke = i % 2 === 0 ? "#991b1b" : "#cbd5e1";
        flags += `<polygon points="${x1},4 ${x2},4 ${xm},28" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
      }
      return `
        <svg viewBox="0 0 1200 34" preserveAspectRatio="none" class="w-full h-7 sm:h-9 block seasonal-wave drop-shadow-sm">
          <line x1="0" y1="4" x2="1200" y2="4" stroke="#991b1b" stroke-width="2.5"/>
          ${flags}
        </svg>
      `;
    }

    return "";
  }

  function createCanvasController(canvasEl) {
    if (!canvasEl || !canvasEl.getContext) {
      return { start: function () {}, stop: function () {} };
    }

    const ctx = canvasEl.getContext("2d");
    let rafId = null;
    let activeCfg = null;
    let particles = [];
    let fireworks = [];
    let frame = 0;
    let width = 0;
    let height = 0;
    let resizeObserver = null;
    const isFixed = getComputedStyle(canvasEl).position === "fixed";

    function prefersReducedMotion() {
      return Boolean(
        global.matchMedia &&
        global.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    }

    function measure() {
      const rect = isFixed
        ? { width: global.innerWidth || 1280, height: global.innerHeight || 720 }
        : (canvasEl.parentElement ? canvasEl.parentElement.getBoundingClientRect() : canvasEl.getBoundingClientRect());
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvasEl.width = Math.round(width * dpr);
      canvasEl.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function getTargetCount(cfg) {
      if (!cfg || !cfg.enable_particles || cfg.theme === "default") return 0;
      const mult = cfg.intensity === "low" ? 0.55 : cfg.intensity === "high" ? 1.45 : 1;
      const mobileMult = width < 768 ? 0.55 : 1;
      if (cfg.theme === "natal") return Math.round(52 * mult * mobileMult);
      if (cfg.theme === "ramadhan") return Math.round(34 * mult * mobileMult);
      if (cfg.theme === "kemerdekaan") return Math.round(38 * mult * mobileMult);
      return 0;
    }

    function makeParticle(theme, randomY) {
      if (theme === "natal") {
        const isCrystal = Math.random() < 0.28;
        return {
          type: "snow",
          x: Math.random() * width,
          y: randomY ? Math.random() * height : -12,
          r: isCrystal ? 5 + Math.random() * 4 : 2 + Math.random() * 3.6,
          vx: (Math.random() - 0.5) * 0.45,
          vy: 0.65 + Math.random() * 1.15,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 0.02,
          alpha: 0.55 + Math.random() * 0.4,
          isCrystal: isCrystal
        };
      }
      if (theme === "ramadhan") {
        const colors = ["#fde047", "#f59e0b", "#fef3c7", "#34d399"];
        return {
          type: "star",
          x: Math.random() * width,
          y: randomY ? Math.random() * height : height + 10,
          r: 2.5 + Math.random() * 3.8,
          vx: (Math.random() - 0.5) * 0.26,
          vy: -(0.3 + Math.random() * 0.52),
          phase: Math.random() * Math.PI * 2,
          color: colors[Math.floor(Math.random() * colors.length)],
          isSparkle: Math.random() < 0.55
        };
      }
      if (theme === "kemerdekaan") {
        const colors = ["#dc2626", "#ef4444", "#ffffff", "#facc15"];
        return {
          type: "confetti",
          x: Math.random() * width,
          y: randomY ? Math.random() * height : -14,
          w: 6 + Math.random() * 5,
          h: 4 + Math.random() * 4,
          vx: (Math.random() - 0.3) * 0.85,
          vy: 1.0 + Math.random() * 1.3,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.09,
          color: colors[Math.floor(Math.random() * colors.length)]
        };
      }
      return null;
    }

    function spawnFireworkBurst(intensity) {
      const cx = width * (0.15 + Math.random() * 0.7);
      const cy = height * (0.12 + Math.random() * 0.32);
      const palette = ["#fde047", "#ff66c4", "#38b6ff", "#ffffff", "#fb923c"];
      const color = palette[Math.floor(Math.random() * palette.length)];
      const count = intensity === "high" ? 26 : intensity === "low" ? 14 : 20;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
        const speed = 1.15 + Math.random() * 2.1;
        fireworks.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          decay: 0.014 + Math.random() * 0.012,
          color: color,
          r: 2 + Math.random() * 1.4
        });
      }
    }

    function drawCrystal(x, y, r, rot, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = "rgba(255,255,255," + alpha + ")";
      ctx.shadowColor = "rgba(56,182,255,0.45)";
      ctx.shadowBlur = 4;
      ctx.lineWidth = 1.25;
      ctx.lineCap = "round";
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(-r * 0.28, -r * 0.78);
        ctx.moveTo(0, -r * 0.55);
        ctx.lineTo(r * 0.28, -r * 0.78);
        ctx.stroke();
        ctx.rotate(Math.PI / 3);
      }
      ctx.restore();
    }

    function drawStar(x, y, r, color, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.4);
      ctx.quadraticCurveTo(r * 0.15, -r * 0.15, r * 1.4, 0);
      ctx.quadraticCurveTo(r * 0.15, r * 0.15, 0, r * 1.4);
      ctx.quadraticCurveTo(-r * 0.15, r * 0.15, -r * 1.4, 0);
      ctx.quadraticCurveTo(-r * 0.15, -r * 0.15, 0, -r * 1.4);
      ctx.fill();
      ctx.restore();
    }

    function tick() {
      if (!activeCfg || activeCfg.theme === "default") return;
      if (document.hidden) {
        rafId = global.requestAnimationFrame(tick);
        return;
      }

      ctx.clearRect(0, 0, width, height);
      frame++;

      if (activeCfg.enable_particles) {
        const target = getTargetCount(activeCfg);
        while (particles.length < target) {
          const p = makeParticle(activeCfg.theme, false);
          if (p) particles.push(p);
        }
        if (particles.length > target) particles.length = target;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (p.type === "snow") {
            p.x += p.vx + Math.sin(frame * 0.02 + p.phase) * 0.45;
            p.y += p.vy;
            p.rot += p.vrot;
            if (p.y > height + 14) { p.y = -12; p.x = Math.random() * width; }
            if (p.x > width + 14) p.x = -12;
            if (p.x < -14) p.x = width + 12;
            if (p.isCrystal) {
              drawCrystal(p.x, p.y, p.r, p.rot, p.alpha);
            } else {
              ctx.save();
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
              ctx.fillStyle = "rgba(255,255,255," + p.alpha + ")";
              ctx.shadowColor = "rgba(148,163,184,0.45)";
              ctx.shadowBlur = 4;
              ctx.fill();
              ctx.restore();
            }
          } else if (p.type === "star") {
            p.x += p.vx + Math.sin(frame * 0.018 + p.phase) * 0.25;
            p.y += p.vy;
            const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(frame * 0.035 + p.phase));
            if (p.y < -12) { p.y = height + 10; p.x = Math.random() * width; }
            if (p.isSparkle) {
              drawStar(p.x, p.y, p.r, p.color, twinkle);
            } else {
              ctx.save();
              ctx.globalAlpha = twinkle * 0.85;
              ctx.fillStyle = p.color;
              ctx.shadowColor = p.color;
              ctx.shadowBlur = 6;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.r * 0.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          } else if (p.type === "confetti") {
            p.x += p.vx + Math.sin(frame * 0.03 + p.phase) * 0.6;
            p.y += p.vy;
            p.rot += p.vrot;
            if (p.y > height + 16) { p.y = -14; p.x = Math.random() * width; }
            if (p.x > width + 16) p.x = -12;
            if (p.x < -16) p.x = width + 12;
            const flip = Math.cos(frame * 0.06 + p.phase);
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.scale(1, Math.max(0.25, Math.abs(flip)));
            ctx.fillStyle = p.color;
            ctx.strokeStyle = "rgba(15,23,42,0.12)";
            ctx.lineWidth = 0.8;
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            if (p.color === "#ffffff") ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);
            ctx.restore();
          }
        }
      }

      if (activeCfg.theme === "natal" && activeCfg.enable_fireworks) {
        const interval = activeCfg.intensity === "high" ? 80 : activeCfg.intensity === "low" ? 165 : 120;
        if (frame % interval === 24) spawnFireworkBurst(activeCfg.intensity);
      }

      for (let i = fireworks.length - 1; i >= 0; i--) {
        const f = fireworks[i];
        f.x += f.vx;
        f.y += f.vy;
        f.vy += 0.035;
        f.life -= f.decay;
        if (f.life <= 0) {
          fireworks.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = f.life;
        ctx.fillStyle = f.color;
        ctx.shadowColor = f.color;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafId = global.requestAnimationFrame(tick);
    }

    function onResize() {
      if (activeCfg) measure();
    }

    function stop() {
      if (rafId !== null) {
        global.cancelAnimationFrame(rafId);
        rafId = null;
      }
      activeCfg = null;
      particles = [];
      fireworks = [];
      if (width > 0 && height > 0) {
        ctx.clearRect(0, 0, width, height);
      }
      global.removeEventListener("resize", onResize);
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
    }

    function start(rawCfg) {
      const cfg = normalizeConfig(rawCfg);
      stop();

      const hasFx =
        cfg.theme !== "default" &&
        !prefersReducedMotion() &&
        (cfg.enable_particles || (cfg.theme === "natal" && cfg.enable_fireworks));

      if (!hasFx) return;

      activeCfg = cfg;
      measure();

      if (cfg.enable_particles) {
        const target = getTargetCount(cfg);
        for (let i = 0; i < target; i++) {
          const p = makeParticle(cfg.theme, true);
          if (p) particles.push(p);
        }
      }

      global.addEventListener("resize", onResize);
      if (!isFixed && typeof ResizeObserver !== "undefined" && canvasEl.parentElement) {
        resizeObserver = new ResizeObserver(onResize);
        resizeObserver.observe(canvasEl.parentElement);
      }

      rafId = global.requestAnimationFrame(tick);
    }

    return { start: start, stop: stop };
  }

  let storefrontCanvasCtrl = null;
  let storefrontLastCfg = null;
  let storefrontResizeBound = false;

  function applyToStorefront(rawCfg) {
    const cfg = normalizeConfig(rawCfg);
    const effectiveThemeId = getEffectiveThemeId(cfg);
    const preset = PRESETS[effectiveThemeId];
    storefrontLastCfg = cfg;

    // Update body theme class
    document.body.classList.remove("theme-ramadhan", "theme-natal", "theme-kemerdekaan");
    if (preset.bodyClass) {
      document.body.classList.add(preset.bodyClass);
    }

    // Update Top Notice Bar text & badge
    const noticeBadge = document.getElementById("topNoticeBadge");
    const noticeText = document.getElementById("topNoticeText");
    if (noticeBadge) {
      noticeBadge.textContent = (effectiveThemeId !== "default" && cfg.notice_badge)
        ? cfg.notice_badge
        : preset.noticeBadge;
    }
    if (noticeText) {
      noticeText.textContent = (effectiveThemeId !== "default" && cfg.notice_text)
        ? cfg.notice_text
        : preset.noticeText;
    }

    // Update Hanging Header Ornaments
    const ornamentEl = document.getElementById("seasonalOrnamentsLayer");
    if (ornamentEl) {
      const isMobile = (global.innerWidth || 1280) < 640;
      if (effectiveThemeId !== "default" && cfg.enable_ornaments) {
        ornamentEl.innerHTML = renderOrnamentsMarkup(effectiveThemeId, isMobile);
      } else {
        ornamentEl.innerHTML = "";
      }
    }

    // Start / stop particle canvas
    const canvasEl = document.getElementById("seasonalFxCanvas");
    if (canvasEl) {
      if (!storefrontCanvasCtrl) {
        storefrontCanvasCtrl = createCanvasController(canvasEl);
      }
      if (effectiveThemeId !== "default") {
        storefrontCanvasCtrl.start(Object.assign({}, cfg, { theme: effectiveThemeId }));
      } else {
        storefrontCanvasCtrl.stop();
      }
    }

    if (!storefrontResizeBound) {
      storefrontResizeBound = true;
      let resizeTimer = null;
      global.addEventListener("resize", function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
          if (storefrontLastCfg) applyToStorefront(storefrontLastCfg);
        }, 200);
      });
    }
  }

  global.ShinemartSeasonalTheme = {
    CACHE_KEY: CACHE_KEY,
    PRESETS: PRESETS,
    normalizeConfig: normalizeConfig,
    isWithinSchedule: isWithinSchedule,
    getEffectiveThemeId: getEffectiveThemeId,
    renderOrnamentsMarkup: renderOrnamentsMarkup,
    createCanvasController: createCanvasController,
    applyToStorefront: applyToStorefront
  };
})(window);
