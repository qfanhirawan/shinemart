/**
 * ==============================================================================
 * SHINEMART DIGITAL CATALOG - VISITOR SCRIPT (app.js)
 * Khusus untuk Halaman Pengunjung (index.html):
 * 1. Fetch data katalog dinamis dari Google Sheets (doGet) dengan fallback offline
 * 2. Render katalog produk, pencarian real-time, dan filter kategori
 * 3. Keranjang belanja sementara (Multi-Item Cart) via LocalStorage
 * 4. Checkout multi-item dengan tautan terformat rapi ke WhatsApp Kasir
 * ==============================================================================
 */

// Konfigurasi Database Supabase Katalog (Foto, Banner, Section, Orders)
const DEFAULT_SUPABASE_URL = "https://amuqgtdyecgdxclqwanj.supabase.co"; 
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_G-am3ojwBmpNqbZDi5qciA_6fn37rX9"; 

// Konfigurasi Read-Only Live Feed POS (Harga, Stok, & Promo Cabang Utama CAB-01)
const POS_SUPABASE_URL = "https://sspafsuypniwbzzbvlfq.supabase.co";
const POS_SUPABASE_ANON_KEY = "sb_publishable_hL83Qf1Ogcp34whnRWpzgw_kyuqxxbx";
const POS_BRANCH_CODE = "CAB-01";
const POS_FEED_CACHE_KEY = "shinemart_pos_catalog_feed_v2";
const POS_FEED_CACHE_TTL_MS = 2 * 60 * 1000; // 2 menit

const LOCAL_STORAGE_KEY = "shinemart_products_data";
const CART_STORAGE_KEY = "shinemart_shopping_cart";
const STORE_WA_NUMBER = "6285198963411"; // Nomor WhatsApp Kasir (+62 851-9896-3411)

let posSupabaseClientInstance = null;
let posLiveIndex = null;
let lastRawCatalogRows = [];

// Helper Supabase Client Katalog
function getSupabaseClient() {
  const url = localStorage.getItem("shinemart_supabase_url") || DEFAULT_SUPABASE_URL;
  const key = localStorage.getItem("shinemart_supabase_anon_key") || DEFAULT_SUPABASE_ANON_KEY;
  if (typeof supabase !== "undefined" && url && key && !url.includes("xyzcompany")) {
    try {
      return supabase.createClient(url, key);
    } catch (e) {
      console.warn("Inisialisasi Supabase client gagal:", e);
      return null;
    }
  }
  return null;
}

// Helper Supabase Client POS (Read-Only, tanpa persistSession agar tidak bentrok dengan Auth Katalog)
function getPosSupabaseClient() {
  if (posSupabaseClientInstance) return posSupabaseClientInstance;
  if (typeof supabase !== "undefined" && POS_SUPABASE_URL && POS_SUPABASE_ANON_KEY) {
    try {
      posSupabaseClientInstance = supabase.createClient(POS_SUPABASE_URL, POS_SUPABASE_ANON_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        }
      });
      return posSupabaseClientInstance;
    } catch (e) {
      console.warn("Inisialisasi POS Supabase client gagal:", e);
      return null;
    }
  }
  return null;
}

function normalizePosKey(val) {
  return String(val || "").trim().toLowerCase().replace(/\s+/g, "");
}

function buildPosProductIndex(posRows) {
  const byBarcode = new Map();
  const bySku = new Map();
  const rows = Array.isArray(posRows) ? posRows : [];
  if (rows.length === 0) {
    return { byBarcode, bySku, rows: [], count: 0 };
  }

  for (const prod of rows) {
    if (!prod || typeof prod !== "object") continue;
    const units = Array.isArray(prod.units) ? prod.units : [];
    const baseUnit =
      units.find((u) => Math.abs(Number(u.conversion_qty || 1) - 1) < 0.0001) ||
      units[0] || {
        unit_name: prod.base_unit_name || "Pcs",
        barcode: prod.base_barcode || "",
        conversion_qty: 1,
        selling_price: prod.base_selling_price || 0,
        price_tiers: []
      };

    const skuKey = normalizePosKey(prod.sku);
    if (skuKey && !bySku.has(skuKey)) {
      bySku.set(skuKey, { product: prod, unit: baseUnit });
    }

    const baseBcKey = normalizePosKey(prod.base_barcode);
    if (baseBcKey && !byBarcode.has(baseBcKey)) {
      byBarcode.set(baseBcKey, { product: prod, unit: baseUnit });
    }

    for (const u of units) {
      const uBcKey = normalizePosKey(u.barcode);
      if (uBcKey && !byBarcode.has(uBcKey)) {
        byBarcode.set(uBcKey, { product: prod, unit: u });
      }
    }
  }

  return { byBarcode, bySku, rows, count: rows.length };
}

function readCachedPosFeed(allowExpired = false) {
  try {
    const raw = localStorage.getItem(POS_FEED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows) || parsed.branch !== POS_BRANCH_CODE) {
      return null;
    }
    const age = Date.now() - Number(parsed.fetchedAt || 0);
    if (!allowExpired && age > POS_FEED_CACHE_TTL_MS) {
      return null;
    }
    return parsed.rows;
  } catch {
    return null;
  }
}

async function fetchPosLiveCatalogFeed(forceRefresh = false) {
  if (!forceRefresh) {
    const fresh = readCachedPosFeed(false);
    if (fresh && fresh.length > 0) {
      return fresh;
    }
  }

  const posClient = getPosSupabaseClient();
  if (!posClient) {
    return readCachedPosFeed(true) || [];
  }

  try {
    const { data, error } = await posClient.rpc("wp_rpc_public_catalog_list", {
      p_branch_code: POS_BRANCH_CODE
    });
    if (error) throw error;
    const rows = Array.isArray(data) ? data : [];
    try {
      localStorage.setItem(
        POS_FEED_CACHE_KEY,
        JSON.stringify({
          branch: POS_BRANCH_CODE,
          fetchedAt: Date.now(),
          rows
        })
      );
    } catch {
      // Abaikan jika kuota localStorage penuh
    }
    return rows;
  } catch (err) {
    console.warn("[POS Feed] Gagal memuat feed live POS CAB-01, memakai cache/data katalog:", err);
    return readCachedPosFeed(true) || [];
  }
}

/**
 * Otomatis mengonversi URL Google Drive standar / share link
 * menjadi Direct Image URL agar dapat dirender oleh tag <img> di browser.
 */
function formatGoogleDriveImageUrl(url) {
  if (!url || typeof url !== "string") return "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  const trimmed = url.trim();

  // Pola 1: drive.google.com/file/d/FILE_ID/view...
  let match = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }

  // Pola 2: drive.google.com/open?id=FILE_ID atau uc?id=FILE_ID
  match = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }

  // Pola 3: drive.google.com/uc?export=view&id=FILE_ID
  match = trimmed.match(/drive\.google\.com\/uc\?.*id=([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }

  return trimmed;
}

/**
 * Parse tanggal/jam lokal promo (format: YYYY-MM-DD atau YYYY-MM-DDTHH:MM)
 */
function parsePromoDateBoundary(rawStr, isEnd) {
  if (!rawStr || typeof rawStr !== "string") return null;
  const trimmed = rawStr.trim();
  if (!trimmed) return null;

  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hasTime = m[4] !== undefined;
  const hour = hasTime ? Number(m[4]) : (isEnd ? 23 : 0);
  const minute = hasTime ? Number(m[5]) : (isEnd ? 59 : 0);
  const second = isEnd ? 59 : 0;
  const ms = isEnd ? 999 : 0;

  const dt = new Date(year, month, day, hour, minute, second, ms);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

/**
 * Membersihkan sisa tag lama [PROMO:...] dari kolom stock katalog.
 * Semua promo harga produk sekarang 100% berasal dari live feed POS CAB-01.
 */
function parsePromo(stockStr) {
  if (!stockStr || typeof stockStr !== "string") {
    return { cleanStock: stockStr || "Ready", promo: null };
  }
  const cleanStock = stockStr.replace(/\[PROMO:[^\]]*\]/gi, "").trim() || "Ready";
  return { cleanStock: cleanStock, promo: null };
}

/**
 * Hitung kalkulasi promo (harga asli, diskon, harga akhir, label)
 */
function getPromoDetails(originalPrice, promo) {
  const basePrice = Number(originalPrice) || 0;
  if (!promo || !promo.type || promo.type === "none") {
    return {
      hasPromo: false,
      promoType: "none",
      promoValue: 0,
      finalPrice: basePrice,
      originalPrice: basePrice,
      discountAmount: 0,
      label: ""
    };
  }
  let finalPrice = basePrice;
  let discountAmount = 0;
  let label = "";

  if (promo.type === "percent") {
    const percent = Math.min(Math.max(Number(promo.value) || 0, 1), 99);
    discountAmount = Math.round((basePrice * percent) / 100);
    finalPrice = Math.max(0, basePrice - discountAmount);
    label = `Diskon ${percent}%`;
  } else if (promo.type === "nominal") {
    discountAmount = Math.min(basePrice, Number(promo.value) || 0);
    finalPrice = Math.max(0, basePrice - discountAmount);
    label = `Hemat ${formatRupiah(discountAmount)}`;
  } else if (promo.type === "b1g1") {
    finalPrice = basePrice;
    label = "Buy 1 Get 1";
  }

  return {
    hasPromo: true,
    promoType: promo.type,
    promoValue: promo.value,
    finalPrice: finalPrice,
    originalPrice: basePrice,
    discountAmount: discountAmount,
    label: label,
    shortBadge: label,
    appliesAtQty1: true,
    minQty: 1,
    promoUnitPrice: finalPrice,
    tiers: [],
    source: "catalog"
  };
}

function isPosTierActiveNow(tier, now = new Date()) {
  if (!tier || typeof tier !== "object") return false;
  if (tier.start_date) {
    const s = new Date(tier.start_date);
    if (!Number.isNaN(s.getTime()) && now < s) return false;
  }
  if (tier.end_date) {
    const e = new Date(tier.end_date);
    if (!Number.isNaN(e.getTime()) && now > e) return false;
  }
  return true;
}

function formatPosQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return "0";
  return num.toLocaleString("id-ID", { maximumFractionDigits: 2 });
}

