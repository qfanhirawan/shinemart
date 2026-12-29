/**
 * ==============================================================================
 * SHINEMART ADMIN - PRINTABLE A4 RETAIL FLYER GENERATOR (admin-flyer.js)
 * Mengambil data live dari Supabase, membersihkan caption strip bawah foto
 * secara otomatis, dan merender 4 pilihan layout flyer retail A4 siap cetak.
 * ==============================================================================
 */

const FLYER_STORAGE_BG_KEY = "shinemart_flyer_custom_bg_v1";
const FLYER_STORAGE_CFG_KEY = "shinemart_flyer_config_v1";
const FLYER_STORAGE_TRANSFORMS_KEY = "shinemart_flyer_photo_transforms_v1";

// Read-only POS Supabase configuration (CAB-01) for live promo & Tebus Murah sync
const FLYER_POS_SUPABASE_URL = "https://sspafsuypniwbzzbvlfq.supabase.co";
const FLYER_POS_SUPABASE_ANON_KEY = "sb_publishable_hL83Qf1Ogcp34whnRWpzgw_kyuqxxbx";
const FLYER_POS_BRANCH_CODE = "CAB-01";
const DEFAULT_TEBUS_PLACEHOLDER_IMG = "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";

let flyerPosSupabaseInstance = null;
let livePosCatalogRows = [];
let livePosTebusPromos = [];
let flyerPosTebusRpcMissing = false;
let flyerPosLoadedOnce = false;

const FLYER_CANVAS_SPECS = {
  a4_portrait: {
    width: 794,
    height: 1123,
    cssClass: "",
    isLandscape: false,
    layoutGroup: "portrait",
    printSize: "A4 portrait",
    printW: "210mm",
    printH: "297mm",
    defaultHeaderPos: "top",
    defaultHeaderSize: 146,
    defaultLayout: "bento_16",
    defaultZoom: 85,
    defaultInfoStrip: true,
    label: "A4 Berdiri",
    pdfBtnLabel: "Cetak / Simpan PDF (Ukuran A4)",
    bgHint: "Upload gambar desain A4 Berdiri (210×297 mm). Bagian atas gambar tampil sebagai header, sisanya menjadi latar belakang layout produk."
  },
  a4_landscape: {
    width: 1123,
    height: 794,
    cssClass: "canvas-a4_landscape",
    isLandscape: true,
    layoutGroup: "landscape",
    printSize: "A4 landscape",
    printW: "297mm",
    printH: "210mm",
    defaultHeaderPos: "left",
    defaultHeaderSize: 236,
    defaultLayout: "land_bento_9",
    defaultZoom: 65,
    defaultInfoStrip: true,
    label: "A4 Landscape",
    pdfBtnLabel: "Cetak / Simpan PDF (A4 Landscape)",
    bgHint: "Upload gambar desain A4 Landscape (297×210 mm). Area Samping Kiri atau Atas tampil sebagai header custom Anda."
  },
  tv_169: {
    width: 1280,
    height: 720,
    cssClass: "canvas-tv_169",
    isLandscape: true,
    layoutGroup: "landscape",
    printSize: "297mm 167mm",
    printW: "297mm",
    printH: "167mm",
    defaultHeaderPos: "top",
    defaultHeaderSize: 84,
    defaultLayout: "land_grid_10",
    defaultZoom: 55,
    defaultInfoStrip: true,
    label: "TV / Kasir 16:9",
    pdfBtnLabel: "Cetak / Simpan PDF (Layar 16:9)",
    bgHint: "Upload gambar widescreen 16:9 (misal 1920×1080 px). Sangat pas untuk layar TV/monitor kasir atau Download PNG HD."
  },
  banner_31: {
    width: 1350,
    height: 450,
    cssClass: "canvas-banner_31",
    isLandscape: true,
    layoutGroup: "landscape",
    printSize: "300mm 100mm",
    printW: "300mm",
    printH: "100mm",
    defaultHeaderPos: "left",
    defaultHeaderSize: 270,
    defaultLayout: "banner_row_6",
    defaultZoom: 55,
    defaultInfoStrip: false,
    label: "Spanduk 3:1",
    pdfBtnLabel: "Cetak / Simpan PDF (Spanduk 3:1)",
    bgHint: "Upload gambar spanduk rasio 3:1 (misal 150×50 cm / 300×100 cm). Gunakan tombol Download Gambar PNG (HD) untuk percetakan MMT."
  },
  ig_post_11: {
    width: 1080,
    height: 1080,
    cssClass: "canvas-ig_post_11",
    isLandscape: false,
    layoutGroup: "ig_post",
    printSize: "210mm 210mm",
    printW: "210mm",
    printH: "210mm",
    defaultHeaderPos: "top",
    defaultHeaderSize: 168,
    defaultLayout: "ig_post_4",
    defaultZoom: 65,
    defaultInfoStrip: true,
    label: "IG Post 1:1",
    pdfBtnLabel: "Cetak / Simpan PDF (IG Post 1:1)",
    bgHint: "Upload gambar persegi 1:1 (1080×1080 px) untuk Feed Instagram. Bagian atas tampil sebagai header, lalu klik Download Gambar PNG (HD)."
  },
  ig_reels_916: {
    width: 720,
    height: 1280,
    cssClass: "canvas-ig_reels_916",
    isLandscape: false,
    layoutGroup: "ig_reels",
    printSize: "169mm 300mm",
    printW: "169mm",
    printH: "300mm",
    defaultHeaderPos: "top",
    defaultHeaderSize: 196,
    defaultLayout: "reels_grid_6",
    defaultZoom: 65,
    defaultInfoStrip: true,
    label: "IG Reels 9:16",
    pdfBtnLabel: "Cetak / Simpan PDF (IG Reels 9:16)",
    bgHint: "Upload gambar vertikal 9:16 (1080×1920 px) untuk Instagram Reels / Story. Gunakan Download Gambar PNG (HD) untuk upload ke Instagram."
  }
};

const FLYER_LAYOUTS = {
  bento_16: {
    label: "Bento Paling Murah (16 Produk)",
    formula: "Bento 2 Hero + 5 + 5",
    slotCount: 16,
    wideSlots: new Set([0, 5]),
    isCompact5: false,
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-bento-1", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-bento-2", slots: [3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [6, 7, 8, 9, 10] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [11, 12, 13, 14, 15] }
    ]
  },
  spotlight_14: {
    label: "2 Hero Atas + Grid 4×3 (14 Produk)",
    formula: "2 Hero + Grid 4 × 3 Baris",
    slotCount: 14,
    wideSlots: new Set([0, 1]),
    isCompact5: false,
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [2, 3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [6, 7, 8, 9] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [10, 11, 12, 13] }
    ]
  },
  grid_4x4: {
    label: "Katalog Rapi 4×4 (16 Produk)",
    formula: "Grid Simetris 4 × 4 Baris",
    slotCount: 16,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [0, 1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [4, 5, 6, 7] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [8, 9, 10, 11] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [12, 13, 14, 15] }
    ]
  },
  compact_4x5: {
    label: "Hemat Kertas 4×5 (20 Produk)",
    formula: "Hemat Kertas 4 × 5 Baris",
    slotCount: 20,
    wideSlots: new Set(),
    isCompact5: true,
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [0, 1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [4, 5, 6, 7] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [8, 9, 10, 11] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [12, 13, 14, 15] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [16, 17, 18, 19] }
    ]
  },
  land_bento_9: {
    label: "Bento Landscape (9 Produk)",
    formula: "2 Hero Kiri + 2 + 5 Bawah",
    slotCount: 9,
    wideSlots: new Set([0, 1]),
    isCompact5: false,
    isSpacious3: false,
    isLand3Rows: false,
    isLandscape: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-land-bento", slots: [0, 1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [4, 5, 6, 7, 8] }
    ]
  },
  land_grid_10: {
    label: "Grid TV 5×2 (10 Produk)",
    formula: "Grid 5 × 2 Baris Besar",
    slotCount: 10,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    isLand3Rows: false,
    isLandscape: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [0, 1, 2, 3, 4] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [5, 6, 7, 8, 9] }
    ]
  },
  land_grid_12: {
    label: "Grid Rapi 6×2 (12 Produk)",
    formula: "Grid 6 × 2 Baris",
    slotCount: 12,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    isLand3Rows: false,
    isLandscape: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-six", slots: [0, 1, 2, 3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-six", slots: [6, 7, 8, 9, 10, 11] }
    ]
  },
  land_grid_15: {
    label: "Grid Padat 5×3 (15 Produk)",
    formula: "Grid 5 × 3 Baris",
    slotCount: 15,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    isLand3Rows: true,
    isLandscape: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [0, 1, 2, 3, 4] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [5, 6, 7, 8, 9] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [10, 11, 12, 13, 14] }
    ]
  },
  banner_row_6: {
    label: "Spanduk 1 Baris (6 Produk)",
    formula: "Deretan 6 Produk Sejajar",
    slotCount: 6,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    isLand3Rows: false,
    isLandscape: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-six", slots: [0, 1, 2, 3, 4, 5] }
    ]
  },
  banner_row_8: {
    label: "Spanduk Rapat (8 Produk)",
    formula: "Deretan 8 Produk Sejajar",
    slotCount: 8,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    isLand3Rows: false,
    isLandscape: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-eight", slots: [0, 1, 2, 3, 4, 5, 6, 7] }
    ]
  },
  ig_post_1: {
    label: "Poster IG 1 Produk",
    formula: "1 Produk Utama (Full 1:1)",
    slotCount: 1,
    wideSlots: new Set([0]),
    isCompact5: false,
    isSpacious3: false,
    boardClass: "is-poster-1",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [0] }
    ]
  },
  ig_post_4: {
    label: "Grid IG 2×2 (4 Produk)",
    formula: "Grid Besar 2 × 2 (Feed 1:1)",
    slotCount: 4,
    wideSlots: new Set([0, 1, 2, 3]),
    isCompact5: false,
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [2, 3] }
    ]
  },
  ig_post_6: {
    label: "Grid IG 3×2 (6 Produk)",
    formula: "Grid Promo 3 × 2 (Feed 1:1)",
    slotCount: 6,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [3, 4, 5] }
    ]
  },
  ig_post_9: {
    label: "Grid IG 3×3 (9 Produk)",
    formula: "Katalog Simetris 3 × 3 (Feed 1:1)",
    slotCount: 9,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [6, 7, 8] }
    ]
  },
  reels_bento_5: {
    label: "Bento Reels (5 Produk)",
    formula: "1 Hero Atas + Grid 2 × 2",
    slotCount: 5,
    wideSlots: new Set([0]),
    isCompact5: false,
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [0] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [3, 4] }
    ]
  },
  reels_grid_6: {
    label: "Reels Besar 2×3 (6 Produk)",
    formula: "Grid 2 × 3 Baris (Optimal HP)",
    slotCount: 6,
    wideSlots: new Set([0, 1, 2, 3, 4, 5]),
    isCompact5: false,
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [4, 5] }
    ]
  },
  reels_grid_9: {
    label: "Reels Katalog 3×3 (9 Produk)",
    formula: "Grid 3 × 3 Baris (9:16)",
    slotCount: 9,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [6, 7, 8] }
    ]
  },
  reels_grid_12: {
    label: "Reels Penuh 3×4 (12 Produk)",
    formula: "Grid 3 × 4 Baris (9:16)",
    slotCount: 12,
    wideSlots: new Set(),
    isCompact5: false,
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [6, 7, 8] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [9, 10, 11] }
    ]
  }
};

const SMART_FLYER_BLUEPRINTS = {
  1: {
    formula: "1 Poster Produk Utama (Full)",
    wideSlots: [0],
    isSpacious3: false,
    boardClass: "is-poster-1",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [0] }
    ]
  },
  2: {
    formula: "2 Produk Utama (Atas & Bawah)",
    wideSlots: [0, 1],
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [0] },
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [1] }
    ]
  },
  3: {
    formula: "1 Hero Besar + 2 Bawah (2 Baris)",
    wideSlots: [0],
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [0] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [1, 2] }
    ]
  },
  4: {
    formula: "Grid Besar 2 × 2 Baris",
    wideSlots: [0, 1, 2, 3],
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [2, 3] }
    ]
  },
  5: {
    formula: "2 Hero Atas + 3 Bawah (2 Baris)",
    wideSlots: [0, 1],
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [2, 3, 4] }
    ]
  },
  6: {
    formula: "Grid Lega 3 × 2 Baris",
    wideSlots: [],
    isSpacious3: false,
    boardClass: "is-spacious-2",
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [3, 4, 5] }
    ]
  },
  7: {
    formula: "1 Hero Besar + 3 + 3 (3 Baris)",
    wideSlots: [0],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-single", slots: [0] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [4, 5, 6] }
    ]
  },
  8: {
    formula: "2 Hero Besar + 3 + 3 (3 Baris)",
    wideSlots: [0, 1],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [2, 3, 4] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [5, 6, 7] }
    ]
  },
  9: {
    formula: "Grid Simetris 3 × 3 Baris",
    wideSlots: [],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [6, 7, 8] }
    ]
  },
  10: {
    formula: "2 Hero Besar + 4 + 4 (3 Baris)",
    wideSlots: [0, 1],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-2", slots: [0, 1] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [2, 3, 4, 5] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [6, 7, 8, 9] }
    ]
  },
  11: {
    formula: "Bento 1 Hero + 2 + 4 + 4 (3 Baris)",
    wideSlots: [0],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-bento-1", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [3, 4, 5, 6] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [7, 8, 9, 10] }
    ]
  },
  12: {
    formula: "Grid Simetris 4 × 3 Baris",
    wideSlots: [],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [0, 1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [4, 5, 6, 7] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [8, 9, 10, 11] }
    ]
  },
  13: {
    formula: "3 Hero Atas + 5 + 5 (3 Baris)",
    wideSlots: [0, 1, 2],
    isSpacious3: true,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [3, 4, 5, 6, 7] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [8, 9, 10, 11, 12] }
    ]
  },
  14: FLYER_LAYOUTS.spotlight_14,
  15: {
    formula: "3 Hero Atas + Grid 4 × 3 Baris",
    wideSlots: [0, 1, 2],
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-hero-3", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [3, 4, 5, 6] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [7, 8, 9, 10] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [11, 12, 13, 14] }
    ]
  },
  16: FLYER_LAYOUTS.bento_16,
  17: {
    formula: "Bento 1 Hero + 4 + 5 + 5",
    wideSlots: [0],
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-bento-1", slots: [0, 1, 2] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [3, 4, 5, 6] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [7, 8, 9, 10, 11] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [12, 13, 14, 15, 16] }
    ]
  },
  18: {
    formula: "Grid 4 + 4 + 5 + 5 (4 Baris)",
    wideSlots: [],
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [0, 1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [4, 5, 6, 7] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [8, 9, 10, 11, 12] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [13, 14, 15, 16, 17] }
    ]
  },
  19: {
    formula: "Grid 4 + 5 + 5 + 5 (4 Baris)",
    wideSlots: [],
    isSpacious3: false,
    rows: [
      { cls: "sm-flyer-row sm-flyer-row-four", slots: [0, 1, 2, 3] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [4, 5, 6, 7, 8] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [9, 10, 11, 12, 13] },
      { cls: "sm-flyer-row sm-flyer-row-five", slots: [14, 15, 16, 17, 18] }
    ]
  },
  20: FLYER_LAYOUTS.compact_4x5
};

const FLYER_THEMES = {
  classic: { className: "", star1: "#ff4fa3", star2: "#c81e78", stroke: "#ffe600" },
  pink:    { className: "theme-pink", star1: "#38b6ff", star2: "#0077d6", stroke: "#ffe600" },
  red:     { className: "theme-red", star1: "#ef4444", star2: "#b91c1c", stroke: "#ffe600" },
  emerald: { className: "theme-emerald", star1: "#f59e0b", star2: "#d97706", stroke: "#ffffff" }
};

const FLYER_LABEL_STYLES = {
  classic_box:   "",
  ribbon_tag:    "label-ribbon_tag",
  pill_burst:    "label-pill_burst",
  ticket_notch:  "label-ticket_notch",
  bold_banner:   "label-bold_banner",
  clean_minimal: "label-clean_minimal"
};

const FLYER_BADGE_STYLES = {
  starburst:     "Bintang Ledakan",
  rosette_seal:  "Segel Medali Pita",
  price_tag:     "Hang Tag Diskon",
  flash_shield:  "Perisai Petir Flash",
  corner_ribbon: "Pita Bendera 3D",
  neon_pill:     "Stiker Kapsul Pop",
  auto_mix:      "Mix Otomatis (Variasi Dinamis)"
};

const FLYER_FONT_STYLES = {
  jakarta_clean:   "",
  retail_punch:    "font-retail_punch",
  flash_impact:    "font-flash_impact",
  pop_cute:        "font-pop_cute",
  poster_pop:      "font-poster_pop",
  premium_festive: "font-premium_festive",
  fresh_market:    "font-fresh_market",
  bold_geometric:  "font-bold_geometric"
};

const FLYER_HEADER_STYLES = {
  sticker_pop:  "header-style-sticker_pop",
  glass_card:   "header-style-glass_card",
  clean_white:  "header-style-clean_white",
  festive_gold: "header-style-festive_gold"
};

const FLYER_BG_ENGINES = {
  instant_graphic: {
    btnLabel: "Generate Background Gratis (Variasi Baru)",
    label: "Grafis Instan (Gratis)"
  },
  pollinations_free: {
    btnLabel: "Generate AI Gambar Gratis (Sesuai Kanvas)",
    label: "AI Gratis (Pollinations)"
  },
  gemini_edge: {
    btnLabel: "Generate Gemini AI (Sesuai Kanvas)",
    label: "Gemini AI (Edge Function)"
  }
};

const FLYER_POLLINATIONS_SIZES = {
  a4_portrait:  { w: 768,  h: 1024 },
  a4_landscape: { w: 1024, h: 768 },
  tv_169:       { w: 1024, h: 576 },
  banner_31:    { w: 1280, h: 448 },
  ig_post_11:   { w: 1024, h: 1024 },
  ig_reels_916: { w: 576,  h: 1024 }
};

const FLYER_THEME_LABELS = {
  shinemart_signature: "Shinemart Ceria",
  flash_sale:          "Flash Sale / Gajian Heboh",
  frozen_fresh:        "Frozen Food & Es Segar",
  sembako_hemat:       "Sembako & Dapur Hemat",
  ramadhan_lebaran:    "Ramadhan & Idul Fitri",
  natal_tahunbaru:     "Natal & Tahun Baru",
  kemerdekaan_ri:      "Semarak Kemerdekaan",
  pastel_cute:         "Pop Pastel Ceria"
};

const FLYER_AI_ASPECT_RATIOS = {
  a4_portrait:  "3:4",
  a4_landscape: "4:3",
  tv_169:       "16:9",
  banner_31:    "21:9",
  ig_post_11:   "1:1",
  ig_reels_916: "9:16"
};

const DEFAULT_FLYER_CONFIG = {
  canvasMode: "a4_portrait",
  layoutMode: "bento_16",
  colorTheme: "classic",
  labelStyle: "classic_box",
  badgeStyle: "starburst",
  fontStyle: "jakarta_clean",
  fontScale: 100,
  priceScale: 100,
  badgeScale: 100,
  headerScale: 100,
  headerPos: "top",
  headerHeight: 146,
  headerWidth: 236,
  showHeaderOverlay: true,
  showHeaderLogo: true,
  headerTagline: "PROMO PALING MURAH",
  headerPeriod: "SPESIAL MINGGU INI",
  headerSubtitle: "Minimarket & Frozen Food Lengkap • Hemat Tiap Hari",
  headerStyle: "sticker_pop",
  bgEngine: "instant_graphic",
  aiTheme: "shinemart_signature",
  aiExtraPrompt: "",
  showGuide: false,
  showInfoStrip: true,
  cleanPhotoCaption: true,
  zoomPercent: 85,
  stripWebTitle: "shinemart.id",
  stripWebSub: "Cek harga & stok terbaru",
  stripWaTitle: "0851-9896-3411",
  stripWaSub: "Langsung terhubung kasir",
  stripHourTitle: "07.00 - 22.00 WIB",
  stripHourSub: "Jl. Utan Jati No.32A",
  footerText: "*Berlaku di Shinemart Utan Jati, Kalideres - Jakarta Barat • Selama persediaan masih ada • Belanja online di shinemart.id"
};

let flyerInitialized = false;
let flyerConfig = { ...DEFAULT_FLYER_CONFIG };
let flyerCustomBgDataUrl = "";
let flyerSlots = new Array(20).fill(null);
let flyerPhotoTransforms = new Array(20).fill(null);
let flyerActiveSlotIndex = null;
let flyerSelectedSlotIndex = null;
let flyerDirectEventsBound = false;
let flyerCategoryPage = 0;

const flyerCleanedImgCache = new Map();
const flyerCssCropFallbackSet = new Set();