function formatPosPromoEndDate(isoStr) {
  if (!isoStr) return "";
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function describePosPromoTier(tier, unitName = "Pcs") {
  const pType = String(tier.promo_type || "PRICE_TIER").trim().toUpperCase();
  const minQty = Number(tier.min_qty || 1);
  const unitLabel = unitName || "Pcs";
  const minSuffix = minQty > 1 ? ` (Min ${formatPosQty(minQty)} ${unitLabel})` : "";

  if (pType === "PERCENT_DISCOUNT") {
    const pct = Math.min(100, Math.max(0, Number(tier.discount_value || 0)));
    return `Diskon ${pct}%${minSuffix}`;
  }
  if (pType === "FIXED_DISCOUNT") {
    const off = Math.max(0, Number(tier.discount_value || 0));
    return `Potongan ${formatRupiah(off)}/${unitLabel}${minSuffix}`;
  }
  if (pType === "BUY_X_GET_Y") {
    const buyQty = minQty > 0 ? minQty : 1;
    const bonusQty = Math.max(0, Number(tier.bonus_qty || 0));
    if (buyQty === 1 && bonusQty === 1) return "Buy 1 Get 1";
    return `Buy ${formatPosQty(buyQty)} Get ${formatPosQty(bonusQty)} ${unitLabel} Gratis`;
  }
  const tierPrice = Math.max(0, Number(tier.unit_price || 0));
  if (minQty <= 1) {
    return `Harga Promo ${formatRupiah(tierPrice)}`;
  }
  return `Grosir ${formatRupiah(tierPrice)}/${unitLabel} (Min ${formatPosQty(minQty)})`;
}

function buildPosPromoDetails(basePrice, unitName, rawTiers) {
  const cleanBase = Number(basePrice) || 0;
  const cleanUnit = unitName || "Pcs";
  const now = new Date();
  const activeTiers = (Array.isArray(rawTiers) ? rawTiers : [])
    .filter((t) => isPosTierActiveNow(t, now))
    .sort((a, b) => Number(a.min_qty || 0) - Number(b.min_qty || 0));

  if (activeTiers.length === 0) {
    return {
      hasPromo: false,
      promoType: "none",
      promoValue: 0,
      finalPrice: cleanBase,
      originalPrice: cleanBase,
      discountAmount: 0,
      label: "",
      shortBadge: "",
      appliesAtQty1: false,
      minQty: 1,
      promoUnitPrice: cleanBase,
      unitName: cleanUnit,
      tiers: [],
      source: "pos"
    };
  }

  // Utamakan promo yang berlaku di qty 1 (harga terendah); jika tidak ada, ambil min_qty terendah
  const qty1Tiers = activeTiers.filter((t) => Number(t.min_qty || 0) <= 1);
  let primary = activeTiers[0];
  if (qty1Tiers.length > 0) {
    primary = qty1Tiers[0];
    let bestEffective = cleanBase;
    for (const t of qty1Tiers) {
      const pType = String(t.promo_type || "PRICE_TIER").trim().toUpperCase();
      let eff = cleanBase;
      if (pType === "PERCENT_DISCOUNT") {
        eff = Math.max(0, cleanBase - Math.round((cleanBase * Math.min(100, Math.max(0, Number(t.discount_value || 0)))) / 100));
      } else if (pType === "FIXED_DISCOUNT") {
        eff = Math.max(0, cleanBase - Math.min(cleanBase, Math.max(0, Number(t.discount_value || 0))));
      } else if (pType === "PRICE_TIER") {
        eff = Math.max(0, Number(t.unit_price || cleanBase));
      }
      if (eff < bestEffective || pType === "BUY_X_GET_Y") {
        if (eff < bestEffective) bestEffective = eff;
        primary = t;
      }
    }
  }

  const pType = String(primary.promo_type || "PRICE_TIER").trim().toUpperCase();
  const minQty = Math.max(0, Number(primary.min_qty || 1));

  if (pType === "PERCENT_DISCOUNT") {
    const pct = Math.min(100, Math.max(0, Number(primary.discount_value || 0)));
    const discountAmount = Math.round((cleanBase * pct) / 100);
    const promoUnitPrice = Math.max(0, cleanBase - discountAmount);
    const appliesAtQty1 = minQty <= 1 && discountAmount > 0;
    const label = appliesAtQty1
      ? `Diskon ${pct}%`
      : `Diskon ${pct}% (Min ${formatPosQty(minQty)} ${cleanUnit})`;
    return {
      hasPromo: pct > 0,
      promoType: "percent",
      promoValue: pct,
      finalPrice: appliesAtQty1 ? promoUnitPrice : cleanBase,
      originalPrice: cleanBase,
      discountAmount,
      label,
      shortBadge: appliesAtQty1 ? `Diskon ${pct}%` : `Diskon ${pct}% Min ${formatPosQty(minQty)}`,
      appliesAtQty1,
      minQty: minQty || 1,
      promoUnitPrice,
      unitName: cleanUnit,
      endDate: primary.end_date || "",
      tiers: activeTiers,
      source: "pos"
    };
  }

  if (pType === "FIXED_DISCOUNT") {
    const off = Math.max(0, Number(primary.discount_value || 0));
    const discountAmount = Math.min(cleanBase, off);
    const promoUnitPrice = Math.max(0, cleanBase - discountAmount);
    const appliesAtQty1 = minQty <= 1 && discountAmount > 0;
    const label = appliesAtQty1
      ? `Hemat ${formatRupiah(discountAmount)}`
      : `Potongan ${formatRupiah(discountAmount)} (Min ${formatPosQty(minQty)} ${cleanUnit})`;
    return {
      hasPromo: discountAmount > 0,
      promoType: "nominal",
      promoValue: discountAmount,
      finalPrice: appliesAtQty1 ? promoUnitPrice : cleanBase,
      originalPrice: cleanBase,
      discountAmount,
      label,
      shortBadge: appliesAtQty1
        ? `Hemat ${formatRupiah(discountAmount)}`
        : `Potongan ${formatRupiah(discountAmount)} Min ${formatPosQty(minQty)}`,
      appliesAtQty1,
      minQty: minQty || 1,
      promoUnitPrice,
      unitName: cleanUnit,
      endDate: primary.end_date || "",
      tiers: activeTiers,
      source: "pos"
    };
  }

  if (pType === "BUY_X_GET_Y") {
    const buyQty = minQty > 0 ? minQty : 1;
    const bonusQty = Math.max(0, Number(primary.bonus_qty || 0));
    const isB1g1 = buyQty === 1 && bonusQty === 1;
    const label = isB1g1
      ? "Buy 1 Get 1"
      : `Buy ${formatPosQty(buyQty)} Get ${formatPosQty(bonusQty)} Gratis`;
    return {
      hasPromo: bonusQty > 0,
      promoType: isB1g1 ? "b1g1" : "buy_x_get_y",
      promoValue: bonusQty,
      buyQty,
      bonusQty,
      finalPrice: cleanBase,
      originalPrice: cleanBase,
      discountAmount: 0,
      label,
      shortBadge: isB1g1 ? "Buy 1 Get 1" : `Buy ${formatPosQty(buyQty)} Get ${formatPosQty(bonusQty)}`,
      appliesAtQty1: buyQty <= 1,
      minQty: buyQty,
      promoUnitPrice: cleanBase,
      unitName: cleanUnit,
      endDate: primary.end_date || "",
      tiers: activeTiers,
      source: "pos"
    };
  }

  // Default: PRICE_TIER (Grosir)
  const tierPrice = Math.max(0, Number(primary.unit_price || 0));
  const discountAmount = Math.max(0, cleanBase - tierPrice);
  const appliesAtQty1 = minQty <= 1 && tierPrice > 0 && tierPrice < cleanBase;
  const label = appliesAtQty1
    ? `Harga Promo ${formatRupiah(tierPrice)}`
    : `Grosir ${formatRupiah(tierPrice)} (Min ${formatPosQty(minQty)} ${cleanUnit})`;
  return {
    hasPromo: tierPrice > 0 && (tierPrice < cleanBase || minQty > 1),
    promoType: "wholesale",
    promoValue: tierPrice,
    finalPrice: appliesAtQty1 ? tierPrice : cleanBase,
    originalPrice: cleanBase,
    discountAmount,
    label,
    shortBadge: appliesAtQty1 ? `Promo ${formatRupiah(tierPrice)}` : `Grosir Min ${formatPosQty(minQty)}`,
    appliesAtQty1,
    minQty: minQty || 1,
    promoUnitPrice: tierPrice,
    unitName: cleanUnit,
    endDate: primary.end_date || "",
    tiers: activeTiers,
    source: "pos"
  };
}

function evaluateCatalogItemForQty(item, qty) {
  const cleanQty = Math.max(0, Number(qty || 0));
  const baseUnitPrice = Number(item.originalPrice ?? item.price ?? 0);
  const tiers = Array.isArray(item.posPromoTiers) ? item.posPromoTiers : [];
  const unitName = item.unit || "Pcs";

  if (tiers.length === 0 || cleanQty <= 0) {
    const unitPrice = Number(item.price ?? baseUnitPrice);
    const hasCatalogPromo = Boolean(
      item.promoDetails && item.promoDetails.hasPromo && item.promoDetails.source !== "pos"
    );
    return {
      unitPrice,
      originalUnitPrice: baseUnitPrice,
      subtotal: Math.round(unitPrice * cleanQty),
      freeQty: hasCatalogPromo && item.promoDetails.promoType === "b1g1" ? cleanQty : 0,
      appliedLabel: hasCatalogPromo ? item.promoDetails.label : ""
    };
  }

  const now = new Date();
  let matched = null;
  let highestMin = -1;
  for (const tier of tiers) {
    if (!isPosTierActiveNow(tier, now)) continue;
    const minQ = Number(tier.min_qty || 0);
    if (minQ > 0 && cleanQty >= minQ && minQ > highestMin) {
      highestMin = minQ;
      matched = tier;
    }
  }

  if (!matched) {
    return {
      unitPrice: baseUnitPrice,
      originalUnitPrice: baseUnitPrice,
      subtotal: Math.round(baseUnitPrice * cleanQty),
      freeQty: 0,
      appliedLabel: ""
    };
  }

  const pType = String(matched.promo_type || "PRICE_TIER").trim().toUpperCase();
  if (pType === "PRICE_TIER") {
    const tierPrice = Math.max(0, Number(matched.unit_price || baseUnitPrice));
    return {
      unitPrice: tierPrice,
      originalUnitPrice: baseUnitPrice,
      subtotal: Math.round(tierPrice * cleanQty),
      freeQty: 0,
      appliedLabel: `Grosir ${formatRupiah(tierPrice)}`
    };
  }
  if (pType === "PERCENT_DISCOUNT") {
    const pct = Math.min(100, Math.max(0, Number(matched.discount_value || 0)));
    const gross = baseUnitPrice * cleanQty;
    const off = Math.round((gross * pct) / 100);
    const subtotal = Math.max(0, Math.round(gross - off));
    return {
      unitPrice: cleanQty > 0 ? Math.round(subtotal / cleanQty) : baseUnitPrice,
      originalUnitPrice: baseUnitPrice,
      subtotal,
      freeQty: 0,
      appliedLabel: `Diskon ${pct}%`
    };
  }
  if (pType === "FIXED_DISCOUNT") {
    const perUnit = Math.max(0, Number(matched.discount_value || 0));
    const gross = baseUnitPrice * cleanQty;
    const off = Math.min(gross, Math.round(perUnit * cleanQty));
    const subtotal = Math.max(0, Math.round(gross - off));
    return {
      unitPrice: Math.max(0, baseUnitPrice - perUnit),
      originalUnitPrice: baseUnitPrice,
      subtotal,
      freeQty: 0,
      appliedLabel: `Potongan ${formatRupiah(perUnit)}/${unitName}`
    };
  }
  if (pType === "BUY_X_GET_Y") {
    const buyQty = Number(matched.min_qty || 1) > 0 ? Number(matched.min_qty || 1) : 1;
    const getQty = Math.max(0, Number(matched.bonus_qty || 0));
    const freeQty = Math.floor(cleanQty / buyQty) * getQty;
    return {
      unitPrice: baseUnitPrice,
      originalUnitPrice: baseUnitPrice,
      subtotal: Math.round(baseUnitPrice * cleanQty),
      freeQty,
      appliedLabel: freeQty > 0 ? `Buy ${formatPosQty(buyQty)} Get ${formatPosQty(getQty)} (+${formatPosQty(freeQty)} Gratis)` : ""
    };
  }

  return {
    unitPrice: baseUnitPrice,
    originalUnitPrice: baseUnitPrice,
    subtotal: Math.round(baseUnitPrice * cleanQty),
    freeQty: 0,
    appliedLabel: ""
  };
}

function isProductOutOfStock(item) {
  if (!item) return false;
  if (typeof item.isOutOfStock === "boolean") return item.isOutOfStock;
  const s = String(item.stock || item.cleanStock || "").trim().toLowerCase();
  return s === "habis";
}

// Data produk katalog Shinemart
const DEFAULT_PRODUCTS = [
  {
    id: 1,
    name: "ABC Bumbu Kacang Serbaguna (180g)",
    price: 14900,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1hBfvOJnVPLoQE6YrVNavzPsz7Jj4I3J3&sz=w1000",
    stock: "20",
    unit: "PCS"
  },
  {
    id: 2,
    name: "Mie Telur Cap 3 Ayam (200g)",
    price: 4600,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1nlcDSPZq9zov-s9PA_jZrwbr1FXpON6C&sz=w1000",
    stock: "20",
    unit: "PCS"
  },
  {
    id: 3,
    name: "77 Lada Putih Bubuk (60g)",
    price: 15900,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1KDqfYel1aLDN9pxW0NXT3SN55CNTDWY0&sz=w1000",
    stock: "20",
    unit: "PCS"
  },
  {
    id: 4,
    name: "ABC Minuman Sari Kacang Hijau (250ml)",
    price: 21312,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1FMX8YSN3eFph4064w-Zg_jxXMxMmwqN7&sz=w1000",
    stock: "20",
    unit: "PCS"
  },
  {
    id: 5,
    name: "77 Ketumbar Bubuk (60g)",
    price: 82903,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1o9FAyrPB84EzELW5SVRqQDEh7D-nHMsc&sz=w1000",
    stock: "202",
    unit: "PCS"
  },
  {
    id: 6,
    name: "77 Kunyit Bubuk (60g)",
    price: 83040,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1pv7eLz9yTsiy_PXdPUbfWppglQ2sAa_W&sz=w1000",
    stock: "20",
    unit: "PCS"
  },
  {
    id: 7,
    name: "Masako Kaldu Spesial Daging Ayam (100g)",
    price: 82934,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1Z2U2PZNWo3YeHFDuxrzxswo8RR1j_tQP&sz=w1000",
    stock: "20",
    unit: "PCS"
  },
  {
    id: 8,
    name: "Sajiku Bumbu Praktis Nasi Goreng Rasa Ayam (20g)",
    price: 94348,
    category: "sembako",
    imageUrl: "https://drive.google.com/thumbnail?id=1rU8N615rR_fptW0RSCPznb2Wsa3PEXHH&sz=w1000",
    stock: "20",
    unit: "PCS"
  }
];

// Data Slider Banner Promosi (Default Fallback jika Supabase belum terhubung)
const DEFAULT_BANNERS = [
  {
    id: "default-1",
    title: "PROMO SPESIAL SHINEMART",
    subtitle: "Diskon hingga 35% Sembako & Kebutuhan Dapur Hemat!",
    description: "Diskon hingga 35% Sembako & Kebutuhan Dapur Hemat!",
    tag: "KATALOG ONLINE",
    badge_text: "KATALOG ONLINE",
    button_text: "Lihat Katalog Produk",
    button_url: "#katalog",
    bgGradient: "linear-gradient(135deg, #38b6ff 0%, #0077d6 100%)",
    image: "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&auto=format&fit=crop&q=80",
    image_url: "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&auto=format&fit=crop&q=80",
    sort_order: 1
  },
  {
    id: "default-2",
    title: "BELI BUNDLE LEBIH HEMAT",
    subtitle: "Paket Snack & Minuman Segar Spesial Warna Favorit",
    description: "Paket Snack & Minuman Segar Spesial Warna Favorit",
    tag: "HOT DEAL",
    badge_text: "HOT DEAL",
    button_text: "Lihat Katalog Produk",
    button_url: "#katalog",
    bgGradient: "linear-gradient(135deg, #ff66c4 0%, #d81b8e 100%)",
    image: "https://images.unsplash.com/photo-1607344645866-009c320c5ab8?w=800&auto=format&fit=crop&q=80",
    image_url: "https://images.unsplash.com/photo-1607344645866-009c320c5ab8?w=800&auto=format&fit=crop&q=80",
    sort_order: 2
  },
  {
    id: "default-3",
    title: "GRATIS ONGKIR AREA LOKAL",
    subtitle: "Pesan Multi-Item via WhatsApp, Antar Cepat Dalam 30 Menit!",
    description: "Pesan Multi-Item via WhatsApp, Antar Cepat Dalam 30 Menit!",
    tag: "PESAN VIA WA",
    badge_text: "PESAN VIA WA",
    button_text: "Lihat Katalog Produk",
    button_url: "#katalog",
    bgGradient: "linear-gradient(135deg, #38b6ff 0%, #ff66c4 100%)",
    image: "https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=800&auto=format&fit=crop&q=80",
    image_url: "https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=800&auto=format&fit=crop&q=80",
    sort_order: 3
  }
];

const BANNERS = DEFAULT_BANNERS;
let bannersList = [...DEFAULT_BANNERS];
const BANNER_GRADIENT_PALETTES = [
  "linear-gradient(135deg, #38b6ff 0%, #0077d6 100%)",
  "linear-gradient(135deg, #ff66c4 0%, #d81b8e 100%)",
  "linear-gradient(135deg, #38b6ff 0%, #ff66c4 100%)",
  "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
  "linear-gradient(135deg, #e11d48 0%, #be123c 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)"
];

// Application State
let productsList = [];
let cartItems = [];
let activeCategory = "all";
let searchQuery = "";
let currentBannerIndex = 0;
let bannerInterval = null;
let currentPage = 1;
const ITEMS_PER_PAGE = 50;

// Initial Load
document.addEventListener("DOMContentLoaded", () => {
  loadCartFromStorage();
  initBannerSlider();
  setupEventListeners();
  fetchProductsFromDatabase();
  fetchDynamicPromotionalSections();
});

function mapProductWithPromo(p, posIndex = posLiveIndex) {
  const promoInfo = parsePromo(p.stock);
  const originalPrice = Number(p.price) || 0;
  const catalogPromoDetails = getPromoDetails(originalPrice, promoInfo.promo);
  const barcodeClean = String(p.barcode || "").trim();
  const baseUnit = p.unit || "1 Pcs";
  const baseStock = promoInfo.cleanStock || "Ready";

  const baseMapped = {
    id: p.id,
    name: p.name,
    price: originalPrice,
    category: String(p.category || "sembako").toLowerCase(),
    imageUrl: formatGoogleDriveImageUrl(p.image_url || p.imageUrl || p.image),
    stock: baseStock,
    stockQty: null,
    isOutOfStock: String(baseStock).trim().toLowerCase() === "habis",
    unit: baseUnit,
    barcode: barcodeClean,
    rawStock: p.stock,
    promo: promoInfo.promo,
    promoDetails: catalogPromoDetails,
    posPromoTiers: [],
    posSynced: false,
    isPosOnly: false,
    isPosInactive: false,
    posSku: "",
    posBranch: ""
  };

  if (!posIndex || (!posIndex.byBarcode?.size && !posIndex.bySku?.size)) {
    return baseMapped;
  }

  const bcKey = normalizePosKey(barcodeClean);
  const skuKey = normalizePosKey(p.sku || "");
  const posMatch =
    (bcKey && posIndex.byBarcode.get(bcKey)) ||
    (bcKey && posIndex.bySku.get(bcKey)) ||
    (skuKey && posIndex.bySku.get(skuKey)) ||
    null;

  if (!posMatch || !posMatch.product) {
    return baseMapped;
  }

  const posProd = posMatch.product;
  if (posProd.is_active === false) {
    return {
      ...baseMapped,
      isPosInactive: true,
      posSynced: true,
      posSku: String(posProd.sku || ""),
      posBranch: POS_BRANCH_CODE
    };
  }

  const posUnit = posMatch.unit || {};
  const conv = Math.max(0.0001, Number(posUnit.conversion_qty || 1));
  const rawStockBase = Number(posProd.stock_qty || 0);
  const rawUnitName = String(posUnit.unit_name || posProd.base_unit_name || "Pcs").trim();
  const isKg = /^(kg|kilogram|kilo|kgs)$/i.test(rawUnitName);
  const unitStock = isKg
    ? Math.max(0, Math.round((rawStockBase / conv) * 100) / 100)
    : Math.max(0, Math.floor(rawStockBase / conv));

  const livePrice = Number(posUnit.selling_price ?? posProd.base_selling_price ?? originalPrice);
  const liveStockText = unitStock <= 0 ? "Habis" : `Stok ${formatPosQty(unitStock)}`;
  const liveUnitLabel = conv > 1 && posUnit.unit_name ? posUnit.unit_name : (p.unit || rawUnitName || "1 Pcs");
  const posPromoDetails = buildPosPromoDetails(livePrice, rawUnitName, posUnit.price_tiers || []);

  return {
    ...baseMapped,
    price: Number.isFinite(livePrice) && livePrice >= 0 ? livePrice : originalPrice,
    stock: liveStockText,
    stockQty: unitStock,
    isOutOfStock: unitStock <= 0,
    unit: liveUnitLabel,
    promo: posPromoDetails.hasPromo ? posPromoDetails : null,
    promoDetails: posPromoDetails,
    posPromoTiers: posPromoDetails.tiers || [],
    posSynced: true,
    isPosInactive: false,
    posSku: String(posProd.sku || ""),
    posBranch: POS_BRANCH_CODE
  };
}

function normalizeExactName(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function isCatalogDefaultImageUrl(url) {
  const s = String(url || "").trim().toLowerCase();
  if (!s || s === "-" || s === "null" || s === "undefined") return true;
  if (s.includes("photo-1542838132-92c53300491e")) return true;
  if (s.includes("via.placeholder.com") || s.includes("placehold.co")) return true;
  return false;
}

const POS_CATALOG_ABBREV_MAP = {
  klg: "kaleng", btl: "botol", pch: "pouch", bks: "bungkus", sbl: "sambal",
  smbl: "sambal", sambl: "sambal", sardine: "sarden", sardines: "sarden",
  tpng: "tepung", trgu: "terigu", liq: "liquid", dtrgnt: "detergent",
  detergen: "detergent", gr: "g", gram: "g", ltr: "l", liter: "l",
  btg: "batang", chng: "change", doub: "double", jgg: "jagung", bkr: "bakar",
  formla: "formula", grnier: "garnier", fm: "foam", hlo: "hello",
  vslne: "vaseline", lot: "lotion", krk: "kiriko", sdaap: "sedaap",
  mi: "mie", ppsodnt: "pepsodent", grensft: "greensoft",
  strw: "strawberry", spry: "spray", swet: "sweet",
  orig: "original", ori: "original", chkn: "chicken", spcy: "spicy",
  pds: "pedas", mns: "manis", kcp: "kecap", mnyk: "minyak",
  tisue: "tissue", tisu: "tissue", act: "active", lmn: "lemon"
};

function canonicalizeCatalogMatchInfo(raw) {
  let s = String(raw || "").toLowerCase();
  s = s.replace(/\(\s*seq\s*\d+\s*\)/g, " ");
  s = s.replace(/\bsz\.?\s*\d+(?:[.,]\d+)?/g, " ");
  s = s.replace(/\bs\/g\b/g, " sikat gigi ");
  s = s.replace(/\bf\/ts?\b/g, " facial tissue ");
  s = s.replace(/\bn\/g\b/g, " nasi goreng ");
  s = s.replace(/\bso\s+klin\b/g, " soklin ");
  s = s.replace(/\bm\/lmn\b/g, " mama lemon ");
  s = s.replace(/\b\d+\s*(?:pcs?|pc|can|btl|bks)?\s*[x×]\s*(\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|ml|ltr|liter|l))\b/g, " $1 ");
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*(kg|gr|gram|g|ml|ltr|liter|l|cm|mm)\b/g, (_, num, u) => {
    const nu = (u === "gr" || u === "gram") ? "g" : (u === "ltr" || u === "liter") ? "l" : u;
    return ` ${num.replace(",", ".")}${nu} `;
  });
  s = s.replace(/(\d+)\s*(?:'s|s|pcs?|batang|btg|bungkus|bks)\b/g, " $1pcs ");
  s = s.replace(/([a-z])(\d)/g, "$1 $2");

  const rawTokens = s.split(/[^a-z0-9.]+/).filter(Boolean);
  const tokens = [];
  const measures = new Set();
  const stopWords = new Set([
    "pcs", "pc", "new", "botol", "pouch", "kaleng", "kotak", "tetra", "gt",
    "sachet", "shampoo", "shampo", "detergent", "teh", "susu", "steril", "air",
    "mineral", "rokok", "pak", "pack", "refill", "isi", "dan", "rasa", "all", "pac"
  ]);

  for (let t of rawTokens) {
    if (POS_CATALOG_ABBREV_MAP[t]) t = POS_CATALOG_ABBREV_MAP[t];
    if (/^\d+(?:\.\d+)?(?:g|kg|ml|l|cm|mm)$/.test(t) || /^\d{2,4}$/.test(t)) {
      measures.add(t);
    }
    if (!stopWords.has(t)) tokens.push(t);
  }
  return { tokens: [...new Set(tokens)], measures };
}

function parseCatalogMeasure(m) {
  const match = String(m || "").match(/^(\d+(?:\.\d+)?)(g|kg|ml|l|cm|mm)?$/);
  if (!match) return null;
  let val = parseFloat(match[1]);
  let unit = match[2] || "";
  if (unit === "kg") { val *= 1000; unit = "g"; }
  if (unit === "l") { val *= 1000; unit = "ml"; }
  return { val, unit };
}

function hasCatalogMeasureConflict(mA, mB) {
  if (!mA || !mB || mA.size === 0 || mB.size === 0) return false;
  const parsedA = [...mA].map(parseCatalogMeasure).filter(Boolean);
  const parsedB = [...mB].map(parseCatalogMeasure).filter(Boolean);
  for (const a of parsedA) {
    for (const b of parsedB) {
      if (Math.abs(a.val - b.val) < 0.01 && (!a.unit || !b.unit || a.unit === b.unit)) {
        return false;
      }
    }
  }
  return true;
}

function catalogTokenSimilarity(tA, tB) {
  if (tA === tB) return 1.0;
  const [shortT, longT] = tA.length <= tB.length ? [tA, tB] : [tB, tA];
  if (shortT.length >= 4 && shortT[0] === longT[0] && !/\d/.test(shortT) && !/\d/.test(longT)) {
    let i = 0;
    for (let j = 0; j < longT.length && i < shortT.length; j++) {
      if (shortT[i] === longT[j]) i++;
    }
    if (i === shortT.length && shortT.length / longT.length >= 0.55) return 0.85;
  }
  return 0;
}

function scoreCatalogNameMatch(infoA, infoB) {
  if (hasCatalogMeasureConflict(infoA.measures, infoB.measures)) return 0;
  if (infoA.tokens.length < 2 || infoB.tokens.length < 2) return 0;
  let matchedA = 0;
  for (const a of infoA.tokens) {
    let best = 0;
    for (const b of infoB.tokens) best = Math.max(best, catalogTokenSimilarity(a, b));
    matchedA += best;
  }
  let matchedB = 0;
  for (const b of infoB.tokens) {
    let best = 0;
    for (const a of infoA.tokens) best = Math.max(best, catalogTokenSimilarity(b, a));
    matchedB += best;
  }
  const precision = matchedA / infoA.tokens.length;
  const recall = matchedB / infoB.tokens.length;
  if (precision < 0.65 || recall < 0.65) return 0;
  return (2 * precision * recall) / (precision + recall);
}

function getDefaultPosBaseUnit(posProd) {
  const units = Array.isArray(posProd?.units) ? posProd.units : [];
  return (
    units.find((u) => Math.abs(Number(u.conversion_qty || 1) - 1) < 0.0001) ||
    units[0] || {
      unit_name: posProd?.base_unit_name || "Pcs",
      barcode: posProd?.base_barcode || "",
      conversion_qty: 1,
      selling_price: posProd?.base_selling_price || 0,
      price_tiers: []
    }
  );
}

function mergePosProductWithCatalogRow(posProd, matchedUnit, catRow) {
  const posUnit = matchedUnit || getDefaultPosBaseUnit(posProd);
  const conv = Math.max(0.0001, Number(posUnit.conversion_qty || 1));
  const rawStockBase = Number(posProd.stock_qty || 0);
  const rawUnitName = String(posUnit.unit_name || posProd.base_unit_name || "Pcs").trim();
  const isKg = /^(kg|kilogram|kilo|kgs)$/i.test(rawUnitName);
  const unitStock = isKg
    ? Math.max(0, Math.round((rawStockBase / conv) * 100) / 100)
    : Math.max(0, Math.floor(rawStockBase / conv));

  const fallbackPrice = Number(catRow.price) || 0;
  const livePrice = Number(posUnit.selling_price ?? posProd.base_selling_price ?? fallbackPrice);
  const safeLivePrice = Number.isFinite(livePrice) && livePrice >= 0 ? livePrice : fallbackPrice;
  const liveStockText = unitStock <= 0 ? "Habis" : `Stok ${formatPosQty(unitStock)}`;
  const liveUnitLabel =
    conv > 1 && posUnit.unit_name ? posUnit.unit_name : (catRow.unit || rawUnitName || "1 Pcs");
  const barcodeClean = String(
    catRow.barcode || posUnit.barcode || posProd.base_barcode || posProd.sku || ""
  ).trim();
  const posPromoDetails = buildPosPromoDetails(safeLivePrice, rawUnitName, posUnit.price_tiers || []);

  return {
    id: catRow.id,
    name: String(catRow.name || posProd.product_name || posProd.sku || "Produk Baru"),
    price: safeLivePrice,
    category: String(catRow.category || posProd.category_name || "sembako").trim().toLowerCase(),
    imageUrl: formatGoogleDriveImageUrl(catRow.image_url || catRow.imageUrl || catRow.image),
    stock: liveStockText,
    stockQty: unitStock,
    isOutOfStock: unitStock <= 0,
    unit: liveUnitLabel,
    barcode: barcodeClean,
    rawStock: liveStockText,
    promo: posPromoDetails.hasPromo ? posPromoDetails : null,
    promoDetails: posPromoDetails,
    posPromoTiers: posPromoDetails.tiers || [],
    posSynced: true,
    isPosOnly: false,
    isPosInactive: false,
    posSku: String(posProd.sku || ""),
    posBranch: POS_BRANCH_CODE
  };
}

function mapPosOnlyProduct(posProd, fallbackIdx = 0) {
  const baseUnit = getDefaultPosBaseUnit(posProd);

  const rawKey = String(posProd.sku || posProd.base_barcode || fallbackIdx)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");
  const safeId = `pos-${rawKey || fallbackIdx}`;

  const rawUnitName = String(baseUnit.unit_name || posProd.base_unit_name || "Pcs").trim();
  const conv = Math.max(0.0001, Number(baseUnit.conversion_qty || 1));
  const rawStockBase = Number(posProd.stock_qty || 0);
  const isKg = /^(kg|kilogram|kilo|kgs)$/i.test(rawUnitName);
  const unitStock = isKg
    ? Math.max(0, Math.round((rawStockBase / conv) * 100) / 100)
    : Math.max(0, Math.floor(rawStockBase / conv));

  const livePrice = Math.max(0, Number(baseUnit.selling_price ?? posProd.base_selling_price ?? 0));
  const liveStockText = unitStock <= 0 ? "Habis" : `Stok ${formatPosQty(unitStock)}`;
  const barcodeClean = String(posProd.base_barcode || baseUnit.barcode || posProd.sku || "").trim();
  const posPromoDetails = buildPosPromoDetails(livePrice, rawUnitName, baseUnit.price_tiers || []);

  return {
    id: safeId,
    name: String(posProd.product_name || posProd.sku || "Produk Baru"),
    price: Number.isFinite(livePrice) ? livePrice : 0,
    category: String(posProd.category_name || "sembako").trim().toLowerCase(),
    imageUrl: formatGoogleDriveImageUrl(""),
    stock: liveStockText,
    stockQty: unitStock,
    isOutOfStock: unitStock <= 0,
    unit: rawUnitName || "1 Pcs",
    barcode: barcodeClean,
    rawStock: liveStockText,
    promo: posPromoDetails.hasPromo ? posPromoDetails : null,
    promoDetails: posPromoDetails,
    posPromoTiers: posPromoDetails.tiers || [],
    posSynced: true,
    isPosOnly: true,
    isPosInactive: false,
    posSku: String(posProd.sku || ""),
    posBranch: POS_BRANCH_CODE
  };
}

function buildMergedCatalogList(rawCatalogRows, posIndex) {
  const safeCatalog = Array.isArray(rawCatalogRows) ? rawCatalogRows : [];
  const posRows = Array.isArray(posIndex?.rows) ? posIndex.rows : [];

  // Fallback aman: jika feed POS belum tersedia/kosong, tampilkan katalog web seperti biasa
  if (posRows.length === 0) {
    return safeCatalog.map((p) => mapProductWithPromo(p, null));
  }

  // Indeks data pengayaan (nama rapi, foto, kategori, ID) dari tabel katalog web
  const catalogByKey = new Map();
  const catalogByExactName = new Map();
  const pushToMapList = (map, key, row) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  };

  for (const row of safeCatalog) {
    if (!row || typeof row !== "object") continue;
    pushToMapList(catalogByKey, normalizePosKey(row.barcode), row);
    pushToMapList(catalogByKey, normalizePosKey(row.sku), row);
    pushToMapList(catalogByExactName, normalizeExactName(row.name), row);
  }

  const pickUnclaimedRow = (candidates, usedCatalogIds) => {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    let firstUnclaimed = null;
    let firstWithAnyImg = null;
    for (const row of candidates) {
      const rowId = String(row.id ?? "");
      if (rowId && usedCatalogIds.has(rowId)) continue;
      if (!firstUnclaimed) firstUnclaimed = row;
      const img = String(row.image_url || row.imageUrl || row.image || "").trim();
      if (img) {
        if (!isCatalogDefaultImageUrl(img)) return row;
        if (!firstWithAnyImg) firstWithAnyImg = row;
      }
    }
    return firstWithAnyImg || firstUnclaimed;
  };

  // Opsi A (Strict 1:1): sumber daftar utama = produk AKTIF di POS CAB-01 (deduplikasi SKU)
  const seenPosSkus = new Set();
  const activePosEntries = [];
  for (let i = 0; i < posRows.length; i += 1) {
    const posProd = posRows[i];
    if (!posProd || typeof posProd !== "object") continue;
    if (posProd.is_active === false) continue;

    const skuKey = normalizePosKey(posProd.sku);
    if (skuKey) {
      if (seenPosSkus.has(skuKey)) continue;
      seenPosSkus.add(skuKey);
    }

    activePosEntries.push({
      posProd,
      fallbackIdx: i,
      matchedCat: null,
      matchedUnit: null
    });
  }

  const usedCatalogIds = new Set();

  // Pass 1: prioritaskan kecocokan Barcode / SKU (tidak akan direbut kecocokan nama)
  for (const entry of activePosEntries) {
    const { posProd } = entry;
    const baseBcKey = normalizePosKey(posProd.base_barcode);
    let matched = baseBcKey ? pickUnclaimedRow(catalogByKey.get(baseBcKey), usedCatalogIds) : null;
    let matchedUnit = matched ? getDefaultPosBaseUnit(posProd) : null;

    if (!matched && Array.isArray(posProd.units)) {
      for (const u of posProd.units) {
        const uBcKey = normalizePosKey(u?.barcode);
        if (!uBcKey) continue;
        const hit = pickUnclaimedRow(catalogByKey.get(uBcKey), usedCatalogIds);
        if (hit) {
          matched = hit;
          matchedUnit = u;
          break;
        }
      }
    }

    if (!matched) {
      const skuKey = normalizePosKey(posProd.sku);
      if (skuKey) {
        const hit = pickUnclaimedRow(catalogByKey.get(skuKey), usedCatalogIds);
        if (hit) {
          matched = hit;
          matchedUnit = getDefaultPosBaseUnit(posProd);
        }
      }
    }

    if (matched) {
      entry.matchedCat = matched;
      entry.matchedUnit = matchedUnit;
      const rowId = String(matched.id ?? "");
      if (rowId) usedCatalogIds.add(rowId);
    }
  }

  // Pass 2: fallback nama persis (untuk produk aktif tanpa barcode agar foto/nama lama tetap menempel)
  for (const entry of activePosEntries) {
    if (entry.matchedCat) continue;
    const nameKey = normalizeExactName(entry.posProd.product_name);
    if (!nameKey) continue;
    const hit = pickUnclaimedRow(catalogByExactName.get(nameKey), usedCatalogIds);
    if (hit) {
      entry.matchedCat = hit;
      entry.matchedUnit = getDefaultPosBaseUnit(entry.posProd);
      const rowId = String(hit.id ?? "");
      if (rowId) usedCatalogIds.add(rowId);
    }
  }

  // Pass 3: pencocokan nama ternormalisasi/singkatan ketat (mis. "sz. 15", "20x500gr", "KLG/BTL")
  const unclaimedCatalogInfos = [];
  for (const row of safeCatalog) {
    if (!row || typeof row !== "object") continue;
    const rowId = String(row.id ?? "");
    if (rowId && usedCatalogIds.has(rowId)) continue;
    unclaimedCatalogInfos.push({
      row,
      rowId,
      hasRealImg: !isCatalogDefaultImageUrl(row.image_url || row.imageUrl || row.image),
      hasBarcode: Boolean(String(row.barcode || "").trim()),
      info: canonicalizeCatalogMatchInfo(row.name)
    });
  }

  if (unclaimedCatalogInfos.length > 0) {
    const fuzzyPairs = [];
    for (const entry of activePosEntries) {
      if (entry.matchedCat) continue;
      const posProd = entry.posProd;
      const posHasBarcode = Boolean(
        String(posProd.base_barcode || "").trim() ||
        (Array.isArray(posProd.units) && posProd.units.some((u) => String(u?.barcode || "").trim()))
      );
      const posInfo = canonicalizeCatalogMatchInfo(posProd.product_name);
      for (const catMeta of unclaimedCatalogInfos) {
        const sc = scoreCatalogNameMatch(posInfo, catMeta.info);
        if (sc < 0.72) continue;
        // Guard anti-false-positive: jika katalog sudah punya barcode sedangkan POS kosong, wajib skor tinggi
        if (catMeta.hasBarcode && !posHasBarcode && sc < 0.90) continue;
        fuzzyPairs.push({ sc, entry, catMeta });
      }
    }

    fuzzyPairs.sort((a, b) => {
      if (Math.abs(b.sc - a.sc) > 0.001) return b.sc - a.sc;
      return Number(b.catMeta.hasRealImg) - Number(a.catMeta.hasRealImg);
    });

    for (const pair of fuzzyPairs) {
      if (pair.entry.matchedCat) continue;
      if (pair.catMeta.rowId && usedCatalogIds.has(pair.catMeta.rowId)) continue;
      pair.entry.matchedCat = pair.catMeta.row;
      pair.entry.matchedUnit = getDefaultPosBaseUnit(pair.entry.posProd);
      if (pair.catMeta.rowId) usedCatalogIds.add(pair.catMeta.rowId);
    }
  }

  return activePosEntries.map((entry) =>
    entry.matchedCat
      ? mergePosProductWithCatalogRow(entry.posProd, entry.matchedUnit, entry.matchedCat)
      : mapPosOnlyProduct(entry.posProd, entry.fallbackIdx)
  );
}

function syncCartWithLiveProducts() {
  if (!Array.isArray(cartItems) || cartItems.length === 0 || !Array.isArray(productsList)) return;
  const prodMap = new Map(productsList.map((p) => [String(p.id), p]));
  let changed = false;

  cartItems = cartItems.map((item) => {
    const live = prodMap.get(String(item.id));
    if (!live) return item;
    const evalRes = evaluateCatalogItemForQty(
      {
        price: live.price,
        originalPrice: live.price,
        unit: live.unit,
        posPromoTiers: live.posPromoTiers || [],
        promoDetails: live.promoDetails || null
      },
      item.qty
    );
    changed = true;
    return {
      ...item,
      name: live.name,
      unit: live.unit,
      originalPrice: live.price,
      price: evalRes.unitPrice,
      posPromoTiers: live.posPromoTiers || [],
      promoDetails: live.promoDetails || null
    };
  });

  if (changed) {
    saveCartToStorage();
  }
}

function refreshDynamicPromoSectionsFromLiveProducts() {
  if (!Array.isArray(dynamicPromoSections) || dynamicPromoSections.length === 0) return;
  const prodMap = new Map((productsList || []).map((p) => [String(p.id), p]));
  const hasStrictPos = Array.isArray(posLiveIndex?.rows) && posLiveIndex.rows.length > 0;

  if (hasStrictPos) {
    dynamicPromoSections = dynamicPromoSections.map((sec) => ({
      ...sec,
      products: (sec.products || [])
        .filter((oldItem) => prodMap.has(String(oldItem.id)))
        .map((oldItem) => prodMap.get(String(oldItem.id)))
    }));
    renderDynamicPromotionalSections();
    return;
  }

  dynamicPromoSections = dynamicPromoSections.map((sec) => ({
    ...sec,
    products: (sec.products || [])
      .map((oldItem) => prodMap.get(String(oldItem.id)) || oldItem)
      .filter((it) => !it.isPosInactive)
  }));
  renderDynamicPromotionalSections();
}

// ==============================================================================
// FETCH KATALOG PRODUK DARI SUPABASE DATABASE + LIVE FEED POS (CAB-01)
// ==============================================================================
async function fetchProductsFromDatabase() {
  const countDisplay = document.getElementById("productCountInfo");
  if (countDisplay) {
    countDisplay.innerHTML = `<span class="inline-flex items-center gap-2 text-sky-600 font-medium"><i class="fas fa-spinner fa-spin"></i> Memuat katalog produk dari database Supabase...</span>`;
  }

  // Muat cache feed POS (jika ada) untuk rendering instan tanpa flicker
  const cachedPosRows = readCachedPosFeed(true);
  if (cachedPosRows && cachedPosRows.length > 0) {
    posLiveIndex = buildPosProductIndex(cachedPosRows);
  }

  // Tampilkan data lokal/cache terlebih dahulu jika ada
  const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (cached) {
    try {
      const rawCached = JSON.parse(cached);
      lastRawCatalogRows = Array.isArray(rawCached) ? rawCached : DEFAULT_PRODUCTS;
      productsList = buildMergedCatalogList(lastRawCatalogRows, posLiveIndex);
      renderProducts();
      updateCategoryCounts();
    } catch (e) {
      lastRawCatalogRows = DEFAULT_PRODUCTS;
      productsList = buildMergedCatalogList(lastRawCatalogRows, posLiveIndex);
    }
  } else {
    lastRawCatalogRows = DEFAULT_PRODUCTS;
    productsList = buildMergedCatalogList(lastRawCatalogRows, posLiveIndex);
    renderProducts();
    updateCategoryCounts();
  }

  // Ambil katalog Supabase + live feed POS CAB-01 secara paralel
  const supabaseClient = getSupabaseClient();
  const posFeedPromise = fetchPosLiveCatalogFeed(false);

  if (supabaseClient) {
    try {
      const catalogFetchPromise = (async () => {
        let allData = [];
        let from = 0;
        const step = 1000;
        let hasMore = true;

        while (hasMore) {
          const { data, error } = await supabaseClient
            .from("products")
            .select("*")
            .order("id", { ascending: true })
            .range(from, from + step - 1);

          if (error) throw error;

          if (data && data.length > 0) {
            allData = allData.concat(data);
            if (data.length < step) {
              hasMore = false;
            } else {
              from += step;
            }
          } else {
            hasMore = false;
          }
        }
        return allData;
      })();

      const [allData, posRows] = await Promise.all([catalogFetchPromise, posFeedPromise]);

      if (Array.isArray(posRows) && posRows.length > 0) {
        posLiveIndex = buildPosProductIndex(posRows);
      }

      if (allData.length > 0) {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(allData));
        lastRawCatalogRows = allData;
        productsList = buildMergedCatalogList(lastRawCatalogRows, posLiveIndex);
        syncCartWithLiveProducts();
        renderProducts();
        updateCategoryCounts();
        refreshDynamicPromoSectionsFromLiveProducts();

        if (countDisplay) {
          countDisplay.textContent = `Menampilkan ${productsList.length} produk pilihan`;
        }
        return;
      }
    } catch (sbError) {
      console.warn("Koneksi Supabase error, menggunakan cache lokal:", sbError);
      try {
        const posRows = await posFeedPromise;
        if (Array.isArray(posRows) && posRows.length > 0) {
          posLiveIndex = buildPosProductIndex(posRows);
          productsList = buildMergedCatalogList(lastRawCatalogRows, posLiveIndex);
          syncCartWithLiveProducts();
          renderProducts();
          updateCategoryCounts();
          refreshDynamicPromoSectionsFromLiveProducts();
        }
      } catch {
        // Abaikan error fallback
      }
      if (countDisplay) {
        countDisplay.textContent = `Menampilkan ${productsList.length} produk pilihan`;
      }
    }
  } else {
    try {
      const posRows = await posFeedPromise;
      if (Array.isArray(posRows) && posRows.length > 0) {
        posLiveIndex = buildPosProductIndex(posRows);
        productsList = buildMergedCatalogList(lastRawCatalogRows, posLiveIndex);
        syncCartWithLiveProducts();
        renderProducts();
        updateCategoryCounts();
        refreshDynamicPromoSectionsFromLiveProducts();
      }
    } catch {
      // Abaikan error fallback
    }
    if (countDisplay) {
      countDisplay.textContent = `Menampilkan ${productsList.length} produk pilihan`;
    }
  }
}

// ==============================================================================
// SISTEM KERANJANG BELANJA (MULTI-ITEM CART)
// ==============================================================================
function loadCartFromStorage() {
  const saved = localStorage.getItem(CART_STORAGE_KEY);
  if (saved) {
    try {
      cartItems = JSON.parse(saved);
    } catch (e) {
      cartItems = [];
    }
  } else {
    cartItems = [];
  }
  updateCartBadge();
}

function saveCartToStorage() {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
  updateCartBadge();
}

function addToCart(productId, qty = 1) {
  const product = productsList.find(p => String(p.id) === String(productId));
  if (!product) return;

  if (isProductOutOfStock(product)) {
    showToast(`Maaf, stok "${product.name}" sedang habis.`, "info");
    return;
  }

  const effectivePrice = product.promoDetails && product.promoDetails.hasPromo && product.promoDetails.appliesAtQty1 !== false
    ? product.promoDetails.finalPrice
    : product.price;

  const existingIdx = cartItems.findIndex(item => String(item.id) === String(productId));
  if (existingIdx > -1) {
    cartItems[existingIdx].qty += qty;
    cartItems[existingIdx].originalPrice = product.price;
    cartItems[existingIdx].posPromoTiers = product.posPromoTiers || [];
    cartItems[existingIdx].promoDetails = product.promoDetails || null;
  } else {
    cartItems.push({
      id: product.id,
      name: product.name,
      price: effectivePrice,
      originalPrice: product.price,
      promoDetails: product.promoDetails || null,
      posPromoTiers: product.posPromoTiers || [],
      unit: product.unit,
      imageUrl: product.imageUrl || product.image,
      qty: qty
    });
  }

  saveCartToStorage();
  showToast(`"${product.name}" masuk ke keranjang!`, "success");

  // Animasi getar pada ikon keranjang header
  const headerCartBtn = document.getElementById("headerCartBtn");
  if (headerCartBtn) {
    headerCartBtn.classList.add("scale-110");
    setTimeout(() => headerCartBtn.classList.remove("scale-110"), 200);
  }
}