const FLYER_STARBURST_POINTS = (() => {
  const pts = [];
  const spikes = 18;
  for (let i = 0; i < spikes * 2; i++) {
    const angle = (Math.PI * i) / spikes;
    const r = i % 2 === 0 ? 49 : 40;
    pts.push(`${(50 + r * Math.cos(angle)).toFixed(1)},${(50 + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(" ");
})();

const FLYER_ROSETTE_POINTS = (() => {
  const pts = [];
  const steps = 96;
  const lobes = 14;
  for (let i = 0; i < steps; i++) {
    const angle = (Math.PI * 2 * i) / steps;
    const r = 41 + 3.8 * Math.cos(lobes * angle);
    pts.push(`${(50 + r * Math.cos(angle)).toFixed(1)},${(44 + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(" ");
})();

function getActiveCanvasSpec() {
  return FLYER_CANVAS_SPECS[flyerConfig.canvasMode] || FLYER_CANVAS_SPECS.a4_portrait;
}

function getActiveLayoutSpec() {
  const mode = String(flyerConfig.layoutMode || "bento_16");
  const canvasSpec = getActiveCanvasSpec();
  if (!canvasSpec.isLandscape && mode.startsWith("smart_")) {
    const parsedCount = parseInt(mode.replace("smart_", ""), 10);
    const count = Math.min(20, Math.max(1, Number.isFinite(parsedCount) ? parsedCount : 16));
    const bp = SMART_FLYER_BLUEPRINTS[count] || SMART_FLYER_BLUEPRINTS[16];
    return {
      label: `Smart Layout (${count} Produk)`,
      formula: bp.formula,
      slotCount: count,
      wideSlots: bp.wideSlots instanceof Set ? bp.wideSlots : new Set(bp.wideSlots || []),
      isCompact5: !!bp.isCompact5,
      isSpacious3: !!bp.isSpacious3,
      isLand3Rows: false,
      boardClass: bp.boardClass || "",
      rows: bp.rows
    };
  }
  const spec = FLYER_LAYOUTS[mode];
  if (spec) return spec;
  return FLYER_LAYOUTS[canvasSpec.defaultLayout] || FLYER_LAYOUTS.bento_16;
}

function getDefaultFlyerBackgroundDataUrl() {
  const spec = getActiveCanvasSpec();
  const w = spec.width;
  const h = spec.height;
  const isHeaderLeft = (flyerConfig.headerPos || spec.defaultHeaderPos) === "left";

  let headerArtHtml = "";
  if (flyerConfig.showHeaderOverlay) {
    headerArtHtml = "";
  } else if (isHeaderLeft) {
    const hw = Math.min(340, Math.max(180, Number(flyerConfig.headerWidth) || spec.defaultHeaderSize));
    const cx = Math.round(hw / 2);
    const cy = Math.round(h / 2);
    const titleSize = h <= 480 ? 30 : 35;
    const pillW = Math.min(hw - 20, 196);
    headerArtHtml = `
      <rect x="0" y="0" width="${hw}" height="${h}" fill="#003966" fill-opacity="0.22"/>
      <text x="${cx}" y="${cy - 44}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="${titleSize}" font-weight="900" font-style="italic" fill="#ffe600" stroke="#003966" stroke-width="5" paint-order="stroke">PALING</text>
      <text x="${cx}" y="${cy - 8}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="${titleSize + 2}" font-weight="900" font-style="italic" fill="#ffffff" stroke="#b82b82" stroke-width="5" paint-order="stroke">MURAH</text>
      <text x="${cx}" y="${cy + 20}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="11.5" font-weight="800" fill="#e0f2fe">SHINEMART MINIMARKET</text>
      <rect x="${cx - pillW / 2}" y="${cy + 36}" width="${pillW}" height="24" rx="12" fill="#ffe600"/>
      <text x="${cx}" y="${cy + 52}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="9.5" font-weight="900" fill="#0f172a">UPLOAD BG CUSTOM DI KIRI</text>
    `;
  } else {
    const cx = Math.round(w / 2);
    const hh = Number(flyerConfig.headerHeight) || spec.defaultHeaderSize;
    const isShortTop = hh <= 105;
    const pillW = 248;
    const yOff = Math.max(0, Math.round((hh - 146) / 2));
    headerArtHtml = isShortTop ? `
      <text x="${cx}" y="44" text-anchor="middle" font-family="Segoe UI, Arial" font-size="34" font-weight="900" font-style="italic" fill="#ffe600" stroke="#003966" stroke-width="5" paint-order="stroke">PALING MURAH • SHINEMART</text>
      <rect x="${cx - 140}" y="56" width="280" height="20" rx="10" fill="#ffe600"/>
      <text x="${cx}" y="70" text-anchor="middle" font-family="Segoe UI, Arial" font-size="10" font-weight="900" fill="#0f172a">UPLOAD GAMBAR HEADER 16:9 / CUSTOM DI KIRI</text>
    ` : `
      <text x="${cx}" y="${64 + yOff}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="38" font-weight="900" font-style="italic" fill="#ffe600" stroke="#003966" stroke-width="5" paint-order="stroke">PALING MURAH</text>
      <text x="${cx}" y="${96 + yOff}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="15" font-weight="800" fill="#ffffff">SHINEMART MINIMARKET &amp; FROZEN FOOD</text>
      <rect x="${cx - pillW / 2}" y="${108 + yOff}" width="${pillW}" height="24" rx="12" fill="#ffe600"/>
      <text x="${cx}" y="${124 + yOff}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="11" font-weight="900" fill="#0f172a">UPLOAD GAMBAR CUSTOM DI PANEL KIRI</text>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
    <defs>
      <linearGradient id="smBgGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#006bc2"/>
        <stop offset="22%" stop-color="#0088ee"/>
        <stop offset="68%" stop-color="#0077d6"/>
        <stop offset="100%" stop-color="#005299"/>
      </linearGradient>
      <radialGradient id="smPinkGlow" cx="35%" cy="15%" r="55%">
        <stop offset="0%" stop-color="#ff66c4" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#ff66c4" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#smBgGrad)"/>
    <rect width="${w}" height="${Math.round(h * 0.55)}" fill="url(#smPinkGlow)"/>
    <circle cx="40" cy="${h - 40}" r="140" fill="#38b6ff" fill-opacity="0.16"/>
    <circle cx="${w - 40}" cy="${h - 80}" r="180" fill="#ff66c4" fill-opacity="0.15"/>
    <circle cx="${w - 50}" cy="40" r="130" fill="#38b6ff" fill-opacity="0.18"/>
    <g opacity="0.13" fill="#ffffff">
      <polygon points="${Math.round(w * 0.5)},85 ${Math.round(w * 0.14)},0 ${Math.round(w * 0.24)},0"/>
      <polygon points="${Math.round(w * 0.5)},85 ${Math.round(w * 0.34)},0 ${Math.round(w * 0.43)},0"/>
      <polygon points="${Math.round(w * 0.5)},85 ${Math.round(w * 0.56)},0 ${Math.round(w * 0.65)},0"/>
      <polygon points="${Math.round(w * 0.5)},85 ${Math.round(w * 0.76)},0 ${Math.round(w * 0.86)},0"/>
    </g>
    ${headerArtHtml}
  </svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

async function initAdminFlyerTab() {
  loadFlyerSavedState();
  syncFlyerControlInputs();
  applyFlyerVisualSettings();

  if (!Array.isArray(liveSupabaseProducts) || liveSupabaseProducts.length === 0) {
    await fetchAllProductsForFlyer();
  } else if (!flyerPosLoadedOnce) {
    await fetchFlyerPosLiveFeeds();
  } else {
    syncFlyerTebusUiState();
  }

  populateFlyerCategoryDropdown();

  if (!flyerInitialized) {
    flyerInitialized = true;
    applyFlyerPreset("promo_mix", 0, true);
  } else {
    renderFlyerBoard();
  }
  bindFlyerDirectCanvasEvents();
}

function loadFlyerSavedState() {
  try {
    const savedCfg = localStorage.getItem(FLYER_STORAGE_CFG_KEY);
    if (savedCfg) {
      flyerConfig = { ...DEFAULT_FLYER_CONFIG, ...JSON.parse(savedCfg) };
    }
    const savedBg = localStorage.getItem(FLYER_STORAGE_BG_KEY);
    if (savedBg) {
      flyerCustomBgDataUrl = savedBg;
    }
    const savedTransforms = localStorage.getItem(FLYER_STORAGE_TRANSFORMS_KEY);
    if (savedTransforms) {
      const parsed = JSON.parse(savedTransforms);
      if (Array.isArray(parsed)) {
        for (let i = 0; i < 20; i++) {
          flyerPhotoTransforms[i] = parsed[i] ? normalizeFlyerTransform(parsed[i]) : null;
        }
      }
    }
  } catch (e) {
    console.warn("Gagal membaca konfigurasi flyer lokal:", e);
  }
}

function normalizeFlyerTransform(t) {
  const scale = Math.min(280, Math.max(40, Math.round(Number(t?.scale) || 100)));
  const x = Math.min(90, Math.max(-90, Math.round(Number(t?.x) || 0)));
  const y = Math.min(90, Math.max(-90, Math.round(Number(t?.y) || 0)));
  return { scale, x, y };
}

function getFlyerSlotTransform(slotIndex) {
  return normalizeFlyerTransform(flyerPhotoTransforms[slotIndex]);
}

function isFlyerTransformCustomized(t) {
  const n = normalizeFlyerTransform(t);
  return n.scale !== 100 || n.x !== 0 || n.y !== 0;
}

function buildFlyerTransformCss(t) {
  const n = normalizeFlyerTransform(t);
  return `translate(${n.x}px, ${n.y}px) scale(${(n.scale / 100).toFixed(2)})`;
}

function saveFlyerPhotoTransforms() {
  try {
    localStorage.setItem(FLYER_STORAGE_TRANSFORMS_KEY, JSON.stringify(flyerPhotoTransforms));
  } catch (e) {
    console.warn("Gagal menyimpan penyesuaian foto flyer:", e);
  }
}

function saveFlyerConfigState() {
  try {
    localStorage.setItem(FLYER_STORAGE_CFG_KEY, JSON.stringify(flyerConfig));
  } catch (e) {
    console.warn("Gagal menyimpan konfigurasi flyer:", e);
  }
}

async function fetchAllProductsForFlyer() {
  const statusEl = document.getElementById("flyerStatusText");
  if (statusEl) statusEl.textContent = "Memuat produk dari Supabase...";

  const client = typeof getAdminSupabaseClient === "function" ? getAdminSupabaseClient() : null;
  if (!client) {
    if (statusEl) statusEl.textContent = "Supabase belum terhubung.";
    return;
  }

  try {
    let allData = [];
    let from = 0;
    const step = 1000;
    let hasMore = true;

    while (hasMore) {
      const { data, error } = await client
        .from("products")
        .select("*")
        .order("id", { ascending: true })
        .range(from, from + step - 1);
      if (error) throw error;
      if (data && data.length > 0) {
        allData = allData.concat(data);
        if (data.length < step) hasMore = false;
        else from += step;
      } else {
        hasMore = false;
      }
    }

    liveSupabaseProducts = allData;
    if (statusEl) statusEl.textContent = `${liveSupabaseProducts.length} produk siap digunakan.`;
    await fetchFlyerPosLiveFeeds();
  } catch (err) {
    console.warn("Gagal fetch produk flyer:", err);
    if (statusEl) statusEl.textContent = "Gagal mengambil data produk.";
  }
}

/* ==========================================================================
   LIVE POS SYNC (CAB-01): PROMO PRODUK & TEBUS MURAH
   ========================================================================== */
function getFlyerPosSupabaseClient() {
  if (flyerPosSupabaseInstance) return flyerPosSupabaseInstance;
  if (typeof supabase !== "undefined" && FLYER_POS_SUPABASE_URL && FLYER_POS_SUPABASE_ANON_KEY) {
    try {
      flyerPosSupabaseInstance = supabase.createClient(
        FLYER_POS_SUPABASE_URL,
        FLYER_POS_SUPABASE_ANON_KEY,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false
          }
        }
      );
      return flyerPosSupabaseInstance;
    } catch (err) {
      console.warn("Gagal inisialisasi POS Supabase client (flyer):", err);
      return null;
    }
  }
  return null;
}

function normalizeFlyerMatchKey(val) {
  return String(val || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function normalizeFlyerExactName(val) {
  return String(val || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isFlyerDefaultImgUrl(url) {
  const s = String(url || "").trim().toLowerCase();
  if (!s) return true;
  return s.includes("unsplash.com/photo-1542838132-92c53300491e") || s.includes("placeholder");
}

function isFlyerPromoDateActive(startRaw, endRaw, now = new Date()) {
  const parseBoundary = (raw, isEnd) => {
    if (!raw) return null;
    const s = String(raw).trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const dt = new Date(isEnd ? `${s}T23:59:59` : `${s}T00:00:00`);
      return Number.isNaN(dt.getTime()) ? null : dt.getTime();
    }
    const dt = new Date(s);
    return Number.isNaN(dt.getTime()) ? null : dt.getTime();
  };
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const startMs = parseBoundary(startRaw, false);
  const endMs = parseBoundary(endRaw, true);
  if (startMs !== null && nowMs < startMs) return false;
  if (endMs !== null && nowMs > endMs) return false;
  return true;
}

function formatFlyerCompactRupiah(num) {
  const n = Math.max(0, Math.round(Number(num) || 0));
  if (n <= 0) return "Tanpa Min.";
  if (n >= 1000000) {
    const jt = (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1).replace(".", ",");
    return `Rp ${jt}jt`;
  }
  if (n >= 1000) {
    const rb = n % 1000 === 0 ? String(n / 1000) : (n / 1000).toFixed(1).replace(".", ",");
    return `Rp ${rb}rb`;
  }
  return `Rp ${formatFlyerPlainNumber(n)}`;
}

function buildFlyerCatalogIndex(catalogRows) {
  const byKey = new Map();
  const byName = new Map();
  const push = (map, key, row) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  };
  for (const row of (Array.isArray(catalogRows) ? catalogRows : [])) {
    if (!row || typeof row !== "object") continue;
    push(byKey, normalizeFlyerMatchKey(row.barcode), row);
    push(byKey, normalizeFlyerMatchKey(row.sku), row);
    push(byName, normalizeFlyerExactName(row.name), row);
  }
  return { byKey, byName };
}

function pickBestFlyerCatalogHit(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const withRealImg = list.find((r) => !isFlyerDefaultImgUrl(r.image_url || r.imageUrl || r.image));
  return withRealImg || list[0];
}

function matchPosItemToCatalogProduct(indexObj, candidates) {
  if (!indexObj || !candidates) return null;
  const keys = [candidates.barcode, candidates.base_barcode, candidates.sku]
    .map(normalizeFlyerMatchKey)
    .filter(Boolean);
  for (const k of keys) {
    const hit = pickBestFlyerCatalogHit(indexObj.byKey.get(k));
    if (hit) return hit;
  }
  const nKey = normalizeFlyerExactName(candidates.product_name || candidates.name);
  if (nKey) {
    return pickBestFlyerCatalogHit(indexObj.byName.get(nKey));
  }
  return null;
}

function buildFlyerPosCatalogPromoDetails(basePrice, unitName, rawTiers) {
  const cleanBase = Number(basePrice) || 0;
  const cleanUnit = unitName || "Pcs";
  const now = new Date();
  const activeTiers = (Array.isArray(rawTiers) ? rawTiers : [])
    .filter((t) => isFlyerPromoDateActive(t?.start_date, t?.end_date, now))
    .sort((a, b) => Number(a.min_qty || 0) - Number(b.min_qty || 0));

  if (activeTiers.length === 0) return null;

  const qty1Tiers = activeTiers.filter((t) => Number(t.min_qty || 0) <= 1);
  if (qty1Tiers.length === 0) return null;

  let primary = qty1Tiers[0];
  let bestEff = cleanBase;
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
    if (eff < bestEff || pType === "BUY_X_GET_Y") {
      if (eff < bestEff) bestEff = eff;
      primary = t;
    }
  }

  const pType = String(primary.promo_type || "PRICE_TIER").trim().toUpperCase();
  if (pType === "PERCENT_DISCOUNT") {
    const pct = Math.min(99, Math.max(1, Math.round(Number(primary.discount_value || 0))));
    const discountAmount = Math.round((cleanBase * pct) / 100);
    return {
      hasPromo: discountAmount > 0,
      promoType: "percent",
      promoValue: pct,
      finalPrice: Math.max(0, cleanBase - discountAmount),
      originalPrice: cleanBase,
      discountAmount,
      label: `Diskon ${pct}%`,
      unitName: cleanUnit,
      source: "pos"
    };
  }
  if (pType === "FIXED_DISCOUNT") {
    const off = Math.min(cleanBase, Math.max(0, Math.round(Number(primary.discount_value || 0))));
    return {
      hasPromo: off > 0,
      promoType: "nominal",
      promoValue: off,
      finalPrice: Math.max(0, cleanBase - off),
      originalPrice: cleanBase,
      discountAmount: off,
      label: `Hemat Rp ${formatFlyerPlainNumber(off)}`,
      unitName: cleanUnit,
      source: "pos"
    };
  }
  if (pType === "BUY_X_GET_Y") {
    const buyQty = Math.max(1, Number(primary.min_qty || 1));
    const bonusQty = Math.max(1, Number(primary.bonus_qty || 1));
    const isB1g1 = buyQty === 1 && bonusQty === 1;
    return {
      hasPromo: true,
      promoType: "b1g1",
      promoValue: bonusQty,
      finalPrice: cleanBase,
      originalPrice: cleanBase,
      discountAmount: 0,
      label: isB1g1 ? "Buy 1 Get 1" : `Beli ${buyQty} Gratis ${bonusQty}`,
      unitName: cleanUnit,
      source: "pos"
    };
  }
  const tierPrice = Math.max(0, Math.round(Number(primary.unit_price || 0)));
  if (tierPrice > 0 && tierPrice < cleanBase) {
    const off = cleanBase - tierPrice;
    return {
      hasPromo: true,
      promoType: "nominal",
      promoValue: off,
      finalPrice: tierPrice,
      originalPrice: cleanBase,
      discountAmount: off,
      label: `Hemat Rp ${formatFlyerPlainNumber(off)}`,
      unitName: cleanUnit,
      source: "pos"
    };
  }
  return null;
}

function getFlyerProductPromoDetails(product) {
  if (!product) {
    return { hasPromo: false, promoType: "none", promoValue: 0, finalPrice: 0, originalPrice: 0, discountAmount: 0, label: "" };
  }
  if (product.isTebusMurah && product.tebusMeta) {
    const tebusPrice = Math.max(0, Math.round(Number(product.tebusMeta.tebusPrice) || 0));
    const normalPrice = Math.max(tebusPrice, Math.round(Number(product.tebusMeta.normalPrice || product.price) || 0));
    const discountAmount = Math.max(0, normalPrice - tebusPrice);
    const minCartTotal = Math.max(0, Math.round(Number(product.tebusMeta.minCartTotal) || 0));
    const maxQtyPerTx = Math.max(0, Math.round(Number(product.tebusMeta.maxQtyPerTx) || 0));
    return {
      hasPromo: true,
      promoType: "tebus_murah",
      promoValue: tebusPrice,
      finalPrice: tebusPrice,
      originalPrice: normalPrice,
      discountAmount,
      minCartTotal,
      maxQtyPerTx,
      title: String(product.tebusMeta.title || "").trim(),
      label: minCartTotal > 0 ? `Tebus Murah (Min. ${formatFlyerCompactRupiah(minCartTotal)})` : "Tebus Murah",
      source: "pos_tebus"
    };
  }
  if (product.posPromoDetails && product.posPromoDetails.hasPromo) {
    return product.posPromoDetails;
  }
  const promoInfo = typeof parsePromo === "function" ? parsePromo(product.stock) : { promo: null };
  return typeof getPromoDetails === "function"
    ? getPromoDetails(product.price, promoInfo.promo)
    : { hasPromo: false, promoType: "none", finalPrice: Number(product.price) || 0, originalPrice: Number(product.price) || 0, discountAmount: 0, label: "" };
}

function enrichFlyerCatalogWithPosRows(posRows) {
  if (!Array.isArray(posRows) || posRows.length === 0 || !Array.isArray(liveSupabaseProducts)) return;
  const catIndex = buildFlyerCatalogIndex(liveSupabaseProducts);
  for (const posProd of posRows) {
    if (!posProd || posProd.is_active === false) continue;
    const units = Array.isArray(posProd.units) ? posProd.units : [];
    const baseUnit = units.find((u) => Number(u.conversion_qty || 1) === 1) || units[0] || null;
    const hit = matchPosItemToCatalogProduct(catIndex, {
      barcode: baseUnit?.barcode || posProd.base_barcode,
      base_barcode: posProd.base_barcode,
      sku: posProd.sku,
      product_name: posProd.product_name
    });
    if (!hit) continue;

    const unitPrice = Number(baseUnit?.selling_price ?? posProd.base_selling_price ?? hit.price) || hit.price;
    if (unitPrice > 0) hit.price = unitPrice;
    const unitName = baseUnit?.unit_name || posProd.base_unit_name || hit.unit || "Pcs";
    const promoDet = buildFlyerPosCatalogPromoDetails(unitPrice, unitName, baseUnit?.price_tiers);
    hit.posPromoDetails = promoDet || null;
    if (posProd.sku && !hit.sku) hit.sku = posProd.sku;
    if (posProd.base_barcode && !hit.barcode) hit.barcode = posProd.base_barcode;
  }
}

function getFlyerTebusGroupKey(item) {
  const minTotal = Number(item?.tebusMeta?.minCartTotal) || 0;
  const title = String(item?.tebusMeta?.title || "").trim();
  return `${minTotal}|${title.toLowerCase()}`;
}

function getFlyerTebusGroupLabel(item) {
  const minTotal = Number(item?.tebusMeta?.minCartTotal) || 0;
  const title = String(item?.tebusMeta?.title || "").trim();
  if (title && minTotal > 0) return `${title} (Min. ${formatFlyerCompactRupiah(minTotal)})`;
  if (minTotal > 0) return `Min. Belanja Rp ${formatFlyerPlainNumber(minTotal)}`;
  if (title) return title;
  return "Promo Tebus Murah";
}

function syncFlyerTebusUiState() {
  const statusBadge = document.getElementById("flyerPosTebusStatusBadge");
  const countBadge = document.getElementById("flyerTebusCountBadge");
  const groupSelect = document.getElementById("flyerTebusGroupSelect");

  if (countBadge) {
    countBadge.textContent = String(livePosTebusPromos.length);
  }

  if (statusBadge) {
    if (flyerPosTebusRpcMissing) {
      statusBadge.className = "font-bold text-amber-700 truncate";
      statusBadge.innerHTML = `<i class="fas fa-exclamation-triangle mr-1"></i> RPC belum aktif — klik <b>SQL RPC POS</b>`;
    } else if (livePosTebusPromos.length > 0) {
      statusBadge.className = "font-bold text-emerald-700 truncate";
      statusBadge.innerHTML = `<i class="fas fa-check-circle mr-1"></i> ${livePosTebusPromos.length} item Tebus Murah aktif dari POS`;
    } else if (flyerPosLoadedOnce) {
      statusBadge.className = "font-bold text-slate-500 truncate";
      statusBadge.textContent = `Terhubung POS (${livePosCatalogRows.length} produk) • 0 Tebus Murah aktif`;
    } else {
      statusBadge.className = "font-bold text-slate-500 truncate";
      statusBadge.textContent = "Memuat data POS...";
    }
  }

  if (groupSelect) {
    const prevVal = groupSelect.value;
    const groups = new Map();
    for (const item of livePosTebusPromos) {
      const key = getFlyerTebusGroupKey(item);
      if (!groups.has(key)) {
        groups.set(key, { label: getFlyerTebusGroupLabel(item), count: 0 });
      }
      groups.get(key).count += 1;
    }

    if (groups.size > 1) {
      groupSelect.innerHTML =
        `<option value="__all__">Semua Promo Tebus Murah (${livePosTebusPromos.length} item)</option>` +
        Array.from(groups.entries())
          .map(([k, info]) => `<option value="${escapeFlyerHtml(k)}">${escapeFlyerHtml(info.label)} (${info.count})</option>`)
          .join("");
      if (prevVal && Array.from(groupSelect.options).some((o) => o.value === prevVal)) {
        groupSelect.value = prevVal;
      }
      groupSelect.classList.remove("hidden");
    } else {
      groupSelect.classList.add("hidden");
      groupSelect.innerHTML = `<option value="__all__">Semua Promo Tebus Murah</option>`;
    }
  }
}

async function fetchFlyerPosLiveFeeds() {
  const posClient = getFlyerPosSupabaseClient();
  if (!posClient) return;

  const statusBadge = document.getElementById("flyerPosTebusStatusBadge");
  if (statusBadge) {
    statusBadge.className = "font-bold text-slate-500 truncate";
    statusBadge.innerHTML = `<i class="fas fa-spinner fa-spin mr-1"></i> Sinkronisasi POS CAB-01...`;
  }

  const [catRes, tebusRes] = await Promise.allSettled([
    posClient.rpc("wp_rpc_public_catalog_list", { p_branch_code: FLYER_POS_BRANCH_CODE }),
    posClient.rpc("wp_rpc_public_tebus_murah_list", { p_branch_code: FLYER_POS_BRANCH_CODE })
  ]);

  if (catRes.status === "fulfilled" && !catRes.value.error && Array.isArray(catRes.value.data)) {
    livePosCatalogRows = catRes.value.data;
    enrichFlyerCatalogWithPosRows(livePosCatalogRows);
  } else if (catRes.status === "fulfilled" && catRes.value.error) {
    console.warn("Gagal memuat catalog live POS:", catRes.value.error);
  }

  const posByKey = new Map();
  const posByName = new Map();
  for (const r of livePosCatalogRows) {
    if (!r || typeof r !== "object") continue;
    const bcKey = normalizeFlyerMatchKey(r.base_barcode);
    const skuKey = normalizeFlyerMatchKey(r.sku);
    const nmKey = normalizeFlyerExactName(r.product_name);
    if (bcKey && !posByKey.has(bcKey)) posByKey.set(bcKey, r);
    if (skuKey && !posByKey.has(skuKey)) posByKey.set(skuKey, r);
    if (nmKey && !posByName.has(nmKey)) posByName.set(nmKey, r);
    if (Array.isArray(r.units)) {
      for (const u of r.units) {
        const uBc = normalizeFlyerMatchKey(u?.barcode);
        if (uBc && !posByKey.has(uBc)) posByKey.set(uBc, r);
      }
    }
  }

  if (tebusRes.status === "fulfilled") {
    const { data, error } = tebusRes.value;
    if (error) {
      const msg = String(error.message || "");
      const code = String(error.code || "");
      flyerPosTebusRpcMissing = code === "PGRST202" || /could not find the function|does not exist/i.test(msg);
      livePosTebusPromos = [];
      console.warn("Info RPC Tebus Murah POS:", error);
    } else {
      flyerPosTebusRpcMissing = false;
      const rows = Array.isArray(data) ? data : [];
      const catIndex = buildFlyerCatalogIndex(liveSupabaseProducts);
      const now = new Date();

      livePosTebusPromos = rows
        .filter((row) => row && row.is_active !== false && isFlyerPromoDateActive(row.start_date, row.end_date, now))
        .map((row) => {
          const bcKey = normalizeFlyerMatchKey(row.barcode);
          const baseBcKey = normalizeFlyerMatchKey(row.base_barcode);
          const skuKey = normalizeFlyerMatchKey(row.sku);
          const nameKey = normalizeFlyerExactName(row.product_name);
          const matchedPos =
            (bcKey && posByKey.get(bcKey)) ||
            (baseBcKey && posByKey.get(baseBcKey)) ||
            (skuKey && posByKey.get(skuKey)) ||
            (nameKey && posByName.get(nameKey)) ||
            null;

          let matchedPosUnit = null;
          if (matchedPos && Array.isArray(matchedPos.units)) {
            const targetUnitName = normalizeFlyerExactName(row.unit_name);
            matchedPosUnit =
              matchedPos.units.find((u) => bcKey && normalizeFlyerMatchKey(u?.barcode) === bcKey) ||
              matchedPos.units.find((u) => targetUnitName && normalizeFlyerExactName(u?.unit_name) === targetUnitName) ||
              matchedPos.units.find((u) => Number(u?.conversion_qty || 1) === 1) ||
              matchedPos.units[0] ||
              null;
          }

          const matchedCat = matchPosItemToCatalogProduct(catIndex, {
            barcode: row.barcode || matchedPosUnit?.barcode,
            base_barcode: row.base_barcode || matchedPos?.base_barcode,
            sku: row.sku || matchedPos?.sku,
            product_name: row.product_name || matchedPos?.product_name
          });

          const tebusPrice = Math.max(0, Math.round(Number(row.tebus_price) || 0));
          const normalPrice = Math.max(
            0,
            Math.round(
              Number(matchedPosUnit?.selling_price) ||
              Number(matchedPos?.base_selling_price) ||
              Number(row.normal_price) ||
              Number(matchedCat?.price) ||
              tebusPrice
            )
          );

          return {
            id: `tebus_${row.id}`,
            catalogProductId: matchedCat?.id ?? null,
            name: matchedCat?.name || row.product_name || matchedPos?.product_name || row.title || "Produk Tebus Murah",
            price: normalPrice > 0 ? normalPrice : tebusPrice,
            unit: row.unit_name || matchedPosUnit?.unit_name || matchedPos?.base_unit_name || matchedCat?.unit || "Pcs",
            category: matchedCat?.category || row.category_name || matchedPos?.category_name || "Tebus Murah",
            barcode: row.barcode || row.base_barcode || matchedPos?.base_barcode || matchedCat?.barcode || "",
            image_url: matchedCat?.image_url || matchedCat?.imageUrl || DEFAULT_TEBUS_PLACEHOLDER_IMG,
            stock: "Ready",
            isTebusMurah: true,
            tebusMeta: {
              promoId: row.id,
              title: String(row.title || "").trim(),
              minCartTotal: Math.max(0, Math.round(Number(row.min_cart_total) || 0)),
              tebusPrice,
              normalPrice: normalPrice > 0 ? normalPrice : tebusPrice,
              maxQtyPerTx: Math.max(0, Math.round(Number(row.max_qty_per_tx) || 0)),
              startDate: row.start_date || "",
              endDate: row.end_date || ""
            }
          };
        });
    }
  } else {
    livePosTebusPromos = [];
    console.warn("Gagal request RPC Tebus Murah POS:", tebusRes.reason);
  }

  flyerPosLoadedOnce = true;
  syncFlyerTebusUiState();
  populateFlyerCategoryDropdown();
}

async function refreshFlyerPosData(showToast = false, autoApplyTebus = false) {
  await fetchFlyerPosLiveFeeds();
  if (autoApplyTebus) {
    if (flyerPosTebusRpcMissing) {
      if (showToast && typeof showAdminToast === "function") {
        showAdminToast("RPC wp_rpc_public_tebus_murah_list belum ditemukan di Supabase POS.", "error");
      }
      return;
    }
    if (livePosTebusPromos.length > 0) {
      applyFlyerPreset("tebus_murah");
      return;
    }
  }
  renderFlyerBoard();
  if (showToast && typeof showAdminToast === "function") {
    if (flyerPosTebusRpcMissing) {
      showAdminToast("RPC Tebus Murah belum aktif di Supabase POS. Klik tombol SQL RPC POS.", "warning");
    } else {
      showAdminToast(`POS CAB-01 tersinkron! (${livePosTebusPromos.length} item Tebus Murah aktif)`, "success");
    }
  }
}

function populateFlyerCategoryDropdown() {
  const select = document.getElementById("flyerCategoryFilterSelect");
  if (!select || !Array.isArray(liveSupabaseProducts)) return;

  const currentVal = select.value;
  const catMap = new Map();
  let totalPromos = 0;

  liveSupabaseProducts.forEach((p) => {
    const raw = String(p.category || "Lainnya").trim();
    const key = raw.toLowerCase();
    const isPromo = isProductActivePromoForFlyer(p);
    if (isPromo) totalPromos += 1;

    if (!catMap.has(key)) {
      catMap.set(key, { label: raw, promoCount: isPromo ? 1 : 0 });
    } else if (isPromo) {
      catMap.get(key).promoCount += 1;
    }
  });

  const sorted = Array.from(catMap.entries()).sort((a, b) => a[1].label.localeCompare(b[1].label));
  const allLabel = totalPromos > 0
    ? `Semua Kategori (${liveSupabaseProducts.length} • ${totalPromos} promo)`
    : `Semua Kategori (${liveSupabaseProducts.length})`;
  select.innerHTML = `<option value="__all__">${escapeFlyerHtml(allLabel)}</option>` +
    sorted.map(([key, info]) => {
      const optLabel = info.promoCount > 0 ? `${info.label} (${info.promoCount} promo)` : info.label;
      return `<option value="${escapeFlyerHtml(key)}">${escapeFlyerHtml(optLabel)}</option>`;
    }).join("");

  if (currentVal && Array.from(select.options).some((o) => o.value === currentVal)) {
    select.value = currentVal;
  }
}

function syncFlyerHeaderSliderUi() {
  const spec = getActiveCanvasSpec();
  const isLeft = (flyerConfig.headerPos || spec.defaultHeaderPos) === "left";
  const titleEl = document.getElementById("flyerHeaderSizeTitle");
  const rangeEl = document.getElementById("flyerHeaderHeightInput");
  const valLabel = document.getElementById("flyerHeaderHeightLabel");
  const val = isLeft
    ? (Number(flyerConfig.headerWidth) || 236)
    : (Number(flyerConfig.headerHeight) || 146);

  if (titleEl) {
    titleEl.textContent = isLeft ? "Lebar Area Header Kiri" : "Tinggi Area Header";
  }
  if (rangeEl) {
    rangeEl.min = isLeft ? "160" : "60";
    rangeEl.max = "360";
    rangeEl.value = String(val);
  }
  if (valLabel) {
    valLabel.textContent = `${val}px`;
  }
}

function updateFlyerCanvasAndHeaderButtonsActive() {
  const activeCanvas = flyerConfig.canvasMode || "a4_portrait";
  const spec = getActiveCanvasSpec();
  const activePos = flyerConfig.headerPos || spec.defaultHeaderPos;

  document.querySelectorAll("[data-flyer-canvas-mode]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-canvas-mode");
    const active = key === activeCanvas;
    btn.className = active
      ? "p-2 rounded-xl border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold text-[10.5px] text-left transition shadow-sm"
      : "p-2 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[10.5px] text-left transition";
  });

  document.querySelectorAll("[data-flyer-header-pos]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-header-pos");
    const active = key === activePos;
    btn.className = active
      ? "py-1.5 px-2.5 rounded-xl border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold text-[10.5px] transition flex items-center justify-center gap-1.5"
      : "py-1.5 px-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[10.5px] transition flex items-center justify-center gap-1.5";
  });

  const group = spec.layoutGroup || (spec.isLandscape ? "landscape" : "portrait");
  const portraitWrap = document.getElementById("flyerPortraitLayoutsWrap");
  const landscapeWrap = document.getElementById("flyerLandscapeLayoutsWrap");
  const a4PortraitPresets = document.getElementById("flyerA4PortraitPresetsWrap");
  const igPostPresets = document.getElementById("flyerIgPostPresetsWrap");
  const igReelsPresets = document.getElementById("flyerIgReelsPresetsWrap");
  if (portraitWrap) portraitWrap.classList.toggle("hidden", !!spec.isLandscape);
  if (landscapeWrap) landscapeWrap.classList.toggle("hidden", !spec.isLandscape);
  if (a4PortraitPresets) a4PortraitPresets.classList.toggle("hidden", group !== "portrait");
  if (igPostPresets) igPostPresets.classList.toggle("hidden", group !== "ig_post");
  if (igReelsPresets) igReelsPresets.classList.toggle("hidden", group !== "ig_reels");

  const printTxt = document.getElementById("flyerPrintBtnText");
  if (printTxt) printTxt.textContent = spec.pdfBtnLabel;

  const bgHintEl = document.getElementById("flyerBgHelpText");
  if (bgHintEl) bgHintEl.textContent = spec.bgHint;

  const guideTxt = document.getElementById("smFlyerHeaderGuideText");
  if (guideTxt) {
    guideTxt.textContent = activePos === "left"
      ? "Area Header Kiri (Sidebar Custom Background)"
      : "Area Header Atas (Tampil dari Gambar Background)";
  }
}

function setFlyerCanvasMode(modeKey) {
  const spec = FLYER_CANVAS_SPECS[modeKey];
  if (!spec) return;

  flyerConfig.canvasMode = modeKey;
  flyerConfig.headerPos = spec.defaultHeaderPos;
  if (spec.defaultHeaderPos === "left") {
    flyerConfig.headerWidth = spec.defaultHeaderSize;
  } else {
    flyerConfig.headerHeight = spec.defaultHeaderSize;
  }
  flyerConfig.layoutMode = spec.defaultLayout;
  flyerConfig.zoomPercent = spec.defaultZoom;
  flyerConfig.showInfoStrip = spec.defaultInfoStrip;

  const layoutSpec = getActiveLayoutSpec();
  if (flyerSelectedSlotIndex !== null && flyerSelectedSlotIndex >= layoutSpec.slotCount) {
    deselectFlyerSlot();
  }
  fillMissingFlyerSlots(layoutSpec.slotCount);
  syncFlyerControlInputs();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
  renderFlyerBoard();
}

function setFlyerHeaderPosition(pos) {
  if (pos !== "top" && pos !== "left") return;
  const spec = getActiveCanvasSpec();
  flyerConfig.headerPos = pos;
  if (pos === "left" && (!flyerConfig.headerWidth || flyerConfig.headerWidth < 160)) {
    flyerConfig.headerWidth = spec.isLandscape ? spec.defaultHeaderSize : 220;
  } else if (pos === "top" && (!flyerConfig.headerHeight || flyerConfig.headerHeight < 60)) {
    flyerConfig.headerHeight = spec.isLandscape ? 88 : 146;
  }
  const hiddenEl = document.getElementById("flyerHeaderPosSelect");
  if (hiddenEl) hiddenEl.value = pos;
  syncFlyerHeaderSliderUi();
  updateFlyerCanvasAndHeaderButtonsActive();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

function syncFlyerDynamicPrintStyle(spec) {
  const styleId = "smFlyerDynamicPageStyle";
  let styleEl = document.getElementById(styleId);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `
    @page { size: ${spec.printSize}; margin: 0; }
    @media print {
      html, body { width: ${spec.printW} !important; height: ${spec.printH} !important; }
      .sm-flyer-zoom-wrap { width: ${spec.printW} !important; height: ${spec.printH} !important; margin: 0 !important; }
      .sm-flyer-a4 { width: ${spec.printW} !important; height: ${spec.printH} !important; }
    }
  `;
}

function syncFlyerControlInputs() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  const setChecked = (id, checked) => {
    const el = document.getElementById(id);
    if (el) el.checked = !!checked;
  };

  setVal("flyerCanvasModeSelect", flyerConfig.canvasMode || "a4_portrait");
  setVal("flyerHeaderPosSelect", flyerConfig.headerPos || getActiveCanvasSpec().defaultHeaderPos);
  setVal("flyerLayoutModeSelect", flyerConfig.layoutMode);
  setVal("flyerColorThemeSelect", flyerConfig.colorTheme);
  setVal("flyerLabelStyleSelect", flyerConfig.labelStyle || "classic_box");
  setVal("flyerBadgeStyleSelect", flyerConfig.badgeStyle || "starburst");
  setVal("flyerFontStyleSelect", flyerConfig.fontStyle || "jakarta_clean");
  syncFlyerHeaderSliderUi();

  setChecked("flyerToggleHeaderOverlay", flyerConfig.showHeaderOverlay !== false);
  setChecked("flyerToggleHeaderLogo", flyerConfig.showHeaderLogo !== false);
  setVal("flyerHeaderTaglineInput", flyerConfig.headerTagline ?? DEFAULT_FLYER_CONFIG.headerTagline);
  setVal("flyerHeaderPeriodInput", flyerConfig.headerPeriod ?? DEFAULT_FLYER_CONFIG.headerPeriod);
  setVal("flyerHeaderSubtitleInput", flyerConfig.headerSubtitle ?? DEFAULT_FLYER_CONFIG.headerSubtitle);
  setVal("flyerHeaderStyleSelect", flyerConfig.headerStyle || "sticker_pop");
  setVal("flyerBgEngineSelect", flyerConfig.bgEngine || "instant_graphic");
  setVal("flyerAiThemeSelect", flyerConfig.aiTheme || "shinemart_signature");
  setVal("flyerAiPromptInput", flyerConfig.aiExtraPrompt || "");

  setChecked("flyerToggleGuide", flyerConfig.showGuide);
  setChecked("flyerToggleInfoStrip", flyerConfig.showInfoStrip);
  setChecked("flyerToggleCleanPhoto", flyerConfig.cleanPhotoCaption);
  setVal("flyerZoomSelect", String(flyerConfig.zoomPercent));

  setVal("flyerStripWebTitle", flyerConfig.stripWebTitle);
  setVal("flyerStripWebSub", flyerConfig.stripWebSub);
  setVal("flyerStripWaTitle", flyerConfig.stripWaTitle);
  setVal("flyerStripWaSub", flyerConfig.stripWaSub);
  setVal("flyerStripHourTitle", flyerConfig.stripHourTitle);
  setVal("flyerStripHourSub", flyerConfig.stripHourSub);
  setVal("flyerFooterTextInput", flyerConfig.footerText);

  updateFlyerCanvasAndHeaderButtonsActive();
  updateFlyerHeaderStyleButtonsActive();
  updateFlyerBgEngineButtonsActive();
  updateFlyerLayoutButtonsActive();
  updateFlyerLabelButtonsActive();
  updateFlyerBadgeButtonsActive();
  updateFlyerFontButtonsActive();
  syncFlyerSizeLabels();
}

function updateFlyerBgEngineButtonsActive() {
  const activeEngine = FLYER_BG_ENGINES[flyerConfig.bgEngine] ? flyerConfig.bgEngine : "instant_graphic";
  const colorMap = {
    instant_graphic: "border-2 border-emerald-500 bg-emerald-50 text-emerald-700 font-extrabold shadow-sm",
    pollinations_free: "border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold shadow-sm",
    gemini_edge: "border-2 border-[#e043a5] bg-pink-50 text-[#e043a5] font-extrabold shadow-sm"
  };
  document.querySelectorAll("[data-flyer-bg-engine]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-bg-engine");
    const active = key === activeEngine;
    btn.className = active
      ? `p-1.5 rounded-xl text-[9.5px] text-center transition leading-tight ${colorMap[key] || colorMap.instant_graphic}`
      : "p-1.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[9.5px] text-center transition leading-tight";
  });
  const btnTxt = document.getElementById("flyerGenerateBgBtnText");
  if (btnTxt) {
    btnTxt.textContent = FLYER_BG_ENGINES[activeEngine].btnLabel;
  }
}

function setFlyerBgEngine(engineKey) {
  if (!Object.prototype.hasOwnProperty.call(FLYER_BG_ENGINES, engineKey)) return;
  flyerConfig.bgEngine = engineKey;
  const select = document.getElementById("flyerBgEngineSelect");
  if (select) select.value = engineKey;
  updateFlyerBgEngineButtonsActive();
  setFlyerAiStatus("", "");
  saveFlyerConfigState();
}

function updateFlyerHeaderStyleButtonsActive() {
  const activeStyle = flyerConfig.headerStyle || "sticker_pop";
  document.querySelectorAll("[data-flyer-header-style]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-header-style");
    const active = key === activeStyle;
    btn.className = active
      ? "py-1.5 px-2 rounded-xl border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold text-[10px] transition text-center shadow-sm"
      : "py-1.5 px-2 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[10px] transition text-center";
  });
}

function setFlyerHeaderStyle(styleKey) {
  if (!Object.prototype.hasOwnProperty.call(FLYER_HEADER_STYLES, styleKey)) return;
  flyerConfig.headerStyle = styleKey;
  const select = document.getElementById("flyerHeaderStyleSelect");
  if (select) select.value = styleKey;
  updateFlyerHeaderStyleButtonsActive();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

function updateFlyerLabelButtonsActive() {
  const activeStyle = flyerConfig.labelStyle || "classic_box";
  document.querySelectorAll("[data-flyer-label-style]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-label-style");
    const active = key === activeStyle;
    btn.className = active
      ? "p-1.5 rounded-xl border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold text-[10px] text-left transition flex items-center gap-2 shadow-sm"
      : "p-1.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[10px] text-left transition flex items-center gap-2";
  });
}

function setFlyerLabelStyle(styleKey) {
  if (!Object.prototype.hasOwnProperty.call(FLYER_LABEL_STYLES, styleKey)) return;
  flyerConfig.labelStyle = styleKey;
  const select = document.getElementById("flyerLabelStyleSelect");
  if (select) select.value = styleKey;
  updateFlyerLabelButtonsActive();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

function updateFlyerBadgeButtonsActive() {
  const activeBadge = flyerConfig.badgeStyle || "starburst";
  document.querySelectorAll("[data-flyer-badge-style]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-badge-style");
    const active = key === activeBadge;
    const isFullRow = key === "auto_mix";
    const spanCls = isFullRow ? "col-span-2 justify-center " : "";
    btn.className = active
      ? `${spanCls}p-1.5 rounded-xl border-2 border-[#e043a5] bg-pink-50 text-[#e043a5] font-extrabold text-[10px] text-left transition flex items-center gap-2 shadow-sm`
      : `${spanCls}p-1.5 rounded-xl border border-slate-200 bg-white hover:border-pink-300 text-slate-600 font-bold text-[10px] text-left transition flex items-center gap-2`;
  });
}

function setFlyerBadgeStyle(styleKey) {
  if (!Object.prototype.hasOwnProperty.call(FLYER_BADGE_STYLES, styleKey)) return;
  flyerConfig.badgeStyle = styleKey;
  const select = document.getElementById("flyerBadgeStyleSelect");
  if (select) select.value = styleKey;
  updateFlyerBadgeButtonsActive();
  saveFlyerConfigState();
  renderFlyerBoard();
}

function updateFlyerFontButtonsActive() {
  const activeFont = flyerConfig.fontStyle || "jakarta_clean";
  document.querySelectorAll("[data-flyer-font-style]").forEach((btn) => {
    const key = btn.getAttribute("data-flyer-font-style");
    const active = key === activeFont;
    btn.className = active
      ? "p-1.5 rounded-xl border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold text-[10px] text-left transition flex items-center gap-2 shadow-sm"
      : "p-1.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[10px] text-left transition flex items-center gap-2";
  });
}

function setFlyerFontStyle(styleKey) {
  if (!Object.prototype.hasOwnProperty.call(FLYER_FONT_STYLES, styleKey)) return;
  flyerConfig.fontStyle = styleKey;
  const select = document.getElementById("flyerFontStyleSelect");
  if (select) select.value = styleKey;
  updateFlyerFontButtonsActive();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

const FLYER_SIZE_LIMITS = {
  fontScale:   { min: 70, max: 150, inputId: "flyerFontScaleInput",   labelId: "flyerFontScaleLabel" },
  priceScale:  { min: 70, max: 145, inputId: "flyerPriceScaleInput",  labelId: "flyerPriceScaleLabel" },
  badgeScale:  { min: 65, max: 150, inputId: "flyerBadgeScaleInput",  labelId: "flyerBadgeScaleLabel" },
  headerScale: { min: 70, max: 140, inputId: "flyerHeaderScaleInput", labelId: "flyerHeaderScaleLabel" }
};

function clampFlyerScale(val, min, max, fallback = 100) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function syncFlyerSizeLabels() {
  Object.entries(FLYER_SIZE_LIMITS).forEach(([key, spec]) => {
    const val = clampFlyerScale(flyerConfig[key], spec.min, spec.max, 100);
    flyerConfig[key] = val;
    const input = document.getElementById(spec.inputId);
    if (input) input.value = String(val);
    const label = document.getElementById(spec.labelId);
    if (label) label.textContent = `${val}%`;
  });
}

function stepFlyerElementSize(key, delta) {
  const spec = FLYER_SIZE_LIMITS[key];
  if (!spec) return;
  const current = clampFlyerScale(flyerConfig[key], spec.min, spec.max, 100);
  flyerConfig[key] = clampFlyerScale(current + Number(delta || 0), spec.min, spec.max, 100);
  syncFlyerSizeLabels();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

function resetFlyerElementSizes() {
  flyerConfig.fontScale = 100;
  flyerConfig.priceScale = 100;
  flyerConfig.badgeScale = 100;
  flyerConfig.headerScale = 100;
  syncFlyerSizeLabels();
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

function updateFlyerLayoutButtonsActive() {
  const activeMode = String(flyerConfig.layoutMode || "bento_16");
  const spec = getActiveLayoutSpec();

  document.querySelectorAll("[data-flyer-layout]").forEach((btn) => {
    const mode = btn.getAttribute("data-flyer-layout");
    const active = mode === activeMode;
    btn.className = active
      ? "p-2 rounded-xl border-2 border-[#0077d6] bg-sky-50 text-[#0077d6] font-extrabold text-[11px] text-left transition shadow-sm"
      : "p-2 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[11px] text-left transition";
  });

  const badge = document.getElementById("flyerSmartSlotCountBadge");
  const range = document.getElementById("flyerSmartSlotRange");
  const formulaEl = document.getElementById("flyerSmartLayoutFormula");
  if (badge) badge.textContent = `${spec.slotCount} Slot`;
  if (range) range.value = String(spec.slotCount);
  if (formulaEl) formulaEl.textContent = `Komposisi: ${spec.formula || spec.label}`;

  document.querySelectorAll("[data-flyer-smart-slot]").forEach((btn) => {
    const n = Number(btn.getAttribute("data-flyer-smart-slot"));
    const isActive = n === spec.slotCount && !getActiveCanvasSpec().isLandscape;
    btn.className = isActive
      ? "py-1 rounded-lg border-2 border-[#0077d6] bg-[#0077d6] text-white text-[10px] font-black transition shadow-sm"
      : "py-1 rounded-lg border border-slate-200 bg-white hover:border-[#38b6ff] text-[10px] font-bold text-slate-600 transition";
  });
}

function isProductActivePromoForFlyer(p) {
  return getFlyerProductPromoDetails(p).hasPromo;
}

function getFlyerEffectiveDiscountPercent(product) {
  const det = getFlyerProductPromoDetails(product);
  if (!det || !det.hasPromo) return 0;

  if (det.promoType === "percent") {
    const directPct = Number(det.promoValue) || 0;
    if (directPct > 0) return directPct;
    return det.originalPrice > 0 ? (Number(det.discountAmount) / Number(det.originalPrice)) * 100 : 0;
  }

  if (det.promoType === "b1g1") {
    const match = String(det.label || "").match(/beli\s*(\d+)\s*gratis\s*(\d+)/i);
    if (match) {
      const buyQty = Math.max(1, Number(match[1]) || 1);
      const bonusQty = Math.max(1, Number(match[2]) || 1);
      return (bonusQty / (buyQty + bonusQty)) * 100;
    }
    return 50;
  }

  const orig = Number(det.originalPrice) || 0;
  const off = Number(det.discountAmount) || 0;
  return orig > 0 && off > 0 ? (off / orig) * 100 : 0;
}

function getFlyerImageRank(product) {
  const url = String(product?.image_url || product?.imageUrl || "").trim();
  if (url.includes("supabase.co")) return 0;
  if (!isFlyerDefaultImgUrl(url)) return 1;
  return 2;
}

function sortFlyerProductsPromoFirst(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const keyed = list.map((product) => {
    const det = getFlyerProductPromoDetails(product);
    return {
      product,
      hasPromo: det && det.hasPromo ? 1 : 0,
      pct: getFlyerEffectiveDiscountPercent(product),
      amt: det && det.hasPromo ? Math.max(0, Number(det.discountAmount) || 0) : 0,
      imgRank: getFlyerImageRank(product),
      name: String(product?.name || "")
    };
  });

  keyed.sort((a, b) => {
    if (b.hasPromo !== a.hasPromo) return b.hasPromo - a.hasPromo;
    if (Math.abs(b.pct - a.pct) > 1e-6) return b.pct - a.pct;
    if (b.amt !== a.amt) return b.amt - a.amt;
    if (a.imgRank !== b.imgRank) return a.imgRank - b.imgRank;
    return a.name.localeCompare(b.name, "id");
  });

  return keyed.map((k) => k.product);
}

function fillMissingFlyerSlots(needed) {
  if (Array.isArray(liveSupabaseProducts) && liveSupabaseProducts.length > 0) {
    const usedIds = new Set(flyerSlots.filter(Boolean).map((p) => String(p.id)));
    const extras = sortFlyerProductsPromoFirst(
      liveSupabaseProducts.filter((p) => !usedIds.has(String(p.id)))
    );
    let extraIdx = 0;
    for (let i = 0; i < needed; i++) {
      if (!flyerSlots[i] && extraIdx < extras.length) {
        flyerSlots[i] = extras[extraIdx++];
      }
    }
  }
}

function applyFlyerLayoutChange(mode) {
  flyerConfig.layoutMode = mode;
  const select = document.getElementById("flyerLayoutModeSelect");
  if (select) select.value = mode;
  updateFlyerLayoutButtonsActive();

  const spec = getActiveLayoutSpec();
  if (flyerSelectedSlotIndex !== null && flyerSelectedSlotIndex >= spec.slotCount) {
    deselectFlyerSlot();
  }
  fillMissingFlyerSlots(spec.slotCount);
  saveFlyerConfigState();
  renderFlyerBoard();
}

function setFlyerLayoutMode(mode) {
  if (!FLYER_LAYOUTS[mode]) return;
  applyFlyerLayoutChange(mode);
}

function setSmartFlyerSlotCount(count) {
  const parsed = Number(count);
  const n = Math.min(20, Math.max(1, Number.isFinite(parsed) ? Math.round(parsed) : 16));
  applyFlyerLayoutChange(`smart_${n}`);
}

function stepSmartFlyerSlotCount(delta) {
  const current = getActiveLayoutSpec().slotCount;
  setSmartFlyerSlotCount(current + delta);
}

function applyFlyerVisualSettings() {
  const a4El = document.getElementById("smFlyerA4");
  const headerSlot = document.getElementById("smFlyerHeaderSlot");
  const infoStrip = document.getElementById("smFlyerInfoStrip");
  const footerEl = document.getElementById("smFlyerFooter");
  const zoomWrap = document.getElementById("smFlyerZoomWrap");
  const spec = getActiveCanvasSpec();
  const isHeaderLeft = (flyerConfig.headerPos || spec.defaultHeaderPos) === "left";

  if (a4El) {
    a4El.classList.remove("canvas-a4_landscape", "canvas-tv_169", "canvas-banner_31", "canvas-ig_post_11", "canvas-ig_reels_916");
    if (spec.cssClass) {
      a4El.classList.add(spec.cssClass);
    }
    a4El.classList.toggle("is-header-left", isHeaderLeft);

    const bgUrl = flyerCustomBgDataUrl || getDefaultFlyerBackgroundDataUrl();
    a4El.style.backgroundImage = `url("${bgUrl}")`;
    a4El.classList.toggle("show-header-guide", !!flyerConfig.showGuide);

    a4El.classList.remove("theme-pink", "theme-red", "theme-emerald");
    const themeSpec = FLYER_THEMES[flyerConfig.colorTheme];
    if (themeSpec && themeSpec.className) {
      a4El.classList.add(themeSpec.className);
    }

    a4El.classList.remove("label-ribbon_tag", "label-pill_burst", "label-ticket_notch", "label-bold_banner", "label-clean_minimal");
    const labelCls = FLYER_LABEL_STYLES[flyerConfig.labelStyle];
    if (labelCls) {
      a4El.classList.add(labelCls);
    }

    a4El.classList.remove("font-retail_punch", "font-flash_impact", "font-pop_cute", "font-poster_pop", "font-premium_festive", "font-fresh_market", "font-bold_geometric");
    const fontCls = FLYER_FONT_STYLES[flyerConfig.fontStyle];
    if (fontCls) {
      a4El.classList.add(fontCls);
    }

    const fontScale = clampFlyerScale(flyerConfig.fontScale, 70, 150, 100);
    const priceScale = clampFlyerScale(flyerConfig.priceScale, 70, 145, 100);
    const badgeScale = clampFlyerScale(flyerConfig.badgeScale, 65, 150, 100);
    const headerScale = clampFlyerScale(flyerConfig.headerScale, 70, 140, 100);
    a4El.style.setProperty("--flyer-font-scale", (fontScale / 100).toFixed(2));
    a4El.style.setProperty("--flyer-price-scale", (priceScale / 100).toFixed(2));
    a4El.style.setProperty("--flyer-badge-scale", (badgeScale / 100).toFixed(2));
    a4El.style.setProperty("--flyer-header-scale", (headerScale / 100).toFixed(2));
  }

  const hhActive = Number(flyerConfig.headerHeight) || spec.defaultHeaderSize;
  if (headerSlot) {
    if (isHeaderLeft) {
      const hw = Number(flyerConfig.headerWidth) || spec.defaultHeaderSize;
      headerSlot.style.width = `${hw}px`;
      headerSlot.style.height = "";
    } else {
      headerSlot.style.height = `${hhActive}px`;
      headerSlot.style.width = "";
    }
  }

  const showHybrid = flyerConfig.showHeaderOverlay !== false;
  const hybridFieldsWrap = document.getElementById("flyerHybridFieldsWrap");
  if (hybridFieldsWrap) {
    hybridFieldsWrap.classList.toggle("hidden", !showHybrid);
  }

  const hybridHeader = document.getElementById("smFlyerHybridHeader");
  if (hybridHeader) {
    hybridHeader.classList.toggle("is-hidden", !showHybrid);
    hybridHeader.classList.toggle("is-compact-row", !isHeaderLeft && hhActive <= 112);
    hybridHeader.classList.remove("header-style-sticker_pop", "header-style-glass_card", "header-style-clean_white", "header-style-festive_gold");
    const hStyleCls = FLYER_HEADER_STYLES[flyerConfig.headerStyle] || FLYER_HEADER_STYLES.sticker_pop;
    hybridHeader.classList.add(hStyleCls);
  }

  const showLogo = flyerConfig.showHeaderLogo !== false;
  const periodVal = String(flyerConfig.headerPeriod ?? "").trim();
  const taglineVal = String(flyerConfig.headerTagline ?? "").trim();
  const subtitleVal = String(flyerConfig.headerSubtitle ?? "").trim();

  const logoPillEl = document.getElementById("smFlyerHybridLogoPill");
  const periodEl = document.getElementById("smFlyerHybridPeriodView");
  const topRowEl = document.getElementById("smFlyerHybridTopRow");
  const taglineEl = document.getElementById("smFlyerHybridTaglineView");
  const subtitleEl = document.getElementById("smFlyerHybridSubtitleView");

  if (logoPillEl) logoPillEl.style.display = showLogo ? "inline-flex" : "none";
  if (periodEl) {
    periodEl.textContent = periodVal;
    periodEl.style.display = periodVal ? "inline-block" : "none";
  }
  if (topRowEl) {
    topRowEl.style.display = (showLogo || periodVal) ? "flex" : "none";
  }
  if (taglineEl) {
    taglineEl.textContent = taglineVal;
    taglineEl.style.display = taglineVal ? "block" : "none";
  }
  if (subtitleEl) {
    subtitleEl.textContent = subtitleVal;
    subtitleEl.style.display = subtitleVal ? "block" : "none";
  }

  if (infoStrip) {
    infoStrip.style.display = flyerConfig.showInfoStrip ? "grid" : "none";
  }

  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setTxt("smFlyerStripWebTitleView", flyerConfig.stripWebTitle);
  setTxt("smFlyerStripWebSubView", flyerConfig.stripWebSub);
  setTxt("smFlyerStripWaTitleView", flyerConfig.stripWaTitle);
  setTxt("smFlyerStripWaSubView", flyerConfig.stripWaSub);
  setTxt("smFlyerStripHourTitleView", flyerConfig.stripHourTitle);
  setTxt("smFlyerStripHourSubView", flyerConfig.stripHourSub);

  if (footerEl) {
    footerEl.textContent = flyerConfig.footerText;
  }

  if (zoomWrap) {
    const scale = (Number(flyerConfig.zoomPercent) || spec.defaultZoom) / 100;
    zoomWrap.style.transform = `scale(${scale})`;
    zoomWrap.style.marginBottom = `${Math.round(spec.height * (scale - 1))}px`;
    const horizComp = scale < 1 ? Math.round((spec.width * (scale - 1)) / 2) : 0;
    zoomWrap.style.marginLeft = `${horizComp}px`;
    zoomWrap.style.marginRight = `${horizComp}px`;
  }

  syncFlyerDynamicPrintStyle(spec);
}

function handleFlyerControlChange() {
  const getVal = (id, fallback) => {
    const el = document.getElementById(id);
    return el ? el.value : fallback;
  };
  const getChecked = (id, fallback) => {
    const el = document.getElementById(id);
    return el ? el.checked : fallback;
  };

  const prevClean = flyerConfig.cleanPhotoCaption;
  const prevTheme = flyerConfig.colorTheme;
  const prevLayout = flyerConfig.layoutMode;
  const prevBadge = flyerConfig.badgeStyle;

  flyerConfig.canvasMode = getVal("flyerCanvasModeSelect", flyerConfig.canvasMode || "a4_portrait");
  flyerConfig.headerPos = getVal("flyerHeaderPosSelect", flyerConfig.headerPos || getActiveCanvasSpec().defaultHeaderPos);
  flyerConfig.layoutMode = getVal("flyerLayoutModeSelect", flyerConfig.layoutMode);
  flyerConfig.colorTheme = getVal("flyerColorThemeSelect", flyerConfig.colorTheme);
  flyerConfig.labelStyle = getVal("flyerLabelStyleSelect", flyerConfig.labelStyle || "classic_box");
  flyerConfig.badgeStyle = getVal("flyerBadgeStyleSelect", flyerConfig.badgeStyle || "starburst");
  flyerConfig.fontStyle = getVal("flyerFontStyleSelect", flyerConfig.fontStyle || "jakarta_clean");
  flyerConfig.fontScale = clampFlyerScale(getVal("flyerFontScaleInput", flyerConfig.fontScale), 70, 150, 100);
  flyerConfig.priceScale = clampFlyerScale(getVal("flyerPriceScaleInput", flyerConfig.priceScale), 70, 145, 100);
  flyerConfig.badgeScale = clampFlyerScale(getVal("flyerBadgeScaleInput", flyerConfig.badgeScale), 65, 150, 100);
  flyerConfig.headerScale = clampFlyerScale(getVal("flyerHeaderScaleInput", flyerConfig.headerScale), 70, 140, 100);

  const sliderSizeVal = Number(getVal("flyerHeaderHeightInput", 146));
  if (flyerConfig.headerPos === "left") {
    flyerConfig.headerWidth = sliderSizeVal || 236;
  } else {
    flyerConfig.headerHeight = sliderSizeVal || 146;
  }
  syncFlyerHeaderSliderUi();

  flyerConfig.showHeaderOverlay = getChecked("flyerToggleHeaderOverlay", true);
  flyerConfig.showHeaderLogo = getChecked("flyerToggleHeaderLogo", true);
  flyerConfig.headerTagline = getVal("flyerHeaderTaglineInput", DEFAULT_FLYER_CONFIG.headerTagline);
  flyerConfig.headerPeriod = getVal("flyerHeaderPeriodInput", DEFAULT_FLYER_CONFIG.headerPeriod);
  flyerConfig.headerSubtitle = getVal("flyerHeaderSubtitleInput", DEFAULT_FLYER_CONFIG.headerSubtitle);
  flyerConfig.headerStyle = getVal("flyerHeaderStyleSelect", flyerConfig.headerStyle || "sticker_pop");
  flyerConfig.bgEngine = getVal("flyerBgEngineSelect", flyerConfig.bgEngine || "instant_graphic");
  flyerConfig.aiTheme = getVal("flyerAiThemeSelect", flyerConfig.aiTheme || "shinemart_signature");
  flyerConfig.aiExtraPrompt = getVal("flyerAiPromptInput", flyerConfig.aiExtraPrompt || "");

  flyerConfig.showGuide = getChecked("flyerToggleGuide", false);
  flyerConfig.showInfoStrip = getChecked("flyerToggleInfoStrip", true);
  flyerConfig.cleanPhotoCaption = getChecked("flyerToggleCleanPhoto", true);
  flyerConfig.zoomPercent = Number(getVal("flyerZoomSelect", getActiveCanvasSpec().defaultZoom)) || 85;

  flyerConfig.stripWebTitle = getVal("flyerStripWebTitle", DEFAULT_FLYER_CONFIG.stripWebTitle);
  flyerConfig.stripWebSub = getVal("flyerStripWebSub", DEFAULT_FLYER_CONFIG.stripWebSub);
  flyerConfig.stripWaTitle = getVal("flyerStripWaTitle", DEFAULT_FLYER_CONFIG.stripWaTitle);
  flyerConfig.stripWaSub = getVal("flyerStripWaSub", DEFAULT_FLYER_CONFIG.stripWaSub);
  flyerConfig.stripHourTitle = getVal("flyerStripHourTitle", DEFAULT_FLYER_CONFIG.stripHourTitle);
  flyerConfig.stripHourSub = getVal("flyerStripHourSub", DEFAULT_FLYER_CONFIG.stripHourSub);
  flyerConfig.footerText = getVal("flyerFooterTextInput", DEFAULT_FLYER_CONFIG.footerText);

  updateFlyerCanvasAndHeaderButtonsActive();
  updateFlyerHeaderStyleButtonsActive();
  updateFlyerBgEngineButtonsActive();
  updateFlyerLayoutButtonsActive();
  updateFlyerLabelButtonsActive();
  updateFlyerBadgeButtonsActive();
  updateFlyerFontButtonsActive();
  syncFlyerSizeLabels();
  saveFlyerConfigState();
  applyFlyerVisualSettings();

  if (prevClean !== flyerConfig.cleanPhotoCaption || prevTheme !== flyerConfig.colorTheme || prevLayout !== flyerConfig.layoutMode || prevBadge !== flyerConfig.badgeStyle) {
    renderFlyerBoard();
  }
}

function handleFlyerBgUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (ev) => {
    const rawDataUrl = ev.target.result;
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 2200;
        let w = img.naturalWidth || maxDim;
        let h = img.naturalHeight || maxDim;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        w = Math.round(w * scale);
        h = Math.round(h * scale);

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);

        const compressed = canvas.toDataURL("image/jpeg", 0.90);
        flyerCustomBgDataUrl = compressed;
        try {
          localStorage.setItem(FLYER_STORAGE_BG_KEY, compressed);
        } catch (storageErr) {
          console.warn("Gambar terlalu besar untuk localStorage:", storageErr);
        }
      } catch (err) {
        flyerCustomBgDataUrl = rawDataUrl;
      }

      applyFlyerVisualSettings();
      if (typeof showAdminToast === "function") {
        showAdminToast("Background A4 custom berhasil dipasang!", "success");
      }
    };
    img.onerror = () => {
      flyerCustomBgDataUrl = rawDataUrl;
      applyFlyerVisualSettings();
    };
    img.src = rawDataUrl;
  };
  reader.readAsDataURL(file);
}

function resetFlyerCustomBg() {
  flyerCustomBgDataUrl = "";
  const input = document.getElementById("flyerBgFileInput");
  if (input) input.value = "";
  try {
    localStorage.removeItem(FLYER_STORAGE_BG_KEY);
  } catch (e) {}
  applyFlyerVisualSettings();
  if (typeof showAdminToast === "function") {
    showAdminToast("Background dikembalikan ke template default Shinemart.", "success");
  }
}

function applyFlyerPreset(mode, pageDelta = 0, preserveTransforms = false) {
  if (mode === "tebus_murah") {
    if (flyerPosTebusRpcMissing) {
      openFlyerTebusSqlModal();
      if (typeof showAdminToast === "function") {
        showAdminToast("Jalankan SQL RPC 1× di Supabase POS untuk menarik data Tebus Murah live.", "warning");
      }
      return;
    }
    if (!Array.isArray(livePosTebusPromos) || livePosTebusPromos.length === 0) {
      if (typeof showAdminToast === "function") {
        showAdminToast("Belum ada promo Tebus Murah yang aktif di POS CAB-01 saat ini.", "warning");
      }
      return;
    }

    const groupVal = document.getElementById("flyerTebusGroupSelect")?.value || "__all__";
    const items = groupVal === "__all__"
      ? livePosTebusPromos
      : livePosTebusPromos.filter((item) => getFlyerTebusGroupKey(item) === groupVal);

    if (items.length === 0) {
      if (typeof showAdminToast === "function") {
        showAdminToast("Tidak ada item pada grup Tebus Murah yang dipilih.", "warning");
      }
      return;
    }

    // Auto-fit layout slot count on vertical / square canvas modes so no empty cards remain
    const canvasSpec = getActiveCanvasSpec();
    const fitCount = Math.min(20, Math.max(1, items.length));
    if (!canvasSpec.isLandscape) {
      if (canvasSpec.layoutGroup === "ig_post") {
        const pick = fitCount <= 1 ? "ig_post_1" : fitCount <= 4 ? "ig_post_4" : fitCount <= 6 ? "ig_post_6" : fitCount <= 9 ? "ig_post_9" : `smart_${fitCount}`;
        flyerConfig.layoutMode = pick;
      } else if (canvasSpec.layoutGroup === "ig_reels") {
        const pick = fitCount <= 5 ? "reels_bento_5" : fitCount <= 6 ? "reels_grid_6" : fitCount <= 9 ? "reels_grid_9" : fitCount <= 12 ? "reels_grid_12" : `smart_${fitCount}`;
        flyerConfig.layoutMode = pick;
      } else {
        flyerConfig.layoutMode = `smart_${fitCount}`;
      }
    }

    const targetSlotCount = getActiveLayoutSpec().slotCount;
    for (let i = 0; i < 20; i++) {
      flyerSlots[i] = i < targetSlotCount ? (items[i] || null) : null;
      if (!preserveTransforms) {
        flyerPhotoTransforms[i] = null;
      }
    }
    if (!preserveTransforms) {
      saveFlyerPhotoTransforms();
    }

    // Auto-update Hybrid Header tagline & min-spend period badge
    const uniqueMins = new Set(items.map((it) => Number(it.tebusMeta?.minCartTotal) || 0));
    const uniqueTitles = new Set(items.map((it) => String(it.tebusMeta?.title || "").trim()).filter(Boolean));
    flyerConfig.headerTagline = "PROMO TEBUS MURAH";
    if (uniqueMins.size === 1) {
      const minVal = Array.from(uniqueMins)[0];
      flyerConfig.headerPeriod = minVal > 0
        ? `MIN. BELANJA RP ${formatFlyerPlainNumber(minVal)}`
        : "SPESIAL TEBUS MURAH";
    } else if (uniqueTitles.size === 1) {
      flyerConfig.headerPeriod = Array.from(uniqueTitles)[0].toUpperCase();
    } else {
      flyerConfig.headerPeriod = "SPESIAL TEBUS MURAH";
    }

    syncFlyerControlInputs();
    saveFlyerConfigState();
    applyFlyerVisualSettings();
    renderFlyerBoard();

    if (typeof showAdminToast === "function") {
      showAdminToast(`Berhasil memuat ${Math.min(items.length, targetSlotCount)} produk Tebus Murah live dari POS!`, "success");
    }
    return;
  }

  if (!Array.isArray(liveSupabaseProducts) || liveSupabaseProducts.length === 0) {
    renderFlyerBoard();
    return;
  }

  const slotCount = getActiveLayoutSpec().slotCount;
  let pool = [];

  if (mode === "promo_mix") {
    flyerCategoryPage = 0;
    pool = sortFlyerProductsPromoFirst(liveSupabaseProducts);
  } else {
    const catVal = document.getElementById("flyerCategoryFilterSelect")?.value || "__all__";
    const filteredRaw = catVal === "__all__"
      ? liveSupabaseProducts
      : liveSupabaseProducts.filter((p) => String(p.category || "").trim().toLowerCase() === catVal);
    const filtered = sortFlyerProductsPromoFirst(filteredRaw);

    const totalPages = Math.max(1, Math.ceil(filtered.length / slotCount));
    flyerCategoryPage = (flyerCategoryPage + pageDelta + totalPages) % totalPages;
    const start = flyerCategoryPage * slotCount;
    pool = filtered.slice(start, start + slotCount);

    const pageBadge = document.getElementById("flyerCategoryPageBadge");
    if (pageBadge) {
      pageBadge.textContent = `Hal ${flyerCategoryPage + 1} / ${totalPages}`;
    }
  }

  for (let i = 0; i < 20; i++) {
    if (i < slotCount) {
      flyerSlots[i] = pool[i] || null;
      if (!preserveTransforms) {
        flyerPhotoTransforms[i] = null;
      }
    }
  }
  if (!preserveTransforms) {
    saveFlyerPhotoTransforms();
  }

  renderFlyerBoard();
}

function cleanFlyerProductImage(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve({ src: "", cssCrop: false });
      return;
    }

    if (flyerCleanedImgCache.has(url)) {
      resolve({ src: flyerCleanedImgCache.get(url), cssCrop: false });
      return;
    }

    if (flyerCssCropFallbackSet.has(url)) {
      resolve({ src: url, cssCrop: true });
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h) {
          resolve({ src: url, cssCrop: false });
          return;
        }

        const workCanvas = document.createElement("canvas");
        workCanvas.width = w;
        workCanvas.height = h;
        const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        let hasCaptionBar = false;
        let barTop = h;
        const sampleXs = [
          Math.floor(w * 0.03),
          Math.floor(w * 0.15),
          Math.floor(w * 0.5),
          Math.floor(w * 0.85),
          Math.floor(w * 0.97)
        ];

        for (let y = h - 1; y >= Math.floor(h * 0.80); y--) {
          let rowNonWhite = 0;
          let bluePinkHits = 0;
          for (const x of sampleXs) {
            const idx = (y * w + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            if (!(r > 240 && g > 240 && b > 240)) {
              rowNonWhite++;
            }
            if ((b > 200 && g > 130 && r < 130) || (r > 200 && b > 140 && g < 160)) {
              bluePinkHits++;
            }
          }
          if (bluePinkHits >= 2) {
            hasCaptionBar = true;
            barTop = y;
          } else if (hasCaptionBar && rowNonWhite === 0) {
            break;
          }
        }

        const cropBottom = hasCaptionBar
          ? Math.min(Math.floor(h * 0.875), Math.max(Math.floor(h * 0.75), barTop - 16))
          : h;

        let minX = w, minY = cropBottom, maxX = -1, maxY = -1;
        const stepPx = Math.max(1, Math.floor(Math.min(w, cropBottom) / 250));
        for (let y = 0; y < cropBottom; y += stepPx) {
          for (let x = 0; x < w; x += stepPx) {
            const idx = (y * w + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            if (r < 232 || g < 232 || b < 232) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (maxX <= minX || maxY <= minY) {
          minX = 0;
          minY = 0;
          maxX = w - 1;
          maxY = cropBottom - 1;
        } else {
          minX = Math.max(0, minX - stepPx * 2);
          minY = Math.max(0, minY - stepPx * 2);
          maxX = Math.min(w - 1, maxX + stepPx * 2);
          maxY = Math.min(cropBottom - 1, maxY + stepPx * 2);
        }

        const cw = maxX - minX + 1;
        const ch = maxY - minY + 1;
        const outSize = 480;
        const outCanvas = document.createElement("canvas");
        outCanvas.width = outSize;
        outCanvas.height = outSize;
        const outCtx = outCanvas.getContext("2d");
        outCtx.fillStyle = "#ffffff";
        outCtx.fillRect(0, 0, outSize, outSize);

        const padRatio = 0.92;
        const scale = Math.min((outSize * padRatio) / cw, (outSize * padRatio) / ch);
        const drawW = Math.round(cw * scale);
        const drawH = Math.round(ch * scale);
        const dx = Math.round((outSize - drawW) / 2);
        const dy = Math.round((outSize - drawH) / 2);

        outCtx.drawImage(workCanvas, minX, minY, cw, ch, dx, dy, drawW, drawH);

        const cleanedUrl = outCanvas.toDataURL("image/jpeg", 0.92);
        flyerCleanedImgCache.set(url, cleanedUrl);
        resolve({ src: cleanedUrl, cssCrop: false });
      } catch (err) {
        flyerCssCropFallbackSet.add(url);
        resolve({ src: url, cssCrop: true });
      }
    };
    img.onerror = () => {
      resolve({ src: url, cssCrop: false });
    };
    img.src = url;
  });
}

function splitFlyerProductName(rawName) {
  const cleanName = String(rawName || "").replace(/\(\*\)/g, "").trim();
  const twoWordBrands = ["kapal api", "mama lemon", "teh pucuk", "le minerale", "ayam size", "bumbu racik", "kecap bango"];
  const lower = cleanName.toLowerCase();
  const matchedTwo = twoWordBrands.find((b) => lower.startsWith(b + " "));
  if (matchedTwo) {
    return {
      brand: cleanName.slice(0, matchedTwo.length).toUpperCase(),
      desc: cleanName.slice(matchedTwo.length).trim()
    };
  }
  const spaceIdx = cleanName.indexOf(" ");
  if (spaceIdx > 0) {
    return {
      brand: cleanName.slice(0, spaceIdx).toUpperCase(),
      desc: cleanName.slice(spaceIdx + 1).trim()
    };
  }
  return { brand: cleanName.toUpperCase(), desc: "" };
}

function formatFlyerRetailPrice(num) {
  const formatted = Math.round(Number(num) || 0).toLocaleString("id-ID");
  const lastDot = formatted.lastIndexOf(".");
  if (lastDot > 0) {
    return `<span class="sm-flyer-p-main">${formatted.slice(0, lastDot)}</span><span class="sm-flyer-p-dec">${formatted.slice(lastDot)}</span>`;
  }
  return `<span class="sm-flyer-p-main">${formatted}</span>`;
}

function formatFlyerPlainNumber(num) {
  return Math.round(Number(num) || 0).toLocaleString("id-ID");
}

function resolveFlyerSlotBadgeStyle(promoDetails, slotIndex) {
  const chosen = flyerConfig.badgeStyle || "starburst";
  if (chosen !== "auto_mix") {
    return Object.prototype.hasOwnProperty.call(FLYER_BADGE_STYLES, chosen) ? chosen : "starburst";
  }
  const layoutSpec = getActiveLayoutSpec();
  if (promoDetails && (promoDetails.promoType === "b1g1" || promoDetails.promoType === "tebus_murah")) {
    return slotIndex % 2 === 0 ? "rosette_seal" : "neon_pill";
  }
  if (layoutSpec && layoutSpec.wideSlots && layoutSpec.wideSlots.has(slotIndex)) {
    return slotIndex % 2 === 0 ? "flash_shield" : "rosette_seal";
  }
  const cycle = ["starburst", "price_tag", "neon_pill", "flash_shield", "rosette_seal", "corner_ribbon"];
  return cycle[slotIndex % cycle.length];
}

function buildFlyerStarburstHtml(promoDetails, slotIndex) {
  if (!promoDetails || !promoDetails.hasPromo) return "";

  const theme = FLYER_THEMES[flyerConfig.colorTheme] || FLYER_THEMES.classic;
  let fill1 = theme.star1;
  let fill2 = theme.star2;
  let stroke = theme.stroke;
  let textHtml = "";

  if (promoDetails.promoType === "tebus_murah") {
    fill1 = "#f59e0b";
    fill2 = "#dc2626";
    stroke = "#fef08a";
    textHtml = `<span class="sm-flyer-sb-top">TEBUS</span><span class="sm-flyer-sb-big-sm">MURAH</span>`;
  } else if (promoDetails.promoType === "b1g1") {
    fill1 = "#fbbf24";
    fill2 = "#d97706";
    stroke = "#ffffff";
    textHtml = `<span class="sm-flyer-sb-top">BELI 1</span><span class="sm-flyer-sb-big-sm">GRATIS 1</span>`;
  } else if (promoDetails.promoType === "nominal") {
    textHtml = `<span class="sm-flyer-sb-top">HEMAT</span><span class="sm-flyer-sb-big-sm">Rp ${formatFlyerPlainNumber(promoDetails.discountAmount)}</span>`;
  } else {
    const pct = Math.min(Math.max(Number(promoDetails.promoValue) || 0, 1), 99);
    textHtml = `<span class="sm-flyer-sb-top">HEMAT</span><span class="sm-flyer-sb-big">${pct}%</span>`;
  }

  const badgeStyle = resolveFlyerSlotBadgeStyle(promoDetails, slotIndex);
  const gradId = `smFlyerGrad_${slotIndex}`;
  let shapeSvgHtml = "";

  if (badgeStyle === "rosette_seal") {
    shapeSvgHtml = `
      <path d="M 27 72 L 17 97 L 31 90 L 39 98 L 44 76 Z" fill="${fill2}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
      <path d="M 73 72 L 83 97 L 69 90 L 61 98 L 56 76 Z" fill="${fill2}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
      <polygon points="${FLYER_ROSETTE_POINTS}" fill="url(#${gradId})" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/>
      <circle cx="50" cy="44" r="32.5" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-dasharray="3.5 2.5" opacity="0.92"/>
    `;
  } else if (badgeStyle === "price_tag") {
    shapeSvgHtml = `
      <path d="M 32 8 L 68 8 L 88 27 L 88 87 Q 88 94 81 94 L 19 94 Q 12 94 12 87 L 12 27 Z" fill="url(#${gradId})" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M 35 14 L 65 14 L 82 30 L 82 86 L 18 86 L 18 30 Z" fill="none" stroke="${stroke}" stroke-width="1.3" stroke-dasharray="3 2.2" opacity="0.72"/>
      <circle cx="50" cy="21" r="6" fill="#ffffff" stroke="${fill2}" stroke-width="2.4"/>
      <path d="M 50 3 C 54 3 56 12 50 17" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round"/>
    `;
  } else if (badgeStyle === "flash_shield") {
    shapeSvgHtml = `
      <path d="M 50 5 L 90 19 L 90 55 C 90 77 73 91 50 97 C 27 91 10 77 10 55 L 10 19 Z" fill="url(#${gradId})" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M 50 9 L 86 21 L 86 43 L 14 62 L 14 21 Z" fill="#ffffff" opacity="0.16"/>
      <path d="M 50 11 L 84 23 L 84 54 C 84 72 70 84 50 90 C 30 84 16 72 16 54 L 16 23 Z" fill="none" stroke="${stroke}" stroke-width="1.2" opacity="0.55"/>
      <polygon points="53,11 43,23 50,23 47,32 59,19 51,19" fill="${stroke}" stroke="${fill2}" stroke-width="0.8" stroke-linejoin="round"/>
    `;
  } else if (badgeStyle === "corner_ribbon") {
    shapeSvgHtml = `
      <polygon points="10,13 19,4 19,15" fill="#0f172a" opacity="0.45"/>
      <path d="M 18 4 L 89 4 Q 94 4 94 9 L 94 94 L 56 77 L 18 94 Z" fill="url(#${gradId})" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M 24 10 L 88 10 L 88 83 L 56 69 L 24 83 Z" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="3 2" opacity="0.62"/>
    `;
  } else if (badgeStyle === "neon_pill") {
    shapeSvgHtml = `
      <rect x="11" y="18" width="82" height="68" rx="18" fill="#0f172a"/>
      <rect x="6" y="13" width="82" height="68" rx="18" fill="url(#${gradId})" stroke="#ffffff" stroke-width="2.8"/>
      <rect x="11" y="18" width="72" height="58" rx="14" fill="none" stroke="${stroke}" stroke-width="1.4" opacity="0.82"/>
      <circle cx="17" cy="24" r="2.2" fill="#ffffff" opacity="0.85"/>
      <circle cx="77" cy="24" r="2.2" fill="${stroke}"/>
    `;
  } else {
    shapeSvgHtml = `
      <polygon points="${FLYER_STARBURST_POINTS}" fill="url(#${gradId})" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
    `;
  }

  return `
    <div class="sm-flyer-starburst badge-${badgeStyle}" style="--sb-pill-bg: ${stroke};">
      <svg viewBox="0 0 100 100" class="sm-flyer-sb-svg">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${fill1}"/>
            <stop offset="100%" stop-color="${fill2}"/>
          </linearGradient>
        </defs>
        ${shapeSvgHtml}
      </svg>
      <div class="sm-flyer-sb-text">${textHtml}</div>
    </div>
  `;
}

function buildFlyerCellHtml(product, slotIndex, isWide) {
  const wideCls = isWide ? "sm-flyer-card-wide" : "";
  if (!product) {
    return `
      <div class="sm-flyer-cell ${wideCls}" onclick="openFlyerSlotPicker(${slotIndex})">
        <div class="sm-flyer-empty-slot">
          <i class="fas fa-plus-circle text-sky-500 text-base"></i>
          <span>Slot #${slotIndex + 1} Kosong<br>Klik untuk pilih</span>
        </div>
      </div>
    `;
  }

  const details = getFlyerProductPromoDetails(product);
  const isTebus = details.promoType === "tebus_murah";

  const { brand, desc } = splitFlyerProductName(product.name);
  const rawImg = typeof formatGoogleDriveImageUrl === "function"
    ? formatGoogleDriveImageUrl(product.image_url || product.imageUrl || product.image)
    : (product.image_url || "");
  const unitRaw = String(product.unit || "Pcs").trim();
  const unitLabel = unitRaw.charAt(0).toUpperCase() + unitRaw.slice(1).toLowerCase();

  const starburstHtml = buildFlyerStarburstHtml(details, slotIndex);
  const topPillHtml = isTebus
    ? (details.minCartTotal > 0
      ? `<div class="sm-flyer-tebus-pill"><span>Min. Belanja</span><b>${escapeFlyerHtml(formatFlyerCompactRupiah(details.minCartTotal))}</b></div>`
      : `<div class="sm-flyer-tebus-pill"><span>Spesial</span><b>Tebus Murah</b></div>`)
    : details.promoType === "b1g1"
      ? `<div class="sm-flyer-b1g1-pill"><span>Beli 1</span><b>Gratis 1</b></div>`
      : "";
  const pbTopLeftLabel = isTebus ? `Tebus • ${unitLabel}` : unitLabel;
  const oldPriceHtml = details.hasPromo && details.finalPrice < details.originalPrice
    ? `<span class="sm-flyer-old-p">${formatFlyerPlainNumber(details.originalPrice)}</span>`
    : `<span class="sm-flyer-old-p-normal">Spesial</span>`;

  const t = getFlyerSlotTransform(slotIndex);
  const selectedCls = flyerSelectedSlotIndex === slotIndex ? "is-selected" : "";
  const tebusCls = isTebus ? "is-tebus-murah" : "";
  const customBadgeHtml = isFlyerTransformCustomized(t)
    ? `<span id="smFlyerPhotoBadge_${slotIndex}" class="sm-flyer-photo-badge">${t.scale}%</span>`
    : `<span id="smFlyerPhotoBadge_${slotIndex}" class="sm-flyer-photo-badge hidden">100%</span>`;

  return `
    <div id="smFlyerCell_${slotIndex}" data-flyer-slot="${slotIndex}" data-has-product="1" ondblclick="openFlyerSlotPicker(${slotIndex})"
      class="sm-flyer-cell ${wideCls} ${selectedCls} ${tebusCls}" title="Klik untuk edit foto • Klik 2× untuk ganti produk Slot #${slotIndex + 1}">
      ${customBadgeHtml}
      <div class="sm-flyer-slot-actions">
        <button type="button" class="sm-flyer-slot-action-btn" onclick="event.stopPropagation(); openFlyerSlotPicker(${slotIndex})" title="Ganti produk Slot #${slotIndex + 1}">
          <i class="fas fa-exchange-alt"></i><span>Ganti #${slotIndex + 1}</span>
        </button>
      </div>
      <div class="sm-flyer-cell-title">
        <span class="sm-flyer-t-brand">${escapeFlyerHtml(brand)}</span>
        <span class="sm-flyer-t-desc">${escapeFlyerHtml(desc)}</span>
      </div>
      <div class="sm-flyer-cell-media">
        ${starburstHtml}
        <div class="sm-flyer-img-clip">
          <div id="smFlyerImgWrap_${slotIndex}" class="sm-flyer-img-transform" style="transform: ${buildFlyerTransformCss(t)};">
            <img id="smFlyerImg_${slotIndex}" data-raw-url="${escapeFlyerHtml(rawImg)}" src="${escapeFlyerHtml(rawImg)}" alt="${escapeFlyerHtml(product.name)}" draggable="false">
          </div>
        </div>
        <div class="sm-flyer-direct-overlay">
          <div class="sm-flyer-crosshair-h"></div>
          <div class="sm-flyer-crosshair-v"></div>
          <span class="sm-flyer-handle" data-handle="nw" title="Tarik sudut untuk ubah ukuran"></span>
          <span class="sm-flyer-handle" data-handle="ne" title="Tarik sudut untuk ubah ukuran"></span>
          <span class="sm-flyer-handle" data-handle="sw" title="Tarik sudut untuk ubah ukuran"></span>
          <span class="sm-flyer-handle" data-handle="se" title="Tarik sudut untuk ubah ukuran"></span>
          <span id="smFlyerLiveHud_${slotIndex}" class="sm-flyer-live-hud">${t.scale}% • X:${t.x} Y:${t.y}</span>
        </div>
      </div>
      <div class="sm-flyer-cell-bottom">
        ${topPillHtml}
        <div class="sm-flyer-price-box">
          <div class="sm-flyer-pb-top">
            <span>${escapeFlyerHtml(pbTopLeftLabel)}</span>
            ${oldPriceHtml}
          </div>
          <div class="sm-flyer-pb-bot">
            <span class="sm-flyer-pb-rp">Rp</span>
            <div class="sm-flyer-pb-val">${formatFlyerRetailPrice(details.finalPrice)}</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

async function renderFlyerBoard() {
  const board = document.getElementById("smFlyerBoard");
  if (!board) return;

  const layoutSpec = getActiveLayoutSpec();
  board.className = `sm-flyer-board${layoutSpec.isCompact5 ? " is-compact-5" : ""}${layoutSpec.isSpacious3 ? " is-spacious-3" : ""}${layoutSpec.isLand3Rows ? " is-land-3rows" : ""}${layoutSpec.boardClass ? " " + layoutSpec.boardClass : ""}`;

  board.innerHTML = layoutSpec.rows.map((row) => {
    const cellsHtml = row.slots
      .map((slotIdx) => buildFlyerCellHtml(flyerSlots[slotIdx], slotIdx, layoutSpec.wideSlots.has(slotIdx)))
      .join("");
    return `<div class="${row.cls}">${cellsHtml}</div>`;
  }).join("");

  renderFlyerSlotSummaryList();
  syncFlyerInlineEditorBar();
  bindFlyerDirectCanvasEvents();

  if (flyerConfig.cleanPhotoCaption) {
    const cleanTasks = [];
    for (let i = 0; i < layoutSpec.slotCount; i++) {
      const imgEl = document.getElementById(`smFlyerImg_${i}`);
      if (!imgEl) continue;
      const rawUrl = imgEl.getAttribute("data-raw-url");
      if (!rawUrl) continue;

      cleanTasks.push(
        cleanFlyerProductImage(rawUrl).then(({ src, cssCrop }) => {
          const targetImg = document.getElementById(`smFlyerImg_${i}`);
          if (!targetImg || targetImg.getAttribute("data-raw-url") !== rawUrl) return;
          if (src) targetImg.src = src;
          targetImg.classList.toggle("sm-flyer-css-crop", !!cssCrop);
        })
      );
    }
    await Promise.all(cleanTasks);
  }
}

function renderFlyerSlotSummaryList() {
  const container = document.getElementById("flyerSlotsQuickList");
  if (!container) return;

  const layoutSpec = getActiveLayoutSpec();
  const countLabel = document.getElementById("flyerSlotCountHeading");
  if (countLabel) {
    countLabel.textContent = `Isi Produk (${layoutSpec.slotCount} Slot Flyer)`;
  }

  container.innerHTML = Array.from({ length: layoutSpec.slotCount }, (_, idx) => {
    const p = flyerSlots[idx];
    const isWide = layoutSpec.wideSlots.has(idx);
    const isSelected = flyerSelectedSlotIndex === idx;
    const label = p ? escapeFlyerHtml(p.name) : "<span class='text-slate-400 italic'>Kosong</span>";
    const t = getFlyerSlotTransform(idx);
    const isCustom = p && isFlyerTransformCustomized(t);
    const scaleTagHtml = isCustom
      ? `<span id="flyerQuickBadge_${idx}" class="px-1.5 py-0.5 rounded bg-[#0077d6] text-white text-[9px] font-black shrink-0">${t.scale}%</span>`
      : `<span id="flyerQuickBadge_${idx}" class="hidden"></span>`;
    return `
      <div class="w-full px-2 py-1.5 rounded-lg border transition flex items-center justify-between gap-1.5 text-[11px] ${isSelected ? 'border-[#0077d6] bg-sky-50 ring-1 ring-[#38b6ff]/40' : 'border-slate-200 hover:border-[#38b6ff] hover:bg-sky-50/50'}">
        <button type="button" onclick="${p ? `selectFlyerSlot(${idx}, true)` : `openFlyerSlotPicker(${idx})`}" class="flex items-center gap-1.5 min-w-0 flex-1 text-left">
          <span class="px-1.5 py-0.5 rounded font-black text-[10px] shrink-0 ${isWide ? 'bg-pink-100 text-[#e043a5]' : 'bg-sky-100 text-[#0077d6]'}">#${idx + 1}${isWide ? ' Hero' : ''}</span>
          <span class="truncate font-semibold text-slate-700">${label}</span>
          ${scaleTagHtml}
        </button>
        <button type="button" onclick="openFlyerSlotPicker(${idx})" title="Ganti produk Slot #${idx + 1}" class="p-1 text-slate-400 hover:text-[#0077d6] shrink-0">
          <i class="fas fa-pen text-[10px]"></i>
        </button>
      </div>
    `;
  }).join("");
}

function openFlyerSlotPicker(slotIndex) {
  flyerActiveSlotIndex = slotIndex;
  const modal = document.getElementById("flyerSlotPickerModal");
  const titleEl = document.getElementById("flyerSlotPickerTitle");
  const searchEl = document.getElementById("flyerSlotPickerSearch");
  const promoOnlyEl = document.getElementById("flyerSlotPickerPromoOnly");
  const tebusOnlyEl = document.getElementById("flyerSlotPickerTebusOnly");
  const layoutSpec = getActiveLayoutSpec();

  if (titleEl) {
    const isWide = layoutSpec.wideSlots.has(slotIndex);
    titleEl.textContent = `Pilih Produk untuk Slot #${slotIndex + 1}${isWide ? " (Kotak Hero Lebar)" : ""}`;
  }
  if (searchEl) searchEl.value = "";
  if (promoOnlyEl) promoOnlyEl.checked = false;
  if (tebusOnlyEl) tebusOnlyEl.checked = false;

  filterFlyerSlotPicker();

  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
  setTimeout(() => searchEl?.focus(), 60);
}

function closeFlyerSlotPicker() {
  const modal = document.getElementById("flyerSlotPickerModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
  flyerActiveSlotIndex = null;
}

function filterFlyerSlotPicker() {
  const listEl = document.getElementById("flyerSlotPickerList");
  if (!listEl) return;

  const q = (document.getElementById("flyerSlotPickerSearch")?.value || "").trim().toLowerCase();
  const promoOnly = !!document.getElementById("flyerSlotPickerPromoOnly")?.checked;
  const tebusOnly = !!document.getElementById("flyerSlotPickerTebusOnly")?.checked;

  const tebusList = Array.isArray(livePosTebusPromos) ? livePosTebusPromos : [];
  const catList = Array.isArray(liveSupabaseProducts) ? liveSupabaseProducts : [];

  let filtered = tebusOnly
    ? [...tebusList]
    : [...tebusList, ...catList];

  if (promoOnly && !tebusOnly) {
    filtered = filtered.filter((p) => isProductActivePromoForFlyer(p));
  }
  if (q) {
    filtered = filtered.filter((p) =>
      String(p.name || "").toLowerCase().includes(q) ||
      String(p.category || "").toLowerCase().includes(q) ||
      String(p.barcode || "").toLowerCase().includes(q)
    );
  }

  const shown = filtered.slice(0, 60);
  if (shown.length === 0) {
    listEl.innerHTML = tebusOnly && flyerPosTebusRpcMissing
      ? `<div class="text-center py-8 text-xs text-amber-700 font-bold">RPC Tebus Murah belum aktif di Supabase POS.<br><button type="button" onclick="closeFlyerSlotPicker(); openFlyerTebusSqlModal();" class="mt-2 px-3 py-1.5 bg-amber-500 text-white rounded-lg text-[11px] font-extrabold">Buka SQL RPC POS</button></div>`
      : `<div class="text-center py-8 text-xs text-slate-400">Tidak ada produk yang cocok.</div>`;
    return;
  }

  listEl.innerHTML = shown.map((p) => {
    const details = getFlyerProductPromoDetails(p);
    const imgUrl = typeof formatGoogleDriveImageUrl === "function"
      ? formatGoogleDriveImageUrl(p.image_url || p.imageUrl || "")
      : (p.image_url || "");
    const badgeHtml = details.promoType === "tebus_murah"
      ? `<span class="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2 py-0.5 rounded-full">${escapeFlyerHtml(details.label)}</span>`
      : details.hasPromo
        ? `<span class="bg-pink-100 text-[#e043a5] text-[10px] font-black px-2 py-0.5 rounded-full">${escapeFlyerHtml(details.label)}</span>`
        : "";

    return `
      <button type="button" onclick="assignProductToFlyerSlot('${escapeFlyerHtml(String(p.id))}')"
        class="w-full p-2 rounded-xl border ${details.promoType === "tebus_murah" ? "border-amber-200 bg-amber-50/30" : "border-slate-200"} hover:border-[#38b6ff] hover:bg-sky-50/60 transition flex items-center gap-3 text-left">
        <img src="${escapeFlyerHtml(imgUrl)}" alt="" class="w-11 h-11 rounded-lg object-contain bg-white border border-slate-100 shrink-0">
        <div class="min-w-0 flex-1">
          <div class="font-bold text-slate-800 text-xs truncate">${escapeFlyerHtml(p.name)}</div>
          <div class="text-[11px] text-slate-500 flex items-center flex-wrap gap-1.5 mt-0.5">
            <span>${escapeFlyerHtml(p.category || "-")}</span>
            <span class="font-extrabold ${details.promoType === "tebus_murah" ? "text-rose-600" : "text-[#0077d6]"}">Rp ${formatFlyerPlainNumber(details.finalPrice)}</span>
            ${badgeHtml}
          </div>
        </div>
        <span class="px-2.5 py-1 ${details.promoType === "tebus_murah" ? "bg-amber-500" : "bg-[#0077d6]"} text-white rounded-lg text-[10px] font-bold shrink-0">Pilih</span>
      </button>
    `;
  }).join("");
}

function assignProductToFlyerSlot(productId) {
  if (flyerActiveSlotIndex === null) return;
  const prod =
    livePosTebusPromos.find((p) => String(p.id) === String(productId)) ||
    liveSupabaseProducts.find((p) => String(p.id) === String(productId));
  if (!prod) return;

  const targetIdx = flyerActiveSlotIndex;
  flyerSlots[targetIdx] = prod;
  flyerPhotoTransforms[targetIdx] = null;
  flyerSelectedSlotIndex = targetIdx;
  saveFlyerPhotoTransforms();
  closeFlyerSlotPicker();
  renderFlyerBoard();
}

function clearCurrentFlyerSlot() {
  if (flyerActiveSlotIndex === null) return;
  const targetIdx = flyerActiveSlotIndex;
  flyerSlots[targetIdx] = null;
  flyerPhotoTransforms[targetIdx] = null;
  if (flyerSelectedSlotIndex === targetIdx) {
    flyerSelectedSlotIndex = null;
  }
  saveFlyerPhotoTransforms();
  closeFlyerSlotPicker();
  renderFlyerBoard();
}

/* ---------- DIRECT CANVA-STYLE PHOTO RESIZE & DRAG POSITION ---------- */
function applyLiveFlyerSlotTransform(slotIndex) {
  const t = getFlyerSlotTransform(slotIndex);
  const cssTransform = buildFlyerTransformCss(t);

  const boardWrap = document.getElementById(`smFlyerImgWrap_${slotIndex}`);
  if (boardWrap) {
    boardWrap.style.transform = cssTransform;
  }

  const badge = document.getElementById(`smFlyerPhotoBadge_${slotIndex}`);
  if (badge) {
    if (isFlyerTransformCustomized(t)) {
      badge.textContent = `${t.scale}%`;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  const quickBadge = document.getElementById(`flyerQuickBadge_${slotIndex}`);
  if (quickBadge) {
    if (isFlyerTransformCustomized(t)) {
      quickBadge.textContent = `${t.scale}%`;
      quickBadge.className = "px-1.5 py-0.5 rounded bg-[#0077d6] text-white text-[9px] font-black shrink-0";
    } else {
      quickBadge.className = "hidden";
    }
  }

  const hud = document.getElementById(`smFlyerLiveHud_${slotIndex}`);
  if (hud) {
    hud.textContent = `${t.scale}% • X:${t.x > 0 ? "+" : ""}${t.x} Y:${t.y > 0 ? "+" : ""}${t.y}`;
  }
}

function syncFlyerInlineEditorBar() {
  const defaultBar = document.getElementById("flyerDefaultStageBar");
  const headerBar = document.getElementById("flyerInlineHeaderBar");
  const navActions = document.getElementById("flyerInlineNavActions");
  const editorBar = document.getElementById("flyerInlineEditorBar");

  const idx = flyerSelectedSlotIndex;
  const prod = idx !== null ? flyerSlots[idx] : null;

  if (!prod) {
    if (defaultBar) { defaultBar.classList.remove("hidden"); defaultBar.classList.add("flex"); }
    if (headerBar) { headerBar.classList.add("hidden"); headerBar.classList.remove("flex"); }
    if (navActions) { navActions.classList.add("hidden"); navActions.classList.remove("flex"); }
    if (editorBar) { editorBar.classList.add("hidden"); editorBar.classList.remove("flex"); }
    return;
  }

  if (defaultBar) { defaultBar.classList.add("hidden"); defaultBar.classList.remove("flex"); }
  if (headerBar) { headerBar.classList.remove("hidden"); headerBar.classList.add("flex"); }
  if (navActions) { navActions.classList.remove("hidden"); navActions.classList.add("flex"); }
  if (editorBar) { editorBar.classList.remove("hidden"); editorBar.classList.add("flex"); }

  const layoutSpec = getActiveLayoutSpec();
  const isWide = layoutSpec.wideSlots.has(idx);
  const badgeEl = document.getElementById("flyerInlineSlotBadge");
  const nameEl = document.getElementById("flyerInlineProductName");
  if (badgeEl) badgeEl.textContent = `#${idx + 1}${isWide ? " Hero" : ""}`;
  if (nameEl) nameEl.textContent = prod.name || `Slot #${idx + 1}`;

  const t = getFlyerSlotTransform(idx);
  const slider = document.getElementById("flyerInlineScaleInput");
  const scaleVal = document.getElementById("flyerInlineScaleVal");
  const coordVal = document.getElementById("flyerInlineCoordVal");

  if (slider) slider.value = t.scale;
  if (scaleVal) scaleVal.textContent = `${t.scale}%`;
  if (coordVal) coordVal.textContent = `X:${t.x > 0 ? "+" : ""}${t.x} Y:${t.y > 0 ? "+" : ""}${t.y}`;

  document.querySelectorAll("[data-flyer-scale-preset]").forEach((btn) => {
    const presetVal = Number(btn.getAttribute("data-flyer-scale-preset"));
    const isMatch = presetVal === t.scale;
    btn.className = isMatch
      ? "px-2 py-1 rounded-lg bg-[#0077d6] border border-[#0077d6] font-extrabold text-white transition shadow-sm"
      : "px-2 py-1 rounded-lg bg-white hover:bg-sky-50 border border-slate-200 font-bold text-slate-600 transition";
  });
}

function selectFlyerSlot(slotIndex, scrollIntoView = false) {
  if (!flyerSlots[slotIndex]) {
    openFlyerSlotPicker(slotIndex);
    return;
  }

  const prevIdx = flyerSelectedSlotIndex;
  flyerSelectedSlotIndex = slotIndex;

  if (prevIdx !== null && prevIdx !== slotIndex) {
    const prevCell = document.getElementById(`smFlyerCell_${prevIdx}`);
    if (prevCell) prevCell.classList.remove("is-selected", "is-adjusting");
  }

  const nextCell = document.getElementById(`smFlyerCell_${slotIndex}`);
  if (nextCell) {
    nextCell.classList.add("is-selected");
    if (scrollIntoView) {
      nextCell.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  syncFlyerInlineEditorBar();
  renderFlyerSlotSummaryList();
}

function deselectFlyerSlot() {
  if (flyerSelectedSlotIndex === null) return;
  const prevCell = document.getElementById(`smFlyerCell_${flyerSelectedSlotIndex}`);
  if (prevCell) prevCell.classList.remove("is-selected", "is-adjusting");
  flyerSelectedSlotIndex = null;
  syncFlyerInlineEditorBar();
  renderFlyerSlotSummaryList();
}

function updateSelectedSlotTransform(updater, persist = true) {
  if (flyerSelectedSlotIndex === null) return;
  const idx = flyerSelectedSlotIndex;
  const current = getFlyerSlotTransform(idx);
  flyerPhotoTransforms[idx] = normalizeFlyerTransform(updater(current));
  applyLiveFlyerSlotTransform(idx);
  syncFlyerInlineEditorBar();
  if (persist) saveFlyerPhotoTransforms();
}

function handleInlineScaleSlider() {
  const scale = Number(document.getElementById("flyerInlineScaleInput")?.value) || 100;
  updateSelectedSlotTransform((t) => ({ ...t, scale }), true);
}

function setSelectedFlyerScale(scale) {
  updateSelectedSlotTransform((t) => ({ ...t, scale }), true);
}

function nudgeSelectedFlyerScale(delta) {
  updateSelectedSlotTransform((t) => ({ ...t, scale: t.scale + delta }), true);
}

function nudgeSelectedFlyerPosition(dx, dy) {
  updateSelectedSlotTransform((t) => ({ ...t, x: t.x + dx, y: t.y + dy }), true);
}

function centerSelectedFlyerPosition() {
  updateSelectedSlotTransform((t) => ({ ...t, x: 0, y: 0 }), true);
}

function resetSelectedFlyerTransform() {
  if (flyerSelectedSlotIndex === null) return;
  flyerPhotoTransforms[flyerSelectedSlotIndex] = null;
  applyLiveFlyerSlotTransform(flyerSelectedSlotIndex);
  syncFlyerInlineEditorBar();
  saveFlyerPhotoTransforms();
}

function resetAllFlyerPhotoTransforms() {
  flyerPhotoTransforms = new Array(20).fill(null);
  saveFlyerPhotoTransforms();
  renderFlyerBoard();
  if (typeof showAdminToast === "function") {
    showAdminToast("Ukuran & posisi semua foto dikembalikan ke default (100%).", "success");
  }
}

function swapSelectedFlyerProduct() {
  if (flyerSelectedSlotIndex !== null) {
    openFlyerSlotPicker(flyerSelectedSlotIndex);
  }
}

function navigateSelectedFlyerSlot(step) {
  const layoutSpec = getActiveLayoutSpec();
  const slotCount = layoutSpec.slotCount;
  const baseIdx = flyerSelectedSlotIndex !== null ? flyerSelectedSlotIndex : -1;
  for (let offset = 1; offset <= slotCount; offset++) {
    const candidate = (baseIdx + step * offset + slotCount * 2) % slotCount;
    if (flyerSlots[candidate]) {
      selectFlyerSlot(candidate, true);
      return;
    }
  }
}

function bindFlyerDirectCanvasEvents() {
  if (flyerDirectEventsBound) return;
  const board = document.getElementById("smFlyerBoard");
  if (!board) return;
  flyerDirectEventsBound = true;

  board.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (e.target.closest(".sm-flyer-slot-actions")) return;

    const cell = e.target.closest(".sm-flyer-cell[data-has-product='1']");
    if (!cell) return;

    const slotIdx = Number(cell.getAttribute("data-flyer-slot"));
    if (Number.isNaN(slotIdx)) return;

    selectFlyerSlot(slotIdx, false);

    const handleEl = e.target.closest(".sm-flyer-handle");
    const mediaEl = cell.querySelector(".sm-flyer-cell-media");
    const previewScale = Math.max(0.3, (Number(flyerConfig.zoomPercent) || 85) / 100);

    if (handleEl && mediaEl) {
      e.preventDefault();
      e.stopPropagation();
      const rect = mediaEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const startDist = Math.max(14, Math.hypot(e.clientX - cx, e.clientY - cy));
      const startScale = getFlyerSlotTransform(slotIdx).scale;
      cell.classList.add("is-adjusting");

      const onMove = (ev) => {
        const currDist = Math.max(8, Math.hypot(ev.clientX - cx, ev.clientY - cy));
        const nextScale = Math.round(startScale * (currDist / startDist));
        updateSelectedSlotTransform((t) => ({ ...t, scale: nextScale }), false);
      };

      const onUp = () => {
        cell.classList.remove("is-adjusting");
        saveFlyerPhotoTransforms();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      return;
    }

    // Pan photo inside card
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startT = getFlyerSlotTransform(slotIdx);
    let dragging = false;

    const onMove = (ev) => {
      const dxScreen = ev.clientX - startClientX;
      const dyScreen = ev.clientY - startClientY;
      if (!dragging && Math.hypot(dxScreen, dyScreen) < 4) return;
      if (!dragging) {
        dragging = true;
        cell.classList.add("is-adjusting");
      }
      const dx = Math.round(dxScreen / previewScale);
      const dy = Math.round(dyScreen / previewScale);
      updateSelectedSlotTransform((t) => ({
        ...t,
        x: startT.x + dx,
        y: startT.y + dy
      }), false);
    };

    const onUp = () => {
      if (dragging) {
        cell.classList.remove("is-adjusting");
        saveFlyerPhotoTransforms();
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });

  const stage = document.querySelector(".sm-flyer-preview-stage");
  if (stage) {
    stage.addEventListener("pointerdown", (e) => {
      if (!e.target.closest(".sm-flyer-cell")) {
        deselectFlyerSlot();
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    const flyerSection = document.getElementById("flyerTabSection");
    if (!flyerSection || flyerSection.classList.contains("hidden")) return;
    if (flyerSelectedSlotIndex === null) return;

    const pickerModal = document.getElementById("flyerSlotPickerModal");
    if (pickerModal && !pickerModal.classList.contains("hidden")) return;

    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

    const step = e.shiftKey ? 8 : 2;
    if (e.key === "ArrowLeft") { e.preventDefault(); nudgeSelectedFlyerPosition(-step, 0); }
    else if (e.key === "ArrowRight") { e.preventDefault(); nudgeSelectedFlyerPosition(step, 0); }
    else if (e.key === "ArrowUp") { e.preventDefault(); nudgeSelectedFlyerPosition(0, -step); }
    else if (e.key === "ArrowDown") { e.preventDefault(); nudgeSelectedFlyerPosition(0, step); }
    else if (e.key === "+" || e.key === "=") { e.preventDefault(); nudgeSelectedFlyerScale(10); }
    else if (e.key === "-") { e.preventDefault(); nudgeSelectedFlyerScale(-10); }
    else if (e.key === "0") { e.preventDefault(); resetSelectedFlyerTransform(); }
    else if (e.key === "Escape") { deselectFlyerSlot(); }
  });
}

function printFlyerA4() {
  syncFlyerDynamicPrintStyle(getActiveCanvasSpec());
  const a4El = document.getElementById("smFlyerA4");
  const hadGuide = a4El && a4El.classList.contains("show-header-guide");
  const prevSelected = flyerSelectedSlotIndex;
  if (prevSelected !== null) deselectFlyerSlot();
  if (hadGuide) a4El.classList.remove("show-header-guide");

  window.print();

  if (hadGuide) {
    setTimeout(() => a4El.classList.add("show-header-guide"), 200);
  }
  if (prevSelected !== null) {
    setTimeout(() => selectFlyerSlot(prevSelected, false), 250);
  }
}

async function downloadFlyerImage() {
  if (typeof html2canvas === "undefined") {
    if (typeof showAdminToast === "function") {
      showAdminToast("Library export gambar sedang dimuat. Silakan coba beberapa detik lagi.", "error");
    }
    return;
  }

  const a4El = document.getElementById("smFlyerA4");
  const zoomWrap = document.getElementById("smFlyerZoomWrap");
  const btn = document.getElementById("btnDownloadFlyerPng");
  if (!a4El || !zoomWrap) return;

  const origBtnHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i><span>Membuat Gambar HD...</span>`;
  }

  const hadGuide = a4El.classList.contains("show-header-guide");
  const prevSelected = flyerSelectedSlotIndex;
  const prevTransform = zoomWrap.style.transform;
  const prevMB = zoomWrap.style.marginBottom;
  const prevML = zoomWrap.style.marginLeft;
  const prevMR = zoomWrap.style.marginRight;
  const prevShadow = a4El.style.boxShadow;

  try {
    if (prevSelected !== null) deselectFlyerSlot();
    if (hadGuide) a4El.classList.remove("show-header-guide");

    zoomWrap.style.transform = "none";
    zoomWrap.style.marginBottom = "0px";
    zoomWrap.style.marginLeft = "0px";
    zoomWrap.style.marginRight = "0px";
    a4El.style.boxShadow = "none";

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const spec = getActiveCanvasSpec();
    const canvas = await html2canvas(a4El, {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      backgroundColor: null,
      width: spec.width,
      height: spec.height,
      scrollX: 0,
      scrollY: 0
    });

    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const link = document.createElement("a");
    link.download = `shinemart-flyer-${flyerConfig.canvasMode || "a4_portrait"}-${today}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();

    if (typeof showAdminToast === "function") {
      showAdminToast(`Berhasil mengunduh PNG HD (${spec.width * 2}×${spec.height * 2} px)!`, "success");
    }
  } catch (err) {
    console.error("Gagal export PNG flyer:", err);
    if (typeof showAdminToast === "function") {
      showAdminToast("Gagal membuat gambar PNG. Gunakan tombol Cetak / Simpan PDF sebagai alternatif.", "error");
    }
  } finally {
    zoomWrap.style.transform = prevTransform;
    zoomWrap.style.marginBottom = prevMB;
    zoomWrap.style.marginLeft = prevML;
    zoomWrap.style.marginRight = prevMR;
    a4El.style.boxShadow = prevShadow;
    if (hadGuide) a4El.classList.add("show-header-guide");
    if (prevSelected !== null) selectFlyerSlot(prevSelected, false);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origBtnHtml;
    }
  }
}

function escapeFlyerHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ==========================================================================
   FREE INSTANT GRAPHIC + FREE AI (POLLINATIONS) + GEMINI AI EDGE FUNCTION
   ========================================================================== */
let flyerInstantVariantSeed = 0;

function setFlyerAiStatus(type, htmlContent) {
  const box = document.getElementById("flyerAiStatusBox");
  if (!box) return;
  if (!htmlContent) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  const styles = {
    info:    "bg-sky-50 border-sky-200 text-sky-800",
    success: "bg-emerald-50 border-emerald-200 text-emerald-800",
    warning: "bg-amber-50 border-amber-300 text-amber-900",
    error:   "bg-rose-50 border-rose-200 text-rose-800"
  };
  box.className = `sm-flyer-ai-status p-2.5 rounded-xl border text-[10.5px] leading-relaxed break-words overflow-hidden [overflow-wrap:anywhere] ${styles[type] || styles.info}`;
  box.innerHTML = htmlContent;
  box.classList.remove("hidden");
}

function fitAndCompressFlyerBgDataUrl(rawDataUrl, targetWidth, targetHeight) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const nw = img.naturalWidth || targetWidth;
        const nh = img.naturalHeight || targetHeight;
        const maxSide = 1800;
        const baseScale = Math.min(1, maxSide / Math.max(targetWidth, targetHeight));
        const outW = Math.max(1, Math.round(targetWidth * baseScale));
        const outH = Math.max(1, Math.round(targetHeight * baseScale));

        const canvas = document.createElement("canvas");
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext("2d");

        // Center-cover crop so background never stretches
        const coverScale = Math.max(outW / nw, outH / nh);
        const drawW = nw * coverScale;
        const drawH = nh * coverScale;
        const dx = (outW - drawW) / 2;
        const dy = (outH - drawH) / 2;

        ctx.drawImage(img, dx, dy, drawW, drawH);
        resolve(canvas.toDataURL("image/jpeg", 0.90));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Gagal memproses gambar background."));
    img.src = rawDataUrl;
  });
}

function saveGeneratedFlyerBgAndRefresh(dataUrl) {
  flyerCustomBgDataUrl = dataUrl;
  try {
    localStorage.setItem(FLYER_STORAGE_BG_KEY, dataUrl);
  } catch (storageErr) {
    console.warn("Background terlalu besar untuk localStorage:", storageErr);
  }
  if (flyerConfig.showHeaderOverlay === false) {
    flyerConfig.showHeaderOverlay = true;
    const overlayCb = document.getElementById("flyerToggleHeaderOverlay");
    if (overlayCb) overlayCb.checked = true;
  }
  saveFlyerConfigState();
  applyFlyerVisualSettings();
}

function createFlyerSeededRng(seed) {
  let s = (Math.floor(seed) >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function detectFlyerKeywords(text) {
  const lower = String(text || "").toLowerCase();
  const motifs = [];
  if (/akhir tahun|tahun baru|new year|kembang api|firework|2026|2027|countdown/.test(lower)) motifs.push("fireworks");
  if (/ulang tahun|ultah|anniversary|grand opening|pesta|party|balon/.test(lower)) motifs.push("balloons");
  if (/frozen|es |es krim|ice|dingin|beku|salju|snow|chilled/.test(lower)) motifs.push("snowflakes");
  if (/ramadhan|ramadan|lebaran|idul fitri|puasa|sahur|ketupat|berkah|mudik/.test(lower)) motifs.push("ramadhan");
  if (/flash|gajian|payday|diskon|heboh|cuci gudang|murah|hemat/.test(lower)) motifs.push("flash");
  if (/merdeka|17 agustus|kemerdekaan|agustusan|dirgahayu/.test(lower)) motifs.push("merdeka");
  return motifs;
}

const FLYER_INSTANT_PALETTES = {
  shinemart_signature: [
    { stops: ["#0052a3", "#0088ee", "#0069c2"], glow1: "#ff66c4", glow2: "#38b6ff", accent: "#ffe600", ray: "#ffffff", wave: "#ff66c4", wave2: "#38b6ff", pattern: "dots" },
    { stops: ["#003f8a", "#0077d6", "#00a2ff"], glow1: "#ff4fa3", glow2: "#fde047", accent: "#ffffff", ray: "#e0f2fe", wave: "#38b6ff", wave2: "#ff66c4", pattern: "diag" },
    { stops: ["#0c4a6e", "#0284c7", "#be185d"], glow1: "#38b6ff", glow2: "#ff66c4", accent: "#ffe600", ray: "#ffffff", wave: "#ffe600", wave2: "#ff66c4", pattern: "stars" }
  ],
  flash_sale: [
    { stops: ["#7f1d1d", "#dc2626", "#991b1b"], glow1: "#facc15", glow2: "#fb923c", accent: "#fef08a", ray: "#fde047", wave: "#f59e0b", wave2: "#fef08a", pattern: "diag" },
    { stops: ["#991b1b", "#ef4444", "#c2410c"], glow1: "#fde047", glow2: "#ffedd5", accent: "#ffe600", ray: "#ffffff", wave: "#dc2626", wave2: "#facc15", pattern: "stars" },
    { stops: ["#450a0a", "#b91c1c", "#ea580c"], glow1: "#fbbf24", glow2: "#ff66c4", accent: "#fef08a", ray: "#fde047", wave: "#fbbf24", wave2: "#ef4444", pattern: "dots" }
  ],
  frozen_fresh: [
    { stops: ["#0c4a6e", "#0284c7", "#0891b2"], glow1: "#67e8f9", glow2: "#2dd4bf", accent: "#ffffff", ray: "#e0f2fe", wave: "#22d3ee", wave2: "#bae6fd", pattern: "snow" },
    { stops: ["#164e63", "#0e7490", "#0284c7"], glow1: "#a5f3fc", glow2: "#38bdf8", accent: "#e0f2fe", ray: "#ffffff", wave: "#67e8f9", wave2: "#2dd4bf", pattern: "dots" },
    { stops: ["#1e3a8a", "#0284c7", "#0d9488"], glow1: "#5eead4", glow2: "#7dd3fc", accent: "#ffffff", ray: "#cffafe", wave: "#38bdf8", wave2: "#99f6e4", pattern: "snow" }
  ],
  sembako_hemat: [
    { stops: ["#065f46", "#059669", "#0284c7"], glow1: "#fde047", glow2: "#34d399", accent: "#fef08a", ray: "#d1fae5", wave: "#fbbf24", wave2: "#38b6ff", pattern: "dots" },
    { stops: ["#b45309", "#f59e0b", "#059669"], glow1: "#fef08a", glow2: "#6ee7b7", accent: "#ffffff", ray: "#fef3c7", wave: "#10b981", wave2: "#fde047", pattern: "diag" },
    { stops: ["#0f766e", "#0ea5e9", "#047857"], glow1: "#facc15", glow2: "#67e8f9", accent: "#fef08a", ray: "#ecfdf5", wave: "#34d399", wave2: "#facc15", pattern: "dots" }
  ],
  ramadhan_lebaran: [
    { stops: ["#022c22", "#065f46", "#047857"], glow1: "#f59e0b", glow2: "#fde047", accent: "#fde047", ray: "#fcd34d", wave: "#d97706", wave2: "#fbbf24", pattern: "stars" },
    { stops: ["#064e3b", "#047857", "#0f766e"], glow1: "#fbbf24", glow2: "#fef08a", accent: "#fef08a", ray: "#fde68a", wave: "#f59e0b", wave2: "#34d399", pattern: "lattice" },
    { stops: ["#052e16", "#15803d", "#065f46"], glow1: "#fcd34d", glow2: "#a7f3d0", accent: "#fef08a", ray: "#fef3c7", wave: "#eab308", wave2: "#10b981", pattern: "stars" }
  ],
  natal_tahunbaru: [
    { stops: ["#1e1b4b", "#312e81", "#7f1d1d"], glow1: "#facc15", glow2: "#ff66c4", accent: "#fde047", ray: "#fef08a", wave: "#f59e0b", wave2: "#ef4444", pattern: "stars" },
    { stops: ["#7f1d1d", "#991b1b", "#14532d"], glow1: "#fde047", glow2: "#fb923c", accent: "#fef08a", ray: "#fef3c7", wave: "#facc15", wave2: "#22c55e", pattern: "snow" },
    { stops: ["#0f172a", "#1e3a8a", "#6b21a8"], glow1: "#fde047", glow2: "#38bdf8", accent: "#fef08a", ray: "#fef08a", wave: "#f59e0b", wave2: "#ec4899", pattern: "stars" }
  ],
  kemerdekaan_ri: [
    { stops: ["#7f1d1d", "#dc2626", "#991b1b"], glow1: "#ffffff", glow2: "#fde047", accent: "#fef08a", ray: "#ffffff", wave: "#ffffff", wave2: "#f87171", pattern: "diag" },
    { stops: ["#991b1b", "#b91c1c", "#dc2626"], glow1: "#fef08a", glow2: "#ffffff", accent: "#ffe600", ray: "#fee2e2", wave: "#ffffff", wave2: "#fde047", pattern: "stars" },
    { stops: ["#881337", "#e11d48", "#b91c1c"], glow1: "#ffffff", glow2: "#fcd34d", accent: "#ffffff", ray: "#ffffff", wave: "#fef2f2", wave2: "#fbbf24", pattern: "diag" }
  ],
  pastel_cute: [
    { stops: ["#0ea5e9", "#f472b6", "#fbbf24"], glow1: "#fdf2f8", glow2: "#bae6fd", accent: "#fef08a", ray: "#ffffff", wave: "#a7f3d0", wave2: "#fde68a", pattern: "dots" },
    { stops: ["#ec4899", "#a855f7", "#38bdf8"], glow1: "#fef08a", glow2: "#e0f2fe", accent: "#ffffff", ray: "#fdf4ff", wave: "#38bdf8", wave2: "#fbcfe8", pattern: "stars" },
    { stops: ["#14b8a6", "#38bdf8", "#f472b6"], glow1: "#fef08a", glow2: "#fbcfe8", accent: "#fef08a", ray: "#ffffff", wave: "#f9a8d4", wave2: "#99f6e4", pattern: "dots" }
  ]
};

function renderSvgFirework(cx, cy, r, color, strokeW) {
  const rays = [];
  for (let i = 0; i < 14; i++) {
    const a = (Math.PI * 2 * i) / 14;
    const inner = r * (i % 2 === 0 ? 0.25 : 0.38);
    const outer = r * (i % 2 === 0 ? 1 : 0.72);
    const x1 = (cx + Math.cos(a) * inner).toFixed(1);
    const y1 = (cy + Math.sin(a) * inner).toFixed(1);
    const x2 = (cx + Math.cos(a) * outer).toFixed(1);
    const y2 = (cy + Math.sin(a) * outer).toFixed(1);
    rays.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"/>`);
    rays.push(`<circle cx="${x2}" cy="${y2}" r="${(strokeW * 1.15).toFixed(1)}" fill="#ffffff" fill-opacity="0.9"/>`);
  }
  return `<g opacity="0.88">${rays.join("")}<circle cx="${cx}" cy="${cy}" r="${(r * 0.14).toFixed(1)}" fill="#ffffff"/></g>`;
}

function renderSvgSnowflake(cx, cy, r, color, opacity = 0.65) {
  const arms = [];
  for (let i = 0; i < 6; i++) {
    const deg = i * 60;
    arms.push(`<g transform="rotate(${deg} ${cx} ${cy})">
      <line x1="${cx}" y1="${cy}" x2="${cx}" y2="${(cy - r).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(1.8, r * 0.09).toFixed(1)}" stroke-linecap="round"/>
      <line x1="${cx}" y1="${(cy - r * 0.62).toFixed(1)}" x2="${(cx - r * 0.26).toFixed(1)}" y2="${(cy - r * 0.82).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(1.4, r * 0.07).toFixed(1)}" stroke-linecap="round"/>
      <line x1="${cx}" y1="${(cy - r * 0.62).toFixed(1)}" x2="${(cx + r * 0.26).toFixed(1)}" y2="${(cy - r * 0.82).toFixed(1)}" stroke="${color}" stroke-width="${Math.max(1.4, r * 0.07).toFixed(1)}" stroke-linecap="round"/>
    </g>`);
  }
  return `<g opacity="${opacity}">${arms.join("")}</g>`;
}

function renderSvgBalloon(cx, cy, r, color) {
  const rx = (r * 0.84).toFixed(1);
  const ry = r.toFixed(1);
  return `<g opacity="0.85">
    <path d="M ${cx} ${(cy + r).toFixed(1)} Q ${(cx + r * 0.3).toFixed(1)} ${(cy + r * 1.9).toFixed(1)} ${(cx - r * 0.15).toFixed(1)} ${(cy + r * 2.7).toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-opacity="0.7"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${color}"/>
    <ellipse cx="${(cx - r * 0.26).toFixed(1)}" cy="${(cy - r * 0.32).toFixed(1)}" rx="${(r * 0.2).toFixed(1)}" ry="${(r * 0.36).toFixed(1)}" fill="#ffffff" fill-opacity="0.38" transform="rotate(-22 ${(cx - r * 0.26).toFixed(1)} ${(cy - r * 0.32).toFixed(1)})"/>
    <polygon points="${cx - 4},${(cy + r - 1).toFixed(1)} ${cx + 4},${(cy + r - 1).toFixed(1)} ${cx},${(cy + r + 6).toFixed(1)}" fill="${color}"/>
  </g>`;
}

function renderSvgLantern(cx, topY, scale, color) {
  const s = scale;
  return `<g transform="translate(${cx}, ${topY}) scale(${s})" opacity="0.86">
    <line x1="0" y1="0" x2="0" y2="34" stroke="${color}" stroke-width="2.4"/>
    <path d="M -12 42 Q 0 28 12 42 Z" fill="${color}"/>
    <rect x="-15" y="42" width="30" height="34" rx="8" fill="${color}" fill-opacity="0.92"/>
    <rect x="-9" y="48" width="18" height="22" rx="4" fill="#fef9c3" fill-opacity="0.92"/>
    <path d="M -11 76 L 11 76 L 0 92 Z" fill="${color}"/>
  </g>`;
}

function renderSvgFourPointStar(cx, cy, r, color, opacity = 0.85) {
  const inner = (r * 0.26).toFixed(1);
  return `<path d="M ${cx} ${cy - r} Q ${cx} ${cy} ${cx + r} ${cy} Q ${cx} ${cy} ${cx} ${cy + r} Q ${cx} ${cy} ${cx - r} ${cy} Q ${cx} ${cy} ${cx} ${cy - r} Z" fill="${color}" opacity="${opacity}" data-r="${inner}"/>`;
}

function buildInstantFlyerBgSvg(opts = {}) {
  const w = Math.max(320, Number(opts.width) || 794);
  const h = Math.max(320, Number(opts.height) || 1123);
  const isLeft = opts.headerPos === "left";
  const headerSize = Number(opts.headerSize) || (isLeft ? 236 : 146);
  const themeKey = FLYER_INSTANT_PALETTES[opts.theme] ? opts.theme : "shinemart_signature";
  const variantIdx = Math.abs(Math.floor(Number(opts.variant) || 0)) % 3;
  const keywordText = String(opts.keywordText || "");
  const motifs = detectFlyerKeywords(keywordText);

  // If user stays on default Shinemart theme but types festive "akhir tahun", auto-upgrade vibe nicely
  let effectivePalette = FLYER_INSTANT_PALETTES[themeKey][variantIdx];
  if (themeKey === "shinemart_signature" && motifs.includes("fireworks")) {
    effectivePalette = FLYER_INSTANT_PALETTES.natal_tahunbaru[variantIdx];
  } else if (themeKey === "shinemart_signature" && motifs.includes("ramadhan")) {
    effectivePalette = FLYER_INSTANT_PALETTES.ramadhan_lebaran[variantIdx];
  } else if (themeKey === "shinemart_signature" && motifs.includes("merdeka")) {
    effectivePalette = FLYER_INSTANT_PALETTES.kemerdekaan_ri[variantIdx];
  }

  const p = effectivePalette;
  const rng = createFlyerSeededRng(1337 + variantIdx * 7919 + themeKey.length * 313 + Math.round(w * 3 + h));
  const minDim = Math.min(w, h);
  const cxRay = isLeft ? Math.round(headerSize * 0.52) : Math.round(w * 0.5);
  const cyRay = isLeft ? Math.round(h * 0.48) : Math.round(headerSize * 0.55);

  // Layer 1: Sunburst rays originating near header center
  const rayCount = 12 + variantIdx * 2;
  const rayRadius = Math.hypot(w, h) * 1.15;
  const raysSvg = [];
  for (let i = 0; i < rayCount; i++) {
    const a1 = (Math.PI * 2 * i) / rayCount + variantIdx * 0.11;
    const a2 = a1 + (Math.PI * 2) / (rayCount * 2.15);
    const x1 = (cxRay + Math.cos(a1) * rayRadius).toFixed(1);
    const y1 = (cyRay + Math.sin(a1) * rayRadius).toFixed(1);
    const x2 = (cxRay + Math.cos(a2) * rayRadius).toFixed(1);
    const y2 = (cyRay + Math.sin(a2) * rayRadius).toFixed(1);
    raysSvg.push(`<polygon points="${cxRay},${cyRay} ${x1},${y1} ${x2},${y2}" fill="${p.ray}" fill-opacity="${i % 2 === 0 ? "0.10" : "0.05"}"/>`);
  }

  // Layer 2: Soft mesh glow orbs
  const orbsSvg = [
    `<circle cx="${Math.round(w * (0.12 + rng() * 0.12))}" cy="${Math.round(h * 0.12)}" r="${Math.round(minDim * 0.36)}" fill="url(#smGlow1)"/>`,
    `<circle cx="${Math.round(w * (0.78 + rng() * 0.14))}" cy="${Math.round(h * 0.16)}" r="${Math.round(minDim * 0.34)}" fill="url(#smGlow2)"/>`,
    `<circle cx="${Math.round(w * 0.15)}" cy="${Math.round(h * 0.88)}" r="${Math.round(minDim * 0.32)}" fill="url(#smGlow2)" opacity="0.72"/>`,
    `<circle cx="${Math.round(w * 0.88)}" cy="${Math.round(h * 0.90)}" r="${Math.round(minDim * 0.38)}" fill="url(#smGlow1)" opacity="0.76"/>`
  ].join("");

  // Layer 3: Subtle geometric pattern texture
  let patternDef = "";
  if (p.pattern === "diag") {
    patternDef = `<pattern id="smTex" width="44" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
      <rect width="12" height="44" fill="#ffffff" fill-opacity="0.06"/>
    </pattern>`;
  } else if (p.pattern === "snow" || p.pattern === "stars") {
    patternDef = `<pattern id="smTex" width="64" height="64" patternUnits="userSpaceOnUse">
      <circle cx="12" cy="18" r="2" fill="#ffffff" fill-opacity="0.16"/>
      <circle cx="48" cy="12" r="1.4" fill="${p.accent}" fill-opacity="0.22"/>
      <circle cx="34" cy="48" r="1.8" fill="#ffffff" fill-opacity="0.13"/>
    </pattern>`;
  } else if (p.pattern === "lattice") {
    patternDef = `<pattern id="smTex" width="52" height="52" patternUnits="userSpaceOnUse">
      <path d="M 26 2 L 50 26 L 26 50 L 2 26 Z" fill="none" stroke="${p.accent}" stroke-width="1" stroke-opacity="0.10"/>
    </pattern>`;
  } else {
    patternDef = `<pattern id="smTex" width="40" height="40" patternUnits="userSpaceOnUse">
      <circle cx="20" cy="20" r="2.2" fill="#ffffff" fill-opacity="0.09"/>
    </pattern>`;
  }

  // Layer 4: Framing decorative wave around header zone (center stays clean!)
  let framingSvg = "";
  if (isLeft) {
    const waveX = Math.round(headerSize + 18);
    framingSvg = `
      <path d="M 0 0 L ${waveX} 0 Q ${waveX + 26} ${Math.round(h * 0.25)} ${waveX - 6} ${Math.round(h * 0.5)} Q ${waveX - 32} ${Math.round(h * 0.78)} ${waveX + 18} ${h} L 0 ${h} Z" fill="#0f172a" fill-opacity="0.14"/>
      <path d="M ${waveX} 0 Q ${waveX + 26} ${Math.round(h * 0.25)} ${waveX - 6} ${Math.round(h * 0.5)} Q ${waveX - 32} ${Math.round(h * 0.78)} ${waveX + 18} ${h}" fill="none" stroke="${p.accent}" stroke-width="4" stroke-opacity="0.45"/>
      <path d="M 0 ${h - 60} Q ${Math.round(w * 0.5)} ${h - 10} ${w} ${h - 80} L ${w} ${h} L 0 ${h} Z" fill="${p.wave}" fill-opacity="0.20"/>
    `;
  } else {
    const waveY = Math.round(headerSize + 14);
    framingSvg = `
      <path d="M 0 ${waveY - 22} Q ${Math.round(w * 0.26)} ${waveY + 26} ${Math.round(w * 0.52)} ${waveY - 6} Q ${Math.round(w * 0.78)} ${waveY - 30} ${w} ${waveY + 14} L ${w} ${waveY + 64} L 0 ${waveY + 64} Z" fill="${p.wave}" fill-opacity="0.22"/>
      <path d="M 0 ${waveY - 12} Q ${Math.round(w * 0.26)} ${waveY + 32} ${Math.round(w * 0.52)} ${waveY + 4} Q ${Math.round(w * 0.78)} ${waveY - 22} ${w} ${waveY + 20}" fill="none" stroke="${p.accent}" stroke-width="4.5" stroke-opacity="0.5"/>
      <path d="M 0 ${h - 68} Q ${Math.round(w * 0.35)} ${h - 22} ${Math.round(w * 0.7)} ${h - 54} Q ${Math.round(w * 0.88)} ${h - 70} ${w} ${h - 40} L ${w} ${h} L 0 ${h} Z" fill="${p.wave2}" fill-opacity="0.24"/>
    `;
  }

  // Layer 5: Corner ornaments based on theme + detected keywords (kept at outer edges!)
  const cornerOrnaments = [];
  const wantFireworks = motifs.includes("fireworks") || themeKey === "natal_tahunbaru";
  const wantSnow = motifs.includes("snowflakes") || themeKey === "frozen_fresh";
  const wantLanterns = motifs.includes("ramadhan") || themeKey === "ramadhan_lebaran";
  const wantBalloons = motifs.includes("balloons") || (themeKey === "pastel_cute" && variantIdx === 1);
  const wantRibbons = motifs.includes("merdeka") || themeKey === "kemerdekaan_ri";
  const wantFlash = motifs.includes("flash") || themeKey === "flash_sale";

  if (wantFireworks) {
    const rMain = Math.round(Math.min(72, minDim * 0.088));
    cornerOrnaments.push(renderSvgFirework(Math.round(w * 0.08), Math.round(Math.min(84, headerSize * 0.52)), rMain, "#fde047", 2.8));
    cornerOrnaments.push(renderSvgFirework(Math.round(w * 0.92), Math.round(Math.min(92, headerSize * 0.56)), Math.round(rMain * 0.88), "#ff66c4", 2.6));
    cornerOrnaments.push(renderSvgFirework(Math.round(w * 0.14), Math.round(h - 64), Math.round(rMain * 0.62), "#38bdf8", 2.2));
    cornerOrnaments.push(renderSvgFirework(Math.round(w * 0.88), Math.round(h - 58), Math.round(rMain * 0.68), "#fde047", 2.2));
  }
  if (wantSnow) {
    cornerOrnaments.push(renderSvgSnowflake(Math.round(w * 0.06), Math.round(headerSize * 0.45), 34, "#ffffff", 0.72));
    cornerOrnaments.push(renderSvgSnowflake(Math.round(w * 0.94), Math.round(headerSize * 0.52), 38, "#e0f2fe", 0.68));
    cornerOrnaments.push(renderSvgSnowflake(Math.round(w * 0.10), Math.round(h - 46), 28, "#ffffff", 0.55));
    cornerOrnaments.push(renderSvgSnowflake(Math.round(w * 0.91), Math.round(h - 52), 30, "#a5f3fc", 0.58));
  }
  if (wantLanterns) {
    cornerOrnaments.push(renderSvgLantern(Math.round(w * 0.065), -6, 0.85, "#fde047"));
    cornerOrnaments.push(renderSvgLantern(Math.round(w * 0.935), -2, 0.92, "#f59e0b"));
    if (w >= 900) {
      cornerOrnaments.push(renderSvgLantern(Math.round(w * 0.125), -18, 0.68, "#fbbf24"));
      cornerOrnaments.push(renderSvgLantern(Math.round(w * 0.875), -14, 0.72, "#fde047"));
    }
  }
  if (wantBalloons) {
    cornerOrnaments.push(renderSvgBalloon(Math.round(w * 0.055), Math.round(Math.min(72, headerSize * 0.48)), 28, "#ff66c4"));
    cornerOrnaments.push(renderSvgBalloon(Math.round(w * 0.105), Math.round(Math.min(96, headerSize * 0.64)), 22, "#fde047"));
    cornerOrnaments.push(renderSvgBalloon(Math.round(w * 0.94), Math.round(Math.min(70, headerSize * 0.46)), 28, "#38b6ff"));
    cornerOrnaments.push(renderSvgBalloon(Math.round(w * 0.89), Math.round(Math.min(98, headerSize * 0.64)), 22, "#34d399"));
  }
  if (wantRibbons) {
    cornerOrnaments.push(`<path d="M 0 0 L ${Math.round(w * 0.18)} 0 Q ${Math.round(w * 0.08)} 48 0 ${Math.round(Math.min(180, headerSize + 30))} Z" fill="#ffffff" fill-opacity="0.28"/>`);
    cornerOrnaments.push(`<path d="M ${w} 0 L ${Math.round(w * 0.82)} 0 Q ${Math.round(w * 0.92)} 52 ${w} ${Math.round(Math.min(180, headerSize + 30))} Z" fill="#ffffff" fill-opacity="0.28"/>`);
  }
  if (wantFlash) {
    cornerOrnaments.push(`<polygon points="${Math.round(w * 0.06)},8 ${Math.round(w * 0.03)},${Math.round(headerSize * 0.56)} ${Math.round(w * 0.055)},${Math.round(headerSize * 0.56)} ${Math.round(w * 0.04)},${Math.round(headerSize * 0.95)} ${Math.round(w * 0.085)},${Math.round(headerSize * 0.46)} ${Math.round(w * 0.06)},${Math.round(headerSize * 0.46)}" fill="#fde047" opacity="0.72"/>`);
    cornerOrnaments.push(`<polygon points="${Math.round(w * 0.94)},8 ${Math.round(w * 0.91)},${Math.round(headerSize * 0.56)} ${Math.round(w * 0.935)},${Math.round(headerSize * 0.56)} ${Math.round(w * 0.92)},${Math.round(headerSize * 0.95)} ${Math.round(w * 0.965)},${Math.round(headerSize * 0.46)} ${Math.round(w * 0.94)},${Math.round(headerSize * 0.46)}" fill="#fde047" opacity="0.72"/>`);
  }

  // Layer 6: Confetti & 4-point sparkles strictly around outer margins
  const sparkles = [];
  const confettiPalette = [p.accent, "#ffffff", p.glow1, p.glow2];
  for (let i = 0; i < 28; i++) {
    const side = i % 4;
    let sx = 0, sy = 0;
    if (side === 0) { sx = 12 + rng() * Math.max(40, w * 0.14); sy = 10 + rng() * (headerSize * 0.95); }
    else if (side === 1) { sx = w - 12 - rng() * Math.max(40, w * 0.14); sy = 10 + rng() * (headerSize * 0.95); }
    else if (side === 2) { sx = 16 + rng() * (w - 32); sy = h - 8 - rng() * 54; }
    else { sx = rng() < 0.5 ? 8 + rng() * 34 : w - 8 - rng() * 34; sy = headerSize + rng() * Math.max(40, h - headerSize - 60); }
    const col = confettiPalette[i % confettiPalette.length];
    if (i % 3 === 0) {
      sparkles.push(renderSvgFourPointStar(Math.round(sx), Math.round(sy), Math.round(7 + rng() * 9), col, 0.85));
    } else if (i % 3 === 1) {
      const rot = Math.round(rng() * 180);
      sparkles.push(`<rect x="${Math.round(sx)}" y="${Math.round(sy)}" width="${Math.round(6 + rng() * 9)}" height="${Math.round(3 + rng() * 3)}" rx="1.5" fill="${col}" fill-opacity="0.78" transform="rotate(${rot} ${Math.round(sx)} ${Math.round(sy)})"/>`);
    } else {
      sparkles.push(`<circle cx="${Math.round(sx)}" cy="${Math.round(sy)}" r="${(2.5 + rng() * 4).toFixed(1)}" fill="${col}" fill-opacity="0.72"/>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
    <defs>
      <linearGradient id="smBaseGrad" x1="${variantIdx === 1 ? "0" : "0.1"}" y1="0" x2="${variantIdx === 2 ? "1" : "0.2"}" y2="1">
        <stop offset="0%" stop-color="${p.stops[0]}"/>
        <stop offset="48%" stop-color="${p.stops[1]}"/>
        <stop offset="100%" stop-color="${p.stops[2]}"/>
      </linearGradient>
      <radialGradient id="smGlow1" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${p.glow1}" stop-opacity="0.58"/>
        <stop offset="100%" stop-color="${p.glow1}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="smGlow2" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="${p.glow2}" stop-opacity="0.48"/>
        <stop offset="100%" stop-color="${p.glow2}" stop-opacity="0"/>
      </radialGradient>
      ${patternDef}
    </defs>
    <rect width="${w}" height="${h}" fill="url(#smBaseGrad)"/>
    <rect width="${w}" height="${h}" fill="url(#smTex)"/>
    ${orbsSvg}
    <g>${raysSvg.join("")}</g>
    ${framingSvg}
    <g>${cornerOrnaments.join("")}</g>
    <g>${sparkles.join("")}</g>
  </svg>`;
}

async function generateFlyerInstantBackground(isFallback = false) {
  const spec = getActiveCanvasSpec();
  const headerPos = flyerConfig.headerPos || spec.defaultHeaderPos;
  const headerSize = headerPos === "left"
    ? (Number(flyerConfig.headerWidth) || spec.defaultHeaderSize)
    : (Number(flyerConfig.headerHeight) || spec.defaultHeaderSize);
  const theme = flyerConfig.aiTheme || "shinemart_signature";
  const keywordText = [flyerConfig.headerTagline, flyerConfig.headerPeriod, flyerConfig.headerSubtitle, flyerConfig.aiExtraPrompt].join(" ");
  const variant = flyerInstantVariantSeed++;
  const motifs = detectFlyerKeywords(keywordText);

  try {
    const svg = buildInstantFlyerBgSvg({
      width: spec.width,
      height: spec.height,
      headerPos,
      headerSize,
      theme,
      variant,
      keywordText
    });
    const svgDataUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    const fittedDataUrl = await fitAndCompressFlyerBgDataUrl(svgDataUrl, spec.width, spec.height);
    saveGeneratedFlyerBgAndRefresh(fittedDataUrl);

    const themeLabel = FLYER_THEME_LABELS[theme] || theme;
    const motifMap = {
      fireworks: "Kembang Api",
      balloons: "Balon Pesta",
      snowflakes: "Salju / Es",
      ramadhan: "Lentera Ramadhan",
      flash: "Kilat Promo",
      merdeka: "Pita Merah Putih"
    };
    const motifBadges = motifs.length > 0
      ? ` + Ornamen <b>${motifs.map((m) => motifMap[m] || m).join(", ")}</b>`
      : "";
    const fallbackPrefix = isFallback
      ? `<div class="font-extrabold text-amber-800 mb-1"><i class="fas fa-info-circle mr-1"></i> Server AI gratis sedang sibuk/lambat — otomatis beralih ke Grafis Instan!</div>`
      : "";

    setFlyerAiStatus(
      isFallback ? "warning" : "success",
      `${fallbackPrefix}<i class="fas fa-check-circle mr-1"></i> <b>Background Grafis Instan jadi!</b> (${escapeFlyerHtml(themeLabel)}, Variasi #${(variant % 3) + 1}${motifBadges})<br>Klik tombol lagi untuk variasi baru atau edit tagline langsung di bawah.`
    );
    if (typeof showAdminToast === "function") {
      showAdminToast("Background gratis berhasil dibuat!", "success");
    }
  } catch (err) {
    console.error("Gagal membuat background grafis instan:", err);
    setFlyerAiStatus("error", `<i class="fas fa-exclamation-triangle mr-1"></i> Gagal membuat background grafis: ${escapeFlyerHtml(err.message || err)}`);
  }
}

async function generateFlyerPollinationsBackground() {
  const btn = document.getElementById("btnGenerateFlyerAiBg");
  const origHtml = btn ? btn.innerHTML : "";
  const spec = getActiveCanvasSpec();
  const canvasMode = flyerConfig.canvasMode || "a4_portrait";
  const headerPos = flyerConfig.headerPos || spec.defaultHeaderPos;
  const sz = FLYER_POLLINATIONS_SIZES[canvasMode] || { w: 768, h: 1024 };
  const theme = flyerConfig.aiTheme || "shinemart_signature";
  const themeLabel = FLYER_THEME_LABELS[theme] || "retail supermarket promo";
  const extra = String(flyerConfig.aiExtraPrompt || "").trim();
  const tagline = String(flyerConfig.headerTagline || "").trim();

  const headerArea = headerPos === "left"
    ? "clean uncluttered left sidebar area for text overlay, ornaments only at outer corners"
    : "clean uncluttered top banner area for text overlay, ornaments only at far left and far right corners";

  const prompt = [
    `Vibrant modern minimarket promotional flyer background, theme ${themeLabel}`,
    tagline ? `mood inspired by ${tagline}` : "",
    extra,
    headerArea,
    "smooth studio gradient, glossy sunburst rays, subtle sparkles, festive confetti on edges",
    "no text, no words, no letters, no numbers, no watermark, no logo, no product boxes"
  ].filter(Boolean).join(", ");

  const seed = Math.floor(Math.random() * 999999);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${sz.w}&height=${sz.h}&seed=${seed}&nologo=true&enhance=true`;

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i><span>Membuat AI Gambar Gratis...</span>`;
  }
  setFlyerAiStatus(
    "info",
    `<i class="fas fa-spinner fa-spin mr-1"></i> Menghubungi <b>AI Gratis (Pollinations)</b> untuk kanvas <b>${escapeFlyerHtml(spec.label)}</b> (${sz.w}×${sz.h}). Mohon tunggu 5–25 detik...`
  );

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) {
      throw new Error("Respons bukan gambar");
    }
    const blob = await res.blob();
    const rawDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Gagal membaca blob gambar"));
      reader.readAsDataURL(blob);
    });
    const fittedDataUrl = await fitAndCompressFlyerBgDataUrl(rawDataUrl, spec.width, spec.height);
    saveGeneratedFlyerBgAndRefresh(fittedDataUrl);

    setFlyerAiStatus(
      "success",
      `<i class="fas fa-check-circle mr-1"></i> <b>Background AI Gratis berhasil dibuat!</b> (Seed #${seed})<br>Tagline &amp; logo Shinemart tetap tajam dan bisa diedit langsung di bawah.`
    );
    if (typeof showAdminToast === "function") {
      showAdminToast("Background AI Gratis berhasil dibuat!", "success");
    }
  } catch (err) {
    console.warn("Pollinations AI gagal/timeout, fallback ke Grafis Instan:", err);
    await generateFlyerInstantBackground(true);
  } finally {
    clearTimeout(timeoutId);
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function generateFlyerAiBackground() {
  const engine = FLYER_BG_ENGINES[flyerConfig.bgEngine] ? flyerConfig.bgEngine : "instant_graphic";
  if (engine === "instant_graphic") {
    await generateFlyerInstantBackground(false);
    return;
  }
  if (engine === "pollinations_free") {
    await generateFlyerPollinationsBackground();
    return;
  }
  await generateFlyerGeminiEdgeBackground();
}

async function generateFlyerGeminiEdgeBackground() {
  const btn = document.getElementById("btnGenerateFlyerAiBg");
  const origHtml = btn ? btn.innerHTML : "";
  const spec = getActiveCanvasSpec();
  const canvasMode = flyerConfig.canvasMode || "a4_portrait";
  const aspectRatio = FLYER_AI_ASPECT_RATIOS[canvasMode] || "3:4";
  const headerPos = flyerConfig.headerPos || spec.defaultHeaderPos;

  const client = typeof getAdminSupabaseClient === "function" ? getAdminSupabaseClient() : null;
  if (!client || !client.auth) {
    setFlyerAiStatus("error", `<i class="fas fa-exclamation-circle mr-1"></i> Client Supabase belum terhubung. Silakan login ulang Admin.`);
    return;
  }

  let session = null;
  try {
    const { data } = await client.auth.getSession();
    session = data?.session || null;
  } catch (e) {
    session = null;
  }

  if (!session?.access_token) {
    setFlyerAiStatus("error", `<i class="fas fa-lock mr-1"></i> Sesi login Admin tidak ditemukan. Silakan login ulang terlebih dahulu.`);
    return;
  }

  const sbUrl = (
    localStorage.getItem("shinemart_supabase_url") ||
    (typeof DEFAULT_SUPABASE_URL !== "undefined" ? DEFAULT_SUPABASE_URL : "https://amuqgtdyecgdxclqwanj.supabase.co")
  ).replace(/\/+$/, "");
  const sbKey =
    localStorage.getItem("shinemart_supabase_anon_key") ||
    (typeof DEFAULT_SUPABASE_ANON_KEY !== "undefined" ? DEFAULT_SUPABASE_ANON_KEY : "sb_publishable_G-am3ojwBmpNqbZDi5qciA_6fn37rX9");

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i><span>Membuat Gemini AI...</span>`;
  }
  setFlyerAiStatus(
    "info",
    `<i class="fas fa-spinner fa-spin mr-1"></i> Gemini AI sedang membuat background <b>${escapeFlyerHtml(spec.label)} (${aspectRatio})</b>. Mohon tunggu 5–15 detik...`
  );

  const guideBtnHtml = `
    <div class="mt-2 flex flex-wrap gap-1.5">
      <button type="button" onclick="openFlyerAiEdgeGuideModal()"
        class="px-2.5 py-1 bg-[#0077d6] hover:bg-[#005fa8] text-white font-extrabold rounded-lg text-[10px] transition inline-flex items-center gap-1">
        <i class="fas fa-book-open"></i><span>Buka Panduan Deploy</span>
      </button>
    </div>
  `;
  const freeSwitchHtml = `
    <div class="mt-2 flex flex-wrap gap-1.5">
      <button type="button" onclick="setFlyerBgEngine('instant_graphic'); generateFlyerAiBackground();"
        class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg text-[10px] transition inline-flex items-center gap-1">
        <i class="fas fa-bolt"></i><span>Pakai Grafis Instan (Gratis)</span>
      </button>
      <button type="button" onclick="setFlyerBgEngine('pollinations_free'); generateFlyerAiBackground();"
        class="px-2.5 py-1 bg-[#0077d6] hover:bg-[#005fa8] text-white font-extrabold rounded-lg text-[10px] transition inline-flex items-center gap-1">
        <i class="fas fa-magic"></i><span>Coba AI Gratis (Pollinations)</span>
      </button>
    </div>
  `;

  try {
    const response = await fetch(`${sbUrl}/functions/v1/generate-flyer-bg`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
        "apikey": sbKey
      },
      body: JSON.stringify({
        tagline: flyerConfig.headerTagline || "",
        subtitle: flyerConfig.headerSubtitle || "",
        period: flyerConfig.headerPeriod || "",
        theme: flyerConfig.aiTheme || "shinemart_signature",
        extraPrompt: flyerConfig.aiExtraPrompt || "",
        canvasMode,
        aspectRatio,
        headerPos
      })
    });

    const rawText = await response.text();
    let payload = {};
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = {};
    }

    if (!response.ok) {
      if (response.status === 404) {
        setFlyerAiStatus(
          "warning",
          `<div class="font-extrabold">Edge Function <code>generate-flyer-bg</code> belum di-deploy di Supabase.</div>
           <div>Lakukan setup 1× agar API Key Gemini tersimpan aman di server.</div>
           ${guideBtnHtml}`
        );
        return;
      }
      if (response.status === 503 || payload?.code === "MISSING_GEMINI_KEY") {
        setFlyerAiStatus(
          "warning",
          `<div class="font-extrabold">Secret <code>GEMINI_API_KEY</code> belum diatur.</div>
           <div>Tambahkan <code>GEMINI_API_KEY</code> pada <b>Supabase &rarr; Edge Functions &rarr; Secrets</b>.</div>
           ${guideBtnHtml}`
        );
        return;
      }
      const rawErrStr = String(payload?.error || rawText || "");
      const isQuotaFreeTier =
        response.status === 429 ||
        payload?.code === "GEMINI_QUOTA_FREE_TIER" ||
        /limit:\s*0|free_tier|free tier|exceeded your current quota/i.test(rawErrStr);
      if (isQuotaFreeTier) {
        setFlyerAiStatus(
          "warning",
          `<div class="font-extrabold"><i class="fas fa-exclamation-circle mr-1"></i> Kuota Gratis Gemini Image API = 0</div>
           <div>Model pembuat gambar Gemini memerlukan <b>Billing (Tier 1)</b> di Google AI Studio. Sebelum mengaktifkan billing, langsung pakai opsi gratis di bawah:</div>
           ${freeSwitchHtml}`
        );
        return;
      }
      const errMsg = escapeFlyerHtml(rawErrStr.slice(0, 260) || `HTTP ${response.status}`);
      setFlyerAiStatus("error", `<i class="fas fa-exclamation-triangle mr-1"></i> Gagal: ${errMsg}${freeSwitchHtml}`);
      return;
    }

    if (!payload?.imageBase64) {
      throw new Error("Respons AI tidak mengandung data gambar.");
    }

    const mimeType = payload.mimeType || "image/png";
    const rawDataUrl = `data:${mimeType};base64,${payload.imageBase64}`;
    const fittedDataUrl = await fitAndCompressFlyerBgDataUrl(rawDataUrl, spec.width, spec.height);
    saveGeneratedFlyerBgAndRefresh(fittedDataUrl);

    const modelBadge = payload.model ? ` (<code>${escapeFlyerHtml(payload.model)}</code>)` : "";
    setFlyerAiStatus(
      "success",
      `<i class="fas fa-check-circle mr-1"></i> <b>Background Gemini AI berhasil dibuat!</b>${modelBadge}<br>Tagline &amp; logo Shinemart tetap tajam dan bisa diubah di bawah tanpa generate ulang.`
    );
    if (typeof showAdminToast === "function") {
      showAdminToast("Background Gemini AI berhasil dibuat!", "success");
    }
  } catch (err) {
    console.error("Error generateFlyerGeminiEdgeBackground:", err);
    const msg = err instanceof Error ? err.message : String(err);
    const isNetworkErr = /failed to fetch|networkerror|load failed/i.test(msg);
    if (isNetworkErr) {
      setFlyerAiStatus(
        "warning",
        `<div class="font-extrabold">Tidak dapat terhubung ke Edge Function <code>generate-flyer-bg</code>.</div>
         <div>Pastikan function sudah di-deploy di Supabase (<b>Verify JWT = OFF</b>) atau langsung gunakan opsi gratis:</div>
         ${freeSwitchHtml}`
      );
    } else {
      setFlyerAiStatus("error", `<i class="fas fa-exclamation-triangle mr-1"></i> Gagal: ${escapeFlyerHtml(msg.slice(0, 240))}${freeSwitchHtml}`);
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

const FLYER_EDGE_FUNCTION_SOURCE = `// Supabase Edge Function: generate-flyer-bg
// Generates a 100% text-free, logo-free retail flyer background using Google Gemini API
// Auth: Requires a valid Supabase Admin Auth Bearer token verified via /auth/v1/user.
// Deploy:
//   npx supabase secrets set GEMINI_API_KEY=your_key_here
//   npx supabase functions deploy generate-flyer-bg --no-verify-jwt

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_ASPECT_RATIOS = new Set(["1:1", "3:4", "4:3", "16:9", "9:16", "21:9"]);

const THEME_PROMPTS: Record<string, string> = {
  shinemart_signature:
    "Vibrant modern minimarket promotional background in Shinemart signature cyan sky blue (#0077d6, #38b6ff) blended with energetic hot pink (#ff66c4) light streaks, soft glossy sunburst rays, subtle golden sparkles, clean floating confetti dots, bright studio retail energy, crisp high-contrast gradients.",
  flash_sale:
    "High-energy flash sale payday retail promo background in bold crimson red (#dc2626), bright scarlet, and electric warm gold (#facc15) light bursts, dynamic diagonal speed rays, glossy 3D metallic confetti and subtle lightning glow streaks, intense supermarket promo atmosphere.",
  frozen_fresh:
    "Crisp refreshing frozen food & chilled beverage promo background in icy arctic blue (#0284c7, #38bdf8), cool mint cyan (#2dd4bf), frosty crystal bokeh, soft swirling cold mist, sparkling ice cube accents around the outer corners, super clean and appetizing.",
  sembako_hemat:
    "Warm welcoming daily groceries and household essentials promo background in cheerful sunny amber, fresh sky blue, and bright emerald accents, soft rounded geometric waves, clean glowing rays, friendly modern Indonesian minimarket shopping feel.",
  ramadhan_lebaran:
    "Elegant festive Ramadhan & Idul Fitri retail promo background in deep emerald green (#047857, #065f46) with rich luxurious warm gold (#f59e0b, #fde047) arabesque light bokeh, subtle hanging lantern silhouettes and glowing crescent sparkles tucked neatly along the outer corners.",
  natal_tahunbaru:
    "Festive Christmas & New Year retail celebration background in rich ruby red, deep royal blue or forest pine accents, glowing warm gold bokeh lights, subtle sparkling stars, gift ribbon flourishes and holiday shimmer placed strictly near the far edges and corners.",
  kemerdekaan_ri:
    "Proud energetic Indonesian Independence Day (17 Agustus) retail promo background in vibrant patriotic red (#dc2626) and crisp gleaming white with golden celebratory rays, subtle waving silk ribbon curves, sparkling festive confetti strictly on the outer edges.",
  pastel_cute:
    "Playful bright pop pastel promo background for snacks, dairy, and kids treats in sky blue, bubblegum pink, butter yellow, and soft mint gradients, cute smooth 3D spheres, glossy wavy shapes, subtle star sparkles placed cleanly near the outer borders.",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function buildHybridPrompt(payload: {
  tagline: string;
  subtitle: string;
  period: string;
  theme: string;
  extraPrompt: string;
  canvasMode: string;
  headerPos: string;
}) {
  const themeStyle = THEME_PROMPTS[payload.theme] || THEME_PROMPTS.shinemart_signature;
  const isLeft = payload.headerPos === "left";

  const layoutInstruction = isLeft
    ? "COMPOSITION: The left 24% column must be a clean, smooth, high-contrast decorative backdrop suitable for overlaid logo and headline text, with festive/retail ornaments placed ONLY near the top-left and bottom-left corners. The right 76% area is a vibrant framed backdrop behind a white product catalog grid board, with colorful glowing outer borders and corner accents."
    : "COMPOSITION: The top 22% horizontal banner area must be a clean, smooth, high-contrast decorative backdrop suitable for overlaid logo and headline text, with subtle 3D retail/festive accents placed ONLY at the far left and far right edges (keeping the center completely uncluttered and calm for crisp overlaid typography). The lower 78% area frames a product catalog grid board with rich colorful outer borders, subtle glow, and playful corner sparkles.";

  const moodContext = [payload.tagline, payload.subtitle, payload.period]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" — ");

  const moodLine = moodContext
    ? \`The promotional campaign mood/theme is inspired by: "\${moodContext}" (use this ONLY for visual mood and color energy, DO NOT draw these words).\`
    : "";

  const extraLine = payload.extraPrompt.trim()
    ? \`Extra visual details requested: \${payload.extraPrompt.trim()}.\`
    : "";

  return [
    \`Create a polished, studio-quality retail supermarket promotional flyer background designed for canvas format "\${payload.canvasMode}".\`,
    \`ART DIRECTION: \${themeStyle}\`,
    layoutInstruction,
    moodLine,
    extraLine,
    "CRITICAL RULE: Generate a 100% TEXT-FREE and LOGO-FREE background illustration. Do NOT render any text, letters, words, numbers, price tags, signs, watermarks, UI cards, product packaging, or brand logos anywhere in the image.",
  ]
    .filter(Boolean)
    .join("\\n\\n");
}

function extractImagePart(json: Record<string, unknown>): { data: string; mimeType: string } | null {
  const candidates = json?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const parts = (candidates[0] as Record<string, unknown>)?.content as Record<string, unknown> | undefined;
  const partList = parts?.parts;
  if (!Array.isArray(partList)) return null;

  for (const rawPart of partList) {
    const part = rawPart as Record<string, unknown>;
    const inlineData = (part.inlineData || part.inline_data) as Record<string, unknown> | undefined;
    if (inlineData && typeof inlineData.data === "string" && inlineData.data.length > 0) {
      const mimeType =
        (typeof inlineData.mimeType === "string" && inlineData.mimeType) ||
        (typeof inlineData.mime_type === "string" && inlineData.mime_type) ||
        "image/png";
      return { data: inlineData.data, mimeType };
    }
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Gunakan POST." }, 405);
  }

  // 1. Verify authenticated Admin Supabase session
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse(
      { error: "Unauthorized: Token login Admin tidak ditemukan.", code: "UNAUTHORIZED" },
      401,
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const apiKeyHeader = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl) {
    return jsonResponse({ error: "Konfigurasi SUPABASE_URL tidak ditemukan di runtime." }, 500);
  }

  try {
    const userRes = await fetch(\`\${supabaseUrl}/auth/v1/user\`, {
      method: "GET",
      headers: {
        Authorization: authHeader,
        apikey: apiKeyHeader,
      },
    });
    if (!userRes.ok) {
      return jsonResponse(
        {
          error: "Sesi login Admin tidak valid atau sudah berakhir. Silakan login ulang.",
          code: "UNAUTHORIZED",
        },
        401,
      );
    }
  } catch (authErr) {
    return jsonResponse(
      {
        error: \`Gagal memverifikasi sesi Admin: \${authErr instanceof Error ? authErr.message : String(authErr)}\`,
        code: "UNAUTHORIZED",
      },
      401,
    );
  }

  // 2. Check GEMINI_API_KEY secret
  const geminiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!geminiKey) {
    return jsonResponse(
      {
        error: "Secret GEMINI_API_KEY belum diatur di Supabase Edge Functions.",
        code: "MISSING_GEMINI_KEY",
      },
      503,
    );
  }

  // 3. Parse request body
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Payload JSON tidak valid." }, 400);
  }

  const tagline = String(body.tagline || "").slice(0, 140);
  const subtitle = String(body.subtitle || "").slice(0, 180);
  const period = String(body.period || "").slice(0, 80);
  const theme = String(body.theme || "shinemart_signature");
  const extraPrompt = String(body.extraPrompt || "").slice(0, 260);
  const canvasMode = String(body.canvasMode || "a4_portrait");
  const headerPos = body.headerPos === "left" ? "left" : "top";
  const rawAspect = String(body.aspectRatio || "3:4");
  const safeAspectRatio = ALLOWED_ASPECT_RATIOS.has(rawAspect) ? rawAspect : "3:4";

  const fullPrompt = buildHybridPrompt({
    tagline,
    subtitle,
    period,
    theme,
    extraPrompt,
    canvasMode,
    headerPos,
  });

  // 4. Call Gemini Image Generation REST API with model fallback
  const customModel = Deno.env.get("GEMINI_IMAGE_MODEL")?.trim();
  const candidateModels = [
    customModel,
    "gemini-3.1-flash-image-preview",
    "gemini-2.5-flash-image",
    "gemini-3-pro-image-preview",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);

  let lastErrorMessage = "Gemini API tidak mengembalikan gambar.";
  let sawFreeTierLimitZero = false;

  for (const model of candidateModels) {
    const endpoint = \`https://generativelanguage.googleapis.com/v1beta/models/\${model}:generateContent?key=\${encodeURIComponent(geminiKey)}\`;

    const attemptCall = async (includeImageConfig: boolean) => {
      const generationConfig: Record<string, unknown> = {
        responseModalities: ["TEXT", "IMAGE"],
      };
      if (includeImageConfig) {
        generationConfig.imageConfig = { aspectRatio: safeAspectRatio };
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: fullPrompt }] }],
          generationConfig,
        }),
      });
      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        // leave empty
      }
      return { res, text, parsed };
    };

    try {
      let attempt = await attemptCall(true);

      // Retry once without imageConfig if the model rejects imageConfig / aspectRatio
      if (attempt.res.status === 400) {
        const lower = attempt.text.toLowerCase();
        if (lower.includes("imageconfig") || lower.includes("aspectratio")) {
          attempt = await attemptCall(false);
        }
      }

      if (!attempt.res.ok) {
        const errObj = attempt.parsed?.error as Record<string, unknown> | undefined;
        const apiMsg =
          (typeof errObj?.message === "string" && errObj.message) ||
          attempt.text.slice(0, 260) ||
          \`HTTP \${attempt.res.status}\`;
        if (
          attempt.res.status === 429 &&
          /limit:\\s*0|free_tier|free tier/i.test(apiMsg)
        ) {
          sawFreeTierLimitZero = true;
        }
        lastErrorMessage = \`[\${model}] \${apiMsg}\`;
        continue;
      }

      const imgPart = extractImagePart(attempt.parsed);
      if (imgPart) {
        return jsonResponse({
          ok: true,
          model,
          mimeType: imgPart.mimeType,
          imageBase64: imgPart.data,
        });
      }

      lastErrorMessage = \`[\${model}] Response berhasil tetapi tidak mengandung data gambar.\`;
    } catch (err) {
      lastErrorMessage = \`[\${model}] \${err instanceof Error ? err.message : String(err)}\`;
    }
  }

  if (sawFreeTierLimitZero) {
    return jsonResponse(
      {
        error:
          "Kuota gratis Gemini Image API adalah 0 (limit: 0). Aktifkan Billing (Tier 1) di Google AI Studio, atau gunakan mode Grafis Instan / AI Gratis.",
        code: "GEMINI_QUOTA_FREE_TIER",
      },
      429,
    );
  }

  return jsonResponse({ error: lastErrorMessage, code: "GEMINI_API_ERROR" }, 502);
});`;

function openFlyerAiEdgeGuideModal() {
  const modal = document.getElementById("flyerAiEdgeGuideModal");
  const codeEl = document.getElementById("flyerEdgeFunctionCodePreview");
  if (codeEl) {
    codeEl.textContent = FLYER_EDGE_FUNCTION_SOURCE;
  }
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeFlyerAiEdgeGuideModal() {
  const modal = document.getElementById("flyerAiEdgeGuideModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function copyFlyerEdgeFunctionCode() {
  const textToCopy = FLYER_EDGE_FUNCTION_SOURCE;
  const onCopied = () => {
    if (typeof showAdminToast === "function") {
      showAdminToast("Kode Edge Function index.ts berhasil disalin!", "success");
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(textToCopy).then(onCopied).catch(() => {
      if (typeof fallbackCopyText === "function") fallbackCopyText(textToCopy);
    });
  } else if (typeof fallbackCopyText === "function") {
    fallbackCopyText(textToCopy);
  }
}

const POS_TEBUS_MURAH_RPC_SQL = `-- ==============================================================================
-- SHINEMART POS RPC: public.wp_rpc_public_tebus_murah_list
-- Jalankan 1x di SQL Editor Supabase POS (sspafsuypniwbzzbvlfq)
-- Tujuan: Mengembalikan daftar promo Tebus Murah aktif secara READ-ONLY
--         untuk fitur Cetak Flyer A4 / IG Post / IG Reels di Admin Katalog.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.wp_rpc_public_tebus_murah_list(
  p_branch_code text DEFAULT 'CAB-01'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod_rel text;
  v_unit_rel text;
  v_unit_join text := 'LEFT JOIN (SELECT NULL::text AS id) u ON false';
  v_prod_join text := 'LEFT JOIN (SELECT NULL::text AS id) p ON false';
  v_sql text;
  v_result jsonb := '[]'::jsonb;
BEGIN
  -- 1. Deteksi otomatis tabel produk yang direferensikan foreign key product_id
  SELECT format('%I.%I', n.nspname, c.relname)
    INTO v_prod_rel
  FROM pg_constraint con
  JOIN pg_attribute att
    ON att.attrelid = con.conrelid
   AND att.attnum = con.conkey[1]
  JOIN pg_class c
    ON c.oid = con.confrelid
  JOIN pg_namespace n
    ON n.oid = c.relnamespace
  WHERE con.conrelid = 'public.wp_tebus_murah_promos'::regclass
    AND con.contype = 'f'
    AND att.attname = 'product_id'
  LIMIT 1;

  IF v_prod_rel IS NULL THEN
    IF to_regclass('public.wp_products') IS NOT NULL THEN
      v_prod_rel := 'public.wp_products';
    ELSIF to_regclass('public.products') IS NOT NULL THEN
      v_prod_rel := 'public.products';
    END IF;
  END IF;

  -- 2. Deteksi otomatis tabel satuan produk yang direferensikan foreign key product_unit_id
  SELECT format('%I.%I', n.nspname, c.relname)
    INTO v_unit_rel
  FROM pg_constraint con
  JOIN pg_attribute att
    ON att.attrelid = con.conrelid
   AND att.attnum = con.conkey[1]
  JOIN pg_class c
    ON c.oid = con.confrelid
  JOIN pg_namespace n
    ON n.oid = c.relnamespace
  WHERE con.conrelid = 'public.wp_tebus_murah_promos'::regclass
    AND con.contype = 'f'
    AND att.attname = 'product_unit_id'
  LIMIT 1;

  IF v_unit_rel IS NULL THEN
    IF to_regclass('public.wp_product_units') IS NOT NULL THEN
      v_unit_rel := 'public.wp_product_units';
    ELSIF to_regclass('public.product_units') IS NOT NULL THEN
      v_unit_rel := 'public.product_units';
    END IF;
  END IF;

  IF v_prod_rel IS NOT NULL THEN
    v_prod_join := format('LEFT JOIN %s p ON p.id::text = tm.product_id::text', v_prod_rel);
  END IF;

  IF v_unit_rel IS NOT NULL THEN
    v_unit_join := format('LEFT JOIN %s u ON u.id::text = tm.product_unit_id::text', v_unit_rel);
  END IF;

  -- 3. Ambil data Tebus Murah aktif + metadata produk/satuan secara fleksibel (via to_jsonb)
  v_sql := format($q$
    SELECT coalesce(jsonb_agg(item_obj), '[]'::jsonb)
    FROM (
      SELECT jsonb_build_object(
        'id', tm.id,
        'branch_code', tm.branch_code,
        'title', coalesce(tm.title, ''),
        'min_cart_total', coalesce(tm.min_cart_total, 0),
        'product_id', tm.product_id,
        'product_unit_id', tm.product_unit_id,
        'tebus_price', coalesce(tm.tebus_price, 0),
        'max_qty_per_tx', coalesce(tm.max_qty_per_tx, 0),
        'start_date', tm.start_date,
        'end_date', tm.end_date,
        'is_active', coalesce(tm.is_active, true),
        'created_at', tm.created_at,
        'updated_at', tm.updated_at,
        'sku', coalesce(
          nullif(trim(pj->>'sku'), ''),
          nullif(trim(pj->>'code'), ''),
          nullif(trim(pj->>'product_code'), ''),
          ''
        ),
        'product_name', coalesce(
          nullif(trim(pj->>'product_name'), ''),
          nullif(trim(pj->>'name'), ''),
          nullif(trim(tm.title), ''),
          'Produk Tebus Murah'
        ),
        'barcode', coalesce(
          nullif(trim(uj->>'barcode'), ''),
          nullif(trim(pj->>'base_barcode'), ''),
          nullif(trim(pj->>'barcode'), ''),
          ''
        ),
        'base_barcode', coalesce(
          nullif(trim(pj->>'base_barcode'), ''),
          nullif(trim(pj->>'barcode'), ''),
          nullif(trim(uj->>'barcode'), ''),
          ''
        ),
        'unit_name', coalesce(
          nullif(trim(uj->>'unit_name'), ''),
          nullif(trim(uj->>'name'), ''),
          nullif(trim(pj->>'base_unit_name'), ''),
          nullif(trim(pj->>'unit_name'), ''),
          nullif(trim(pj->>'unit'), ''),
          'Pcs'
        ),
        'normal_price', coalesce(
          CASE WHEN (uj->>'selling_price') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (uj->>'selling_price')::numeric END,
          CASE WHEN (uj->>'price') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (uj->>'price')::numeric END,
          CASE WHEN (pj->>'base_selling_price') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (pj->>'base_selling_price')::numeric END,
          CASE WHEN (pj->>'selling_price') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (pj->>'selling_price')::numeric END,
          CASE WHEN (pj->>'price') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (pj->>'price')::numeric END,
          0
        ),
        'category_name', coalesce(
          nullif(trim(pj->>'category_name'), ''),
          nullif(trim(pj->>'category'), ''),
          ''
        )
      ) AS item_obj
      FROM public.wp_tebus_murah_promos tm
      %s
      %s
      CROSS JOIN LATERAL (SELECT coalesce(to_jsonb(p), '{}'::jsonb) AS pj) p_json
      CROSS JOIN LATERAL (SELECT coalesce(to_jsonb(u), '{}'::jsonb) AS uj) u_json
      WHERE coalesce(tm.is_active, true) = true
        AND (
          $1 IS NULL
          OR trim($1) = ''
          OR tm.branch_code IS NULL
          OR trim(tm.branch_code) = ''
          OR upper(trim(tm.branch_code)) = upper(trim($1))
          OR upper(trim(tm.branch_code)) = 'ALL'
        )
        AND (
          tm.end_date IS NULL
          OR tm.end_date::timestamptz >= now() - interval '1 day'
        )
      ORDER BY coalesce(tm.min_cart_total, 0) ASC,
               coalesce(tm.tebus_price, 0) ASC,
               tm.created_at DESC
    ) sub;
  $q$, v_prod_join, v_unit_join);

  EXECUTE v_sql INTO v_result USING p_branch_code;
  RETURN coalesce(v_result, '[]'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.wp_rpc_public_tebus_murah_list(text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';`;

function openFlyerTebusSqlModal() {
  const modal = document.getElementById("flyerTebusSqlModal");
  const codeEl = document.getElementById("flyerTebusSqlCodePreview");
  if (codeEl) {
    codeEl.textContent = POS_TEBUS_MURAH_RPC_SQL;
  }
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeFlyerTebusSqlModal() {
  const modal = document.getElementById("flyerTebusSqlModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function copyFlyerTebusSqlCode() {
  const textToCopy = POS_TEBUS_MURAH_RPC_SQL;
  const onCopied = () => {
    if (typeof showAdminToast === "function") {
      showAdminToast("SQL RPC Tebus Murah POS berhasil disalin!", "success");
    }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(textToCopy).then(onCopied).catch(() => {
      if (typeof fallbackCopyText === "function") fallbackCopyText(textToCopy);
    });
  } else if (typeof fallbackCopyText === "function") {
    fallbackCopyText(textToCopy);
  }
}