function updateCartItemQty(productId, delta) {
  const index = cartItems.findIndex(item => String(item.id) === String(productId));
  if (index > -1) {
    cartItems[index].qty += delta;
    if (cartItems[index].qty <= 0) {
      cartItems.splice(index, 1);
    }
    saveCartToStorage();
    renderCartModal();
  } else if (delta > 0) {
    addToCart(productId, delta);
  }
}

function removeCartItem(productId) {
  cartItems = cartItems.filter(item => String(item.id) !== String(productId));
  saveCartToStorage();
  renderCartModal();
  showToast("Produk dihapus dari keranjang.", "info");
}

function clearCart() {
  if (cartItems.length === 0) return;
  if (confirm("Kosongkan seluruh daftar belanjaan di keranjang?")) {
    cartItems = [];
    saveCartToStorage();
    renderCartModal();
    showToast("Keranjang telah dikosongkan.", "info");
  }
}

function updateCartBadge() {
  const totalCount = cartItems.reduce((acc, item) => acc + item.qty, 0);

  // Badge header
  const headerBadge = document.getElementById("cartCountBadge");
  if (headerBadge) {
    headerBadge.textContent = totalCount;
    if (totalCount > 0) {
      headerBadge.classList.remove("hidden");
    } else {
      headerBadge.classList.add("hidden");
    }
  }

  // Badge floating icon
  const floatingBadge = document.getElementById("floatingCartCount");
  if (floatingBadge) {
    floatingBadge.textContent = totalCount;
    if (totalCount > 0) {
      floatingBadge.classList.remove("hidden");
    } else {
      floatingBadge.classList.add("hidden");
    }
  }

  // Badge modal koleksi promo
  const detailBadge = document.getElementById("sectionDetailCartBadge");
  if (detailBadge) {
    detailBadge.textContent = totalCount;
  }
}

function openCartModal() {
  renderCartModal();
  const modal = document.getElementById("cartModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    document.body.classList.add("overflow-hidden");
  }
}

function closeCartModal() {
  const modal = document.getElementById("cartModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    const sectionModal = document.getElementById("sectionDetailModal");
    if (!sectionModal || sectionModal.classList.contains("hidden")) {
      document.body.classList.remove("overflow-hidden");
    }
  }
}

function renderCartModal() {
  const container = document.getElementById("cartItemsContainer");
  const emptyNotice = document.getElementById("cartEmptyNotice");
  const footerSection = document.getElementById("cartFooterSection");
  const totalPriceEl = document.getElementById("cartTotalPrice");
  const totalItemsEl = document.getElementById("cartTotalItemsCount");

  if (!container) return;

  if (cartItems.length === 0) {
    container.innerHTML = "";
    if (emptyNotice) emptyNotice.classList.remove("hidden");
    if (footerSection) footerSection.classList.add("hidden");
    if (totalItemsEl) totalItemsEl.textContent = "0 item";
    return;
  }

  if (emptyNotice) emptyNotice.classList.add("hidden");
  if (footerSection) footerSection.classList.remove("hidden");

  let grandTotal = 0;
  let totalQty = 0;

  container.innerHTML = cartItems.map(item => {
    const evalRes = evaluateCatalogItemForQty(item, item.qty);
    const subtotal = evalRes.subtotal;
    grandTotal += subtotal;
    totalQty += item.qty;

    const badgeText =
      evalRes.appliedLabel ||
      (item.promoDetails && item.promoDetails.hasPromo ? item.promoDetails.label : "");
    const isAppliedNow = Boolean(evalRes.appliedLabel);
    const promoBadge = badgeText ? `
      <span class="inline-flex items-center gap-1 text-[9px] font-black px-1.5 py-0.5 rounded border ${
        isAppliedNow
          ? "bg-pink-100 text-pink-700 border-pink-200"
          : "bg-amber-50 text-amber-700 border-amber-200"
      }">
        <i class="fas ${isAppliedNow ? "fa-bolt text-rose-500" : "fa-tag text-amber-500"}"></i> ${badgeText}
      </span>
    ` : "";

    const priceSubtext = evalRes.originalUnitPrice !== evalRes.unitPrice
      ? `${item.unit || '1 Pcs'} • <span class="line-through text-slate-400">${formatRupiah(evalRes.originalUnitPrice)}</span> <span class="text-rose-600 font-bold">${formatRupiah(evalRes.unitPrice)}</span>`
      : `${item.unit || '1 Pcs'} • ${formatRupiah(evalRes.unitPrice)}`;
    const freeNote = evalRes.freeQty > 0
      ? `<div class="text-[10px] font-extrabold text-purple-700">+ Gratis ${formatPosQty(evalRes.freeQty)} ${item.unit || "Pcs"}</div>`
      : "";

    return `
      <div class="flex items-center justify-between p-3.5 bg-slate-50 hover:bg-sky-50/50 rounded-2xl border border-slate-100 transition-colors">
        <div class="flex items-center gap-3">
          <img src="${item.imageUrl}" alt="${item.name}" class="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
          <div>
            <div class="flex items-center gap-1.5 flex-wrap">
              <h4 class="font-bold text-slate-800 text-xs md:text-sm line-clamp-1">${item.name}</h4>
              ${promoBadge}
            </div>
            <span class="text-[11px] text-slate-400 block">${priceSubtext}</span>
            ${freeNote}
            <div class="text-xs font-extrabold text-[#0077d6] mt-0.5">${formatRupiah(subtotal)}</div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <div class="flex items-center border border-slate-300 rounded-xl bg-white overflow-hidden shadow-sm">
            <button onclick="updateCartItemQty('${item.id}', -1)" class="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 font-bold text-xs">-</button>
            <span class="w-7 text-center text-xs font-extrabold text-slate-800">${item.qty}</span>
            <button onclick="updateCartItemQty('${item.id}', 1)" class="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-slate-100 font-bold text-xs">+</button>
          </div>
          <button onclick="removeCartItem('${item.id}')" class="w-7 h-7 rounded-xl bg-pink-50 hover:bg-[#ff66c4] text-[#ff66c4] hover:text-white flex items-center justify-center text-xs transition" title="Hapus Item">
            <i class="fas fa-trash-alt"></i>
          </button>
        </div>
      </div>
    `;
  }).join("");

  if (totalPriceEl) totalPriceEl.textContent = formatRupiah(grandTotal);
  if (totalItemsEl) totalItemsEl.textContent = `${totalQty} item terdaftar`;
}

// ==============================================================================
// REDIRECT & FORMAT PESANAN OTOMATIS KE WHATSAPP KASIR
// ==============================================================================
function checkoutCartViaWhatsApp() {
  if (cartItems.length === 0) {
    showToast("Keranjang belanja masih kosong!", "info");
    return;
  }

  let itemsText = "";
  let totalPerkiraan = 0;

  cartItems.forEach((item, index) => {
    const evalRes = evaluateCatalogItemForQty(item, item.qty);
    const subtotal = evalRes.subtotal;
    totalPerkiraan += subtotal;
    const promoNote = evalRes.appliedLabel
      ? ` [PROMO: ${evalRes.appliedLabel}]`
      : item.promoDetails && item.promoDetails.hasPromo
      ? ` [Info Promo: ${item.promoDetails.label}]`
      : "";
    itemsText += `${index + 1}. ${item.name}${promoNote} - ${item.qty} x ${formatRupiah(evalRes.unitPrice)} = ${formatRupiah(subtotal)}\n`;
  });

  const fullMessage = 
`Halo Shinemart, saya mau pesan barang berikut:

${itemsText}
Total Perkiraan: ${formatRupiah(totalPerkiraan)}

Mohon konfirmasi ketersediaan stoknya. Terima kasih!`;

  const waUrl = `https://wa.me/${STORE_WA_NUMBER}?text=${encodeURIComponent(fullMessage)}`;
  window.open(waUrl, "_blank");
  closeCartModal();
}

function orderSingleItemWA(productId) {
  const product = productsList.find(p => String(p.id) === String(productId));
  if (!product) return;

  const hasPromo = Boolean(product.promoDetails && product.promoDetails.hasPromo);
  const effectivePrice =
    hasPromo && product.promoDetails.appliesAtQty1 !== false
      ? product.promoDetails.finalPrice
      : product.price;

  const promoNote = hasPromo
    ? effectivePrice < product.price
      ? ` [PROMO: ${product.promoDetails.label} - dari ${formatRupiah(product.price)} jadi ${formatRupiah(effectivePrice)}]`
      : ` [PROMO: ${product.promoDetails.label} - harga satuan ${formatRupiah(product.price)}]`
    : ` - ${formatRupiah(product.price)}`;

  const message = 
`Halo Shinemart, saya mau tanya / pesan barang ini:
• ${product.name} (${product.unit || '1 Pcs'})${promoNote}

Apakah ready untuk dikirim? Terima kasih!`;

  window.open(`https://wa.me/${STORE_WA_NUMBER}?text=${encodeURIComponent(message)}`, "_blank");
}

function openGeneralWhatsApp(topic = "") {
  let text = "Halo Shinemart, saya mau bertanya tentang ketersediaan barang hari ini.";
  if (topic === "lokasi") {
    text = "Halo Shinemart, saya mau tanya petunjuk arah lokasi toko.";
  } else if (topic === "kasir") {
    text = "Halo Kasir Shinemart, saya ingin memesan barang.";
  }

  window.open(`https://wa.me/${STORE_WA_NUMBER}?text=${encodeURIComponent(text)}`, "_blank");
}

// ==============================================================================
// RENDER KATALOG PRODUK & FILTER
// Helper normalisasi nama kategori
function normalizeCategoryKey(cat) {
  if (!cat) return "";
  return String(cat).toLowerCase().replace(/[^a-z0-9]/g, "");
}

// ==============================================================================
// RENDER SECTION PROMO KHUSUS (1 BARIS HORIZONTAL SCROLL)
// ==============================================================================
function renderPromoSection() {
  const promoSection = document.getElementById("promoSection");
  const promoCarousel = document.getElementById("promoCarouselContainer");
  const promoBadgeCount = document.getElementById("promoBadgeCount");

  if (!promoSection || !promoCarousel) return;

  // Filter semua produk yang memiliki promo aktif
  const promoProducts = productsList.filter(p => p.promoDetails && p.promoDetails.hasPromo);

  if (promoProducts.length === 0) {
    promoSection.classList.add("hidden");
    return;
  }

  promoSection.classList.remove("hidden");
  if (promoBadgeCount) {
    promoBadgeCount.textContent = `${promoProducts.length} Promo`;
  }

  promoCarousel.innerHTML = promoProducts.map((product) => {
    const promo = product.promoDetails;
    const isOutOfStock = isProductOutOfStock(product);
    const imageSrc = formatGoogleDriveImageUrl(product.imageUrl || product.image);

    let ribbonText = promo.shortBadge || promo.label;
    let ribbonIcon = "fa-bolt";
    let ribbonBg = "bg-gradient-to-r from-pink-500 to-rose-600";

    if (promo.promoType === "percent") {
      ribbonText = promo.shortBadge || `Diskon ${promo.promoValue}%`;
      ribbonIcon = "fa-bolt";
      ribbonBg = "bg-gradient-to-r from-pink-500 to-rose-600";
    } else if (promo.promoType === "b1g1" || promo.promoType === "buy_x_get_y") {
      ribbonText = promo.shortBadge || promo.label;
      ribbonIcon = "fa-gift";
      ribbonBg = "bg-gradient-to-r from-purple-600 to-pink-600";
    } else if (promo.promoType === "nominal") {
      ribbonText = promo.shortBadge || `Hemat ${formatRupiah(promo.discountAmount)}`;
      ribbonIcon = "fa-tag";
      ribbonBg = "bg-gradient-to-r from-rose-500 to-red-600";
    } else if (promo.promoType === "wholesale") {
      ribbonText = promo.shortBadge || "Harga Grosir";
      ribbonIcon = "fa-boxes";
      ribbonBg = "bg-gradient-to-r from-amber-500 to-orange-600";
    }

    let priceHtml = "";
    const directDrop = promo.appliesAtQty1 !== false && promo.finalPrice < product.price;
    if (directDrop) {
      priceHtml = `
        <div class="flex flex-col">
          <span class="text-[9px] sm:text-[11px] text-slate-400 line-through font-semibold leading-tight">${formatRupiah(product.price)}</span>
          <span class="text-xs sm:text-base font-black text-rose-600 leading-tight">${formatRupiah(promo.finalPrice)}</span>
        </div>
      `;
    } else if (promo.promoType === "wholesale") {
      priceHtml = `
        <div class="flex flex-col">
          <span class="text-xs sm:text-base font-black text-[#0077d6] leading-tight">${formatRupiah(product.price)}</span>
          <span class="text-[8px] sm:text-[10px] font-extrabold text-amber-800 bg-amber-100 px-1 py-0.5 rounded w-fit mt-0.5 leading-tight">Grosir ${formatRupiah(promo.promoUnitPrice)} (Min ${formatPosQty(promo.minQty)})</span>
        </div>
      `;
    } else if (promo.promoType === "b1g1" || promo.promoType === "buy_x_get_y") {
      priceHtml = `
        <div class="flex flex-col">
          <span class="text-xs sm:text-base font-black text-[#0077d6] leading-tight">${formatRupiah(product.price)}</span>
          <span class="text-[8px] sm:text-[10px] font-extrabold text-purple-700 bg-purple-100 px-1 py-0.5 rounded w-fit mt-0.5 leading-tight">${promo.label}</span>
        </div>
      `;
    } else if (promo.promoType === "percent" || promo.promoType === "nominal") {
      priceHtml = `
        <div class="flex flex-col">
          <span class="text-xs sm:text-base font-black text-[#0077d6] leading-tight">${formatRupiah(product.price)}</span>
          <span class="text-[8px] sm:text-[10px] font-extrabold text-rose-700 bg-rose-100 px-1 py-0.5 rounded w-fit mt-0.5 leading-tight">${promo.label}</span>
        </div>
      `;
    } else {
      priceHtml = `<span class="text-xs sm:text-base font-black text-[#0077d6]">${formatRupiah(product.price)}</span>`;
    }

    const stockBadgeClass = isOutOfStock
      ? "bg-red-100 text-red-700 font-bold"
      : "badge-stock";

    return `
      <div class="promo-carousel-card shrink-0 bg-white rounded-2xl shadow-sm border-2 border-pink-300 hover:border-pink-500 hover:shadow-md transition-all flex flex-col justify-between overflow-hidden group ${isOutOfStock ? "opacity-80" : ""}">
        <div class="product-card-body" onclick="openProductPreview('${product.id}')">
          <div class="product-image-wrap relative">
            <div class="absolute top-1.5 left-1.5 z-10 ${ribbonBg} text-white text-[8px] sm:text-[10px] font-black px-1.5 py-0.5 sm:px-2 sm:py-0.5 rounded uppercase shadow-sm flex items-center gap-1">
              <i class="fas ${ribbonIcon} text-yellow-300"></i> ${ribbonText}
            </div>
            <img src="${imageSrc}" alt="${product.name}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
            <span class="absolute top-1.5 right-1.5 bg-[#38b6ff] text-white text-[8px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded uppercase">
              ${product.category}
            </span>
          </div>

          <div class="p-2 sm:p-3">
            <div class="flex items-center justify-between text-[9px] sm:text-[10px] text-slate-500 mb-0.5 gap-1">
              <span class="capitalize font-bold text-[#0077d6] truncate max-w-[60%]">${product.category}</span>
              <span class="${stockBadgeClass} px-1.5 py-0.5 rounded-full text-[8px] sm:text-[9px] shrink-0">${product.stock || 'Ready'}</span>
            </div>

            <h3 class="font-bold text-slate-800 text-[11px] sm:text-xs mb-1 line-clamp-2 leading-tight group-hover:text-pink-600 transition-colors" title="${product.name}">
              ${product.name}
            </h3>

            <p class="text-[9px] sm:text-[10px] text-slate-400 mb-1 truncate">${product.unit || '1 Pcs'}</p>

            <div>
              ${priceHtml}
            </div>
          </div>
        </div>

        <div class="p-2 sm:p-3 pt-0 space-y-1">
          ${isOutOfStock ? `
            <button disabled class="w-full py-1.5 px-2 rounded-xl bg-slate-200 text-slate-500 text-[10px] sm:text-xs font-bold flex items-center justify-center gap-1 cursor-not-allowed">
              <span>Stok Habis</span>
            </button>
          ` : `
            <button onclick="addToCart('${product.id}', 1)" class="w-full py-1.5 px-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-600 text-white text-[10px] sm:text-xs font-black flex items-center justify-center gap-1 shadow-sm transition active:scale-95">
              <i class="fas fa-cart-plus text-[10px]"></i>
              <span>+ Keranjang</span>
            </button>
          `}
          <button onclick="orderSingleItemWA('${product.id}')" class="w-full py-1 px-2 rounded-xl bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-[9px] sm:text-[10px] font-bold flex items-center justify-center gap-1 transition">
            <i class="fab fa-whatsapp text-emerald-600 text-xs"></i>
            <span class="truncate">Tanya WA</span>
          </button>
        </div>
      </div>
    `;
  }).join("");
}

function scrollPromoCarousel(direction) {
  const container = document.getElementById("promoCarouselContainer");
  if (!container) return;
  const scrollDistance = 240 * direction;
  container.scrollBy({ left: scrollDistance, behavior: "smooth" });
}

// ==============================================================================
// RENDER KATALOG PRODUK REGULER & FILTER
// ==============================================================================
function renderProducts() {
  const container = document.getElementById("productGridContainer");
  const countDisplay = document.getElementById("productCountInfo");
  const emptyState = document.getElementById("emptyStateContainer");
  const paginationContainer = document.getElementById("paginationContainer");

  // Selalu perbarui section promo horizontal
  renderPromoSection();

  if (!container) return;

  const activeNorm = normalizeCategoryKey(activeCategory);

  // Filter produk:
  // - Pisahkan produk yang sedang promo dari katalog reguler (kecuali user sengaja mencari kata 'promo' / 'diskon' / 'grosir' / dll.)
  const isPromoSearch =
    searchQuery === "promo" ||
    searchQuery === "diskon" ||
    searchQuery === "b1g1" ||
    searchQuery === "grosir" ||
    searchQuery === "buy" ||
    searchQuery === "gratis" ||
    searchQuery === "hemat";

  let filtered = productsList.filter((item) => {
    const itemNorm = normalizeCategoryKey(item.category);
    const matchesCategory = activeCategory === "all" || itemNorm === activeNorm || itemNorm.includes(activeNorm);

    if (isPromoSearch) {
      return matchesCategory && item.promoDetails && item.promoDetails.hasPromo;
    }

    // Katalog reguler hanya menampilkan produk non-promo agar terpisah jelas dari carousel promo di atas
    const isRegularItem = !(item.promoDetails && item.promoDetails.hasPromo);
    const matchesSearch = item.name.toLowerCase().includes(searchQuery) ||
      item.category.toLowerCase().includes(searchQuery) ||
      (item.barcode && item.barcode.toLowerCase().includes(searchQuery));

    return matchesCategory && matchesSearch && isRegularItem;
  });

  const totalFiltered = filtered.length;
  const totalPages = Math.ceil(totalFiltered / ITEMS_PER_PAGE) || 1;

  if (currentPage > totalPages) {
    currentPage = totalPages;
  }
  if (currentPage < 1) {
    currentPage = 1;
  }

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = Math.min(startIndex + ITEMS_PER_PAGE, totalFiltered);
  const paginatedProducts = filtered.slice(startIndex, endIndex);

  if (countDisplay) {
    if (totalFiltered > ITEMS_PER_PAGE) {
      countDisplay.textContent = `Menampilkan ${startIndex + 1} - ${endIndex} dari ${totalFiltered} produk pilihan (Halaman ${currentPage}/${totalPages})`;
    } else {
      countDisplay.textContent = `Menampilkan ${totalFiltered} produk pilihan`;
    }
  }

  if (totalFiltered === 0) {
    container.innerHTML = "";
    if (emptyState) emptyState.classList.remove("hidden");
    if (paginationContainer) paginationContainer.classList.add("hidden");
    return;
  } else {
    if (emptyState) emptyState.classList.add("hidden");
    if (paginationContainer) paginationContainer.classList.remove("hidden");
  }

  container.innerHTML = paginatedProducts.map((product) => {
    const isOutOfStock = isProductOutOfStock(product);
    const formattedPrice = formatRupiah(product.price);
    const imageSrc = formatGoogleDriveImageUrl(product.imageUrl || product.image);
    const promo = product.promoDetails;
    const hasPromo = Boolean(promo && promo.hasPromo);
    const stockBadgeClass = isOutOfStock
      ? "bg-red-100 text-red-700 font-bold"
      : "badge-stock";

    const promoRibbonHtml = hasPromo
      ? `<span class="absolute top-2 left-2 z-10 ${
          promo.promoType === "wholesale"
            ? "bg-amber-500"
            : promo.promoType === "b1g1" || promo.promoType === "buy_x_get_y"
            ? "bg-purple-600"
            : "bg-rose-600"
        } text-white text-[9px] sm:text-[10px] font-black px-1.5 py-0.5 rounded uppercase shadow-sm">${
          promo.shortBadge || promo.label
        }</span>`
      : "";

    const priceBlockHtml = hasPromo
      ? promo.appliesAtQty1 !== false && promo.finalPrice < product.price
        ? `<div class="flex flex-col">
             <span class="text-[10px] text-slate-400 line-through">${formattedPrice}</span>
             <span class="text-sm sm:text-xl font-extrabold text-rose-600">${formatRupiah(promo.finalPrice)}</span>
           </div>`
        : `<div class="flex flex-col">
             <span class="text-sm sm:text-xl font-extrabold text-[#0077d6]">${formattedPrice}</span>
             <span class="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded w-fit mt-0.5">${promo.label}</span>
           </div>`
      : `<span class="text-sm sm:text-xl font-extrabold text-[#0077d6]">${formattedPrice}</span>`;

    return `
      <div class="product-card rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between group bg-white ${isOutOfStock ? "opacity-80" : ""}">
        <div class="product-card-body" onclick="openProductPreview('${product.id}')">
          <div class="product-image-wrap relative">
            ${promoRibbonHtml}
            <img src="${imageSrc}" alt="${product.name}" loading="lazy" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
            <span class="absolute top-2 right-2 bg-[#38b6ff] text-white text-[9px] sm:text-[10px] font-extrabold px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-md uppercase shadow-sm">
              ${product.category}
            </span>
          </div>

          <div class="p-2.5 sm:p-4">
            <div class="flex items-center justify-between text-[10px] sm:text-xs text-slate-500 mb-1 gap-1">
              <span class="capitalize font-bold text-[#0077d6] bg-[#e8f7ff] px-1.5 py-0.5 rounded text-[10px] sm:text-xs truncate max-w-[60%]">${product.category}</span>
              <span class="${stockBadgeClass} px-1.5 py-0.5 rounded-full text-[9px] sm:text-[11px] shrink-0">${product.stock || 'Ready'}</span>
            </div>

            <h3 class="font-bold text-slate-800 text-xs sm:text-base mb-1 group-hover:text-[#38b6ff] transition-colors line-clamp-2 leading-snug sm:leading-normal" title="${product.name}">
              ${product.name}
            </h3>
            
            <p class="text-[10px] sm:text-xs text-slate-400 mb-1.5 sm:mb-2 truncate">${product.unit || '1 Pcs'}</p>

            <div class="mb-2 sm:mb-4">
              ${priceBlockHtml}
            </div>
          </div>
        </div>

        <div class="p-2.5 sm:p-4 pt-0 space-y-1.5 sm:space-y-2">
          ${isOutOfStock ? `
            <button disabled class="w-full py-1.5 sm:py-2.5 px-2 sm:px-3 rounded-xl bg-slate-200 text-slate-500 text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-not-allowed">
              <span>Stok Habis</span>
            </button>
          ` : `
            <button onclick="addToCart('${product.id}', 1)" class="w-full py-1.5 sm:py-2.5 px-2 sm:px-3 rounded-xl bg-gradient-to-r from-[#ff66c4] to-[#e043a5] hover:from-[#e043a5] text-white text-[11px] sm:text-sm font-extrabold flex items-center justify-center gap-1.5 sm:gap-2 shadow-sm transition">
              <i class="fas fa-cart-plus text-xs sm:text-base"></i>
              <span>+ Keranjang</span>
            </button>
          `}
          
          <button onclick="orderSingleItemWA('${product.id}')" class="w-full py-1 sm:py-2 px-2 sm:px-3 rounded-xl bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-[10px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition">
            <i class="fab fa-whatsapp text-emerald-600 text-xs sm:text-sm"></i>
            <span class="truncate">Tanya WA</span>
          </button>
        </div>
      </div>
    `;
  }).join("");

  renderPaginationControls(totalPages, totalFiltered, startIndex, endIndex);
}

/**
 * Render tombol navigasi halaman (Pagination)
 */
function renderPaginationControls(totalPages, totalFiltered, startIndex, endIndex) {
  const paginationContainer = document.getElementById("paginationContainer");
  const paginationInfo = document.getElementById("paginationInfo");
  const paginationButtons = document.getElementById("paginationButtons");

  if (!paginationContainer || !paginationButtons) return;

  if (totalFiltered <= ITEMS_PER_PAGE) {
    paginationContainer.classList.add("hidden");
    return;
  }

  paginationContainer.classList.remove("hidden");

  if (paginationInfo) {
    paginationInfo.textContent = `Menampilkan ${startIndex + 1} - ${endIndex} dari ${totalFiltered} produk`;
  }

  let btnsHtml = "";

  // Tombol Prev
  btnsHtml += `
    <button onclick="goToCatalogPage(${currentPage - 1})" ${currentPage <= 1 ? 'disabled' : ''}
      class="px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1 ${
        currentPage <= 1
          ? 'bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed'
          : 'bg-white text-slate-700 hover:bg-sky-50 hover:text-[#0077d6] border-slate-300 shadow-sm'
      }">
      <i class="fas fa-chevron-left text-[10px]"></i>
      <span class="hidden sm:inline">Sebelumnya</span>
    </button>
  `;

  // Nomor halaman
  const maxButtonsToShow = 5;
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + maxButtonsToShow - 1);
  if (endPage - startPage < maxButtonsToShow - 1) {
    startPage = Math.max(1, endPage - maxButtonsToShow + 1);
  }

  if (startPage > 1) {
    btnsHtml += `
      <button onclick="goToCatalogPage(1)" class="w-8 h-8 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition">1</button>
    `;
    if (startPage > 2) {
      btnsHtml += `<span class="px-1 text-slate-400 text-xs">...</span>`;
    }
  }

  for (let i = startPage; i <= endPage; i++) {
    const isActive = i === currentPage;
    btnsHtml += `
      <button onclick="goToCatalogPage(${i})"
        class="w-8 h-8 rounded-xl text-xs font-bold transition ${
          isActive
            ? 'bg-gradient-to-r from-[#38b6ff] to-[#0099ff] text-white shadow-sm shadow-sky-400/30'
            : 'border border-slate-200 bg-white text-slate-700 hover:bg-sky-50 hover:text-[#0077d6]'
        }">
        ${i}
      </button>
    `;
  }

  if (endPage < totalPages) {
    if (endPage < totalPages - 1) {
      btnsHtml += `<span class="px-1 text-slate-400 text-xs">...</span>`;
    }
    btnsHtml += `
      <button onclick="goToCatalogPage(${totalPages})" class="w-8 h-8 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition">${totalPages}</button>
    `;
  }

  // Tombol Next
  btnsHtml += `
    <button onclick="goToCatalogPage(${currentPage + 1})" ${currentPage >= totalPages ? 'disabled' : ''}
      class="px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1 ${
        currentPage >= totalPages
          ? 'bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed'
          : 'bg-white text-slate-700 hover:bg-sky-50 hover:text-[#0077d6] border-slate-300 shadow-sm'
      }">
      <span class="hidden sm:inline">Selanjutnya</span>
      <i class="fas fa-chevron-right text-[10px]"></i>
    </button>
  `;

  paginationButtons.innerHTML = btnsHtml;
}

/**
 * Pindah ke halaman tertentu dan scroll ke atas katalog
 */
function goToCatalogPage(page) {
  currentPage = page;
  renderProducts();

  const grid = document.getElementById("productGridContainer");
  if (grid) {
    grid.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function updateCategoryCounts() {
  const categoryKeys = [
    { key: "bumbu-rempah", name: "bumbu & rempah" },
    { key: "frozen-food", name: "frozen food" },
    { key: "kebersihan-rumah", name: "kebersihan rumah" },
    { key: "makanan-kaleng-olahan", name: "makanan kaleng & olahan" },
    { key: "makanan-ringan-snack", name: "makanan ringan & snack" },
    { key: "mi-pasta-makanan-instan", name: "mi, pasta & makanan instan" },
    { key: "minuman", name: "minuman" },
    { key: "obat-kesehatan", name: "obat & kesehatan" },
    { key: "perawatan-pribadi", name: "perawatan pribadi" },
    { key: "perawatan-rumah", name: "perawatan rumah" },
    { key: "perlengkapan-rumah-tangga", name: "perlengkapan rumah tangga" },
    { key: "rokok-tembakau", name: "rokok & tembakau" },
    { key: "sembako", name: "sembako" },
    { key: "susu-produk-bayi", name: "susu & produk bayi" },
    { key: "tisu-produk-kertas", name: "tisu & produk kertas" },
    { key: "umum", name: "umum" }
  ];

  const totalEl = document.getElementById("count-all");
  if (totalEl) totalEl.textContent = productsList.length;

  categoryKeys.forEach((cat) => {
    const badgeEl = document.getElementById(`count-${cat.key}`);
    if (badgeEl) {
      const targetNorm = normalizeCategoryKey(cat.name);
      const count = productsList.filter((p) => {
        const itemNorm = normalizeCategoryKey(p.category);
        return itemNorm === targetNorm || itemNorm.includes(targetNorm);
      }).length;
      badgeEl.textContent = count;
    }
  });
}

// ==============================================================================
// 5 SARAN PENCARIAN PRODUK OTOMATIS (AUTOCOMPLETE SUGGESTIONS WEB)
// ==============================================================================
function updateWebSearchSuggestions(rawQuery) {
  const dropdown = document.getElementById("searchSuggestionsDropdown");
  const list = document.getElementById("searchSuggestionsList");
  const count = document.getElementById("searchSuggestionsCount");
  const footer = document.getElementById("searchSuggestionsFooter");
  const footerText = document.getElementById("searchSuggestionsFooterText");
  if (!dropdown || !list) return;

  const q = (rawQuery || "").trim().toLowerCase();
  if (q.length === 0) {
    dropdown.classList.add("hidden");
    return;
  }

  // Filter produk yang namanya mengandung kata kunci atau kategorinya cocok
  const matches = (productsList || []).filter((p) => {
    const name = (p.name || "").toLowerCase();
    const cat = (p.category || "").toLowerCase();
    return name.includes(q) || cat.includes(q);
  });

  const top5 = matches.slice(0, 5);

  if (top5.length === 0) {
    list.innerHTML = `
      <div class="p-4 text-center text-xs text-slate-400">
        <i class="fas fa-search-minus mr-1.5 text-slate-300 text-sm"></i>
        Tidak ada saran produk untuk "<strong class="text-slate-600">${q.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</strong>"
      </div>
    `;
    if (count) count.textContent = "0 produk";
    if (footer) footer.classList.add("hidden");
    dropdown.classList.remove("hidden");
    return;
  }

  if (count) count.textContent = `${matches.length > 5 ? '5 dari ' + matches.length : matches.length} produk`;
  if (footer) footer.classList.remove("hidden");
  if (footerText) footerText.textContent = `Lihat semua ${matches.length} hasil untuk "${q}"`;

  list.innerHTML = top5.map((product) => {
    const effectivePrice = product.promoDetails && product.promoDetails.hasPromo
      ? product.promoDetails.finalPrice
      : product.price;
    const formattedPrice = formatRupiah(effectivePrice);
    const imageSrc = formatGoogleDriveImageUrl(product.imageUrl || product.image);
    const hasPromo = product.promoDetails && product.promoDetails.hasPromo;

    // Highlight teks pencarian
    const escapedQuery = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(${escapedQuery})`, "gi");
    const highlightedName = (product.name || "").replace(
      regex,
      '<span class="text-[#0077d6] font-black underline decoration-sky-300">$1</span>'
    );

    return `
      <div class="suggestion-item p-3 hover:bg-sky-50/70 transition flex items-center justify-between gap-3 cursor-pointer group"
           onclick="selectWebSearchSuggestion('${product.id}')">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-12 h-12 rounded-xl bg-slate-50 border border-slate-200/80 p-1 flex items-center justify-center shrink-0 overflow-hidden">
            <img src="${imageSrc}" alt="${product.name}" class="w-full h-full object-contain"
                 onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=100';">
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 mb-0.5">
              <span class="text-[10px] font-bold text-[#0077d6] bg-[#e8f7ff] px-1.5 py-0.2 rounded">${product.category}</span>
              ${hasPromo ? `<span class="text-[9px] font-black text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded-full">PROMO</span>` : ""}
            </div>
            <h4 class="text-xs sm:text-sm font-bold text-slate-800 group-hover:text-[#0077d6] transition-colors truncate">
              ${highlightedName}
            </h4>
            <p class="text-xs font-black text-[#0077d6] mt-0.5">${formattedPrice}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" onclick="event.stopPropagation(); addToCart('${product.id}', 1); showToast('Produk ditambahkan ke keranjang!', 'success');"
            class="px-2.5 py-1.5 bg-gradient-to-r from-[#ff66c4] to-[#e043a5] text-white rounded-lg text-xs font-extrabold shadow-xs hover:opacity-90 transition flex items-center gap-1">
            <i class="fas fa-cart-plus text-[10px]"></i>
            <span class="hidden sm:inline">+ Beli</span>
          </button>
          <i class="fas fa-chevron-right text-slate-300 group-hover:text-[#0077d6] text-xs transition"></i>
        </div>
      </div>
    `;
  }).join("");

  dropdown.classList.remove("hidden");
}

function selectWebSearchSuggestion(productId) {
  const dropdown = document.getElementById("searchSuggestionsDropdown");
  const searchInput = document.getElementById("searchInput");
  if (dropdown) dropdown.classList.add("hidden");

  const product = (productsList || []).find((p) => String(p.id) === String(productId));
  if (product && searchInput) {
    searchInput.value = product.name;
    searchQuery = product.name.toLowerCase().trim();
  }
  openProductPreview(productId);
}

function handleSelectAllSearchResults() {
  const dropdown = document.getElementById("searchSuggestionsDropdown");
  const searchInput = document.getElementById("searchInput");
  if (dropdown) dropdown.classList.add("hidden");
  if (searchInput) {
    searchQuery = searchInput.value.toLowerCase().trim();
    searchInput.blur();
  }
  currentPage = 1;
  renderProducts();
  scrollToCatalogSection();
}

function setupEventListeners() {
  const searchInput = document.getElementById("searchInput");
  let searchScrollTimeout = null;

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      searchQuery = e.target.value.toLowerCase().trim();
      currentPage = 1;
      renderProducts();

      // Perbarui 5 saran pencarian produk instan
      updateWebSearchSuggestions(e.target.value);

      // Saat melakukan pencarian produk, langsung slide halus ke bagian katalog
      if (searchQuery.length > 0) {
        clearTimeout(searchScrollTimeout);
        if (!e.isTrusted) {
          // Klik filter cepat (Minyak 2L, Beras, dll) -> langsung slide seketika
          scrollToCatalogSection();
        } else {
          // Diketik langsung oleh pengguna -> jeda 150ms agar animasi slide mulus saat mengetik
          searchScrollTimeout = setTimeout(() => {
            scrollToCatalogSection();
          }, 150);
        }
      }
    });

    searchInput.addEventListener("focus", (e) => {
      if (e.target.value.trim().length > 0) {
        updateWebSearchSuggestions(e.target.value);
      }
    });

    // Menangani tombol Enter: langsung slide seketika ke katalog dan sembunyikan keyboard di mobile
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const dropdown = document.getElementById("searchSuggestionsDropdown");
        if (dropdown) dropdown.classList.add("hidden");
        clearTimeout(searchScrollTimeout);
        scrollToCatalogSection();
        if (searchQuery.length > 0) {
          searchInput.blur();
        }
      } else if (e.key === "Escape") {
        const dropdown = document.getElementById("searchSuggestionsDropdown");
        if (dropdown) dropdown.classList.add("hidden");
      }
    });

    // Tutup dropdown saran saat klik di luar kotak pencarian
    document.addEventListener("click", (e) => {
      const dropdown = document.getElementById("searchSuggestionsDropdown");
      if (dropdown && !dropdown.classList.contains("hidden")) {
        if (!dropdown.contains(e.target) && e.target !== searchInput) {
          dropdown.classList.add("hidden");
        }
      }
    });

    // Klik ikon kaca pembesar (search icon) untuk langsung slide ke katalog
    const searchIcon = searchInput.parentElement ? searchInput.parentElement.querySelector(".fa-search") : null;
    if (searchIcon) {
      searchIcon.style.cursor = "pointer";
      searchIcon.addEventListener("click", () => {
        if (searchQuery.length > 0) {
          scrollToCatalogSection();
        } else {
          searchInput.focus();
        }
      });
    }
  }

  const categoryBtns = document.querySelectorAll(".category-tab-btn");
  categoryBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      categoryBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeCategory = btn.getAttribute("data-category");
      currentPage = 1;
      renderProducts();
      scrollCategoryPillIntoView(btn);

      // Scroll otomatis dan mulus ke bagian katalog produk
      scrollToCatalogSection();
    });
  });

  initCategoryRailControls();
}

/**
 * Geser rail kategori secara horizontal agar pill aktif terlihat di tengah
 * (tidak memakai scrollIntoView supaya tidak bentrok dengan scrollToCatalogSection)
 */
function scrollCategoryPillIntoView(btn) {
  const rail = document.getElementById("categoryRail");
  const wrapper = document.getElementById("categoryRailWrapper");
  if (!rail || !btn || (wrapper && wrapper.classList.contains("is-expanded"))) return;

  const targetLeft = btn.offsetLeft - (rail.clientWidth / 2) + (btn.offsetWidth / 2);
  rail.scrollTo({
    left: Math.max(0, targetLeft),
    behavior: "smooth"
  });
}

/**
 * Kontrol navigasi horizontal (< >), fade tepi, dan toggle "Lihat Semua" pada Category Pill Rail
 */
function initCategoryRailControls() {
  const rail = document.getElementById("categoryRail");
  const wrapper = document.getElementById("categoryRailWrapper");
  const fadeLeft = document.getElementById("catFadeLeft");
  const fadeRight = document.getElementById("catFadeRight");
  const scrollControls = document.getElementById("catScrollControls");
  const leftBtn = document.getElementById("catScrollLeftBtn");
  const rightBtn = document.getElementById("catScrollRightBtn");
  const toggleBtn = document.getElementById("catExpandToggleBtn");
  const toggleText = document.getElementById("catExpandToggleText");
  const toggleIcon = document.getElementById("catExpandToggleIcon");
  if (!rail || !wrapper) return;

  const updateRailState = () => {
    const isExpanded = wrapper.classList.contains("is-expanded");
    if (isExpanded) {
      if (fadeLeft) fadeLeft.style.opacity = "0";
      if (fadeRight) fadeRight.style.opacity = "0";
      return;
    }

    const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
    const current = rail.scrollLeft;
    const atStart = current <= 4;
    const atEnd = current >= maxScroll - 4;

    if (fadeLeft) fadeLeft.style.opacity = atStart ? "0" : "1";
    if (fadeRight) fadeRight.style.opacity = atEnd || maxScroll === 0 ? "0" : "1";
    if (leftBtn) leftBtn.disabled = atStart;
    if (rightBtn) rightBtn.disabled = atEnd || maxScroll === 0;
  };

  if (leftBtn) {
    leftBtn.addEventListener("click", () => {
      rail.scrollBy({ left: -320, behavior: "smooth" });
    });
  }

  if (rightBtn) {
    rightBtn.addEventListener("click", () => {
      rail.scrollBy({ left: 320, behavior: "smooth" });
    });
  }

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const expanded = wrapper.classList.toggle("is-expanded");
      toggleBtn.setAttribute("aria-expanded", String(expanded));
      if (toggleText) toggleText.textContent = expanded ? "Ringkas" : "Lihat Semua";
      if (toggleIcon) toggleIcon.classList.toggle("rotate-180", expanded);
      if (scrollControls) {
        scrollControls.classList.toggle("sm:flex", !expanded);
        scrollControls.classList.toggle("sm:hidden", expanded);
      }
      requestAnimationFrame(updateRailState);
    });
  }

  rail.addEventListener("scroll", updateRailState, { passive: true });
  window.addEventListener("resize", updateRailState, { passive: true });
  requestAnimationFrame(updateRailState);
}

/**
 * Scroll otomatis & halus ke seksi katalog produk
 */
function scrollToCatalogSection() {
  const catalogSection = document.getElementById("katalog");
  if (!catalogSection) return;

  // Hitung kompensasi tinggi sticky header & sticky search bar secara dinamis
  const header = document.querySelector("header");
  const searchSection = document.getElementById("searchSection") || document.querySelector("section.sticky");

  const headerHeight = header ? header.getBoundingClientRect().height : 80;
  const searchHeight = searchSection ? searchSection.getBoundingClientRect().height : 90;
  const totalOffset = headerHeight + searchHeight + 16; // Margin 16px agar rapi di bawah search bar

  const currentScrollY = window.scrollY || window.pageYOffset || 0;
  const elementPosition = catalogSection.getBoundingClientRect().top;
  const offsetPosition = Math.max(0, elementPosition + currentScrollY - totalOffset);

  window.scrollTo({
    top: offsetPosition,
    behavior: "smooth"
  });
}

function selectCategory(categoryName) {
  const categoryBtns = document.querySelectorAll(".category-tab-btn");
  let activeBtn = null;
  categoryBtns.forEach((btn) => {
    if (btn.getAttribute("data-category") === categoryName) {
      btn.classList.add("active");
      activeBtn = btn;
    } else {
      btn.classList.remove("active");
    }
  });

  activeCategory = categoryName;
  currentPage = 1;
  renderProducts();
  if (activeBtn) scrollCategoryPillIntoView(activeBtn);
  scrollToCatalogSection();
}

// ==============================================================================
// BANNER SLIDER PROMOSI (DINAMIS SUPABASE + AUTOPLAY + FALLBACK)
// ==============================================================================
async function fetchBannersFromDatabase() {
  const supabaseClient = getSupabaseClient();
  if (supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from("banners")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        bannersList = data.map((b, idx) => ({
          id: b.id,
          title: b.title,
          subtitle: b.description || "",
          description: b.description || "",
          tag: b.badge_text || "KATALOG ONLINE",
          badge_text: b.badge_text || "KATALOG ONLINE",
          button_text: b.button_text || "Lihat Katalog Produk",
          button_url: b.button_url || "#katalog",
          bgGradient: BANNER_GRADIENT_PALETTES[idx % BANNER_GRADIENT_PALETTES.length],
          image: formatGoogleDriveImageUrl(b.image_url),
          image_url: formatGoogleDriveImageUrl(b.image_url),
          sort_order: b.sort_order || idx + 1
        }));
        renderBannerSlider();
        return;
      }
    } catch (err) {
      console.warn("Gagal memuat banner dari Supabase, menggunakan banner default:", err);
    }
  }

  // Gunakan banner default jika tabel belum ada atau kosong
  bannersList = [...DEFAULT_BANNERS];
  renderBannerSlider();
}

let activeMainBanners = [];
let bannerResponsiveBound = false;
let bannerTouchBound = false;

function isDesktopBentoViewport() {
  return window.matchMedia && window.matchMedia("(min-width: 1024px)").matches;
}

function initBannerSlider() {
  // Bind listener perubahan ukuran layar (Desktop Bento <-> Mobile 1-Banner Slider) sekali saja
  if (!bannerResponsiveBound && window.matchMedia) {
    bannerResponsiveBound = true;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMqChange = () => renderBannerSlider();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onMqChange);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(onMqChange);
    }
  }

  // Render awal dengan data lokal / default dahulu agar tidak ada jeda kosong
  renderBannerSlider();
  // Ambil data terbaru secara dinamis dari Supabase
  fetchBannersFromDatabase();
}

function renderBannerSlider() {
  const heroGrid = document.getElementById("heroBentoGrid");
  const bannerWrapper = document.getElementById("bannerWrapper");
  const bannerDots = document.getElementById("bannerDots");
  const sideContainer = document.getElementById("heroSideBanners");
  const prevBtn = document.getElementById("bannerPrevBtn");
  const nextBtn = document.getElementById("bannerNextBtn");
  if (!bannerWrapper || !bannerDots || bannersList.length === 0) return;

  const isDesktop = isDesktopBentoViewport();
  let mainSlides = [...bannersList];
  let sideSlides = [];

  // Mode Desktop (>= 1024px): Bento Grid (1 Besar Kiri + maks 2 Bertumpuk Kanan)
  // Mode Mobile (< 1024px): Semua banner masuk ke 1 slider penuh
  if (isDesktop && bannersList.length >= 2) {
    if (bannersList.length >= 3) {
      sideSlides = bannersList.slice(-2);
      mainSlides = bannersList.slice(0, -2);
    } else {
      // Jika baru ada 2 banner aktif di Admin: Kiri #1, Kanan #2 (penuh tinggi)
      mainSlides = [bannersList[0]];
      sideSlides = [bannersList[1]];
    }
  }

  activeMainBanners = mainSlides;
  currentBannerIndex = 0;

  // Atur layout Bento Grid & kolom kanan
  if (heroGrid) {
    heroGrid.classList.toggle("has-side-banners", isDesktop && sideSlides.length > 0);
  }
  if (sideContainer) {
    if (isDesktop && sideSlides.length > 0) {
      sideContainer.classList.add("hidden", "lg:grid");
      sideContainer.classList.toggle("single-side", sideSlides.length === 1);
      sideContainer.innerHTML = sideSlides.map((banner) => {
        const imgSrc = formatGoogleDriveImageUrl(banner.image_url || banner.image);
        return `
          <a href="${banner.button_url || '#katalog'}" class="hero-side-card group" style="background: ${banner.bgGradient}">
            <div class="z-10 min-w-0 flex-1">
              <span class="inline-block px-2.5 py-0.5 bg-white/20 backdrop-blur-sm rounded-full text-[10px] font-extrabold uppercase tracking-wider mb-1.5 text-white border border-white/30">
                ${banner.badge_text || banner.tag}
              </span>
              <h3 class="text-sm xl:text-base font-extrabold leading-snug line-clamp-2 drop-shadow-sm mb-1">${banner.title}</h3>
              <p class="text-[11px] xl:text-xs text-white/90 line-clamp-1 mb-2">${banner.description || banner.subtitle}</p>
              <span class="inline-flex items-center gap-1.5 text-[11px] font-extrabold bg-white/20 group-hover:bg-white group-hover:text-slate-900 px-3 py-1 rounded-full transition">
                <span>${banner.button_text || 'Lihat Promo'}</span>
                <i class="fas fa-arrow-right text-[9px]"></i>
              </span>
            </div>
            <div class="w-20 h-20 xl:w-24 xl:h-24 rounded-xl overflow-hidden shadow-lg border-2 border-white/30 shrink-0">
              <img src="${imgSrc}" alt="${banner.title}" class="hero-side-thumb w-full h-full object-cover transition-transform duration-300" onerror="if(this.dataset.errored) return; this.dataset.errored='1'; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=800';">
            </div>
          </a>
        `;
      }).join("");
    } else {
      sideContainer.innerHTML = "";
      sideContainer.classList.add("hidden");
      sideContainer.classList.remove("lg:grid", "single-side");
    }
  }

  // Render Main Banner Slider (Kiri di Desktop, Penuh di Mobile)
  bannerWrapper.innerHTML = mainSlides.map((banner) => {
    const imgSrc = formatGoogleDriveImageUrl(banner.image_url || banner.image);
    return `
      <div class="banner-slide flex-shrink-0 w-full relative rounded-2xl overflow-hidden p-5 sm:p-7 lg:p-8 text-white min-h-[195px] sm:min-h-[235px] lg:min-h-[290px] flex items-center justify-between gap-3" style="background: ${banner.bgGradient}">
        <div class="z-10 max-w-lg">
          <span class="inline-block px-3 py-1 bg-white/20 backdrop-blur-md rounded-full text-[11px] font-extrabold uppercase tracking-wider mb-2 text-white border border-white/30">
            ${banner.badge_text || banner.tag}
          </span>
          <h2 class="text-xl sm:text-3xl lg:text-[32px] font-extrabold mb-2 leading-tight drop-shadow-sm">${banner.title}</h2>
          <p class="text-xs sm:text-base opacity-95 mb-4 font-medium line-clamp-2">${banner.description || banner.subtitle}</p>
          <a href="${banner.button_url || '#katalog'}" class="inline-flex items-center gap-2 bg-white text-slate-900 font-bold px-4 sm:px-5 py-2 sm:py-2.5 rounded-full hover:bg-slate-100 transition shadow-lg text-xs sm:text-sm">
            <span>${banner.button_text || 'Lihat Katalog Produk'}</span>
            <i class="fas fa-arrow-right text-[#ff66c4]"></i>
          </a>
        </div>
        <div class="w-24 h-24 sm:w-36 sm:h-36 lg:w-52 lg:h-44 rounded-xl overflow-hidden shadow-2xl border-2 border-white/30 shrink-0 transform lg:rotate-2">
          <img src="${imgSrc}" alt="${banner.title}" class="w-full h-full object-cover" onerror="if(this.dataset.errored) return; this.dataset.errored='1'; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=800';">
        </div>
      </div>
    `;
  }).join("");

  // Tampilkan dots & tombol panah hanya jika mainSlides > 1
  const hasMultipleMain = mainSlides.length > 1;
  bannerDots.classList.toggle("hidden", !hasMultipleMain);
  bannerDots.innerHTML = hasMultipleMain
    ? mainSlides.map((_, idx) => `
        <button type="button" onclick="goToBanner(${idx})" class="w-2.5 h-2.5 rounded-full transition-all duration-300 ${idx === 0 ? 'bg-[#38b6ff] w-7' : 'bg-white/70 hover:bg-white'}" id="dot-${idx}" aria-label="Slide ${idx + 1}"></button>
      `).join("")
    : "";

  // Pertahankan class 'hidden' agar tombol panah tidak muncul di mobile
  if (prevBtn && nextBtn) {
    prevBtn.classList.add("hidden");
    prevBtn.classList.toggle("sm:inline-flex", hasMultipleMain);
    nextBtn.classList.add("hidden");
    nextBtn.classList.toggle("sm:inline-flex", hasMultipleMain);
  }

  // Touch swipe support untuk mode mobile
  if (!bannerTouchBound) {
    bannerTouchBound = true;
    let touchStartX = 0;
    bannerWrapper.addEventListener("touchstart", (e) => {
      touchStartX = e.changedTouches[0].screenX;
    }, { passive: true });
    bannerWrapper.addEventListener("touchend", (e) => {
      if (activeMainBanners.length <= 1) return;
      const diff = e.changedTouches[0].screenX - touchStartX;
      if (Math.abs(diff) > 40) {
        stepBanner(diff < 0 ? 1 : -1);
      }
    }, { passive: true });
  }

  updateBannerPosition();
  startBannerAutoPlay();
}

function startBannerAutoPlay() {
  clearInterval(bannerInterval);
  if (activeMainBanners.length <= 1) return;
  bannerInterval = setInterval(() => {
    currentBannerIndex = (currentBannerIndex + 1) % activeMainBanners.length;
    updateBannerPosition();
  }, 4500);
}

function stepBanner(delta) {
  if (activeMainBanners.length <= 1) return;
  currentBannerIndex = (currentBannerIndex + delta + activeMainBanners.length) % activeMainBanners.length;
  updateBannerPosition();
  startBannerAutoPlay();
}
window.stepBanner = stepBanner;

function goToBanner(index) {
  if (index < 0 || index >= activeMainBanners.length) return;
  currentBannerIndex = index;
  updateBannerPosition();
  startBannerAutoPlay();
}

function updateBannerPosition() {
  const bannerWrapper = document.getElementById("bannerWrapper");
  if (!bannerWrapper || activeMainBanners.length === 0) return;

  bannerWrapper.style.transform = `translateX(-${currentBannerIndex * 100}%)`;

  activeMainBanners.forEach((_, idx) => {
    const dot = document.getElementById(`dot-${idx}`);
    if (dot) {
      if (idx === currentBannerIndex) {
        dot.className = "w-7 h-2.5 rounded-full bg-[#38b6ff] transition-all duration-300";
      } else {
        dot.className = "w-2.5 h-2.5 rounded-full bg-white/70 hover:bg-white transition-all duration-300";
      }
    }
  });
}

// ==============================================================================
// PRODUCT DETAIL PREVIEW MODAL
// ==============================================================================
function openProductPreview(productId) {
  const product = productsList.find(p => String(p.id) === String(productId));
  if (!product) return;

  const isPromo = product.promoDetails && product.promoDetails.hasPromo;
  const promo = product.promoDetails;
  const isOutOfStock = isProductOutOfStock(product);
  const imageSrc = formatGoogleDriveImageUrl(product.imageUrl || product.image);

  // Populate modal content
  document.getElementById("previewImage").src = imageSrc;
  document.getElementById("previewImage").alt = product.name;
  document.getElementById("previewName").textContent = product.name;
  document.getElementById("previewCategory").textContent = product.category;
  const stockEl = document.getElementById("previewStock");
  if (stockEl) {
    stockEl.textContent = product.stock || "Ready";
    stockEl.className = isOutOfStock
      ? "px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700"
      : "badge-stock px-2.5 py-0.5 rounded-full text-xs font-bold";
  }
  document.getElementById("previewUnit").textContent = product.unit || "1 Pcs";

  const priceEl = document.getElementById("previewPrice");
  if (priceEl) {
    const directDrop = isPromo && promo.appliesAtQty1 !== false && promo.finalPrice < product.price;
    let html = "";

    if (directDrop) {
      html = `
        <div class="flex items-baseline gap-2 flex-wrap">
          <span class="text-2xl font-black text-rose-600">${formatRupiah(promo.finalPrice)}</span>
          <span class="text-sm text-slate-400 line-through font-semibold">${formatRupiah(product.price)}</span>
          <span class="text-xs font-extrabold bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md uppercase">${promo.label}</span>
        </div>
      `;
    } else if (isPromo && (promo.promoType === "b1g1" || promo.promoType === "buy_x_get_y")) {
      html = `
        <div class="flex items-baseline gap-2 flex-wrap">
          <span class="text-2xl font-black text-[#0077d6]">${formatRupiah(product.price)}</span>
          <span class="text-xs font-extrabold bg-purple-100 text-purple-700 px-2 py-0.5 rounded-md uppercase">${promo.label}</span>
        </div>
      `;
    } else if (isPromo && promo.promoType === "wholesale") {
      html = `
        <div class="flex items-baseline gap-2 flex-wrap">
          <span class="text-2xl font-black text-[#0077d6]">${formatRupiah(product.price)}</span>
          <span class="text-xs font-extrabold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md uppercase">${promo.label}</span>
        </div>
      `;
    } else if (isPromo) {
      html = `
        <div class="flex items-baseline gap-2 flex-wrap">
          <span class="text-2xl font-black text-[#0077d6]">${formatRupiah(product.price)}</span>
          <span class="text-xs font-extrabold bg-rose-100 text-rose-700 px-2 py-0.5 rounded-md uppercase">${promo.label}</span>
        </div>
      `;
    } else {
      html = `<span class="text-2xl font-black text-[#0077d6]">${formatRupiah(product.price)}</span>`;
    }

    // Tampilkan daftar lengkap semua aturan promo aktif dari POS (Grosir bertingkat, Diskon %, Potongan Rp, Buy X Get Y)
    const tiers = Array.isArray(product.posPromoTiers) ? product.posPromoTiers : [];
    if (tiers.length > 0) {
      const unitLabel = (promo && promo.unitName) || product.unit || "Pcs";
      html += `
        <div class="mt-2 space-y-1">
          <div class="text-[11px] font-bold text-slate-500 uppercase tracking-wide">Promo Aktif (POS):</div>
          ${tiers.map((t) => {
            const desc = describePosPromoTier(t, unitLabel);
            const endText = formatPosPromoEndDate(t.end_date);
            return `
              <div class="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1 flex items-center justify-between gap-2 flex-wrap">
                <span><i class="fas fa-tag text-emerald-600 mr-1"></i>${desc}</span>
                ${endText ? `<span class="text-[10px] text-emerald-700 font-medium">s/d ${endText}</span>` : ""}
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    priceEl.innerHTML = html;
  }

  // Set button actions
  const addBtn = document.getElementById("previewAddCartBtn");
  if (addBtn) {
    addBtn.disabled = isOutOfStock;
    if (isOutOfStock) {
      addBtn.className = "w-full py-3 px-4 rounded-xl bg-slate-200 text-slate-500 text-sm font-bold flex items-center justify-center gap-2 cursor-not-allowed";
      addBtn.innerHTML = `<span>Stok Habis</span>`;
      addBtn.onclick = null;
    } else {
      addBtn.className = "w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#ff66c4] to-[#e043a5] hover:from-[#e043a5] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition";
      addBtn.innerHTML = `<i class="fas fa-cart-plus"></i><span>+ Tambah ke Keranjang</span>`;
      addBtn.onclick = () => {
        addToCart(product.id, 1);
      };
    }
  }
  document.getElementById("previewWaBtn").onclick = () => {
    orderSingleItemWA(product.id);
  };

  // Show modal
  const modal = document.getElementById("productPreviewModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    document.body.classList.add("overflow-hidden");
  }
}

function closeProductPreview() {
  const modal = document.getElementById("productPreviewModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    const sectionModal = document.getElementById("sectionDetailModal");
    if (!sectionModal || sectionModal.classList.contains("hidden")) {
      document.body.classList.remove("overflow-hidden");
    }
  }
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast-notification fixed bottom-6 right-6 z-[90] px-5 py-3 rounded-2xl text-white font-bold text-xs md:text-sm shadow-2xl transition-all duration-300 transform translate-y-4 opacity-0 flex items-center gap-2 ${
    type === 'success' ? 'bg-gradient-to-r from-[#38b6ff] to-[#0099ff]' : 'bg-slate-800'
  }`;
  
  toast.innerHTML = `
    <i class="${type === 'success' ? 'fas fa-check-circle' : 'fas fa-info-circle'} text-base"></i>
    <span>${message}</span>
  `;

  document.body.appendChild(toast);

  setTimeout(() => toast.classList.remove("translate-y-4", "opacity-0"), 50);
  setTimeout(() => {
    toast.classList.add("translate-y-4", "opacity-0");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(amount);
}

/**
 * ==============================================================================
 * DYNAMIC PROMOTIONAL SECTION / CATALOG MANAGER (KLIK INDOMARET STYLE)
 * Mengambil seksi aktif dari Supabase dan me-render carousel bertema di beranda
 * ==============================================================================
 */
let dynamicPromoSections = [];

async function fetchDynamicPromotionalSections() {
  const container = document.getElementById("dynamicPromotionalSectionsContainer");
  if (!container) return;

  const supabaseClient = getSupabaseClient();
  if (!supabaseClient) return;

  try {
    // 1. Ambil data seksi aktif yang diurutkan berdasarkan display_order
    const { data: sections, error: secError } = await supabaseClient
      .from("promotional_sections")
      .select("*")
      .eq("is_active", true)
      .order("display_order", { ascending: true });

    if (secError || !sections || sections.length === 0) {
      container.innerHTML = "";
      return;
    }

    // 2. Ambil data relasi items secara aman tanpa bergantung pada foreign-key cache PostgREST
    const sectionIds = sections.map((s) => s.id);
    let items = [];
    try {
      const { data: rawItems, error: itemError } = await supabaseClient
        .from("promotional_section_items")
        .select("id, section_id, product_id, sort_order")
        .in("section_id", sectionIds)
        .order("sort_order", { ascending: true });

      if (!itemError && rawItems) {
        items = rawItems;
      } else if (itemError) {
        console.warn("Info item seksi promo:", itemError);
      }
    } catch (itErr) {
      console.warn("Gagal load item seksi:", itErr);
    }

    // Siapkan peta produk dari productsList (sudah ter-merge live dengan POS CAB-01 jika tersedia)
    const prodMap = new Map((productsList || []).map((p) => [String(p.id), p]));
    const hasStrictPosReady =
      Array.isArray(posLiveIndex?.rows) &&
      posLiveIndex.rows.length > 0 &&
      Array.isArray(productsList) &&
      productsList.length > 0;
    const missingProductIds = items
      .map((it) => String(it.product_id))
      .filter((pid) => !prodMap.has(pid));

    if (!hasStrictPosReady && missingProductIds.length > 0) {
      try {
        const { data: dbProds } = await supabaseClient
          .from("products")
          .select("*")
          .in("id", missingProductIds);
        (dbProds || []).forEach((p) => prodMap.set(String(p.id), mapProductWithPromo(p, posLiveIndex)));
      } catch (pErr) {
        console.warn("Gagal mengambil detail produk seksi promo:", pErr);
      }
    }

    // Gabungkan produk ke masing-masing seksi
    const itemsBySection = {};
    items.forEach((it) => {
      if (!itemsBySection[it.section_id]) {
        itemsBySection[it.section_id] = [];
      }
      const p = prodMap.get(String(it.product_id));
      if (p) {
        const resolved = p.posSynced !== undefined ? p : mapProductWithPromo(p, posLiveIndex);
        if (!resolved.isPosInactive) {
          itemsBySection[it.section_id].push(resolved);
        }
      }
    });

    dynamicPromoSections = sections.map((sec) => ({
      ...sec,
      products: itemsBySection[sec.id] || []
    }));

    renderDynamicPromotionalSections();

    // Otomatis buka modal seksi promo jika ada hash di URL (misal #promo-uuid)
    if (window.location.hash.startsWith("#promo-")) {
      const targetSecId = window.location.hash.replace("#promo-", "").trim();
      if (targetSecId) {
        setTimeout(() => {
          openPromotionalSectionDetail(targetSecId);
        }, 150);
      }
    }
  } catch (err) {
    console.warn("Error fetchDynamicPromotionalSections:", err);
  }
}

// ==============================================================================
// TEMA WARNA SOLID TEGAS UNTUK SEKSI PROMO (KLIK INDOMARET / SUPER BRAND DAY STYLE)
// ==============================================================================
const DYNAMIC_SECTION_THEMES = {
  auto: {
    bg: "#0077D6",
    border: "#0064B5",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  sky: {
    bg: "#0077D6",
    border: "#0064B5",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  pink: {
    bg: "#D91E63",
    border: "#B81652",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  emerald: {
    bg: "#0D7A52",
    border: "#096141",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  orange: {
    bg: "#D95B00",
    border: "#B84C00",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  purple: {
    bg: "#5B21B6",
    border: "#4C1D95",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  brown: {
    bg: "#5A331A",
    border: "#472714",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  red: {
    bg: "#B91C1C",
    border: "#991B1B",
    iconBg: "rgba(255, 255, 255, 0.2)"
  }
};

function isDarkSolidColor(colorStr) {
  if (!colorStr || typeof colorStr !== "string") return true;
  const trimmed = colorStr.trim();
  let r = 0, g = 119, b = 214;

  const rgbMatch = trimmed.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  if (rgbMatch) {
    r = parseInt(rgbMatch[1], 10);
    g = parseInt(rgbMatch[2], 10);
    b = parseInt(rgbMatch[3], 10);
  } else if (trimmed.startsWith("#")) {
    let c = trimmed.slice(1);
    if (c.length === 3) c = c.split("").map((x) => x + x).join("");
    const num = parseInt(c, 16);
    if (!isNaN(num)) {
      r = (num >> 16) & 255;
      g = (num >> 8) & 255;
      b = num & 255;
    }
  } else {
    return true;
  }

  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness < 155;
}

function hexToRgbaApp(hex, alpha = 1) {
  if (!hex || typeof hex !== 'string') return `rgba(56, 182, 255, ${alpha})`;
  let c = hex.replace('#', '');
  if (c.length === 3) c = c.split('').map(x => x + x).join('');
  const num = parseInt(c, 16);
  if (isNaN(num)) return `rgba(56, 182, 255, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Ekstraksi warna dominan gambar banner untuk background solid tegas
 */
function applyBannerColorToSection(cardId, glowId, iconId, imgEl) {
  if (!imgEl) return;
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = 16;
    canvas.height = 16;
    ctx.drawImage(imgEl, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    let r = 0, g = 0, b = 0, count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const red = data[i];
      const green = data[i + 1];
      const blue = data[i + 2];
      const bright = (red * 299 + green * 587 + blue * 114) / 1000;
      if (bright > 25 && bright < 235) {
        r += red; g += green; b += blue; count++;
      }
    }
    if (count > 0) {
      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      const solidRgb = `rgb(${r}, ${g}, ${b})`;

      const card = document.getElementById(cardId);
      const glow = document.getElementById(glowId);
      const icon = document.getElementById(iconId);
      if (card) {
        card.style.background = solidRgb;
        card.style.backgroundColor = solidRgb;
        card.style.borderColor = solidRgb;
      }
      if (glow) {
        glow.style.display = "none";
      }
      if (icon) {
        icon.style.background = isDarkSolidColor(solidRgb)
          ? "rgba(255, 255, 255, 0.2)"
          : "rgba(15, 23, 42, 0.1)";
      }
    }
  } catch (err) {
    // Graceful fallback jika browser memblokir canvas CORS
  }
}

function renderDynamicPromotionalSections() {
  const container = document.getElementById("dynamicPromotionalSectionsContainer");
  if (!container) return;

  if (dynamicPromoSections.length === 0) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = dynamicPromoSections.map((sec, idx) => {
    const bannerImg = formatGoogleDriveImageUrl(sec.banner_image_url);
    const seeAllLink = sec.see_all_url || "#katalog";
    const safeSecId = String(sec.id).replace(/[^a-zA-Z0-9]/g, "_");
    const carouselId = `sectionCarousel_${safeSecId}`;
    const sectionCardId = `secCard_${safeSecId}`;
    const bannerImgId = `bannerImg_${safeSecId}`;
    const bannerCardId = `bannerCard_${safeSecId}`;
    const glowId = `glow_${safeSecId}`;
    const iconId = `icon_${safeSecId}`;
    const themeKey = sec.bg_color || "auto";

    // Setup warna solid tegas (preset / hex)
    let solidBg = DYNAMIC_SECTION_THEMES.sky.bg;
    let solidBorder = DYNAMIC_SECTION_THEMES.sky.border;

    if (DYNAMIC_SECTION_THEMES[themeKey]) {
      const conf = DYNAMIC_SECTION_THEMES[themeKey];
      solidBg = conf.bg;
      solidBorder = conf.border;
    } else if (String(themeKey).startsWith("#")) {
      solidBg = themeKey;
      solidBorder = themeKey;
    }

    const isDark = isDarkSolidColor(solidBg);
    const titleCls = isDark ? "text-white" : "text-slate-900";
    const subtitleCls = isDark ? "text-white/80" : "text-slate-700";
    const dividerCls = isDark ? "border-white/15" : "border-slate-900/10";
    const iconWrapStyle = isDark
      ? "background: rgba(255,255,255,0.2); color: #ffffff;"
      : "background: rgba(15,23,42,0.1); color: #0f172a;";
    const seeAllCls = isDark
      ? "bg-white/15 hover:bg-white/25 text-white border border-white/25"
      : "bg-white/80 hover:bg-white text-slate-900 border border-slate-900/10";
    const navBtnCls = isDark
      ? "bg-white/15 hover:bg-white/30 text-white border border-white/25"
      : "bg-white/85 hover:bg-white text-slate-700 border border-slate-900/10";

    const productsHtml = sec.products.map((item) => {
      const imgUrl = formatGoogleDriveImageUrl(item.image_url || item.imageUrl);
      const isOutOfStock = (item.stock && String(item.stock).toLowerCase() === 'habis') || (item.cleanStock && String(item.cleanStock).toLowerCase() === 'habis');
      const promo = item.promoDetails || {};
      const hasPromo = Boolean(promo.hasPromo || item.hasPromo);
      const promoType = promo.promoType || item.promoType;
      const promoValue = promo.promoValue || item.promoValue || 0;
      const finalPrice = promo.finalPrice || item.finalPrice || item.price;

      // Hitung harga normal & promo
      let priceDisplayHtml = `
        <div class="text-sm font-black text-slate-900">
          ${formatRupiah(item.price)}
        </div>
      `;
      let discountBadgeHtml = "";

      if (hasPromo) {
        const directDrop = promo.appliesAtQty1 !== false && finalPrice < item.price;
        if (promoType === "percent") {
          discountBadgeHtml = `
            <span class="absolute top-2 left-2 z-10 bg-pink-600 text-white text-[9px] font-black px-2 py-0.5 rounded-md shadow-sm">
              <i class="fas fa-bolt text-yellow-200 mr-0.5"></i> ${promo.shortBadge || `${promoValue}% OFF`}
            </span>
          `;
          priceDisplayHtml = directDrop
            ? `
              <div class="flex flex-col">
                <span class="text-[10px] text-slate-400 line-through leading-tight">${formatRupiah(item.price)}</span>
                <span class="text-sm font-black text-pink-600 leading-tight">${formatRupiah(finalPrice)}</span>
              </div>
            `
            : `
              <div class="flex flex-col">
                <span class="text-sm font-black text-slate-900 leading-tight">${formatRupiah(item.price)}</span>
                <span class="text-[9px] font-bold text-rose-600 leading-tight">${promo.label || ""}</span>
              </div>
            `;
        } else if (promoType === "nominal") {
          discountBadgeHtml = `
            <span class="absolute top-2 left-2 z-10 bg-emerald-600 text-white text-[9px] font-black px-2 py-0.5 rounded-md shadow-sm">
              ${promo.shortBadge || "HEMAT"}
            </span>
          `;
          priceDisplayHtml = directDrop
            ? `
              <div class="flex flex-col">
                <span class="text-[10px] text-slate-400 line-through leading-tight">${formatRupiah(item.price)}</span>
                <span class="text-sm font-black text-emerald-600 leading-tight">${formatRupiah(finalPrice)}</span>
              </div>
            `
            : `
              <div class="flex flex-col">
                <span class="text-sm font-black text-slate-900 leading-tight">${formatRupiah(item.price)}</span>
                <span class="text-[9px] font-bold text-emerald-700 leading-tight">${promo.label || ""}</span>
              </div>
            `;
        } else if (promoType === "wholesale") {
          discountBadgeHtml = `
            <span class="absolute top-2 left-2 z-10 bg-amber-500 text-white text-[9px] font-black px-2 py-0.5 rounded-md shadow-sm">
              <i class="fas fa-boxes mr-0.5"></i> ${promo.shortBadge || "GROSIR"}
            </span>
          `;
          priceDisplayHtml = directDrop
            ? `
              <div class="flex flex-col">
                <span class="text-[10px] text-slate-400 line-through leading-tight">${formatRupiah(item.price)}</span>
                <span class="text-sm font-black text-amber-600 leading-tight">${formatRupiah(finalPrice)}</span>
              </div>
            `
            : `
              <div class="flex flex-col">
                <span class="text-sm font-black text-slate-900 leading-tight">${formatRupiah(item.price)}</span>
                <span class="text-[9px] font-bold text-amber-700 leading-tight">Grosir ${formatRupiah(promo.promoUnitPrice || item.price)} (Min ${formatPosQty(promo.minQty || 1)})</span>
              </div>
            `;
        } else if (promoType === "b1g1" || promoType === "buy_x_get_y") {
          discountBadgeHtml = `
            <span class="absolute top-2 left-2 z-10 bg-purple-600 text-white text-[9px] font-black px-2 py-0.5 rounded-md shadow-sm">
              <i class="fas fa-gift mr-0.5"></i> ${(promo.shortBadge || "BUY 1 GET 1").toUpperCase()}
            </span>
          `;
        }
      }

      return `
        <div class="w-40 sm:w-44 md:w-48 bg-white rounded-2xl overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 flex flex-col shrink-0 relative group">
          ${discountBadgeHtml}

          <!-- Gambar Produk (1:1 Flush, Tanpa Border Rounded & Tanpa Grey Area) -->
          <div onclick="openProductPreview('${item.id}')"
            class="w-full aspect-square bg-white flex items-center justify-center p-0 overflow-hidden cursor-pointer">
            <img src="${imgUrl}" alt="${item.name}" loading="lazy"
              class="w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
              onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
          </div>

          <!-- Tombol Aksi & Info Produk -->
          <div class="p-3 pt-2.5 flex-1 flex flex-col justify-between bg-white">
            <div>
              ${isOutOfStock ? `
                <span class="w-full py-1.5 px-3 rounded-full bg-slate-100 text-slate-400 text-xs font-bold text-center block">Habis</span>
              ` : `
                <button type="button" onclick="event.stopPropagation(); addToCart('${item.id}', 1)"
                  class="w-full py-1.5 px-3 rounded-full bg-[#0077d6] hover:bg-[#005fa8] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-95 cursor-pointer"
                  title="Tambah ke Keranjang">
                  <i class="fas fa-plus text-[10px]"></i>
                  <span>Tambah</span>
                </button>
              `}

              <h4 onclick="openProductPreview('${item.id}')"
                class="mt-2.5 text-xs font-semibold text-slate-800 line-clamp-2 leading-snug mb-1.5 min-h-[32px] group-hover:text-[#0077d6] transition-colors cursor-pointer"
                title="${item.name}">
                ${item.name}
              </h4>
            </div>

            <div class="mt-auto pt-1">
              ${priceDisplayHtml}
            </div>
          </div>
        </div>
      `;
    }).join("");

    return `
      <section class="py-5 px-4 max-w-7xl mx-auto">
        <div id="${sectionCardId}"
          class="rounded-3xl p-4 sm:p-6 border shadow-sm relative overflow-hidden transition-colors duration-300"
          style="background-color: ${solidBg}; border-color: ${solidBorder};">

          <!-- Header Seksi: Judul & Tombol Lihat Semua -->
          <div class="flex items-center justify-between mb-4 pb-3 border-b ${dividerCls} relative z-10">
            <div class="flex items-center gap-2.5">
              <div id="${iconId}" class="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-sm sm:text-base shrink-0"
                style="${iconWrapStyle}">
                <i class="fas fa-fire"></i>
              </div>
              <div>
                <h3 class="text-base sm:text-xl font-black ${titleCls} tracking-tight leading-none">${sec.title}</h3>
                <span class="text-[10px] sm:text-xs ${subtitleCls}">Koleksi promo pilihan hemat Shinemart</span>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button type="button" onclick="handlePromotionalSectionSeeAll('${sec.id}')" class="text-xs sm:text-sm font-extrabold transition flex items-center gap-1 group px-3 py-1.5 rounded-xl cursor-pointer ${seeAllCls}">
                <span>Lihat Semua</span>
                <i class="fas fa-arrow-right text-[10px] group-hover:translate-x-1 transition-transform"></i>
              </button>

              <!-- Tombol Navigasi Desktop -->
              <div class="hidden sm:flex items-center gap-1 pl-1">
                <button type="button" onclick="scrollSectionCarousel('${carouselId}', -1)" class="w-7 h-7 rounded-full flex items-center justify-center transition active:scale-95 cursor-pointer ${navBtnCls}">
                  <i class="fas fa-chevron-left text-[10px]"></i>
                </button>
                <button type="button" onclick="scrollSectionCarousel('${carouselId}', 1)" class="w-7 h-7 rounded-full flex items-center justify-center transition active:scale-95 cursor-pointer ${navBtnCls}">
                  <i class="fas fa-chevron-right text-[10px]"></i>
                </button>
              </div>
            </div>
          </div>

          <!-- Body: Slider Produk Horizontal dengan Banner PNG Kategori Tanpa Frame -->
          <div class="relative z-10 overflow-hidden">
            <div id="${carouselId}"
              onscroll="handleSectionCarouselScroll('${carouselId}', '${bannerCardId}')"
              class="w-full flex items-stretch gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none scroll-smooth"
              style="scrollbar-width: none; -ms-overflow-style: none;">

              <!-- Sisi Kiri: Artwork Kategori / Promo (Transparan PNG Tanpa Bingkai & Tanpa Overlay Teks) -->
              <div id="${bannerCardId}"
                onclick="handlePromotionalSectionSeeAll('${sec.id}')"
                class="w-36 sm:w-44 md:w-48 shrink-0 flex items-center justify-center relative group cursor-pointer px-1"
                style="will-change: opacity, transform;"
                title="Lihat semua produk ${sec.title}">
                <img id="${bannerImgId}" src="${bannerImg}" alt="${sec.banner_alt || sec.title}"
                  class="w-full h-full max-h-[300px] object-contain group-hover:scale-[1.03] transition-transform duration-300 drop-shadow-sm"
                  onerror="if(this.dataset.errored) return; this.dataset.errored='1'; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=800';">
              </div>

              <!-- Slider Produk Promo di Sebelahnya -->
              ${productsHtml || `
                <div class="py-12 px-6 text-center w-full ${subtitleCls}">
                  <i class="fas fa-boxes text-2xl mb-2 opacity-70"></i>
                  <p class="text-xs font-semibold">Produk promo untuk seksi ini sedang disiapkan.</p>
                </div>
              `}

            </div>
          </div>

        </div>
      </section>
    `;
  }).join("");
}

function scrollSectionCarousel(elementId, direction) {
  const container = document.getElementById(elementId);
  if (container) {
    const scrollAmount = 300 * direction;
    container.scrollBy({ left: scrollAmount, behavior: "smooth" });
  }
}

function handleSectionCarouselScroll(carouselId, bannerCardId) {
  const carousel = document.getElementById(carouselId);
  const banner = document.getElementById(bannerCardId);
  if (!carousel || !banner) return;

  const scrollLeft = carousel.scrollLeft;
  // Di layar mobile atau saat digeser ke kiri, perlahan kurangi opacity banner
  const fadeThreshold = 140;
  if (scrollLeft > 0) {
    const opacity = Math.max(0, 1 - (scrollLeft / fadeThreshold));
    const scale = Math.max(0.88, 1 - (scrollLeft / (fadeThreshold * 2)));
    banner.style.opacity = String(opacity);
    banner.style.transform = `scale(${scale})`;
    banner.style.transition = "opacity 0.1s ease-out, transform 0.1s ease-out";
  } else {
    banner.style.opacity = "1";
    banner.style.transform = "scale(1)";
  }
}

// ==============================================================================
// MODAL / SECTION DETAIL HALAMAN KOLEKSI SEKSI PROMO
// ==============================================================================
function handlePromotionalSectionSeeAll(sectionId) {
  const sec = dynamicPromoSections.find((s) => String(s.id) === String(sectionId));
  if (!sec) return;

  const url = (sec.see_all_url || "").trim();
  // Jika admin mengarahkan ke link website eksternal
  if (url && (url.startsWith("http://") || url.startsWith("https://"))) {
    window.open(url, "_blank");
    return;
  }

  // Buka modal koleksi promo internal
  openPromotionalSectionDetail(sectionId);
}

function openPromotionalSectionDetail(sectionId) {
  try {
    const sec = dynamicPromoSections.find((s) => String(s.id) === String(sectionId));
    if (!sec) {
      console.warn("Promotional section not found for id:", sectionId);
      return;
    }

    renderPromotionalSectionDetailModal(sec);

    const modal = document.getElementById("sectionDetailModal");
    if (modal) {
      modal.classList.remove("hidden");
      modal.classList.add("flex");
      document.body.classList.add("overflow-hidden");
    }

    try {
      history.replaceState(null, null, `#promo-${sec.id}`);
    } catch (e) {}

    updateCartBadge();
  } catch (err) {
    console.error("Error opening promotional section detail:", err);
  }
}

function closeSectionDetailModal() {
  const modal = document.getElementById("sectionDetailModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    document.body.classList.remove("overflow-hidden");
  }

  if (window.location.hash.startsWith("#promo-")) {
    try {
      history.replaceState(null, null, window.location.pathname + window.location.search);
    } catch (e) {}
  }
}

function renderPromotionalSectionDetailModal(sec) {
  const bannerHeader = document.getElementById("sectionDetailBannerHeader");
  const countEl = document.getElementById("sectionDetailProductCount");
  const gridEl = document.getElementById("sectionDetailProductsGrid");
  if (!gridEl || !bannerHeader) return;

  const bannerImg = formatGoogleDriveImageUrl(sec.banner_image_url);
  const themeKey = sec.bg_color || "auto";

  let solidBg = DYNAMIC_SECTION_THEMES.sky.bg;
  let solidBorder = DYNAMIC_SECTION_THEMES.sky.border;

  if (DYNAMIC_SECTION_THEMES[themeKey]) {
    const conf = DYNAMIC_SECTION_THEMES[themeKey];
    solidBg = conf.bg;
    solidBorder = conf.border;
  } else if (String(themeKey).startsWith("#")) {
    solidBg = themeKey;
    solidBorder = themeKey;
  }

  const isDark = isDarkSolidColor(solidBg);
  const titleCls = isDark ? "text-white" : "text-slate-900";
  const subtitleCls = isDark ? "text-white/80" : "text-slate-700";
  const badgeCls = isDark
    ? "bg-white/15 border-white/25 text-white"
    : "bg-white/85 border-slate-900/10 text-slate-900";

  // Header Banner Koleksi (Solid Tegas Tanpa Gradasi)
  bannerHeader.style.background = solidBg;
  bannerHeader.style.backgroundColor = solidBg;
  bannerHeader.style.borderColor = solidBorder;
  bannerHeader.innerHTML = `
    <div class="relative z-10 flex flex-col md:flex-row items-center gap-4 sm:gap-6 justify-between">
      <div class="flex items-center gap-3 sm:gap-4 max-w-xl">
        <div class="w-16 h-16 sm:w-20 sm:h-20 shrink-0 flex items-center justify-center">
          <img src="${bannerImg}" alt="${sec.banner_alt || sec.title}" class="w-full h-full object-contain drop-shadow-sm"
            onerror="if(this.dataset.errored) return; this.dataset.errored='1'; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=800';">
        </div>
        <div>
          <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] sm:text-xs font-black uppercase tracking-wider mb-1.5 ${badgeCls}">
            <i class="fas fa-fire"></i>
            <span>Seksi Promo Shinemart</span>
          </div>
          <h2 class="text-xl sm:text-2xl md:text-3xl font-black leading-tight ${titleCls}">${sec.title}</h2>
          <p class="text-xs sm:text-sm mt-1 font-medium ${subtitleCls}">Koleksi promo hemat khusus produk pilihan di Shinemart.</p>
        </div>
      </div>
      <div class="shrink-0 flex items-center gap-2 self-start md:self-center">
        <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-slate-900 text-xs font-extrabold shadow-xs">
          <i class="fas fa-boxes-stacked text-[#0077d6]"></i>
          <span>${sec.products ? sec.products.length : 0} Produk Promo</span>
        </span>
      </div>
    </div>
  `;

  if (countEl) {
    countEl.textContent = `${sec.products ? sec.products.length : 0} Produk`;
  }

  // Render Grid Produk
  if (!sec.products || sec.products.length === 0) {
    gridEl.innerHTML = `
      <div class="col-span-full py-16 text-center text-slate-400">
        <i class="fas fa-box-open text-4xl mb-3 text-slate-300"></i>
        <p class="font-bold text-slate-600 text-sm">Belum ada produk dalam seksi promo ini</p>
        <p class="text-xs text-slate-400 mt-1">Silakan cek kembali nanti atau lihat katalog beranda.</p>
      </div>
    `;
    return;
  }

  gridEl.innerHTML = sec.products.map((item) => {
    const imgUrl = formatGoogleDriveImageUrl(item.image_url || item.imageUrl);
    const isOutOfStock = (item.stock && String(item.stock).toLowerCase() === 'habis') || (item.cleanStock && String(item.cleanStock).toLowerCase() === 'habis');
    const promo = item.promoDetails || {};
    const hasPromo = Boolean(promo.hasPromo || item.hasPromo);
    const promoType = promo.promoType || item.promoType;
    const promoValue = promo.promoValue || item.promoValue || 0;
    const finalPrice = promo.finalPrice || item.finalPrice || item.price;

    let priceDisplayHtml = `
      <div class="text-xs sm:text-sm md:text-base font-extrabold text-[#0077d6]">
        ${formatRupiah(item.price)}
      </div>
    `;
    let discountBadgeHtml = "";

    if (hasPromo) {
      const directDrop = promo.appliesAtQty1 !== false && finalPrice < item.price;
      if (promoType === "percent") {
        discountBadgeHtml = `
          <span class="absolute top-2 left-2 z-10 bg-gradient-to-r from-[#ff66c4] to-[#e043a5] text-white text-[9px] font-black px-2 py-0.5 rounded-full shadow-sm">
            <i class="fas fa-bolt text-yellow-200 mr-0.5"></i> ${promo.shortBadge || `${promoValue}% OFF`}
          </span>
        `;
        priceDisplayHtml = directDrop
          ? `
            <div class="flex flex-col">
              <span class="text-[10px] text-slate-400 line-through leading-tight">${formatRupiah(item.price)}</span>
              <span class="text-xs sm:text-sm md:text-base font-black text-pink-600 leading-tight">${formatRupiah(finalPrice)}</span>
            </div>
          `
          : `
            <div class="flex flex-col">
              <span class="text-xs sm:text-sm md:text-base font-extrabold text-[#0077d6] leading-tight">${formatRupiah(item.price)}</span>
              <span class="text-[9px] font-bold text-rose-600 leading-tight">${promo.label || ""}</span>
            </div>
          `;
      } else if (promoType === "nominal") {
        discountBadgeHtml = `
          <span class="absolute top-2 left-2 z-10 bg-emerald-600 text-white text-[9px] font-black px-2 py-0.5 rounded-full shadow-sm">
            ${promo.shortBadge || "HEMAT"}
          </span>
        `;
        priceDisplayHtml = directDrop
          ? `
            <div class="flex flex-col">
              <span class="text-[10px] text-slate-400 line-through leading-tight">${formatRupiah(item.price)}</span>
              <span class="text-xs sm:text-sm md:text-base font-black text-emerald-600 leading-tight">${formatRupiah(finalPrice)}</span>
            </div>
          `
          : `
            <div class="flex flex-col">
              <span class="text-xs sm:text-sm md:text-base font-extrabold text-[#0077d6] leading-tight">${formatRupiah(item.price)}</span>
              <span class="text-[9px] font-bold text-emerald-700 leading-tight">${promo.label || ""}</span>
            </div>
          `;
      } else if (promoType === "wholesale") {
        discountBadgeHtml = `
          <span class="absolute top-2 left-2 z-10 bg-amber-500 text-white text-[9px] font-black px-2 py-0.5 rounded-full shadow-sm">
            <i class="fas fa-boxes mr-0.5"></i> ${promo.shortBadge || "GROSIR"}
          </span>
        `;
        priceDisplayHtml = directDrop
          ? `
            <div class="flex flex-col">
              <span class="text-[10px] text-slate-400 line-through leading-tight">${formatRupiah(item.price)}</span>
              <span class="text-xs sm:text-sm md:text-base font-black text-amber-600 leading-tight">${formatRupiah(finalPrice)}</span>
            </div>
          `
          : `
            <div class="flex flex-col">
              <span class="text-xs sm:text-sm md:text-base font-extrabold text-[#0077d6] leading-tight">${formatRupiah(item.price)}</span>
              <span class="text-[9px] font-bold text-amber-700 leading-tight">Grosir ${formatRupiah(promo.promoUnitPrice || item.price)} (Min ${formatPosQty(promo.minQty || 1)})</span>
            </div>
          `;
      } else if (promoType === "b1g1" || promoType === "buy_x_get_y") {
        discountBadgeHtml = `
          <span class="absolute top-2 left-2 z-10 bg-purple-600 text-white text-[9px] font-black px-2 py-0.5 rounded-full shadow-sm">
            <i class="fas fa-gift mr-0.5"></i> ${(promo.shortBadge || "BUY 1 GET 1").toUpperCase()}
          </span>
        `;
      }
    }

    return `
      <div class="bg-white rounded-2xl overflow-hidden border border-slate-200/90 shadow-sm hover:shadow-md hover:border-[#38b6ff]/50 transition-all duration-300 flex flex-col relative group">
        ${discountBadgeHtml}

        <!-- Gambar Produk (1:1 Flush, Tanpa Border Rounded & Tanpa Grey Area) -->
        <div class="w-full aspect-square bg-white flex items-center justify-center p-0 overflow-hidden cursor-pointer" onclick="openProductPreview('${item.id}')">
          <img src="${imgUrl}" alt="${item.name}" loading="lazy"
            class="w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
            onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
        </div>

        <!-- Info Produk & Tombol Tambah -->
        <div class="p-3 pt-2.5 flex-1 flex flex-col justify-between bg-white">
          <div>
            ${isOutOfStock ? `
              <span class="w-full py-1.5 px-3 rounded-full bg-slate-100 text-slate-400 text-xs font-bold text-center block">Habis</span>
            ` : `
              <button type="button" onclick="event.stopPropagation(); addToCart('${item.id}', 1)"
                class="w-full py-1.5 px-3 rounded-full bg-[#0077d6] hover:bg-[#005fa8] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-95 cursor-pointer"
                title="Tambah ke Keranjang">
                <i class="fas fa-plus text-[10px]"></i>
                <span>Tambah</span>
              </button>
            `}
            <h4 class="mt-2.5 text-xs font-semibold text-slate-800 line-clamp-2 leading-snug mb-1.5 min-h-[32px] group-hover:text-[#0077d6] transition-colors cursor-pointer" title="${item.name}" onclick="openProductPreview('${item.id}')">
              ${item.name}
            </h4>
          </div>

          <div class="mt-auto pt-1">
            ${priceDisplayHtml}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

// Global window assignments & listeners
window.handlePromotionalSectionSeeAll = handlePromotionalSectionSeeAll;
window.openPromotionalSectionDetail = openPromotionalSectionDetail;
window.closeSectionDetailModal = closeSectionDetailModal;
window.handleSectionCarouselScroll = handleSectionCarouselScroll;

window.addEventListener("hashchange", () => {
  if (window.location.hash.startsWith("#promo-")) {
    const targetSecId = window.location.hash.replace("#promo-", "").trim();
    if (targetSecId) {
      openPromotionalSectionDetail(targetSecId);
    }
  } else if (!window.location.hash) {
    closeSectionDetailModal();
  }
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    const previewModal = document.getElementById("productPreviewModal");
    const cartModal = document.getElementById("cartModal");
    if (previewModal && !previewModal.classList.contains("hidden")) {
      closeProductPreview();
      return;
    }
    if (cartModal && !cartModal.classList.contains("hidden")) {
      closeCartModal();
      return;
    }
    closeSectionDetailModal();
  }
});


