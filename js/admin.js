/**
 * ==============================================================================
 * SHINEMART DIGITAL CATALOG - ADMIN SCRIPT (admin.js)
 * Khusus untuk Halaman Admin (admin.html):
 * 1. Membaca file Excel (.xlsx / .csv) di browser menggunakan SheetJS
 * 2. Menampilkan tabel preview data hasil pembacaan file sebelum dikirim
 * 3. Mengirim array batch produk ke Google Apps Script (doPost)
 * 4. Menyimpan konfigurasi URL Web App Google Apps Script
 * ==============================================================================
 */

// URL Default (Dapat diperbarui langsung dari input pengaturan di admin.html)
const DEFAULT_GAS_API_URL = "https://script.google.com/macros/s/AKfycbz_sample_shinemart/exec";
const LOCAL_STORAGE_KEY = "shinemart_products_data";

/**
 * Utility helper untuk mengamankan string dari XSS saat diinjeksi ke innerHTML
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Otomatis mengonversi URL Google Drive standar / share link
 * menjadi Direct Image URL agar dapat dirender oleh tag <img> di browser.
 */
function formatGoogleDriveImageUrl(url) {
  if (!url || typeof url !== "string") return "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  const trimmed = url.trim();

  let match = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }

  match = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }

  match = trimmed.match(/drive\.google\.com\/uc\?.*id=([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1000`;
  }

  return trimmed;
}

let parsedExcelProducts = [];
let liveSupabaseProducts = [];
let selectedProductEditFile = null;
let selectedProductEditRawImage = null;
let selectedProductEditRawDataUrl = "";
let selectedProductEditHasExistingRibbon = false;
let editAutoRibbonManualOverride = false;
let processedProductEditBlob = null;
let editAutoRibbonRenderSeq = 0;

let adminSupabaseInstance = null;

// Konfigurasi Database Supabase
const DEFAULT_SUPABASE_URL = "https://amuqgtdyecgdxclqwanj.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_G-am3ojwBmpNqbZDi5qciA_6fn37rX9";

/**
 * Singleton Supabase Client khusus Admin
 * Otomatis menangani persistensi sesi login admin (JWT Token) di browser
 */
function getAdminSupabaseClient() {
  if (adminSupabaseInstance) return adminSupabaseInstance;

  const url = localStorage.getItem("shinemart_supabase_url") || DEFAULT_SUPABASE_URL;
  const key = localStorage.getItem("shinemart_supabase_anon_key") || DEFAULT_SUPABASE_ANON_KEY;

  if (typeof supabase !== "undefined" && url && key) {
    try {
      adminSupabaseInstance = supabase.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      return adminSupabaseInstance;
    } catch (e) {
      console.warn("Gagal inisialisasi Supabase:", e);
      return null;
    }
  }
  return null;
}

// Alias helper agar kompatibel di semua modul admin
function getSupabaseClient() {
  return getAdminSupabaseClient();
}

document.addEventListener("DOMContentLoaded", () => {
  initAdminSettings();
  setupAdminListeners();
  checkAdminAuth();

  // Dengarkan perubahan state auth Supabase
  const client = getAdminSupabaseClient();
  if (client && client.auth) {
    client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        checkAdminAuth();
      }
    });
  }
});

/**
 * Cek status autentikasi resmi Admin via Supabase Auth Session
 */
async function checkAdminAuth() {
  const loginOverlay = document.getElementById("loginOverlaySection");
  const mainContent = document.getElementById("adminMainContent");
  const logoutBtn = document.getElementById("adminLogoutBtn");
  const userBadge = document.getElementById("adminUserBadge");
  const userEmailEl = document.getElementById("adminUserEmail");

  const client = getAdminSupabaseClient();
  if (!client) {
    if (loginOverlay) loginOverlay.classList.remove("hidden");
    if (mainContent) mainContent.classList.add("hidden");
    if (logoutBtn) logoutBtn.classList.add("hidden");
    if (userBadge) userBadge.classList.add("hidden");
    return;
  }

  try {
    const { data: { session } } = await client.auth.getSession();

    if (session && session.user) {
      if (loginOverlay) loginOverlay.classList.add("hidden");
      if (mainContent) mainContent.classList.remove("hidden");
      if (logoutBtn) logoutBtn.classList.remove("hidden");
      if (userBadge) {
        userBadge.classList.remove("hidden");
        if (userEmailEl) userEmailEl.textContent = session.user.email || "Admin";
      }

      // Muat data live pesanan, produk, banner, dan seksi promosi
      loadAdminOrdersList();
      initAdminOrdersRealtime();
      loadStoreOperationalSettings();
      loadSupabaseProductsList();
      loadSupabaseBannersList();
      if (typeof loadMobileBannersList === "function") {
        loadMobileBannersList();
      }
      if (typeof loadSupabaseSectionsList === "function") {
        loadSupabaseSectionsList();
      }
      if (typeof loadMobileSectionsList === "function") {
        loadMobileSectionsList();
      }
      if (typeof syncAdminThemeBadgeOnly === "function") {
        syncAdminThemeBadgeOnly();
      }
    } else {
      if (loginOverlay) loginOverlay.classList.remove("hidden");
      if (mainContent) mainContent.classList.add("hidden");
      if (logoutBtn) logoutBtn.classList.add("hidden");
      if (userBadge) userBadge.classList.add("hidden");
    }
  } catch (err) {
    console.error("Gagal memeriksa sesi login Supabase:", err);
    if (loginOverlay) loginOverlay.classList.remove("hidden");
    if (mainContent) mainContent.classList.add("hidden");
    if (logoutBtn) logoutBtn.classList.add("hidden");
    if (userBadge) userBadge.classList.add("hidden");
  }
}

/**
 * Handler Submit Form Login via Supabase Auth
 */
async function handleAdminLogin(event) {
  event.preventDefault();
  const emailInput = document.getElementById("adminEmailInput");
  const passInput = document.getElementById("adminPasswordInput");
  const errorMsg = document.getElementById("loginErrorMsg");
  const errorText = document.getElementById("loginErrorText");
  const loginBtn = document.getElementById("adminLoginBtn");

  const email = emailInput ? emailInput.value.trim() : "";
  const password = passInput ? passInput.value.trim() : "";

  if (!email || !password) {
    if (errorText) errorText.textContent = "Email dan password wajib diisi!";
    if (errorMsg) errorMsg.classList.remove("hidden");
    return;
  }

  const client = getAdminSupabaseClient();
  if (!client) {
    if (errorText) errorText.textContent = "Koneksi Supabase belum terkonfigurasi.";
    if (errorMsg) errorMsg.classList.remove("hidden");
    return;
  }

  // Tampilkan indikator loading pada tombol login
  const originalBtnHtml = loginBtn ? loginBtn.innerHTML : "";
  if (loginBtn) {
    loginBtn.disabled = true;
    loginBtn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Memverifikasi...`;
  }
  if (errorMsg) errorMsg.classList.add("hidden");

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: email,
      password: password
    });

    if (error) {
      let friendlyMsg = "Email atau Password tidak cocok!";
      const errMsgLower = (error.message || "").toLowerCase();
      if (errMsgLower.includes("email not confirmed")) {
        friendlyMsg = "Email belum dikonfirmasi di Supabase. Anda dapat mematikan fitur 'Confirm email' di menu Auth Settings Supabase.";
      } else if (errMsgLower.includes("invalid login credentials")) {
        friendlyMsg = "Email atau Password salah! Periksa kembali akun di menu Authentication Supabase.";
      } else {
        friendlyMsg = error.message;
      }

      if (errorText) errorText.textContent = friendlyMsg;
      if (errorMsg) errorMsg.classList.remove("hidden");
      if (passInput) passInput.value = "";
    } else if (data && data.session) {
      if (errorMsg) errorMsg.classList.add("hidden");
      showAdminToast("Login berhasil! Selamat datang di Admin Panel.", "success");
      await checkAdminAuth();
    }
  } catch (err) {
    console.error("Kesalahan proses login Supabase:", err);
    if (errorText) errorText.textContent = `Gagal login: ${err.message}`;
    if (errorMsg) errorMsg.classList.remove("hidden");
  } finally {
    if (loginBtn) {
      loginBtn.disabled = false;
      loginBtn.innerHTML = originalBtnHtml;
    }
  }
}

/**
 * Handler Logout Admin via Supabase Auth
 */
async function handleAdminLogout() {
  if (confirm("Apakah Anda yakin ingin keluar dari Admin Panel?")) {
    const client = getAdminSupabaseClient();
    if (client) {
      try {
        await client.auth.signOut();
      } catch (err) {
        console.warn("Gagal sign out dari Supabase:", err);
      }
    }
    showAdminToast("Anda telah keluar dari sesi admin.", "info");
    await checkAdminAuth();
  }
}

/**
 * Toggle visibility password
 */
function togglePasswordVisibility() {
  const passInput = document.getElementById("adminPasswordInput");
  const icon = document.getElementById("passwordToggleIcon");
  if (!passInput) return;

  if (passInput.type === "password") {
    passInput.type = "text";
    if (icon) icon.className = "fas fa-eye-slash";
  } else {
    passInput.type = "password";
    if (icon) icon.className = "fas fa-eye";
  }
}

function initAdminSettings() {
  const sbUrlInput = document.getElementById("supabaseUrlInput");
  const sbKeyInput = document.getElementById("supabaseKeyInput");
  if (sbUrlInput) {
    sbUrlInput.value = localStorage.getItem("shinemart_supabase_url") || DEFAULT_SUPABASE_URL;
  }
  if (sbKeyInput) {
    sbKeyInput.value = localStorage.getItem("shinemart_supabase_anon_key") || DEFAULT_SUPABASE_ANON_KEY;
  }
}

function saveSupabaseConfig() {
  const urlInput = document.getElementById("supabaseUrlInput");
  const keyInput = document.getElementById("supabaseKeyInput");
  const url = urlInput ? urlInput.value.trim() : "";
  const key = keyInput ? keyInput.value.trim() : "";

  if (url && key) {
    localStorage.setItem("shinemart_supabase_url", url);
    localStorage.setItem("shinemart_supabase_anon_key", key);
    adminSupabaseInstance = null;
    showAdminToast("Kredensial Supabase berhasil disimpan!", "success");
    checkAdminAuth();
  } else {
    localStorage.removeItem("shinemart_supabase_url");
    localStorage.removeItem("shinemart_supabase_anon_key");
    adminSupabaseInstance = null;
    showAdminToast("Konfigurasi Supabase dihapus.", "info");
    checkAdminAuth();
  }
}

function setupAdminListeners() {
  const fileInput = document.getElementById("excelFileInput");
  if (fileInput) {
    fileInput.addEventListener("change", handleExcelFileSelect);
  }

  // Drag & drop box
  const dropZone = document.getElementById("excelDropZone");
  if (dropZone) {
    ["dragenter", "dragover"].forEach(eventName => {
      dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        dropZone.classList.add("border-[#38b6ff]", "bg-sky-50/50");
      }, false);
    });

    ["dragleave", "drop"].forEach(eventName => {
      dropZone.addEventListener(eventName, (e) => {
        e.preventDefault();
        dropZone.classList.remove("border-[#38b6ff]", "bg-sky-50/50");
      }, false);
    });

    dropZone.addEventListener("drop", (e) => {
      const dt = e.dataTransfer;
      const files = dt.files;
      if (files && files.length > 0) {
        processExcelBlob(files[0]);
      }
    }, false);
  }

  // Live search di daftar produk Supabase (Nama, Kategori, Barcode)
  const searchInput = document.getElementById("adminSearchInput");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      applyAdminProductsFilter();
    });
  }
}

function isDefaultProductImage(item) {
  const raw = String((item && (item.image_url || item.imageUrl)) || "").trim();
  if (!raw) return true;
  const lower = raw.toLowerCase();
  if (lower === "-" || lower === "null" || lower === "undefined") return true;
  if (lower.includes("photo-1542838132-92c53300491e")) return true;
  if (lower.includes("via.placeholder.com") || lower.includes("placehold.co")) return true;
  return false;
}

function updateAdminPhotoFilterCounts() {
  const allProducts = Array.isArray(liveSupabaseProducts) ? liveSupabaseProducts : [];
  const totalCount = allProducts.length;
  let defaultCount = 0;
  for (let i = 0; i < totalCount; i++) {
    if (isDefaultProductImage(allProducts[i])) defaultCount++;
  }
  const customCount = Math.max(0, totalCount - defaultCount);

  const selectEl = document.getElementById("adminPhotoFilter");
  const activeFilter = selectEl ? selectEl.value : "all";
  if (selectEl) {
    const optAll = selectEl.querySelector('option[value="all"]');
    const optDefault = selectEl.querySelector('option[value="default"]');
    const optCustom = selectEl.querySelector('option[value="custom"]');
    if (optAll) optAll.textContent = `Semua Foto (${totalCount})`;
    if (optDefault) optDefault.textContent = `Foto Default (${defaultCount})`;
    if (optCustom) optCustom.textContent = `Sudah Ada Foto (${customCount})`;

    selectEl.classList.remove(
      "bg-slate-50", "text-slate-700", "border-slate-200",
      "bg-amber-50", "text-amber-700", "border-amber-300",
      "bg-emerald-50", "text-emerald-700", "border-emerald-300"
    );
    if (activeFilter === "default") {
      selectEl.classList.add("bg-amber-50", "text-amber-700", "border-amber-300");
    } else if (activeFilter === "custom") {
      selectEl.classList.add("bg-emerald-50", "text-emerald-700", "border-emerald-300");
    } else {
      selectEl.classList.add("bg-slate-50", "text-slate-700", "border-slate-200");
    }
  }

  const quickBadge = document.getElementById("adminDefaultPhotoQuickBadge");
  const quickText = document.getElementById("adminDefaultPhotoCountText");
  if (quickBadge && quickText) {
    if (defaultCount > 0) {
      quickBadge.classList.remove("hidden");
      quickBadge.classList.add("inline-flex");
      quickText.textContent = `${defaultCount} foto default`;
      if (activeFilter === "default") {
        quickBadge.classList.remove("bg-amber-50", "text-amber-700", "border-amber-200");
        quickBadge.classList.add("bg-amber-500", "text-white", "border-amber-600");
      } else {
        quickBadge.classList.remove("bg-amber-500", "text-white", "border-amber-600");
        quickBadge.classList.add("bg-amber-50", "text-amber-700", "border-amber-200");
      }
    } else {
      quickBadge.classList.add("hidden");
      quickBadge.classList.remove("inline-flex");
    }
  }
}

function applyAdminProductsFilter() {
  const allProducts = Array.isArray(liveSupabaseProducts) ? liveSupabaseProducts : [];
  const searchInput = document.getElementById("adminSearchInput");
  const selectEl = document.getElementById("adminPhotoFilter");
  const countBadge = document.getElementById("supabaseProductCount");

  const q = searchInput ? searchInput.value.toLowerCase().trim() : "";
  const photoFilter = selectEl ? selectEl.value : "all";

  const filtered = allProducts.filter((p) => {
    const matchesQuery = !q ||
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q)) ||
      (p.barcode && String(p.barcode).toLowerCase().includes(q));
    if (!matchesQuery) return false;

    if (photoFilter === "default") return isDefaultProductImage(p);
    if (photoFilter === "custom") return !isDefaultProductImage(p);
    return true;
  });

  updateAdminPhotoFilterCounts();
  renderSupabaseProductsTable(filtered);

  if (countBadge) {
    if (q || photoFilter !== "all") {
      countBadge.textContent = `${filtered.length} dari ${allProducts.length} produk`;
    } else {
      countBadge.textContent = `${allProducts.length} produk`;
    }
  }
}

function toggleAdminDefaultPhotoFilter() {
  const selectEl = document.getElementById("adminPhotoFilter");
  if (!selectEl) return;
  selectEl.value = selectEl.value === "default" ? "all" : "default";
  applyAdminProductsFilter();
}

function cleanBarcodeValue(rawVal) {
  if (rawVal === null || rawVal === undefined) return "";
  let s = String(rawVal).trim();
  if (!s || s === "-" || s === "0") return "";
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, "");
  return s;
}

function mapExcelRowToProduct(row, idx) {
  const name = row["Nama Produk"] || row["nama"] || row["name"] || row["Nama"] || `Produk ${idx + 1}`;
  const price = Number(row["Harga"] || row["Harga Jual"] || row["Harga Promo"] || row["price"] || row["harga"] || 0);
  const category = String(row["Kategori"] || row["category"] || "sembako").toLowerCase().trim();
  const imageUrl = row["Gambar URL"] || row["URL Foto"] || row["imageUrl"] || row["image"] || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  const unit = String(row["Satuan"] || row["unit"] || "PCS").trim();
  const stock = row["Stok"] || row["stock"] || "Ready";
  const barcode = cleanBarcodeValue(row["Barcode"] || row["barcode"] || row["EAN"] || row["ean"]);
  const rowId = Number(row["ID"] || row["id"] || row["No"] || row["no"]);
  const productId = !isNaN(rowId) && rowId > 0 ? rowId : (Date.now() + idx + 1);

  return {
    id: productId,
    name: String(name).trim(),
    price: price,
    category: category,
    imageUrl: formatGoogleDriveImageUrl(imageUrl),
    stock: String(stock),
    unit: unit,
    barcode: barcode
  };
}

function handleExcelFileSelect(event) {
  const file = event.target.files[0];
  if (file) {
    processExcelBlob(file);
  }
}

/**
 * Membaca dan mem-parse file Excel/CSV via SheetJS
 */
function processExcelBlob(file) {
  if (typeof XLSX === "undefined") {
    alert("Library SheetJS sedang dimuat. Pastikan koneksi internet stabil.");
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

      if (!rawRows || rawRows.length === 0) {
        alert("File Excel kosong atau data tidak ditemukan.");
        return;
      }

      // Mapping kolom via helper terpadu
      parsedExcelProducts = rawRows.map(mapExcelRowToProduct).filter(p => p.name && p.price > 0);

      renderPreviewTable(parsedExcelProducts, file.name);
    } catch (err) {
      console.error("Gagal membaca Excel/CSV:", err);
      // Fallback: Coba baca sebagai text / binary string jika format CSV/text
      tryFallbackTextRead(file);
    }
  };

  reader.readAsArrayBuffer(file);
}

/**
 * Fallback pembacaan jika file berformat CSV / teks murni
 */
function tryFallbackTextRead(file) {
  const textReader = new FileReader();
  textReader.onload = function(e) {
    try {
      const textContent = e.target.result;
      const workbook = XLSX.read(textContent, { type: "string" });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

      if (rawRows && rawRows.length > 0) {
        parsedExcelProducts = rawRows.map(mapExcelRowToProduct).filter(p => p.name && p.price > 0);

        renderPreviewTable(parsedExcelProducts, file.name);
        return;
      }
      throw new Error("Empty rows");
    } catch (fallbackErr) {
      console.error("Fallback error:", fallbackErr);
      alert("Format file Excel/CSV tidak dapat dibaca. Pastikan file berformat .xlsx, .xls, atau .csv dengan kolom: Nama Produk, Harga, Kategori, Satuan, Stok.");
    }
  };
  textReader.readAsText(file);
}

/**
 * Modal Paste CSV / Text Handlers
 */
function openPasteModal() {
  const modal = document.getElementById("pasteModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    const input = document.getElementById("pasteTextInput");
    if (input) input.focus();
  }
}

function closePasteModal() {
  const modal = document.getElementById("pasteModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function processPastedText() {
  const input = document.getElementById("pasteTextInput");
  if (!input || !input.value.trim()) {
    alert("Silakan tempel teks CSV/Excel terlebih dahulu.");
    return;
  }

  try {
    const textContent = input.value.trim();
    const workbook = XLSX.read(textContent, { type: "string" });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

    if (!rawRows || rawRows.length === 0) {
      alert("Teks tidak dapat dibaca atau kolom tidak sesuai.");
      return;
    }

    parsedExcelProducts = rawRows.map(mapExcelRowToProduct).filter(p => p.name && p.price > 0);

    closePasteModal();
    renderPreviewTable(parsedExcelProducts, "Data Tempel CSV");
    showAdminToast(`Berhasil membaca ${parsedExcelProducts.length} baris produk!`, "success");

  } catch (err) {
    console.error("Gagal memproses teks:", err);
    alert("Gagal membaca teks. Pastikan baris pertama berisi nama kolom (Nama Produk,Harga,Kategori,Gambar URL,Satuan,Stok).");
  }
}

/**
 * Menampilkan preview tabel data sebelum di-upload
 */
function renderPreviewTable(products, fileName) {
  const previewSection = document.getElementById("previewSection");
  const tableBody = document.getElementById("previewTableBody");
  const countBadge = document.getElementById("previewCountBadge");
  const fileNameBadge = document.getElementById("previewFileName");
  const uploadBtn = document.getElementById("btnUploadToSheets");

  if (!previewSection || !tableBody) return;

  if (products.length === 0) {
    alert("Tidak ada baris data yang valid (Nama Produk wajib diisi dan Harga > 0).");
    previewSection.classList.add("hidden");
    if (uploadBtn) uploadBtn.disabled = true;
    return;
  }

  if (countBadge) countBadge.textContent = `${products.length} produk siap diunggah`;
  if (fileNameBadge) fileNameBadge.textContent = fileName || "File Excel";

  tableBody.innerHTML = products.map((item, index) => `
    <tr class="border-b border-slate-100 hover:bg-sky-50/50 transition text-xs">
      <td class="py-2.5 px-3 text-slate-400 font-mono">${index + 1}</td>
      <td class="py-2.5 px-3">
        <div class="flex items-center gap-2">
          <img src="${item.imageUrl}" alt="${item.name}" class="w-8 h-8 rounded-lg object-cover border border-slate-200" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
          <span class="font-bold text-slate-800">${item.name}</span>
        </div>
      </td>
      <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600">${escapeHtml(item.barcode || "-")}</td>
      <td class="py-2.5 px-3">
        <span class="capitalize font-semibold text-[#0077d6] bg-sky-50 px-2 py-0.5 rounded text-[11px]">${item.category}</span>
      </td>
      <td class="py-2.5 px-3 font-extrabold text-[#0077d6]">${formatRupiah(item.price)}</td>
      <td class="py-2.5 px-3 text-slate-500">${item.unit}</td>
      <td class="py-2.5 px-3">
        <span class="bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded-full text-[10px]">${item.stock}</span>
      </td>
    </tr>
  `).join("");

  previewSection.classList.remove("hidden");
  if (uploadBtn) uploadBtn.disabled = false;

  // Scroll ke preview
  previewSection.scrollIntoView({ behavior: "smooth" });
}

/**
 * Mengirim array produk hasil parsing Excel langsung ke Supabase
 */
async function uploadToSupabaseDatabase() {
  if (parsedExcelProducts.length === 0) {
    showAdminToast("Tidak ada produk untuk diunggah!", "info");
    return;
  }

  const uploadBtn = document.getElementById("btnUploadToSheets");
  const originalHtml = uploadBtn ? uploadBtn.innerHTML : "";
  const uploadMode = document.querySelector('input[name="uploadMode"]:checked')?.value || "append";

  if (uploadBtn) {
    uploadBtn.disabled = true;
    uploadBtn.innerHTML = `<i class="fas fa-spinner fa-spin mr-2"></i> Mengunggah ke Supabase...`;
  }

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    showAdminToast("Client Supabase belum siap. Periksa Project URL & Key!", "error");
    if (uploadBtn) {
      uploadBtn.disabled = false;
      uploadBtn.innerHTML = originalHtml;
    }
    return;
  }

  try {
    if (uploadMode === "replace") {
      // Hapus data lama jika mode replace
      const { error: delError } = await supabaseClient.from("products").delete().neq("id", 0);
      if (delError) console.warn("Peringatan saat menghapus produk lama:", delError);
    }

    // Format data untuk Supabase (sertakan barcode jika ada atau kolom sudah tersedia)
    const hasBarcodeCol = liveSupabaseProducts.some(p => Object.prototype.hasOwnProperty.call(p || {}, "barcode"));
    const sbPayload = parsedExcelProducts.map(p => {
      const row = {
        id: p.id,
        name: p.name,
        price: Number(p.price) || 0,
        category: p.category,
        image_url: p.imageUrl,
        stock: p.stock,
        unit: p.unit
      };
      if (p.barcode || hasBarcodeCol) {
        row.barcode = p.barcode || "";
      }
      return row;
    });

    const { data, error } = await supabaseClient.from("products").upsert(sbPayload);

    if (error) {
      throw error;
    }

    // Update offline cache
    let currentLocal = [];
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (stored) {
      try { currentLocal = JSON.parse(stored); } catch (e) { currentLocal = []; }
    }

    if (uploadMode === "replace") {
      currentLocal = [...parsedExcelProducts];
    } else {
      currentLocal = [...parsedExcelProducts, ...currentLocal];
    }
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(currentLocal));

    showAdminToast(`Sukses! ${parsedExcelProducts.length} produk tersimpan langsung di Supabase!`, "success");

    // Sembunyikan preview upload dan reload list produk aktif
    const previewSection = document.getElementById("previewSection");
    if (previewSection) previewSection.classList.add("hidden");
    parsedExcelProducts = [];

    // Reset file input
    const fileInput = document.getElementById("excelFileInput");
    if (fileInput) fileInput.value = "";

    // Refresh daftar produk di bawah
    loadSupabaseProductsList();

  } catch (err) {
    console.error("Gagal upload ke Supabase:", err);
    showAdminToast(`Gagal upload: ${err.message || 'Periksa koneksi Supabase'}`, "error");
  } finally {
    if (uploadBtn) {
      uploadBtn.disabled = false;
      uploadBtn.innerHTML = originalHtml;
    }
  }
}

// Backward compatibility alias
const uploadToGoogleSheets = uploadToSupabaseDatabase;

/**
 * Memuat seluruh daftar produk live dari database Supabase
 */
async function loadSupabaseProductsList() {
  const tbody = document.getElementById("supabaseProductsTableBody");
  const countBadge = document.getElementById("supabaseProductCount");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="8" class="text-center py-8 text-xs text-slate-400">
        <i class="fas fa-spinner fa-spin mr-1.5"></i> Mengambil data dari Supabase...
      </td>
    </tr>
  `;

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="text-center py-6 text-xs text-pink-500 font-bold">
          Kredensial Supabase belum terkonfigurasi.
        </td>
      </tr>
    `;
    return;
  }

  try {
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

    liveSupabaseProducts = allData || [];
    await autoRevertExpiredPromosInSupabase();
    applyAdminProductsFilter();
    renderPromoMonitoringSection();
    startPromoExpirationWatcher();

  } catch (err) {
    console.warn("Gagal memuat list produk dari Supabase:", err);
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="text-center py-6 text-xs text-slate-500">
          Belum dapat terhubung ke tabel Supabase. Pastikan tabel <code class="bg-slate-100 px-1 py-0.5 rounded">products</code> telah dibuat.
        </td>
      </tr>
    `;
  }
}

/**
 * Parse tanggal/jam lokal promo (format YYYY-MM-DD atau YYYY-MM-DDTHH:MM)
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
  const dt = new Date(year, month, day, hour, minute, isEnd ? 59 : 0, isEnd ? 999 : 0);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

/**
 * Ekstraksi metadata lengkap promo (aktif / terjadwal / kadaluarsa) untuk monitoring admin
 */
function parsePromoMeta(stockStr) {
  if (!stockStr || typeof stockStr !== "string") {
    return { cleanStock: stockStr || "Ready", promo: null, status: "none", startAt: "", endAt: "", startMs: null, endMs: null };
  }
  const match = stockStr.match(/\[PROMO:([a-z0-9_]+):?([0-9.]*)(?:\|([^~\]]*)~([^\]]*))?\]/i);
  if (!match) {
    return { cleanStock: stockStr.trim() || "Ready", promo: null, status: "none", startAt: "", endAt: "", startMs: null, endMs: null };
  }

  const type = match[1].toLowerCase();
  const value = Number(match[2]) || 0;
  const startAt = (match[3] || "").trim();
  const endAt = (match[4] || "").trim();
  const startMs = parsePromoDateBoundary(startAt, false);
  const endMs = parsePromoDateBoundary(endAt, true);
  const cleanStock = stockStr.replace(match[0], "").trim() || "Ready";
  const now = Date.now();

  let status = "active";
  if (endMs !== null && now > endMs) {
    status = "expired";
  } else if (startMs !== null && now < startMs) {
    status = "scheduled";
  }

  return {
    cleanStock,
    status,
    startAt,
    endAt,
    startMs,
    endMs,
    promo: { type, value, startAt, endAt }
  };
}

/**
 * Ekstraksi promo yang sedang AKTIF saat ini (otomatis null jika belum mulai atau sudah berakhir)
 */
function parsePromo(stockStr) {
  const meta = parsePromoMeta(stockStr);
  return {
    cleanStock: meta.cleanStock,
    promo: meta.status === "active" ? meta.promo : null
  };
}

/**
 * Bangun string stock + tag [PROMO:...] secara seragam
 */
function buildPromoStockString(cleanStock, promoType, promoValue, startAtStr = "", endAtStr = "") {
  const base = String(cleanStock || "Ready").trim() || "Ready";
  const s = String(startAtStr || "").trim();
  const e = String(endAtStr || "").trim();
  const periodSuffix = (s || e) ? `|${s}~${e}` : "";

  if (promoType === "percent" && Number(promoValue) > 0) {
    const pct = Math.min(Math.max(Math.round(Number(promoValue)), 1), 99);
    return `${base} [PROMO:percent:${pct}${periodSuffix}]`;
  }
  if (promoType === "nominal" && Number(promoValue) > 0) {
    const nom = Math.max(0, Math.round(Number(promoValue)));
    return `${base} [PROMO:nominal:${nom}${periodSuffix}]`;
  }
  if (promoType === "b1g1") {
    return `${base} [PROMO:b1g1:1${periodSuffix}]`;
  }
  return base;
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
    label: label
  };
}

/**
 * Render tabel produk live Supabase
 */
function renderSupabaseProductsTable(items) {
  const tbody = document.getElementById("supabaseProductsTableBody");
  if (!tbody) return;

  if (items.length === 0) {
    const hasProducts = Array.isArray(liveSupabaseProducts) && liveSupabaseProducts.length > 0;
    const emptyMsg = hasProducts
      ? "Tidak ada produk yang cocok dengan filter atau kata kunci pencarian saat ini."
      : "Belum ada produk di database Supabase. Silakan unggah produk melalui file Excel di atas.";
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="text-center py-8 text-xs text-slate-400">
          ${emptyMsg}
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = items.map((item, idx) => {
    const imgUrl = formatGoogleDriveImageUrl(item.image_url || item.imageUrl);
    const isDefaultImg = isDefaultProductImage(item);
    const cleanStock = String(item.stock || "").replace(/\[PROMO:[^\]]*\]/gi, "").trim() || "Ready";
    const priceHtml = `<div class="font-extrabold text-[#0077d6]">${formatRupiah(item.price)}</div>`;

    return `
      <tr class="hover:bg-sky-50/40 border-b border-slate-100 transition text-xs">
        <td class="py-3 px-3 font-mono text-slate-400 text-center">${idx + 1}</td>
        <td class="py-3 px-3">
          <div onclick="openProductImageModal('${imgUrl.replace(/'/g, "\\'")}', '${item.name.replace(/'/g, "\\'")}', '${(item.category || 'sembako').replace(/'/g, "\\'")}')"
            class="w-16 h-16 rounded-2xl bg-white border ${isDefaultImg ? 'border-amber-300' : 'border-slate-200'} overflow-hidden flex items-center justify-center shrink-0 cursor-pointer relative group shadow-sm hover:border-[#38b6ff] transition"
            title="${isDefaultImg ? 'Foto masih default — klik untuk memperbesar atau Edit untuk ganti foto' : 'Klik untuk melihat foto lebih jelas & besar'}">
            <img src="${imgUrl}" alt="${item.name}" class="w-full h-full object-contain p-1.5 transition-transform duration-200 group-hover:scale-110" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
            ${isDefaultImg ? `<span class="absolute bottom-0.5 inset-x-0.5 text-center bg-amber-500/90 text-white text-[8px] font-black uppercase tracking-wide py-0.5 rounded-b-xl leading-none pointer-events-none">Default</span>` : ""}
            <div class="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition text-xs font-bold rounded-2xl">
              <i class="fas fa-search-plus"></i>
            </div>
          </div>
        </td>
        <td class="py-3 px-3">
          <div class="font-bold text-slate-800 text-xs md:text-sm">${item.name}</div>
          <span class="text-[10px] text-slate-400 font-mono">ID: ${item.id}</span>
        </td>
        <td class="py-3 px-3 whitespace-nowrap">
          ${item.barcode
            ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono font-bold text-[11px] border border-slate-200"><i class="fas fa-barcode text-[#0077d6] text-[10px]"></i>${escapeHtml(item.barcode)}</span>`
            : `<span class="text-[10px] text-slate-300 italic">-</span>`}
        </td>
        <td class="py-3 px-3">
          <span class="capitalize font-semibold text-[#0077d6] bg-sky-50 px-2 py-0.5 rounded text-[11px]">${item.category || 'sembako'}</span>
        </td>
        <td class="py-3 px-3">${priceHtml}</td>
        <td class="py-3 px-3 text-slate-500">${item.unit || '1 Pcs'}</td>
        <td class="py-3 px-3">
          <span class="bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded-full text-[10px]">${cleanStock}</span>
        </td>
        <td class="py-3 px-3 text-center">
          <label class="relative inline-flex items-center cursor-pointer" title="${item.is_active !== false ? 'Produk Tayang di Mobile App (Klik untuk sembunyikan)' : 'Produk Disembunyikan dari App (Klik untuk tayangkan)'}">
            <input type="checkbox" ${item.is_active !== false ? 'checked' : ''} onchange="toggleProductActiveStatus('${item.id}', this.checked)" class="sr-only peer">
            <div class="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-500"></div>
          </label>
        </td>
        <td class="py-3 px-3 text-center">
          <div class="flex items-center justify-center gap-1.5">
            <button onclick="openEditProductModal('${item.id}')"
              class="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-[#38b6ff] text-[#0077d6] hover:text-white transition font-bold text-xs"
              title="Edit Produk">
              <i class="fas fa-edit mr-1"></i> Edit
            </button>
            <button onclick="deleteProductFromSupabase('${item.id}', '${item.name.replace(/'/g, "\\'")}')"
              class="px-2.5 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-500 text-pink-600 hover:text-white transition font-bold text-xs"
              title="Hapus Produk dari Supabase">
              <i class="fas fa-trash-alt mr-1"></i> Hapus
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

/**
 * Handle perubahan jenis promo pada dropdown edit produk
 */
function handlePromoTypeChange() {
  const type = document.getElementById("editProductPromoType")?.value || "none";
  const valWrapper = document.getElementById("promoValueWrapper");
  const valLabel = document.getElementById("promoValueLabel");
  const valUnit = document.getElementById("promoValueUnit");
  const valInput = document.getElementById("editProductPromoValue");
  const summaryBox = document.getElementById("promoSummaryBox");
  const b1g1Notice = document.getElementById("promoB1G1Notice");
  const periodWrapper = document.getElementById("editPromoPeriodWrapper");

  if (type === "none") {
    if (valWrapper) valWrapper.classList.add("hidden");
    if (summaryBox) summaryBox.classList.add("hidden");
    if (b1g1Notice) b1g1Notice.classList.add("hidden");
    if (periodWrapper) periodWrapper.classList.add("hidden");
    if (valInput) {
      valInput.min = "0";
      valInput.step = "any";
      valInput.removeAttribute("max");
    }
    return;
  }

  if (summaryBox) summaryBox.classList.remove("hidden");
  if (periodWrapper) periodWrapper.classList.remove("hidden");

  if (type === "percent") {
    if (valWrapper) valWrapper.classList.remove("hidden");
    if (valLabel) valLabel.textContent = "Besar Diskon (%)";
    if (valUnit) valUnit.textContent = "%";
    if (valInput) {
      valInput.placeholder = "20";
      valInput.min = "1";
      valInput.max = "99";
      valInput.step = "1";
    }
    if (b1g1Notice) b1g1Notice.classList.add("hidden");
  } else if (type === "nominal") {
    if (valWrapper) valWrapper.classList.remove("hidden");
    if (valLabel) valLabel.textContent = "Nominal Potongan (Rp)";
    if (valUnit) valUnit.textContent = "Rp";
    if (valInput) {
      valInput.placeholder = "5000";
      valInput.removeAttribute("max");
      valInput.min = "0";
      valInput.step = "any";
    }
    if (b1g1Notice) b1g1Notice.classList.add("hidden");
  } else if (type === "b1g1") {
    if (valWrapper) valWrapper.classList.add("hidden");
    if (b1g1Notice) b1g1Notice.classList.remove("hidden");
    if (valInput) {
      valInput.min = "0";
      valInput.step = "any";
      valInput.removeAttribute("max");
    }
  }

  updatePromoCalculationPreview();
}

/**
 * Live kalkulasi harga promo pada modal edit produk
 */
function updatePromoCalculationPreview() {
  const price = Number(document.getElementById("editProductPrice")?.value) || 0;
  const type = document.getElementById("editProductPromoType")?.value || "none";
  const val = Number(document.getElementById("editProductPromoValue")?.value) || 0;

  const summaryBox = document.getElementById("promoSummaryBox");
  if (!summaryBox) return;

  if (type === "none") {
    summaryBox.classList.add("hidden");
    return;
  }
  summaryBox.classList.remove("hidden");

  const details = getPromoDetails(price, { type, value: val });

  const origEl = document.getElementById("promoOriginalPricePreview");
  const discLabel = document.getElementById("promoDiscountLabelPreview");
  const discEl = document.getElementById("promoDiscountAmountPreview");
  const finalEl = document.getElementById("promoFinalPricePreview");

  if (origEl) origEl.textContent = formatRupiah(details.originalPrice);
  if (finalEl) finalEl.textContent = formatRupiah(details.finalPrice);

  if (type === "b1g1") {
    if (discLabel) discLabel.textContent = "Bonus Tambahan:";
    if (discEl) discEl.textContent = "+1 Pcs Gratis (Total 2 Pcs)";
  } else {
    if (discLabel) discLabel.textContent = "Potongan Diskon:";
    if (discEl) discEl.textContent = `-${formatRupiah(details.discountAmount)}`;
  }
}

/**
 * Buka modal edit produk dan populate nilai input
 */
function openEditProductModal(productId) {
  const product = liveSupabaseProducts.find(p => String(p.id) === String(productId));
  if (!product) {
    showAdminToast("Data produk tidak ditemukan!", "error");
    return;
  }

  // Reset file upload & auto-ribbon state
  selectedProductEditFile = null;
  resetEditAutoRibbonState();
  const fileInput = document.getElementById("editProductImageFile");
  if (fileInput) fileInput.value = "";
  const fileLabel = document.getElementById("editProductImageFileLabel");
  if (fileLabel) fileLabel.textContent = "Pilih & Upload File Foto ke Supabase Storage";

  const idInput = document.getElementById("editProductId");
  const nameInput = document.getElementById("editProductName");
  const catInput = document.getElementById("editProductCategory");
  const priceInput = document.getElementById("editProductPrice");
  const unitInput = document.getElementById("editProductUnit");
  const stockInput = document.getElementById("editProductStock");
  const imgInput = document.getElementById("editProductImageUrl");
  const imgPreview = document.getElementById("editImagePreview");
  const promoTypeSelect = document.getElementById("editProductPromoType");
  const promoValueInput = document.getElementById("editProductPromoValue");

  if (idInput) idInput.value = product.id;
  if (nameInput) nameInput.value = product.name || "";
  
  if (catInput) {
    const options = Array.from(catInput.options);
    const prodCatLower = (product.category || "").toLowerCase().trim();
    const matched = options.find(o => o.value.toLowerCase().trim() === prodCatLower);
    if (matched) {
      catInput.value = matched.value;
    } else {
      catInput.value = product.category || "Sembako";
    }
  }

  if (priceInput) priceInput.value = product.price || 0;
  if (unitInput) unitInput.value = product.unit || "";
  const barcodeInput = document.getElementById("editProductBarcode");
  if (barcodeInput) barcodeInput.value = cleanBarcodeValue(product.barcode);
  
  // Parse info promo (termasuk jadwal aktif/terjadwal) yang tersimpan di field stock
  const promoMeta = parsePromoMeta(product.stock);
  const activeOrSched = promoMeta.status !== "expired" && promoMeta.promo ? promoMeta.promo : null;
  if (stockInput) stockInput.value = promoMeta.cleanStock || "Ready";

  if (promoTypeSelect) {
    promoTypeSelect.value = activeOrSched ? activeOrSched.type : "none";
  }
  if (promoValueInput) {
    promoValueInput.value = activeOrSched && activeOrSched.value ? activeOrSched.value : "";
  }

  const hasPeriodEl = document.getElementById("editPromoHasPeriod");
  const startEl = document.getElementById("editProductPromoStart");
  const endEl = document.getElementById("editProductPromoEnd");
  const hasSavedPeriod = Boolean(activeOrSched && (activeOrSched.startAt || activeOrSched.endAt));
  if (hasPeriodEl) hasPeriodEl.checked = hasSavedPeriod;
  if (startEl) startEl.value = activeOrSched?.startAt || formatDateTimeLocalValue(new Date());
  if (endEl) {
    const plus7 = new Date();
    plus7.setDate(plus7.getDate() + 7);
    plus7.setHours(23, 59, 0, 0);
    endEl.value = activeOrSched?.endAt || formatDateTimeLocalValue(plus7);
  }
  handleEditPromoPeriodToggle();
  
  const currentImg = product.image_url || product.imageUrl || "";
  if (imgInput) imgInput.value = currentImg;
  updateEditImagePreview(currentImg);

  handlePromoTypeChange();
  updatePromoCalculationPreview();

  const modal = document.getElementById("editProductModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

/**
 * Tutup modal edit produk
 */
function closeEditProductModal() {
  selectedProductEditFile = null;
  resetEditAutoRibbonState();
  const modal = document.getElementById("editProductModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

/**
 * Reset seluruh state fitur Auto Tambah Pita Bawah Shinemart
 */
function resetEditAutoRibbonState() {
  selectedProductEditRawImage = null;
  selectedProductEditRawDataUrl = "";
  selectedProductEditHasExistingRibbon = false;
  editAutoRibbonManualOverride = false;
  processedProductEditBlob = null;
  editAutoRibbonRenderSeq++;

  const box = document.getElementById("editAutoRibbonBox");
  const toggle = document.getElementById("editAutoRibbonEnabled");
  const inputsWrap = document.getElementById("editAutoRibbonInputs");
  const nameEl = document.getElementById("editAutoRibbonName");
  const sizeEl = document.getElementById("editAutoRibbonSize");
  const statusEl = document.getElementById("editAutoRibbonStatus");

  if (box) box.classList.add("hidden");
  const sqlAlert = document.getElementById("editStorageSqlAlert");
  if (sqlAlert) sqlAlert.classList.add("hidden");
  if (toggle) toggle.checked = true;
  if (inputsWrap) inputsWrap.classList.remove("opacity-50", "pointer-events-none");
  if (nameEl) nameEl.value = "";
  if (sizeEl) sizeEl.value = "";
  if (statusEl) {
    statusEl.textContent = "Foto polos terdeteksi";
    statusEl.className = "text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-[#0077d6] border border-sky-200";
  }
}

/**
 * Pisahkan nama produk & ukuran/berat untuk pita bawah biru-pink Shinemart
 */
function parseShinemartRibbonText(rawName, rawUnit) {
  const cleanedName = String(rawName || "")
    .replace(/\(\s*\*\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const unitSizeRegex = /(?:\(\s*)?(\d+(?:[.,]\d+)?\s*(?:kg|gr|gram|g|mg|ml|l|liter|ltr|pcs|pc|pack|pak|sachet|sct|bks|bungkus|btl|botol|kaleng|klg|dus|box|sak|renceng|rcg|roll|lembar|lbr|sheets?))(?:\s*\))?$/i;
  const match = cleanedName.match(unitSizeRegex);

  if (match) {
    const sizeText = match[1].replace(/\s+/g, "").toUpperCase();
    const before = cleanedName.slice(0, match.index).replace(/[-/,:;\s]+$/g, "").trim();
    return {
      titleText: (before || cleanedName).toUpperCase(),
      sizeText
    };
  }

  const unitCleaned = String(rawUnit || "").replace(/\s+/g, " ").trim();
  return {
    titleText: cleanedName.toUpperCase(),
    sizeText: unitCleaned ? unitCleaned.toUpperCase() : ""
  };
}

/**
 * Deteksi apakah foto yang dipilih sudah memiliki pita biru/pink Shinemart di 20% area bawah
 */
function detectExistingBottomRibbon(img) {
  try {
    const origW = img.naturalWidth || img.width;
    const origH = img.naturalHeight || img.height;
    if (!origW || !origH) return false;

    const scale = Math.min(1, 400 / Math.max(origW, origH));
    const w = Math.max(10, Math.round(origW * scale));
    const h = Math.max(10, Math.round(origH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const data = ctx.getImageData(0, 0, w, h).data;
    const sampleXs = [
      Math.floor(w * 0.03),
      Math.floor(w * 0.15),
      Math.floor(w * 0.5),
      Math.floor(w * 0.85),
      Math.floor(w * 0.97)
    ];

    let matchedRows = 0;
    for (let y = h - 1; y >= Math.floor(h * 0.80); y--) {
      let bluePinkHits = 0;
      for (const x of sampleXs) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if ((b > 200 && g > 130 && r < 130) || (r > 200 && b > 140 && g < 160)) {
          bluePinkHits++;
        }
      }
      if (bluePinkHits >= 2) {
        matchedRows++;
      }
    }

    return matchedRows >= Math.max(4, Math.floor(h * 0.03));
  } catch (e) {
    console.warn("Deteksi pita bawah gagal:", e);
    return false;
  }
}

/**
 * Helper membungkus teks panjang maksimal 2 baris di pita biru
 */
function wrapCanvasRibbonLines(ctx, text, maxWidth) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [words.join(" ")];

  let bestSplit = [words.join(" ")];
  let bestDiff = Infinity;

  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).join(" ");
    const l2 = words.slice(i).join(" ");
    const w1 = ctx.measureText(l1).width;
    const w2 = ctx.measureText(l2).width;
    if (w1 <= maxWidth && w2 <= maxWidth) {
      const diff = Math.abs(w1 - w2);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestSplit = [l1, l2];
      }
    }
  }

  if (bestSplit.length === 2) return bestSplit;

  // Fallback split tengah jika masih melebihi batas
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(" "), words.slice(mid).join(" ")];
}

/**
 * Render kanvas persegi 1:1 (1000x1000) dengan latar putih bersih + pita bawah biru-pink Shinemart
 */
async function renderShinemartRibbonCanvas(img, titleText, sizeText) {
  if (document.fonts && typeof document.fonts.load === "function") {
    await Promise.race([
      document.fonts.load('400 48px "Alfa Slab One"'),
      new Promise((resolve) => setTimeout(resolve, 1200))
    ]).catch(() => {});
  }

  const size = 1000;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  // Background putih bersih
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);

  // Gambar produk di area aman (no-crop 1:1, menyisakan ruang putih bersih di atas tab pink y=874)
  const imgW = img.naturalWidth || img.width || 1;
  const imgH = img.naturalHeight || img.height || 1;
  const padX = 60;
  const padTop = 55;
  const maxW = size - padX * 2;
  const maxH = 835 - padTop;
  const scale = Math.min(maxW / imgW, maxH / imgH);
  const drawW = Math.round(imgW * scale);
  const drawH = Math.round(imgH * scale);
  const dx = Math.round((size - drawW) / 2);
  const dy = Math.round(padTop + (maxH - drawH) / 2);
  ctx.drawImage(img, dx, dy, drawW, drawH);

  const cleanTitle = String(titleText || "").trim().toUpperCase();
  const cleanSize = String(sizeText || "").trim().toUpperCase();
  const fontFamily = '"Alfa Slab One", "Lilita One", "Arial Black", sans-serif';

  // Pita bawah Biru Cyan (#38b6ff)
  const barTop = 892;
  const barRadius = 22;
  ctx.fillStyle = "#38b6ff";
  ctx.beginPath();
  ctx.moveTo(0, barTop + barRadius);
  ctx.quadraticCurveTo(0, barTop, barRadius, barTop);
  ctx.lineTo(size, barTop);
  ctx.lineTo(size, size);
  ctx.lineTo(0, size);
  ctx.closePath();
  ctx.fill();

  // Tab miring Pink (#ff66c4) jika ukuran/berat tersedia
  let tabBottomX = size;
  if (cleanSize) {
    ctx.font = `400 48px ${fontFamily}`;
    const measuredSizeW = ctx.measureText(cleanSize).width;
    const tabWidth = Math.min(320, Math.max(235, Math.round(measuredSizeW + 84)));
    const tabTopX = size - tabWidth;
    const slant = 52;
    tabBottomX = tabTopX - slant;
    const tabTopY = 874;
    const tabR = 24;
    const slopeLen = Math.hypot(slant, size - tabTopY);
    const rx = (slant / slopeLen) * tabR;
    const ry = ((size - tabTopY) / slopeLen) * tabR;

    ctx.fillStyle = "#ff66c4";
    ctx.beginPath();
    ctx.moveTo(size, tabTopY);
    ctx.lineTo(tabTopX + tabR, tabTopY);
    ctx.quadraticCurveTo(tabTopX, tabTopY, tabTopX - rx, tabTopY + ry);
    ctx.lineTo(tabBottomX, size);
    ctx.lineTo(size, size);
    ctx.closePath();
    ctx.fill();

    // Teks ukuran di dalam tab pink
    let sizeFont = 48;
    const maxTabTextW = tabWidth - 46;
    while (sizeFont > 26) {
      ctx.font = `400 ${sizeFont}px ${fontFamily}`;
      if (ctx.measureText(cleanSize).width <= maxTabTextW) break;
      sizeFont -= 2;
    }
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tabCenterX = size - (tabWidth + slant * 0.45) / 2;
    ctx.fillText(cleanSize, tabCenterX, 942, maxTabTextW);
  }

  // Teks nama produk di dalam pita biru
  if (cleanTitle) {
    const leftPad = 26;
    const leftMaxX = cleanSize ? (tabBottomX - 24) : (size - 26);
    const availW = Math.max(200, leftMaxX - leftPad);

    let singleFont = 50;
    let fitsSingle = false;
    while (singleFont >= 28) {
      ctx.font = `400 ${singleFont}px ${fontFamily}`;
      if (ctx.measureText(cleanTitle).width <= availW) {
        fitsSingle = true;
        break;
      }
      singleFont -= 2;
    }

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    if (fitsSingle) {
      ctx.fillText(cleanTitle, leftPad, 948, availW);
    } else {
      let multiFont = 32;
      let lines = [cleanTitle];
      while (multiFont >= 22) {
        ctx.font = `400 ${multiFont}px ${fontFamily}`;
        lines = wrapCanvasRibbonLines(ctx, cleanTitle, availW);
        const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
        if (maxLineW <= availW) break;
        multiFont -= 2;
      }
      const lineStep = Math.round(multiFont * 1.12);
      const startY = 948 - ((lines.length - 1) * lineStep) / 2;
      lines.slice(0, 2).forEach((line, idx) => {
        ctx.fillText(line, leftPad, startY + idx * lineStep, availW);
      });
    }
  }

  return {
    canvas,
    dataUrl: canvas.toDataURL("image/jpeg", 0.92)
  };
}

function updateEditImagePreviewElements(srcUrl) {
  const imgPreview = document.getElementById("editImagePreview");
  const btnExternal = document.getElementById("btnOpenEditImageExternal");
  const safeUrl = srcUrl || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  if (imgPreview) imgPreview.src = safeUrl;
  if (btnExternal) btnExternal.href = srcUrl || "#";
}

function updateEditAutoRibbonStatusUi(enabled) {
  const statusEl = document.getElementById("editAutoRibbonStatus");
  const inputsWrap = document.getElementById("editAutoRibbonInputs");

  if (inputsWrap) {
    inputsWrap.classList.toggle("opacity-50", !enabled);
    inputsWrap.classList.toggle("pointer-events-none", !enabled);
  }
  if (!statusEl) return;

  if (enabled) {
    if (selectedProductEditHasExistingRibbon) {
      statusEl.textContent = "Manual aktif (hati-hati pita dobel)";
      statusEl.className = "text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200";
    } else {
      statusEl.textContent = "Foto polos terdeteksi — pita otomatis dibuat";
      statusEl.className = "text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-50 text-[#0077d6] border border-sky-200";
    }
  } else {
    if (selectedProductEditHasExistingRibbon) {
      statusEl.textContent = "Pita bawah terdeteksi — pakai foto asli (tidak dobel)";
      statusEl.className = "text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200";
    } else {
      statusEl.textContent = "Nonaktif — upload foto polos apa adanya";
      statusEl.className = "text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200";
    }
  }
}

async function refreshEditAutoRibbonPreview() {
  const seq = ++editAutoRibbonRenderSeq;
  processedProductEditBlob = null;
  const enabled = Boolean(document.getElementById("editAutoRibbonEnabled")?.checked && selectedProductEditRawImage);
  updateEditAutoRibbonStatusUi(enabled);

  if (!selectedProductEditRawImage) {
    processedProductEditBlob = null;
    return;
  }

  if (!enabled) {
    processedProductEditBlob = null;
    updateEditImagePreviewElements(selectedProductEditRawDataUrl);
    return;
  }

  const titleText = document.getElementById("editAutoRibbonName")?.value || "";
  const sizeText = document.getElementById("editAutoRibbonSize")?.value || "";
  const { canvas, dataUrl } = await renderShinemartRibbonCanvas(selectedProductEditRawImage, titleText, sizeText);
  if (seq !== editAutoRibbonRenderSeq) return;

  updateEditImagePreviewElements(dataUrl);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (seq !== editAutoRibbonRenderSeq) return;
  processedProductEditBlob = blob || null;
}

function handleEditAutoRibbonToggle() {
  refreshEditAutoRibbonPreview();
}

function handleEditAutoRibbonTextInput() {
  editAutoRibbonManualOverride = true;
  refreshEditAutoRibbonPreview();
}

function syncEditAutoRibbonFromProductFields() {
  if (!selectedProductEditRawImage || editAutoRibbonManualOverride) return;
  const prodName = document.getElementById("editProductName")?.value || "";
  const prodUnit = document.getElementById("editProductUnit")?.value || "";
  const { titleText, sizeText } = parseShinemartRibbonText(prodName, prodUnit);
  const nameEl = document.getElementById("editAutoRibbonName");
  const sizeEl = document.getElementById("editAutoRibbonSize");
  if (nameEl) nameEl.value = titleText;
  if (sizeEl) sizeEl.value = sizeText;
  if (document.getElementById("editAutoRibbonEnabled")?.checked) {
    refreshEditAutoRibbonPreview();
  }
}

/**
 * Handler saat file foto produk dipilih untuk upload ke Supabase Storage
 */
function handleProductImageFileSelected(input) {
  if (input.files && input.files[0]) {
    const file = input.files[0];
    if (file.size > 5 * 1024 * 1024) {
      alert("Ukuran gambar melebihi batas 5 MB. Silakan pilih foto dengan ukuran lebih kecil.");
      input.value = "";
      return;
    }
    selectedProductEditFile = file;
    editAutoRibbonManualOverride = false;
    processedProductEditBlob = null;

    const label = document.getElementById("editProductImageFileLabel");
    if (label) {
      label.textContent = `${file.name} (${(file.size / 1024).toFixed(0)} KB)`;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result;
      if (!dataUrl) return;
      selectedProductEditRawDataUrl = dataUrl;
      updateEditImagePreviewElements(dataUrl);

      const img = new Image();
      img.onload = () => {
        selectedProductEditRawImage = img;
        const prodName = document.getElementById("editProductName")?.value || "";
        const prodUnit = document.getElementById("editProductUnit")?.value || "";
        const { titleText, sizeText } = parseShinemartRibbonText(prodName, prodUnit);

        const nameEl = document.getElementById("editAutoRibbonName");
        const sizeEl = document.getElementById("editAutoRibbonSize");
        if (nameEl) nameEl.value = titleText;
        if (sizeEl) sizeEl.value = sizeText;

        selectedProductEditHasExistingRibbon = detectExistingBottomRibbon(img);

        const box = document.getElementById("editAutoRibbonBox");
        const toggle = document.getElementById("editAutoRibbonEnabled");
        if (box) box.classList.remove("hidden");
        if (toggle) toggle.checked = !selectedProductEditHasExistingRibbon;

        refreshEditAutoRibbonPreview();
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }
}

/**
 * Handler saat user mengetik / paste URL gambar secara manual
 */
function handleProductImageUrlInput(url) {
  selectedProductEditFile = null;
  resetEditAutoRibbonState();
  const fileInput = document.getElementById("editProductImageFile");
  if (fileInput) fileInput.value = "";
  const label = document.getElementById("editProductImageFileLabel");
  if (label) {
    label.textContent = "Pilih & Upload File Foto ke Supabase Storage";
  }
  updateEditImagePreview(url);
}

/**
 * Update pratinjau gambar saat link URL diubah di modal edit
 */
function updateEditImagePreview(url) {
  const imgPreview = document.getElementById("editImagePreview");
  const btnExternal = document.getElementById("btnOpenEditImageExternal");
  const formatted = formatGoogleDriveImageUrl(url);
  if (imgPreview) {
    imgPreview.src = formatted || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  }
  if (btnExternal) {
    btnExternal.href = formatted || "#";
  }
}

/**
 * Toggle perbesar / perkecil ukuran foto langsung di dalam form edit
 */
function toggleExpandEditImage() {
  const container = document.getElementById("editImageContainer");
  const textElem = document.getElementById("toggleExpandText");
  if (!container) return;

  if (container.classList.contains("h-44")) {
    container.classList.remove("h-44");
    container.classList.add("h-80");
    if (textElem) textElem.textContent = "Kecilkan";
  } else {
    container.classList.remove("h-80");
    container.classList.add("h-44");
    if (textElem) textElem.textContent = "Perbesar";
  }
}

function isStorageRlsOrBucketError(err) {
  const msg = String(err?.message || err || "").toLowerCase();
  return msg.includes("row-level security") ||
    msg.includes("bucket not found") ||
    msg.includes("not found") ||
    msg.includes("unauthorized") ||
    msg.includes("403") ||
    msg.includes("violates");
}

async function uploadProductImageWithFallback(supabaseClient, cleanFileName, fileToUpload, uploadContentType) {
  const uploadOpts = {
    cacheControl: "3600",
    upsert: false,
    contentType: uploadContentType
  };

  // 1. Coba upload ke bucket utama 'products'
  const primary = await supabaseClient.storage
    .from("products")
    .upload(cleanFileName, fileToUpload, uploadOpts);

  if (!primary.error) {
    const { data: pub } = supabaseClient.storage.from("products").getPublicUrl(cleanFileName);
    if (!pub?.publicUrl) {
      throw new Error("Gagal mendapatkan Public URL gambar dari bucket 'products'.");
    }
    return pub.publicUrl;
  }

  // 2. Fallback otomatis ke bucket 'banners' (folder products/) jika 'products' belum ada policy RLS
  if (isStorageRlsOrBucketError(primary.error)) {
    const fallbackPath = `products/${cleanFileName}`;
    const secondary = await supabaseClient.storage
      .from("banners")
      .upload(fallbackPath, fileToUpload, uploadOpts);

    if (!secondary.error) {
      const { data: pubFallback } = supabaseClient.storage.from("banners").getPublicUrl(fallbackPath);
      if (pubFallback?.publicUrl) {
        return pubFallback.publicUrl;
      }
    }

    const sqlAlert = document.getElementById("editStorageSqlAlert");
    if (sqlAlert) sqlAlert.classList.remove("hidden");
    throw new Error(`Upload gambar gagal: ${primary.error.message}. Klik tombol "Buka & Salin Script SQL Perbaikan" di dalam form Edit Produk.`);
  }

  throw new Error(`Upload gambar gagal: ${primary.error.message}`);
}

/**
 * Simpan hasil edit produk langsung ke Supabase
 */
async function handleSaveEditedProduct(event) {
  event.preventDefault();

  const id = document.getElementById("editProductId")?.value;
  const name = document.getElementById("editProductName")?.value?.trim();
  const category = document.getElementById("editProductCategory")?.value?.trim();
  const price = Number(document.getElementById("editProductPrice")?.value) || 0;
  const unit = document.getElementById("editProductUnit")?.value?.trim() || "1 Pcs";
  const cleanStock = document.getElementById("editProductStock")?.value?.trim() || "Ready";
  const imageUrl = document.getElementById("editProductImageUrl")?.value?.trim() || "";

  if (!id || !name) {
    showAdminToast("Nama produk tidak boleh kosong!", "error");
    return;
  }

  // Promo harga produk dikelola 1 pintu dari POS ShineMart (CAB-01), bersihkan sisa tag [PROMO:...]
  const finalStock = cleanStock.replace(/\[PROMO:[^\]]*\]/gi, "").trim() || "Ready";

  const btnSave = document.getElementById("btnSaveEditProduct");
  const originalBtnHtml = btnSave ? btnSave.innerHTML : "";
  if (btnSave) {
    btnSave.disabled = true;
    btnSave.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Menyimpan...`;
  }

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    showAdminToast("Client Supabase tidak tersedia!", "error");
    if (btnSave) {
      btnSave.disabled = false;
      btnSave.innerHTML = originalBtnHtml;
    }
    return;
  }

  try {
    let finalImageUrl = imageUrl;
    const sqlAlert = document.getElementById("editStorageSqlAlert");
    if (sqlAlert) sqlAlert.classList.add("hidden");

    // 1. Jika ada file lokal yang dipilih, upload langsung ke Supabase Storage (bucket 'products' + fallback 'banners')
    if (selectedProductEditFile) {
      if (btnSave) {
        btnSave.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Mengupload Gambar ke Storage...`;
      }

      const useAutoRibbon = Boolean(document.getElementById("editAutoRibbonEnabled")?.checked && selectedProductEditRawImage);
      let fileToUpload = selectedProductEditFile;
      let fileExt = selectedProductEditFile.name.split('.').pop() || 'jpg';
      let uploadContentType = selectedProductEditFile.type || "image/jpeg";

      if (useAutoRibbon) {
        if (!processedProductEditBlob) {
          const rName = document.getElementById("editAutoRibbonName")?.value || name;
          const rSize = document.getElementById("editAutoRibbonSize")?.value || unit;
          const rendered = await renderShinemartRibbonCanvas(selectedProductEditRawImage, rName, rSize);
          processedProductEditBlob = await new Promise((resolve) => rendered.canvas.toBlob(resolve, "image/jpeg", 0.92));
        }
        if (processedProductEditBlob) {
          fileToUpload = processedProductEditBlob;
          fileExt = "jpg";
          uploadContentType = "image/jpeg";
        }
      }

      const cleanFileName = `prod_${id}_${Date.now()}.${fileExt}`;
      finalImageUrl = await uploadProductImageWithFallback(supabaseClient, cleanFileName, fileToUpload, uploadContentType);
    }

    if (btnSave) {
      btnSave.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Menyimpan Database...`;
    }

    const existingProd = liveSupabaseProducts.find(p => String(p.id) === String(id));
    const barcodeVal = cleanBarcodeValue(document.getElementById("editProductBarcode")?.value);

    const updatedPayload = {
      name: name,
      category: category,
      price: price,
      unit: unit,
      stock: finalStock,
      image_url: finalImageUrl,
      is_active: true // Aktifkan kembali produk jika sebelumnya disembunyikan
    };
    if (barcodeVal || Object.prototype.hasOwnProperty.call(existingProd || {}, "barcode")) {
      updatedPayload.barcode = barcodeVal;
    }

    const { data, error } = await supabaseClient
      .from("products")
      .update(updatedPayload)
      .eq("id", id);

    if (error) throw error;

    // Update data di cache lokal / memori admin
    const idx = liveSupabaseProducts.findIndex(p => String(p.id) === String(id));
    if (idx !== -1) {
      liveSupabaseProducts[idx] = {
        ...liveSupabaseProducts[idx],
        ...updatedPayload
      };
    }

    // Perbarui localStorage jika ada
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (stored) {
      try {
        let localData = JSON.parse(stored);
        const lIdx = localData.findIndex(p => String(p.id) === String(id));
        if (lIdx !== -1) {
          localData[lIdx] = {
            ...localData[lIdx],
            ...updatedPayload,
            imageUrl: finalImageUrl
          };
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localData));
        }
      } catch (e) {
        console.warn("Gagal update localStorage cache:", e);
      }
    }

    selectedProductEditFile = null;
    showAdminToast(`Produk "${name}" berhasil diperbarui!`, "success");
    closeEditProductModal();
    applyAdminProductsFilter();
    renderPromoMonitoringSection();

  } catch (err) {
    console.error("Gagal update produk:", err);
    showAdminToast(`Gagal menyimpan: ${err.message || 'Periksa koneksi Supabase'}`, "error");
  } finally {
    if (btnSave) {
      btnSave.disabled = false;
      btnSave.innerHTML = originalBtnHtml;
    }
  }
}

/**
 * Hapus produk dari database Supabase
 */
async function deleteProductFromSupabase(productId, productName) {
  if (!confirm(`Hapus "${productName}" dari database Supabase?`)) {
    return;
  }

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) return;

  try {
    const { error } = await supabaseClient.from("products").delete().eq("id", productId);
    if (error) throw error;

    showAdminToast(`Produk "${productName}" berhasil dihapus dari Supabase.`, "success");
    loadSupabaseProductsList();

  } catch (err) {
    console.error("Gagal menghapus produk:", err);
    showAdminToast(`Gagal menghapus: ${err.message}`, "error");
  }
}

/**
 * Download Template Excel resmi (.xlsx)
 */
function downloadTemplateExcel() {
  if (typeof XLSX === "undefined") {
    alert("Library SheetJS sedang dimuat. Silakan tunggu.");
    return;
  }

  const templateData = [
    {
      "Nama Produk": "Beras Pandan Wangi 5kg",
      "Harga": 78500,
      "Kategori": "sembako",
      "Barcode": "8991234567890",
      "Gambar URL": "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=500",
      "Satuan": "5 kg / Sak",
      "Stok": "Ready 50 sak"
    },
    {
      "Nama Produk": "Minyak Goreng Bimoli 2L",
      "Harga": 34500,
      "Kategori": "sembako",
      "Barcode": "8992345678901",
      "Gambar URL": "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=500",
      "Satuan": "Pouch 2 Liter",
      "Stok": "Ready Stock"
    },
    {
      "Nama Produk": "Fiesta Nugget Crispy 500g",
      "Harga": 48500,
      "Kategori": "frozen",
      "Barcode": "8993456789012",
      "Gambar URL": "https://images.unsplash.com/photo-1562967914-608f82629710?w=500",
      "Satuan": "Pack 500g",
      "Stok": "Ready di Freezer"
    }
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Produk");
  XLSX.writeFile(wb, "Template_Bulk_Produk_Shinemart.xlsx");
}

function showAdminToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `fixed bottom-6 right-6 z-50 px-5 py-3.5 rounded-2xl text-white font-bold text-xs md:text-sm shadow-2xl transition-all duration-300 transform translate-y-4 opacity-0 flex items-center gap-2.5 ${
    type === 'success' ? 'bg-gradient-to-r from-emerald-600 to-teal-600' : 'bg-slate-800'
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
  }, 3500);
}

function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(amount);
}

// ==============================================================================
// BANNER MANAGEMENT (CRUD) DI ADMIN PANEL
// ==============================================================================
let liveSupabaseBanners = [];
let selectedBannerFile = null;
let currentAdminTab = "products";

/**
 * Switch Tab: Kelola Produk vs Banner Promosi Homepage
 */
function switchAdminTab(tabName) {
  currentAdminTab = tabName;
  const ordersTab = document.getElementById("ordersTabSection");
  const productsTab = document.getElementById("productsTabSection");
  const bannersTab = document.getElementById("bannersTabSection");
  const sectionsTab = document.getElementById("sectionsTabSection");
  const appSettingsTab = document.getElementById("appSettingsTabSection");
  const flyerTab = document.getElementById("flyerTabSection");
  const themeTab = document.getElementById("themeTabSection");

  const tabBtnOrders = document.getElementById("tabBtnOrders");
  const tabBtnProducts = document.getElementById("tabBtnProducts");
  const tabBtnBanners = document.getElementById("tabBtnBanners");
  const tabBtnSections = document.getElementById("tabBtnSections");
  const tabBtnAppSettings = document.getElementById("tabBtnAppSettings");
  const tabBtnFlyer = document.getElementById("tabBtnFlyer");
  const tabBtnTheme = document.getElementById("tabBtnTheme");

  const btnTopAddBanner = document.getElementById("btnTopAddBanner");
  const btnTopAddSection = document.getElementById("btnTopAddSection");

  // Reset semua tab konten
  if (ordersTab) ordersTab.classList.add("hidden");
  if (productsTab) productsTab.classList.add("hidden");
  if (bannersTab) bannersTab.classList.add("hidden");
  if (sectionsTab) sectionsTab.classList.add("hidden");
  if (appSettingsTab) appSettingsTab.classList.add("hidden");
  if (flyerTab) flyerTab.classList.add("hidden");
  if (themeTab) themeTab.classList.add("hidden");

  // Reset tombol top bar
  if (btnTopAddBanner) btnTopAddBanner.classList.add("hidden");
  if (btnTopAddSection) btnTopAddSection.classList.add("hidden");

  // Reset styling tab buttons (sidebar mode)
  const inactiveClass = "sidebar-nav-btn";
  if (tabBtnOrders) tabBtnOrders.className = inactiveClass;
  if (tabBtnProducts) tabBtnProducts.className = inactiveClass;
  if (tabBtnBanners) tabBtnBanners.className = inactiveClass;
  if (tabBtnSections) tabBtnSections.className = inactiveClass;
  if (tabBtnAppSettings) tabBtnAppSettings.className = inactiveClass;
  if (tabBtnFlyer) tabBtnFlyer.className = inactiveClass;
  if (tabBtnTheme) tabBtnTheme.className = inactiveClass;

  if (tabName === "orders") {
    if (ordersTab) ordersTab.classList.remove("hidden");
    if (tabBtnOrders) tabBtnOrders.className = "sidebar-nav-btn is-active";
    loadAdminOrdersList();
  } else if (tabName === "banners") {
    if (bannersTab) bannersTab.classList.remove("hidden");
    if (btnTopAddBanner) btnTopAddBanner.classList.remove("hidden");
    if (tabBtnBanners) tabBtnBanners.className = "sidebar-nav-btn is-active-pink";
    loadSupabaseBannersList();
    if (typeof loadMobileBannersList === "function") loadMobileBannersList();
    if (typeof switchBannerPlatformTab === "function") {
      switchBannerPlatformTab(currentBannerPlatform || "web");
    }
  } else if (tabName === "sections") {
    if (sectionsTab) sectionsTab.classList.remove("hidden");
    if (btnTopAddSection) btnTopAddSection.classList.remove("hidden");
    if (tabBtnSections) tabBtnSections.className = "sidebar-nav-btn is-active";
    loadSupabaseSectionsList();
    if (typeof loadMobileSectionsList === "function") loadMobileSectionsList();
    if (typeof switchSectionPlatformTab === "function") {
      switchSectionPlatformTab(currentSectionPlatform || "web");
    }
  } else if (tabName === "appSettings") {
    if (appSettingsTab) appSettingsTab.classList.remove("hidden");
    if (tabBtnAppSettings) tabBtnAppSettings.className = "sidebar-nav-btn is-active-emerald";
    loadStoreOperationalSettings();
  } else if (tabName === "flyer") {
    if (flyerTab) flyerTab.classList.remove("hidden");
    if (tabBtnFlyer) tabBtnFlyer.className = "sidebar-nav-btn is-active-pink";
    if (typeof initAdminFlyerTab === "function") initAdminFlyerTab();
  } else if (tabName === "theme") {
    if (themeTab) themeTab.classList.remove("hidden");
    if (tabBtnTheme) tabBtnTheme.className = "sidebar-nav-btn is-active";
    if (typeof initAdminThemeTab === "function") initAdminThemeTab();
  } else {
    // Default: products
    if (productsTab) productsTab.classList.remove("hidden");
    if (tabBtnProducts) tabBtnProducts.className = "sidebar-nav-btn is-active";
    loadSupabaseProductsList();
  }
}

/**
 * Memuat seluruh daftar banner live dari Supabase
 */
async function loadSupabaseBannersList() {
  const tbody = document.getElementById("supabaseBannersTableBody");
  const countBadge = document.getElementById("supabaseBannersCount");
  const topBadge = document.getElementById("adminBannerCountBadge");
  const summaryEl = document.getElementById("activeBannersSummary");

  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="6" class="text-center py-8 text-xs text-slate-400">
        <i class="fas fa-spinner fa-spin mr-1.5"></i> Mengambil data banner dari Supabase...
      </td>
    </tr>
  `;

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center py-6 text-xs text-pink-500 font-bold">
          Kredensial Supabase belum terkonfigurasi.
        </td>
      </tr>
    `;
    return;
  }

  try {
    const { data, error } = await supabaseClient
      .from("banners")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      // Jika tabel belum dibuat (PGRST205 / 404)
      if (error.code === "PGRST205" || String(error.message).includes("schema cache") || String(error.message).includes("banners")) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" class="text-center py-8 px-4">
              <div class="max-w-md mx-auto space-y-3">
                <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-xl mx-auto">
                  <i class="fas fa-exclamation-triangle"></i>
                </div>
                <h4 class="font-extrabold text-slate-800 text-sm">Tabel "banners" Belum Dibuat di Supabase</h4>
                <p class="text-xs text-slate-500 leading-relaxed">
                  Supabase belum mendeteksi tabel <code>public.banners</code>. Silakan jalankan script SQL yang telah disediakan untuk membuat tabel dan storage bucket.
                </p>
                <button onclick="openSqlGuideModal()" class="px-4 py-2 bg-gradient-to-r from-[#0077d6] to-[#38b6ff] text-white font-extrabold rounded-xl text-xs shadow transition">
                  <i class="fas fa-code mr-1.5"></i> Buka Panduan &amp; Salin Script SQL
                </button>
              </div>
            </td>
          </tr>
        `;
        if (countBadge) countBadge.textContent = "0 banner";
        if (topBadge) topBadge.textContent = "0";
        return;
      }
      throw error;
    }

    liveSupabaseBanners = data || [];
    renderSupabaseBannersTable(liveSupabaseBanners);

    const activeCount = liveSupabaseBanners.filter(b => b.is_active).length;
    if (countBadge) countBadge.textContent = `${liveSupabaseBanners.length} banner (${activeCount} aktif)`;
    if (topBadge) topBadge.textContent = activeCount;
    const pillBadge = document.getElementById("supabaseBannersCountBadge");
    if (pillBadge) pillBadge.textContent = liveSupabaseBanners.length;
    if (summaryEl) summaryEl.textContent = `${activeCount} dari ${liveSupabaseBanners.length} banner sedang tayang`;

  } catch (err) {
    console.error("Gagal memuat list banner dari Supabase:", err);
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center py-6 text-xs text-rose-500">
          Gagal memuat data: ${err.message || 'Periksa koneksi Supabase'}
        </td>
      </tr>
    `;
  }
}

/**
 * Render Tabel Banner di Dashboard Admin
 */
function renderSupabaseBannersTable(items) {
  const tbody = document.getElementById("supabaseBannersTableBody");
  if (!tbody) return;

  if (items.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center py-10 px-4">
          <div class="max-w-sm mx-auto space-y-3">
            <div class="w-12 h-12 rounded-2xl bg-pink-50 text-[#ff66c4] flex items-center justify-center text-xl mx-auto">
              <i class="fas fa-images"></i>
            </div>
            <h4 class="font-extrabold text-slate-800 text-sm">Belum Ada Banner di Database</h4>
            <p class="text-xs text-slate-400">
              Tambahkan slide promosi pertama Anda untuk ditampilkan di homepage katalog.
            </p>
            <button onclick="openAddBannerModal()" class="px-4 py-2 bg-[#ff66c4] text-white font-bold rounded-xl text-xs hover:bg-[#e043a5] transition shadow-sm">
              <i class="fas fa-plus mr-1"></i> Tambah Banner Baru
            </button>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = items.map((banner) => {
    const imgSrc = formatGoogleDriveImageUrl(banner.image_url);
    const badgeText = banner.badge_text || "KATALOG ONLINE";
    const isActive = Boolean(banner.is_active);

    return `
      <tr class="hover:bg-pink-50/30 border-b border-slate-100 transition text-xs">
        <!-- Urutan Slide -->
        <td class="py-3 px-3 text-center">
          <span class="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-extrabold font-mono text-[11px] border border-slate-200">
            Slide ${banner.sort_order || 1}
          </span>
        </td>

        <!-- Foto Slide -->
        <td class="py-3 px-3">
          <div class="w-24 h-16 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative group">
            <img src="${imgSrc}" alt="${banner.title}" class="w-full h-full object-cover" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
            <a href="${imgSrc}" target="_blank" class="absolute inset-0 bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition text-xs font-bold" title="Lihat Foto Full">
              <i class="fas fa-external-link-alt"></i>
            </a>
          </div>
        </td>

        <!-- Badge & Judul -->
        <td class="py-3 px-3 max-w-xs">
          <div class="space-y-1">
            <span class="inline-block text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-sky-100 text-[#0077d6]">
              ${badgeText}
            </span>
            <div class="font-extrabold text-slate-900 text-xs sm:text-sm line-clamp-1" title="${banner.title}">
              ${banner.title}
            </div>
            <div class="text-[11px] text-slate-400 line-clamp-1" title="${banner.description || '-'}">
              ${banner.description || '-'}
            </div>
          </div>
        </td>

        <!-- Tombol CTA -->
        <td class="py-3 px-3">
          <div class="space-y-0.5">
            <div class="font-bold text-slate-700 flex items-center gap-1.5">
              <i class="fas fa-mouse-pointer text-[#ff66c4] text-[10px]"></i>
              <span class="truncate">${banner.button_text || 'Lihat Katalog Produk'}</span>
            </div>
            <div class="text-[10px] text-slate-400 font-mono truncate" title="${banner.button_url || '#katalog'}">
              ${banner.button_url || '#katalog'}
            </div>
          </div>
        </td>

        <!-- Status Tayang -->
        <td class="py-3 px-3 text-center">
          <div class="flex items-center justify-center gap-2">
            ${isActive ? `
              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-700 border border-emerald-200">
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Aktif</span>
              </span>
              <button onclick="toggleBannerActiveStatus('${banner.id}', false)"
                class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition flex items-center justify-center text-xs"
                title="Sembunyikan / Nonaktifkan banner">
                <i class="fas fa-eye-slash"></i>
              </button>
            ` : `
              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-500 border border-slate-200">
                <span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                <span>Nonaktif</span>
              </span>
              <button onclick="toggleBannerActiveStatus('${banner.id}', true)"
                class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-500 hover:text-emerald-600 transition flex items-center justify-center text-xs"
                title="Aktifkan / Tayangkan banner">
                <i class="fas fa-eye"></i>
              </button>
            `}
          </div>
        </td>

        <!-- Aksi -->
        <td class="py-3 px-3 text-center">
          <div class="flex items-center justify-center gap-1.5">
            <button onclick="openEditBannerModal('${banner.id}')"
              class="w-7 h-7 rounded-lg bg-sky-50 text-[#0077d6] hover:bg-[#38b6ff] hover:text-white transition flex items-center justify-center text-xs"
              title="Edit Banner">
              <i class="fas fa-edit"></i>
            </button>
            <button onclick="deleteBannerFromSupabase('${banner.id}', '${banner.title.replace(/'/g, "\\'")}')"
              class="w-7 h-7 rounded-lg bg-pink-50 text-[#ff66c4] hover:bg-rose-600 hover:text-white transition flex items-center justify-center text-xs"
              title="Hapus Banner">
              <i class="fas fa-trash-alt"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

/**
 * Filter tabel banner saat admin mengetik pencarian
 */
function filterBannersTable() {
  const query = (document.getElementById("bannerSearchInput")?.value || "").toLowerCase().trim();
  if (!query) {
    renderSupabaseBannersTable(liveSupabaseBanners);
    return;
  }
  const filtered = liveSupabaseBanners.filter(b => 
    (b.title || "").toLowerCase().includes(query) ||
    (b.badge_text || "").toLowerCase().includes(query) ||
    (b.description || "").toLowerCase().includes(query)
  );
  renderSupabaseBannersTable(filtered);
}

/**
 * Buka Modal Tambah Banner Baru
 */
function openAddBannerModal() {
  selectedBannerFile = null;
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setVal("bannerId", "");
  setVal("bannerExistingImageUrl", "");
  setVal("bannerTitleInput", "");
  setVal("bannerBadgeInput", "KATALOG ONLINE");
  setVal("bannerDescriptionInput", "");
  setVal("bannerButtonTextInput", "Lihat Katalog Produk");
  setVal("bannerButtonUrlInput", "#katalog");
  setVal("bannerSortOrderInput", (liveSupabaseBanners ? liveSupabaseBanners.length : 0) + 1);
  
  const activeInput = document.getElementById("bannerIsActiveInput");
  if (activeInput) activeInput.checked = true;
  setVal("bannerImageUrlInput", "");

  const fileInput = document.getElementById("bannerImageFileInput");
  if (fileInput) fileInput.value = "";
  const fileLabel = document.getElementById("bannerImageFileLabel");
  if (fileLabel) fileLabel.textContent = "Pilih / Upload Gambar ke Supabase Storage";

  const titleEl = document.getElementById("bannerModalTitle");
  if (titleEl) titleEl.textContent = "Tambah Banner Baru";
  updateBannerLivePreview();

  const modal = document.getElementById("bannerModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

/**
 * Buka Modal Edit Banner
 */
function openEditBannerModal(bannerId) {
  const banner = liveSupabaseBanners.find(b => String(b.id) === String(bannerId));
  if (!banner) return;

  selectedBannerFile = null;
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setVal("bannerId", banner.id);
  setVal("bannerExistingImageUrl", banner.image_url || "");
  setVal("bannerTitleInput", banner.title || "");
  setVal("bannerBadgeInput", banner.badge_text || "KATALOG ONLINE");
  setVal("bannerDescriptionInput", banner.description || "");
  setVal("bannerButtonTextInput", banner.button_text || "Lihat Katalog Produk");
  setVal("bannerButtonUrlInput", banner.button_url || "#katalog");
  setVal("bannerSortOrderInput", banner.sort_order || 1);
  
  const activeInput = document.getElementById("bannerIsActiveInput");
  if (activeInput) activeInput.checked = Boolean(banner.is_active);
  setVal("bannerImageUrlInput", banner.image_url || "");

  const fileInput = document.getElementById("bannerImageFileInput");
  if (fileInput) fileInput.value = "";
  const fileLabel = document.getElementById("bannerImageFileLabel");
  if (fileLabel) fileLabel.textContent = "Ganti Gambar via Supabase Storage (Opsional)";

  const titleEl = document.getElementById("bannerModalTitle");
  if (titleEl) titleEl.textContent = "Edit Banner Promosi";
  updateBannerLivePreview();

  const modal = document.getElementById("bannerModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeBannerModal() {
  const modal = document.getElementById("bannerModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

/**
 * Handler saat file gambar dipilih di form banner
 */
function handleBannerFileSelected(input) {
  if (input.files && input.files[0]) {
    const file = input.files[0];
    if (file.size > 5 * 1024 * 1024) {
      alert("Ukuran gambar melebihi batas 5 MB. Silakan pilih gambar yang lebih kecil.");
      input.value = "";
      return;
    }
    selectedBannerFile = file;
    const label = document.getElementById("bannerImageFileLabel");
    if (label) label.textContent = `${file.name} (${(file.size / 1024).toFixed(0)} KB)`;

    // Preview lokal seketika
    const reader = new FileReader();
    reader.onload = (e) => {
      const previewImg = document.getElementById("previewBannerImg");
      if (previewImg) previewImg.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }
}

/**
 * Handler saat user mengetik URL gambar manual
 */
function handleBannerUrlInput(url) {
  selectedBannerFile = null;
  const label = document.getElementById("bannerImageFileLabel");
  if (label) label.textContent = "Pilih / Upload Gambar ke Supabase Storage";
  const fileInput = document.getElementById("bannerImageFileInput");
  if (fileInput) fileInput.value = "";

  const previewImg = document.getElementById("previewBannerImg");
  if (previewImg && url.trim()) {
    previewImg.src = formatGoogleDriveImageUrl(url.trim());
  }
}

/**
 * Update pratinjau live banner di modal
 */
function updateBannerLivePreview() {
  const title = document.getElementById("bannerTitleInput")?.value.trim() || "PROMO SPESIAL SHINEMART";
  const badge = document.getElementById("bannerBadgeInput")?.value.trim() || "KATALOG ONLINE";
  const desc = document.getElementById("bannerDescriptionInput")?.value.trim() || "Diskon hingga 35% Sembako & Kebutuhan Dapur Hemat!";
  const btnText = document.getElementById("bannerButtonTextInput")?.value.trim() || "Lihat Katalog Produk";
  const existingUrl = document.getElementById("bannerExistingImageUrl")?.value.trim();
  const manualUrl = document.getElementById("bannerImageUrlInput")?.value.trim();

  const previewTitle = document.getElementById("previewBannerTitle");
  const previewBadge = document.getElementById("previewBannerBadge");
  const previewDesc = document.getElementById("previewBannerDesc");
  const previewBtn = document.getElementById("previewBannerBtn");
  const previewImg = document.getElementById("previewBannerImg");

  if (previewTitle) previewTitle.textContent = title;
  if (previewBadge) previewBadge.textContent = badge;
  if (previewDesc) previewDesc.textContent = desc;
  if (previewBtn) {
    const span = previewBtn.querySelector("span");
    if (span) span.textContent = btnText;
    else previewBtn.textContent = btnText;
  }

  if (previewImg && !selectedBannerFile) {
    const url = manualUrl || existingUrl || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800";
    previewImg.src = formatGoogleDriveImageUrl(url);
  }
}

/**
 * Simpan Banner ke Supabase (Upload Gambar ke Storage + Insert/Update Database)
 */
async function handleSaveBanner(event) {
  event.preventDefault();
  const btn = document.getElementById("btnSaveBanner");
  const originalHtml = btn.innerHTML;

  const bannerId = document.getElementById("bannerId").value.trim();
  const title = document.getElementById("bannerTitleInput").value.trim();
  const badge_text = document.getElementById("bannerBadgeInput").value.trim() || "KATALOG ONLINE";
  const description = document.getElementById("bannerDescriptionInput").value.trim();
  const button_text = document.getElementById("bannerButtonTextInput").value.trim() || "Lihat Katalog Produk";
  const button_url = document.getElementById("bannerButtonUrlInput").value.trim() || "#katalog";
  const sort_order = parseInt(document.getElementById("bannerSortOrderInput").value) || 1;
  const is_active = document.getElementById("bannerIsActiveInput").checked;

  const existingUrl = document.getElementById("bannerExistingImageUrl").value.trim();
  const manualUrl = document.getElementById("bannerImageUrlInput").value.trim();

  let finalImageUrl = manualUrl || existingUrl;

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    showAdminToast("Koneksi Supabase belum terkonfigurasi.", "error");
    return;
  }

  btn.disabled = true;
  btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Menyimpan...`;

  try {
    // 1. Jika ada file lokal yang dipilih, upload ke Supabase Storage (bucket 'banners')
    if (selectedBannerFile) {
      btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Upload Foto ke Storage...`;
      const fileExt = selectedBannerFile.name.split('.').pop() || 'jpg';
      const cleanFileName = `banner_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;

      const { data: uploadData, error: uploadErr } = await supabaseClient.storage
        .from("banners")
        .upload(cleanFileName, selectedBannerFile, {
          cacheControl: "3600",
          upsert: true
        });

      if (uploadErr) {
        throw new Error(`Upload ke Supabase Storage gagal: ${uploadErr.message}. Pastikan bucket 'banners' telah dibuat di Supabase Storage.`);
      }

      // Ambil Public URL
      const { data: publicUrlData } = supabaseClient.storage
        .from("banners")
        .getPublicUrl(cleanFileName);

      if (!publicUrlData || !publicUrlData.publicUrl) {
        throw new Error("Gagal mendapatkan public URL gambar dari Supabase Storage.");
      }

      finalImageUrl = publicUrlData.publicUrl;
    }

    // Pastikan ada URL gambar
    if (!finalImageUrl) {
      throw new Error("Harap unggah file foto banner atau masukkan URL gambar.");
    }

    // 2. Simpan Data ke Tabel 'banners'
    btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Menyimpan Database...`;
    const payload = {
      title,
      badge_text,
      description,
      button_text,
      button_url,
      image_url: finalImageUrl,
      sort_order,
      is_active
    };

    if (bannerId) {
      // Update
      const { error: updateErr } = await supabaseClient
        .from("banners")
        .update(payload)
        .eq("id", bannerId);

      if (updateErr) throw updateErr;
      showAdminToast("Banner promosi berhasil diperbarui!", "success");
    } else {
      // Insert baru
      const { error: insertErr } = await supabaseClient
        .from("banners")
        .insert([payload]);

      if (insertErr) throw insertErr;
      showAdminToast("Banner promosi baru berhasil ditambahkan!", "success");
    }

    closeBannerModal();
    loadSupabaseBannersList();

  } catch (err) {
    console.error("Gagal menyimpan banner:", err);
    showAdminToast(err.message || "Gagal menyimpan banner ke Supabase.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalHtml;
  }
}

/**
 * Toggle Status Aktif/Nonaktifkan Banner
 */
async function toggleBannerActiveStatus(bannerId, newStatus) {
  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) return;

  try {
    const { error } = await supabaseClient
      .from("banners")
      .update({ is_active: newStatus })
      .eq("id", bannerId);

    if (error) throw error;

    showAdminToast(`Banner berhasil ${newStatus ? 'diaktifkan' : 'dinonaktifkan'}!`, "success");
    
    // Update local state dan render ulang
    const idx = liveSupabaseBanners.findIndex(b => String(b.id) === String(bannerId));
    if (idx > -1) {
      liveSupabaseBanners[idx].is_active = newStatus;
      renderSupabaseBannersTable(liveSupabaseBanners);
      const activeCount = liveSupabaseBanners.filter(b => b.is_active).length;
      const countBadge = document.getElementById("supabaseBannersCount");
      const topBadge = document.getElementById("adminBannerCountBadge");
      const summaryEl = document.getElementById("activeBannersSummary");
      if (countBadge) countBadge.textContent = `${liveSupabaseBanners.length} banner (${activeCount} aktif)`;
      if (topBadge) topBadge.textContent = activeCount;
      if (summaryEl) summaryEl.textContent = `${activeCount} dari ${liveSupabaseBanners.length} banner sedang tayang`;
    }

  } catch (err) {
    console.error("Gagal mengubah status banner:", err);
    showAdminToast(`Gagal mengubah status: ${err.message}`, "error");
  }
}

/**
 * Hapus Banner dari Supabase
 */
async function deleteBannerFromSupabase(bannerId, bannerTitle) {
  if (!confirm(`Apakah Anda yakin ingin menghapus banner "${bannerTitle}"?`)) {
    return;
  }

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) return;

  try {
    const { error } = await supabaseClient
      .from("banners")
      .delete()
      .eq("id", bannerId);

    if (error) throw error;

    showAdminToast(`Banner "${bannerTitle}" berhasil dihapus!`, "success");
    loadSupabaseBannersList();

  } catch (err) {
    console.error("Gagal menghapus banner:", err);
    showAdminToast(`Gagal menghapus: ${err.message}`, "error");
  }
}

/**
 * Modal Panduan & Script SQL Supabase
 */
const SQL_BANNERS_SCRIPT = `-- ==============================================================================
-- SCRIPT SQL: TABEL BANNERS & SUPABASE STORAGE BUCKET
-- Sistem Katalog Digital Shinemart
-- Jalankan script ini di SQL Editor dashboard Supabase Anda.
-- ==============================================================================

-- 1. Buat Tabel banners
CREATE TABLE IF NOT EXISTS public.banners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    badge_text TEXT DEFAULT 'KATALOG ONLINE',
    title TEXT NOT NULL,
    description TEXT,
    button_text TEXT DEFAULT 'Lihat Katalog Produk',
    button_url TEXT DEFAULT '#katalog',
    image_url TEXT NOT NULL,
    sort_order INTEGER DEFAULT 1,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Index untuk optimasi query
CREATE INDEX IF NOT EXISTS idx_banners_sort_order ON public.banners (sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_banners_is_active ON public.banners (is_active);

-- 2. Aktifkan Row Level Security (RLS)
ALTER TABLE public.banners ENABLE ROW LEVEL SECURITY;

-- 3. Policy Akses Tabel banners (Aman dengan Supabase Auth)
DROP POLICY IF EXISTS "Public can view active banners" ON public.banners;
DROP POLICY IF EXISTS "Allow anon insert banners" ON public.banners;
DROP POLICY IF EXISTS "Allow anon update banners" ON public.banners;
DROP POLICY IF EXISTS "Allow anon delete banners" ON public.banners;
DROP POLICY IF EXISTS "Public Read Only Banners" ON public.banners;
DROP POLICY IF EXISTS "Admin Full Control Banners" ON public.banners;

-- Pengunjung (publik) hanya bisa membaca banner:
CREATE POLICY "Public Read Only Banners" 
ON public.banners FOR SELECT 
TO anon, authenticated 
USING (true);

-- Hanya Admin login yang bisa Tambah, Ubah, Hapus banner:
CREATE POLICY "Admin Full Control Banners" 
ON public.banners FOR ALL 
TO authenticated 
USING (true) 
WITH CHECK (true);

-- 4. Konfigurasi Bucket Supabase Storage untuk upload file gambar banner
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'banners',
    'banners',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif']
)
ON CONFLICT (id) DO UPDATE 
SET public = true, file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/gif'];

-- 5. Policy Akses Row Level Security untuk Storage Bucket 'banners'
DROP POLICY IF EXISTS "Public Access Banners Storage" ON storage.objects;
DROP POLICY IF EXISTS "Anon Insert Banners Storage" ON storage.objects;
DROP POLICY IF EXISTS "Anon Update Banners Storage" ON storage.objects;
DROP POLICY IF EXISTS "Anon Delete Banners Storage" ON storage.objects;
DROP POLICY IF EXISTS "Admin Manage Banners Storage" ON storage.objects;

-- Publik bisa melihat foto banner:
CREATE POLICY "Public Access Banners Storage" 
ON storage.objects FOR SELECT 
TO anon, authenticated 
USING (bucket_id = 'banners');

-- Hanya Admin login yang bisa upload, ubah, dan hapus foto banner:
CREATE POLICY "Admin Manage Banners Storage" 
ON storage.objects FOR ALL 
TO authenticated 
USING (bucket_id = 'banners') 
WITH CHECK (bucket_id = 'banners');

-- 6. Masukkan Data Awal (Seed Data)
INSERT INTO public.banners (badge_text, title, description, button_text, button_url, image_url, sort_order, is_active)
VALUES 
(
    'KATALOG ONLINE',
    'PROMO SPESIAL SHINEMART',
    'Diskon hingga 35% Sembako & Kebutuhan Dapur Hemat!',
    'Lihat Katalog Produk',
    '#katalog',
    'https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&auto=format&fit=crop&q=80',
    1,
    true
),
(
    'HOT DEAL',
    'BELI BUNDLE LEBIH HEMAT',
    'Paket Snack & Minuman Segar Spesial Warna Favorit',
    'Lihat Katalog Produk',
    '#katalog',
    'https://images.unsplash.com/photo-1607344645866-009c320c5ab8?w=800&auto=format&fit=crop&q=80',
    2,
    true
),
(
    'PESAN VIA WA',
    'GRATIS ONGKIR AREA LOKAL',
    'Pesan Multi-Item via WhatsApp, Antar Cepat Dalam 30 Menit!',
    'Lihat Katalog Produk',
    '#katalog',
    'https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=800&auto=format&fit=crop&q=80',
    3,
    true
);`;

const SQL_MOBILE_PROMOS_SCRIPT = `-- ==============================================================================
-- SHINEMART SUPABASE MIGRATION: SEPARATE MOBILE PROMOS & DYNAMIC BANNERS
-- Script ini membuat tabel terpisah khusus untuk Mobile App:
-- 1. public.mobile_banners (Dynamic Banner Slider Mobile)
-- 2. public.mobile_promotional_sections (Seksi Promo Khusus Mobile App)
--
-- Jalankan script ini di SQL Editor pada dashboard Supabase Anda.
-- ==============================================================================

-- 1. TABEL DYNAMIC BANNER KHUSUS MOBILE APP (public.mobile_banners)
CREATE TABLE IF NOT EXISTS public.mobile_banners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    badge TEXT DEFAULT '⚡ FLASH SALE • DISKON 40%',
    title TEXT NOT NULL,
    image_url TEXT NOT NULL,
    action_type TEXT DEFAULT 'category', -- 'category' | 'voucher'
    action_value TEXT DEFAULT 'sembako', -- kategori atau kode voucher
    sort_order INTEGER DEFAULT 1,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mobile_banners_sort ON public.mobile_banners (sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_mobile_banners_active ON public.mobile_banners (is_active);

ALTER TABLE public.mobile_banners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can view active mobile banners" ON public.mobile_banners;
CREATE POLICY "Public can view active mobile banners" ON public.mobile_banners FOR SELECT USING (true);
DROP POLICY IF EXISTS "Allow anon insert mobile banners" ON public.mobile_banners;
CREATE POLICY "Allow anon insert mobile banners" ON public.mobile_banners FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS "Allow anon update mobile banners" ON public.mobile_banners;
CREATE POLICY "Allow anon update mobile banners" ON public.mobile_banners FOR UPDATE USING (true);
DROP POLICY IF EXISTS "Allow anon delete mobile banners" ON public.mobile_banners;
CREATE POLICY "Allow anon delete mobile banners" ON public.mobile_banners FOR DELETE USING (true);

-- Seed Data Awal Banner Mobile
INSERT INTO public.mobile_banners (badge, title, image_url, action_type, action_value, sort_order, is_active)
VALUES
('⚡ FLASH SALE • DISKON 40%', 'Diskon Sembako & Kebutuhan Pokok Dapur', 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80', 'category', 'sembako', 1, true),
('🛵 BEBAS ONGKIR SEPUASNYA', 'Gratis Ongkir Kilat 15-25 Menit', 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?auto=format&fit=crop&w=1200&q=80', 'voucher', 'ONGKIRGRATIS', 2, true),
('🧊 FROZEN SPECIAL • CASHBACK 20%', 'Stok Frozen Food & Olahan Segar Terlengkap', 'https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?auto=format&fit=crop&w=1200&q=80', 'category', 'frozen', 3, true)
ON CONFLICT DO NOTHING;

-- 2. TABEL SEKSI PROMO KHUSUS MOBILE APP (public.mobile_promotional_sections)
CREATE TABLE IF NOT EXISTS public.mobile_promotional_sections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    subtitle TEXT DEFAULT 'Koleksi promo pilihan hemat Shinemart',
    badge TEXT DEFAULT 'PROMO SPESIAL',
    icon TEXT DEFAULT '🔥',
    icon_bg TEXT DEFAULT '#0077D6',
    poster_image TEXT NOT NULL,
    category_filter TEXT DEFAULT 'sembako',
    sort_order INTEGER DEFAULT 1,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mobile_promo_sort ON public.mobile_promotional_sections (sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_mobile_promo_active ON public.mobile_promotional_sections (is_active);

ALTER TABLE public.mobile_promotional_sections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can view active mobile sections" ON public.mobile_promotional_sections;
CREATE POLICY "Public can view active mobile sections" ON public.mobile_promotional_sections FOR SELECT USING (true);
DROP POLICY IF EXISTS "Allow anon insert mobile sections" ON public.mobile_promotional_sections;
CREATE POLICY "Allow anon insert mobile sections" ON public.mobile_promotional_sections FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS "Allow anon update mobile sections" ON public.mobile_promotional_sections;
CREATE POLICY "Allow anon update mobile sections" ON public.mobile_promotional_sections FOR UPDATE USING (true);
DROP POLICY IF EXISTS "Allow anon delete mobile sections" ON public.mobile_promotional_sections;
CREATE POLICY "Allow anon delete mobile sections" ON public.mobile_promotional_sections FOR DELETE USING (true);

-- Seed Data Awal Seksi Promo Mobile
INSERT INTO public.mobile_promotional_sections (title, subtitle, badge, icon, icon_bg, poster_image, category_filter, sort_order, is_active)
VALUES
('Sembako Murah', 'Koleksi promo pilihan hemat Shinemart', 'PROMO SPESIAL', '🔥', '#0077D6', 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80', 'sembako', 1, true),
('Frozen Food Pilihan', 'Nugget, sosis & stok olahan beku segar', 'KILAT & BEKU', '🧊', '#38B6FF', 'https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?auto=format&fit=crop&w=600&q=80', 'frozen', 2, true),
('Minuman & Snack Segar', 'Segarkan harimu dengan aneka camilan favorit', 'HEMAT SEGAR', '🥤', '#FF66C4', 'https://images.unsplash.com/photo-1621996346565-e3d5d6281741?auto=format&fit=crop&w=600&q=80', 'minuman', 3, true)
ON CONFLICT DO NOTHING;

-- 3. Publikasi Realtime untuk HP
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'mobile_banners') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mobile_banners;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'mobile_promotional_sections') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.mobile_promotional_sections;
  END IF;
END $$;`;

const SQL_STORE_BRANCHES_SCRIPT = `-- ==============================================================================
-- MIGRASI MULTI-CABANG SHINEMART: TABEL store_branches & AUTO-ROUTING HUB
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.store_branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    address TEXT NOT NULL,
    latitude NUMERIC(10, 6) NOT NULL,
    longitude NUMERIC(10, 6) NOT NULL,
    max_delivery_distance_km NUMERIC(5, 2) DEFAULT 10.0,
    base_delivery_fee NUMERIC(12, 2) DEFAULT 10000,
    delivery_fee_per_km NUMERIC(12, 2) DEFAULT 2500,
    free_delivery_min_spend NUMERIC(12, 2) DEFAULT 30000,
    store_whatsapp VARCHAR(50) DEFAULT '6287782603733',
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_main_branch BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.store_branches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can read active branches" ON public.store_branches;
CREATE POLICY "Public can read active branches" ON public.store_branches FOR SELECT USING (true);
DROP POLICY IF EXISTS "Admin can manage branches" ON public.store_branches;
CREATE POLICY "Admin can manage branches" ON public.store_branches FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.store_branches(id) ON DELETE SET NULL;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS branch_name VARCHAR(150);`;

const SQL_PRODUCTS_BARCODE_SCRIPT = `-- ==============================================================================
-- SHINEMART SUPABASE - PENAMBAHAN KOLOM BARCODE PADA TABEL PRODUCTS
-- Jalankan script ini di SQL Editor Supabase agar kolom barcode tersedia.
-- ==============================================================================

ALTER TABLE public.products
ADD COLUMN IF NOT EXISTS barcode TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_products_barcode
ON public.products (barcode);`;

const SQL_PRODUCTS_STORAGE_SCRIPT = `-- =========================================================================
-- SETUP SUPABASE STORAGE: BUCKET 'products' UNTUK FOTO PRODUK
-- Jalankan 1x di SQL Editor Supabase agar upload foto produk diizinkan.
-- =========================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'products',
    'products',
    true,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

DROP POLICY IF EXISTS "Public can view product images" ON storage.objects;
DROP POLICY IF EXISTS "Admin can manage product images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon upload product images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon update product images" ON storage.objects;
DROP POLICY IF EXISTS "Allow anon delete product images" ON storage.objects;
DROP POLICY IF EXISTS "Public Access Products Storage" ON storage.objects;
DROP POLICY IF EXISTS "Allow Upload Products Storage" ON storage.objects;
DROP POLICY IF EXISTS "Allow Update Products Storage" ON storage.objects;
DROP POLICY IF EXISTS "Allow Delete Products Storage" ON storage.objects;

CREATE POLICY "Public Access Products Storage"
ON storage.objects FOR SELECT
USING (bucket_id = 'products');

CREATE POLICY "Allow Upload Products Storage"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'products');

CREATE POLICY "Allow Update Products Storage"
ON storage.objects FOR UPDATE
USING (bucket_id = 'products')
WITH CHECK (bucket_id = 'products');

CREATE POLICY "Allow Delete Products Storage"
ON storage.objects FOR DELETE
USING (bucket_id = 'products');`;

let currentActiveSqlScript = SQL_MOBILE_PROMOS_SCRIPT;

function switchSqlScriptTab(tabName) {
  const btnMobile = document.getElementById("sqlTabBtnMobile");
  const btnBanners = document.getElementById("sqlTabBtnBanners");
  const btnSections = document.getElementById("sqlTabBtnSections");
  const btnSettings = document.getElementById("sqlTabBtnSettings");
  const btnBranches = document.getElementById("sqlTabBtnBranches");
  const btnBarcode = document.getElementById("sqlTabBtnBarcode");
  const btnStorage = document.getElementById("sqlTabBtnStorage");
  const codeEl = document.getElementById("sqlScriptContent");
  const descEl = document.getElementById("sqlScriptDescription");
  const tipEl = document.getElementById("sqlScriptTipText");

  const inactiveClass = "px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 text-slate-600 hover:text-slate-900 whitespace-nowrap";
  const activeClass = "px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 bg-white text-[#0077d6] shadow-sm whitespace-nowrap";

  if (btnMobile) btnMobile.className = inactiveClass;
  if (btnBanners) btnBanners.className = inactiveClass;
  if (btnSections) btnSections.className = inactiveClass;
  if (btnSettings) btnSettings.className = inactiveClass;
  if (btnBranches) btnBranches.className = inactiveClass;
  if (btnBarcode) btnBarcode.className = inactiveClass;
  if (btnStorage) btnStorage.className = inactiveClass;

  if (tabName === "storage") {
    if (btnStorage) btnStorage.className = activeClass;
    currentActiveSqlScript = SQL_PRODUCTS_STORAGE_SCRIPT;
    if (descEl) descEl.textContent = "Script untuk membuat bucket 'products' sekaligus mengaktifkan izin upload/edit foto produk (mengatasi error RLS):";
    if (tipEl) tipEl.textContent = "Jalankan script ini 1x di SQL Editor Supabase. Setelah selesai, langsung klik Simpan Perubahan lagi di modal Edit Produk!";
  } else if (tabName === "barcode") {
    if (btnBarcode) btnBarcode.className = activeClass;
    currentActiveSqlScript = SQL_PRODUCTS_BARCODE_SCRIPT;
    if (descEl) descEl.textContent = "Script 1 langkah untuk menambahkan kolom barcode ke tabel products di Supabase:";
    if (tipEl) tipEl.textContent = "Aman dijalankan berkali-kali (IF NOT EXISTS). Setelah dijalankan, Anda bisa langsung Import Barcode (Excel) di Kelola Produk!";
  } else if (tabName === "banners") {
    if (btnBanners) btnBanners.className = activeClass;
    currentActiveSqlScript = SQL_BANNERS_SCRIPT;
    if (descEl) descEl.textContent = "Script tabel banners untuk slider promosi di halaman utama Website (Desktop/Katalog Online):";
    if (tipEl) tipEl.textContent = "Otomatis membuat tabel banners, konfigurasi bucket storage banners, serta policy akses RLS.";
  } else if (tabName === "sections") {
    if (btnSections) btnSections.className = activeClass;
    currentActiveSqlScript = typeof SQL_SECTIONS_SCRIPT !== "undefined" ? SQL_SECTIONS_SCRIPT : SQL_BANNERS_SCRIPT;
    if (descEl) descEl.textContent = "Script tabel promotional_sections & promotional_section_items untuk seksi promo website:";
    if (tipEl) tipEl.textContent = "Membuat tabel seksi promo beranda dan relasi produk pilihan per-item.";
  } else if (tabName === "settings") {
    if (btnSettings) btnSettings.className = activeClass;
    currentActiveSqlScript = typeof SQL_STORE_SETTINGS_SCRIPT !== "undefined" ? SQL_STORE_SETTINGS_SCRIPT : SQL_MOBILE_PROMOS_SCRIPT;
    if (descEl) descEl.textContent = "Script tabel store_settings untuk konfigurasi buka/tutup toko dan tarif ongkir kilat:";
    if (tipEl) tipEl.textContent = "Menyimpan status toko buka/tutup, radius maksimal, tarif per km, dan gratis ongkir.";
  } else if (tabName === "branches") {
    if (btnBranches) btnBranches.className = activeClass;
    currentActiveSqlScript = SQL_STORE_BRANCHES_SCRIPT;
    if (descEl) descEl.textContent = "Script tabel store_branches untuk multi-cabang dan auto-routing pengiriman:";
    if (tipEl) tipEl.textContent = "Membuat tabel store_branches lengkap dengan kolom relasi branch_id pada tabel orders.";
  } else {
    if (btnMobile) btnMobile.className = activeClass;
    currentActiveSqlScript = SQL_MOBILE_PROMOS_SCRIPT;
    if (descEl) descEl.textContent = "Script SQL khusus Mobile App: tabel mobile_banners dan mobile_promotional_sections:";
    if (tipEl) tipEl.textContent = "Membuat tabel terpisah untuk Mobile App agar tidak tercampur dengan banner & promo website!";
  }

  if (codeEl) codeEl.textContent = currentActiveSqlScript;
}

function openSqlGuideModal(preferredTab = "mobile") {
  switchSqlScriptTab(preferredTab);
  const modal = document.getElementById("sqlGuideModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeSqlGuideModal() {
  const modal = document.getElementById("sqlGuideModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function copySqlScript() {
  const textToCopy = currentActiveSqlScript || SQL_BANNERS_SCRIPT;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(textToCopy).then(() => {
      showAdminToast("Script SQL berhasil disalin ke clipboard!", "success");
    }).catch(() => {
      fallbackCopyText(textToCopy);
    });
  } else {
    fallbackCopyText(textToCopy);
  }
}

function fallbackCopyText(text) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
  showAdminToast("Script SQL berhasil disalin ke clipboard!", "success");
}

/**
 * ============================================================
 * MODAL PRATINJAU FOTO PRODUK JELAS / LIGHTBOX ADMIN
 * ============================================================
 */
function openProductImageModal(imgUrl, title = "Foto Produk", category = "Produk") {
  const modal = document.getElementById("imagePreviewModal");
  const modalImg = document.getElementById("previewImageModalImg");
  const modalTitle = document.getElementById("previewImageModalTitle");
  const modalCategory = document.getElementById("previewImageModalCategory");
  const modalLink = document.getElementById("previewImageModalLink");

  if (!modal || !modalImg) return;

  const validUrl = imgUrl || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  modalImg.src = validUrl;
  modalImg.onerror = () => {
    modalImg.src = "https://images.unsplash.com/photo-1542838132-92c53300491e?w=500";
  };

  if (modalTitle) modalTitle.textContent = title;
  if (modalCategory) modalCategory.textContent = `Kategori: ${category}`;
  if (modalLink) modalLink.href = validUrl;

  modal.classList.remove("hidden");
  modal.classList.add("flex");
  document.body.style.overflow = "hidden";
}

/**
 * Pratinjau foto produk dari dalam modal edit
 */
function openEditModalImagePreview() {
  const imgElem = document.getElementById("editImagePreview");
  const inputUrl = document.getElementById("editProductImageUrl");
  const nameInput = document.getElementById("editProductName");
  const catInput = document.getElementById("editProductCategory");

  const rawUrl = (inputUrl && inputUrl.value.trim()) ? inputUrl.value.trim() : (imgElem ? imgElem.src : "");
  const formattedUrl = formatGoogleDriveImageUrl(rawUrl);
  const title = (nameInput && nameInput.value.trim()) ? nameInput.value.trim() : "Pratinjau Foto Produk";
  const category = (catInput && catInput.value) ? catInput.value : "Produk";

  openProductImageModal(formattedUrl, title, category);
}

function closeImagePreviewModal(event) {
  if (event && event.target && event.target.closest(".relative") && !event.target.closest("button")) {
    return;
  }
  const modal = document.getElementById("imagePreviewModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    document.body.style.overflow = "";
  }
}

// Support tombol ESC untuk menutup modal foto produk
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeImagePreviewModal();
    closeSectionModal();
    closeProductPickerModal();
  }
});

/**
 * ==============================================================================
 * DYNAMIC PROMOTIONAL SECTIONS / CATALOG MANAGER (KLIK INDOMARET STYLE)
 * Modul Lengkap CRUD Seksi Promosi + Pemilih Produk (Product Picker)
 * ==============================================================================
 */
let liveSupabaseSections = [];
let selectedSectionProducts = []; // Array produk yang sedang dipilih untuk seksi ini

/**
 * Memuat daftar seksi promo dari database Supabase
 */
async function loadSupabaseSectionsList() {
  const tbody = document.getElementById("supabaseSectionsTableBody");
  const countBadge = document.getElementById("supabaseSectionsCount");
  const topBadge = document.getElementById("adminSectionCountBadge");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="7" class="text-center py-8 text-xs text-slate-400">
        <i class="fas fa-spinner fa-spin mr-1.5 text-sky-500"></i> Memuat seksi promo dari database Supabase...
      </td>
    </tr>
  `;

  const supabaseClient = getSupabaseClient();
  if (!supabaseClient) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center py-8 text-xs text-pink-500">
          Supabase belum terkonfigurasi.
        </td>
      </tr>
    `;
    return;
  }

  try {
    // 1. Ambil data seksi
    const { data: sections, error: secError } = await supabaseClient
      .from("promotional_sections")
      .select("*")
      .order("display_order", { ascending: true });

    if (secError) throw secError;

    // 2. Ambil data relasi items
    let items = [];
    try {
      const { data: rawItems, error: itemError } = await supabaseClient
        .from("promotional_section_items")
        .select("id, section_id, product_id, sort_order")
        .order("sort_order", { ascending: true });

      if (!itemError && rawItems) {
        // Map product_id ke liveSupabaseProducts yang sudah ada di memory
        const prodMap = new Map((liveSupabaseProducts || []).map(p => [String(p.id), p]));
        items = rawItems.map(it => ({
          ...it,
          products: prodMap.get(String(it.product_id)) || null
        }));
      }
    } catch (itErr) {
      console.warn("Info item seksi:", itErr);
    }

    // Gabungkan item ke seksi
    const itemsBySec = {};
    items.forEach((it) => {
      if (!itemsBySec[it.section_id]) itemsBySec[it.section_id] = [];
      if (it.products) itemsBySec[it.section_id].push(it.products);
    });

    liveSupabaseSections = (sections || []).map((sec) => ({
      ...sec,
      products: itemsBySec[sec.id] || []
    }));

    if (countBadge) countBadge.textContent = `${liveSupabaseSections.length} Seksi`;
    if (topBadge) topBadge.textContent = liveSupabaseSections.length;
    const pillBadge = document.getElementById("supabaseSectionsCountBadge");
    if (pillBadge) pillBadge.textContent = liveSupabaseSections.length;

    renderSupabaseSectionsTable(liveSupabaseSections);
  } catch (err) {
    console.error("Gagal load sections:", err);
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center py-8 text-xs text-pink-500 font-bold">
          <i class="fas fa-exclamation-triangle mr-1 text-pink-500"></i>
          Gagal memuat data: ${err.message || err}. Pastikan Anda sudah menjalankan script SQL migration di Supabase.
        </td>
      </tr>
    `;
  }
}

/**
 * Render tabel seksi promo di Admin
 */
function renderSupabaseSectionsTable(sections) {
  const tbody = document.getElementById("supabaseSectionsTableBody");
  if (!tbody) return;

  if (sections.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center py-10 text-xs text-slate-400">
          <i class="fas fa-layer-group text-3xl mb-2 text-slate-300 block"></i>
          Belum ada Seksi Promo. Klik tombol <strong>"Buat Seksi Promo Baru"</strong> untuk menambahkan tema koleksi promo Shinemart.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = sections.map((sec, idx) => {
    const bannerImg = formatGoogleDriveImageUrl(sec.banner_image_url);
    const prodCount = sec.products ? sec.products.length : 0;
    const isActive = Boolean(sec.is_active);

    // Mini thumbnails preview produk
    const miniThumbnailsHtml = (sec.products || []).slice(0, 5).map((p) => {
      const pImg = formatGoogleDriveImageUrl(p.image_url || p.imageUrl);
      return `
        <div class="w-8 h-8 rounded-lg bg-white border border-slate-200 overflow-hidden shrink-0 p-0.5" title="${p.name}">
          <img src="${pImg}" alt="${p.name}" class="w-full h-full object-contain" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
        </div>
      `;
    }).join("");

    return `
      <tr class="hover:bg-sky-50/30 border-b border-slate-100 transition text-xs">
        <td class="py-3 px-3 font-mono text-slate-400 text-center">${idx + 1}</td>
        
        <!-- Banner Kiri -->
        <td class="py-3 px-3">
          <div class="w-20 h-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shadow-sm relative group cursor-pointer" onclick="openProductImageModal('${bannerImg}', '${sec.title.replace(/'/g, "\\'")}', 'Banner Seksi')">
            <img src="${bannerImg}" alt="${sec.title}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=800';">
            <div class="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition text-xs font-bold">
              <i class="fas fa-search-plus"></i>
            </div>
          </div>
        </td>

        <!-- Info Seksi -->
        <td class="py-3 px-4">
          <div class="font-extrabold text-slate-800 text-sm mb-1">${sec.title}</div>
          <div class="text-[11px] text-slate-400 flex items-center gap-1.5 mb-1.5">
            <i class="fas fa-link text-[#38b6ff]"></i>
            <span class="truncate max-w-[200px]">${sec.see_all_url || '#katalog'}</span>
          </div>
          <div>
            ${getSectionThemeBadgeHtml(sec.bg_color)}
          </div>
        </td>

        <!-- Daftar Produk -->
        <td class="py-3 px-4">
          <div class="flex items-center gap-1 mb-1.5">
            ${miniThumbnailsHtml}
            ${prodCount > 5 ? `<span class="text-[10px] text-slate-400 font-bold ml-1">+${prodCount - 5} lainnya</span>` : ''}
          </div>
          <span class="text-[11px] font-bold text-[#0077d6] bg-sky-50 px-2 py-0.5 rounded-md inline-block">
            ${prodCount} Produk Terhubung
          </span>
        </td>

        <!-- Urutan -->
        <td class="py-3 px-3 text-center font-bold text-slate-700">
          #${sec.display_order}
        </td>

        <!-- Status Saklar -->
        <td class="py-3 px-3 text-center">
          <button onclick="toggleSectionStatus('${sec.id}', ${!isActive})"
            class="px-2.5 py-1 rounded-full text-[10px] font-extrabold transition shadow-sm ${
              isActive ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
            }">
            <i class="fas ${isActive ? 'fa-check-circle' : 'fa-pause-circle'} mr-1"></i>
            ${isActive ? 'Aktif' : 'Nonaktif'}
          </button>
        </td>

        <!-- Aksi -->
        <td class="py-3 px-4 text-center">
          <div class="flex items-center justify-center gap-1.5">
            <button onclick="openEditSectionModal('${sec.id}')"
              class="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-[#38b6ff] text-[#0077d6] hover:text-white transition font-bold text-xs"
              title="Edit Seksi Promo">
              <i class="fas fa-edit mr-1"></i> Edit
            </button>
            <button onclick="deleteSectionFromSupabase('${sec.id}', '${sec.title.replace(/'/g, "\\'")}')"
              class="px-2.5 py-1.5 rounded-xl bg-pink-50 hover:bg-pink-500 text-pink-600 hover:text-white transition font-bold text-xs"
              title="Hapus Seksi Promo">
              <i class="fas fa-trash-alt mr-1"></i> Hapus
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

// ==============================================================================
// PENGATURAN TEMA WARNA SOLID TEGAS SEKSI PROMO & UPLOAD PNG TRANSPARAN
// ==============================================================================
let selectedSectionBannerFile = null;

const SECTION_THEME_CONFIGS = {
  auto: {
    name: "Otomatis (Solid Biru Default)",
    desc: "Warna solid tegas default tanpa gradasi",
    bg: "#0077D6",
    border: "#0064B5",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  sky: {
    name: "Biru Shinemart",
    desc: "Warna biru solid tegas khas Shinemart",
    bg: "#0077D6",
    border: "#0064B5",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  pink: {
    name: "Pink Berry",
    desc: "Warna merah muda tegas untuk promo spesial",
    bg: "#D91E63",
    border: "#B81652",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  emerald: {
    name: "Hijau Segar",
    desc: "Warna hijau solid untuk produk fresh & sembako",
    bg: "#0D7A52",
    border: "#096141",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  orange: {
    name: "Oranye Hangat",
    desc: "Warna oranye solid untuk camilan & bakery",
    bg: "#D95B00",
    border: "#B84C00",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  purple: {
    name: "Ungu Mewah",
    desc: "Warna ungu solid eksklusif",
    bg: "#5B21B6",
    border: "#4C1D95",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  brown: {
    name: "Cokelat Elegan",
    desc: "Warna cokelat tua tegas ala Super Brand Day",
    bg: "#5A331A",
    border: "#472714",
    iconBg: "rgba(255, 255, 255, 0.2)"
  },
  red: {
    name: "Merah Promo",
    desc: "Warna merah tegas untuk diskon besar",
    bg: "#B91C1C",
    border: "#991B1B",
    iconBg: "rgba(255, 255, 255, 0.2)"
  }
};

function isDarkSolidHex(colorStr) {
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
  return ((r * 299 + g * 587 + b * 114) / 1000) < 155;
}

function hexToRgbaHelper(hex, alpha = 1) {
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

function getSectionThemeBadgeHtml(bgVal) {
  const key = bgVal || 'auto';
  if (key === 'auto') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#0077D6"></span> Solid Otomatis</span>`;
  } else if (key === 'sky') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#0077D6"></span> Biru</span>`;
  } else if (key === 'pink') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-pink-700 bg-pink-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#D91E63"></span> Pink</span>`;
  } else if (key === 'emerald') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#0D7A52"></span> Hijau</span>`;
  } else if (key === 'orange') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#D95B00"></span> Oranye</span>`;
  } else if (key === 'purple') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#5B21B6"></span> Ungu</span>`;
  } else if (key === 'brown') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#5A331A"></span> Cokelat</span>`;
  } else if (key === 'red') {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:#B91C1C"></span> Merah</span>`;
  } else {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md"><span class="w-2 h-2 rounded-full inline-block" style="background:${key}"></span> Kustom</span>`;
  }
}

function applySectionPreviewSurface(solidColor, borderColor, labelText, subText) {
  const previewBox = document.getElementById("sectionThemePreviewBox");
  const previewStage = document.getElementById("sectionBannerPreviewStage");
  const previewText = document.getElementById("previewBoxText");
  const previewSubtext = document.getElementById("previewBoxSubtext");
  const previewIcon = document.getElementById("previewBoxIcon");
  const isDark = isDarkSolidHex(solidColor);

  if (previewBox) {
    previewBox.style.background = solidColor;
    previewBox.style.backgroundColor = solidColor;
    previewBox.style.borderColor = borderColor || solidColor;
  }
  if (previewStage) {
    previewStage.style.backgroundColor = solidColor;
  }
  if (previewText) {
    previewText.textContent = labelText;
    previewText.style.color = isDark ? "#ffffff" : "#0f172a";
  }
  if (previewSubtext) {
    previewSubtext.textContent = subText || "Background solid tegas tanpa gradasi";
    previewSubtext.style.color = isDark ? "rgba(255,255,255,0.8)" : "#334155";
  }
  if (previewIcon) {
    previewIcon.style.background = isDark ? "rgba(255,255,255,0.2)" : "rgba(15,23,42,0.1)";
    previewIcon.style.color = isDark ? "#ffffff" : "#0f172a";
  }
}

function handleSectionThemeChange(themeKey) {
  const bgInput = document.getElementById("sectionBgColorInput");
  if (!bgInput) return;

  // Reset highlight border
  ["Auto", "Sky", "Pink", "Emerald", "Orange", "Purple", "Brown", "Red", "Custom"].forEach(id => {
    const el = document.getElementById(`labelTheme${id}`);
    if (el) {
      el.classList.remove("border-[#38b6ff]", "border-pink-500", "border-emerald-500", "border-orange-500", "border-purple-500", "border-slate-700", "border-2", "ring-2", "ring-offset-1");
      el.classList.add("border-slate-200");
    }
  });

  if (themeKey === "custom") {
    const customHex = document.getElementById("sectionCustomColorInput")?.value || "#5A331A";
    bgInput.value = customHex;
    const labelEl = document.getElementById("labelThemeCustom");
    if (labelEl) {
      labelEl.classList.remove("border-slate-200");
      labelEl.classList.add("ring-2", "ring-slate-700", "border-slate-700");
    }
    applySectionPreviewSurface(
      customHex,
      customHex,
      `Tema: Warna Kustom (${customHex.toUpperCase()})`,
      "Background solid tegas tanpa gradasi"
    );
    return;
  }

  bgInput.value = themeKey;
  const conf = SECTION_THEME_CONFIGS[themeKey] || SECTION_THEME_CONFIGS.auto;
  const capitalKey = themeKey.charAt(0).toUpperCase() + themeKey.slice(1);
  const labelEl = document.getElementById(`labelTheme${capitalKey}`);
  if (labelEl) {
    labelEl.classList.remove("border-slate-200");
    labelEl.classList.add("ring-2", "ring-offset-1", "border-[#38b6ff]");
  }

  applySectionPreviewSurface(
    conf.bg,
    conf.border,
    `Tema: ${conf.name} (${conf.bg})`,
    conf.desc
  );
}

function handleCustomColorInput(hex) {
  if (!hex) return;
  const colorPicker = document.getElementById("sectionCustomColorInput");
  const colorText = document.getElementById("sectionCustomColorText");
  const customRadio = document.querySelector('input[name="sectionThemeRadio"][value="custom"]');

  if (colorPicker && colorPicker.value !== hex) colorPicker.value = hex;
  if (colorText && colorText.value !== hex) colorText.value = hex;
  if (customRadio) customRadio.checked = true;

  handleSectionThemeChange("custom");
}

function extractColorFromCurrentBannerPreview() {
  const img = document.getElementById("sectionBannerPreviewImg");
  if (!img) return;

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = 16;
    canvas.height = 16;
    ctx.drawImage(img, 0, 0, 16, 16);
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
      const hex = "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
      handleCustomColorInput(hex);
      showAdminToast(`Berhasil mengambil warna solid dominan dari gambar (${hex})!`, "success");
      return;
    }
  } catch (e) {
    console.warn("CORS/Canvas detection info:", e);
  }
  showAdminToast("Tidak bisa membaca pixel gambar eksternal (CORS). Pilih preset warna atau unggah file PNG langsung.", "info");
}

/**
 * Upload file gambar kategori/promo (PNG transparan dipertahankan tanpa konversi)
 */
function handleSectionBannerFileSelected(input) {
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];
  if (file.size > 5 * 1024 * 1024) {
    showAdminToast("Ukuran gambar melebihi batas 5 MB. Pilih gambar lebih kecil.", "error");
    input.value = "";
    return;
  }

  selectedSectionBannerFile = file;
  const label = document.getElementById("sectionBannerFileLabel");
  const clearBtn = document.getElementById("btnClearSectionBannerFile");
  if (label) label.textContent = `${file.name} (${(file.size / 1024).toFixed(0)} KB)`;
  if (clearBtn) clearBtn.classList.remove("hidden");

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = document.getElementById("sectionBannerPreviewImg");
    if (img) img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function clearSectionBannerFile() {
  selectedSectionBannerFile = null;
  const fileInput = document.getElementById("sectionBannerFileInput");
  const label = document.getElementById("sectionBannerFileLabel");
  const clearBtn = document.getElementById("btnClearSectionBannerFile");
  if (fileInput) fileInput.value = "";
  if (label) label.textContent = "Pilih / Upload Gambar PNG (Transparan Didukung)";
  if (clearBtn) clearBtn.classList.add("hidden");

  const urlVal = document.getElementById("sectionBannerUrlInput")?.value?.trim() || "";
  updateSectionBannerPreview(urlVal);
}

async function uploadSectionBannerWithFallback(supabaseClient, file) {
  const rawExt = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  const contentType = file.type || (rawExt === "png" ? "image/png" : "image/webp");
  const fileName = `sections/sec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${rawExt}`;
  const uploadOpts = {
    cacheControl: "3600",
    upsert: true,
    contentType
  };

  // 1. Upload utama ke bucket 'banners' (format asli / PNG transparan terjaga)
  const primary = await supabaseClient.storage
    .from("banners")
    .upload(fileName, file, uploadOpts);

  if (!primary.error) {
    const { data: pub } = supabaseClient.storage.from("banners").getPublicUrl(fileName);
    if (pub?.publicUrl) return pub.publicUrl;
  }

  // 2. Fallback ke bucket 'products' jika 'banners' terkena RLS / belum ada
  if (isStorageRlsOrBucketError(primary.error)) {
    const secondary = await supabaseClient.storage
      .from("products")
      .upload(fileName, file, uploadOpts);

    if (!secondary.error) {
      const { data: pubFallback } = supabaseClient.storage.from("products").getPublicUrl(fileName);
      if (pubFallback?.publicUrl) return pubFallback.publicUrl;
    }
  }

  throw new Error(`Upload gambar PNG gagal: ${primary.error?.message || "Periksa bucket & policy Supabase Storage."}`);
}

/**
 * Buka modal tambah seksi
 */
function openAddSectionModal() {
  const form = document.getElementById("sectionForm");
  if (form) form.reset();

  document.getElementById("sectionId").value = "";
  document.getElementById("sectionModalTitle").textContent = "Buat Seksi Promo Baru";
  document.getElementById("sectionDisplayOrderInput").value = liveSupabaseSections.length + 1;
  document.getElementById("sectionSeeAllUrlInput").value = "#katalog";
  document.getElementById("sectionIsActiveInput").checked = true;
  clearSectionBannerFile();

  // Reset tema ke auto
  const autoRadio = document.querySelector('input[name="sectionThemeRadio"][value="auto"]');
  if (autoRadio) autoRadio.checked = true;
  handleSectionThemeChange("auto");

  updateSectionBannerPreview("");
  selectedSectionProducts = [];
  renderSelectedProductsList();

  const modal = document.getElementById("sectionModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

/**
 * Buka modal edit seksi
 */
function openEditSectionModal(sectionId) {
  const sec = liveSupabaseSections.find((s) => String(s.id) === String(sectionId));
  if (!sec) return;

  document.getElementById("sectionId").value = sec.id;
  document.getElementById("sectionModalTitle").textContent = "Edit Seksi Promo";
  document.getElementById("sectionTitleInput").value = sec.title;
  document.getElementById("sectionDisplayOrderInput").value = sec.display_order;
  document.getElementById("sectionSeeAllUrlInput").value = sec.see_all_url || "#katalog";
  document.getElementById("sectionBannerUrlInput").value = sec.banner_image_url;
  document.getElementById("sectionIsActiveInput").checked = Boolean(sec.is_active);
  clearSectionBannerFile();

  // Set tema warna
  const savedBg = sec.bg_color || "auto";
  const matchedRadio = document.querySelector(`input[name="sectionThemeRadio"][value="${savedBg}"]`);
  if (matchedRadio) {
    matchedRadio.checked = true;
    handleSectionThemeChange(savedBg);
  } else if (String(savedBg).startsWith("#")) {
    handleCustomColorInput(savedBg);
  } else {
    const autoRadio = document.querySelector('input[name="sectionThemeRadio"][value="auto"]');
    if (autoRadio) autoRadio.checked = true;
    handleSectionThemeChange("auto");
  }

  updateSectionBannerPreview(sec.banner_image_url);
  selectedSectionProducts = [...(sec.products || [])];
  renderSelectedProductsList();

  const modal = document.getElementById("sectionModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeSectionModal() {
  clearSectionBannerFile();
  const modal = document.getElementById("sectionModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function updateSectionBannerPreview(url) {
  const img = document.getElementById("sectionBannerPreviewImg");
  if (img && !selectedSectionBannerFile) {
    img.src = formatGoogleDriveImageUrl(url) || "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800";
  }
}

/**
 * Render list produk yang sedang dipilih di dalam form seksi
 */
function renderSelectedProductsList() {
  const container = document.getElementById("selectedProductsListContainer");
  const countBadge = document.getElementById("selectedProductsCountBadge");
  if (!container) return;

  if (countBadge) countBadge.textContent = `${selectedSectionProducts.length} Produk`;

  if (selectedSectionProducts.length === 0) {
    container.innerHTML = `
      <span class="text-[11px] text-slate-400 mx-auto">Belum ada produk yang dipilih. Klik tombol "+ Pilih Produk" di atas.</span>
    `;
    return;
  }

  container.innerHTML = selectedSectionProducts.map((p, idx) => {
    const pImg = formatGoogleDriveImageUrl(p.image_url || p.imageUrl);
    return `
      <div class="w-20 bg-white p-2 rounded-2xl border border-slate-200 text-center shrink-0 relative group shadow-sm">
        <img src="${pImg}" alt="${p.name}" class="w-12 h-12 object-contain mx-auto mb-1" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
        <span class="block text-[10px] font-bold text-slate-700 truncate">${p.name}</span>
        <span class="block text-[9px] text-[#0077d6] font-semibold">${formatRupiah(p.price)}</span>
        
        <!-- Tombol Hapus Produk dari Seksi -->
        <button type="button" onclick="removeProductFromSection(${idx})"
          class="absolute -top-1.5 -right-1.5 w-5 h-5 bg-pink-500 hover:bg-pink-600 text-white rounded-full text-[10px] font-black flex items-center justify-center shadow transition"
          title="Hapus Produk dari Seksi">
          ✕
        </button>
      </div>
    `;
  }).join("");
}

function removeProductFromSection(index) {
  selectedSectionProducts.splice(index, 1);
  renderSelectedProductsList();
}

/**
 * Simpan Seksi Promo ke Supabase
 */
async function handleSaveSection(event) {
  event.preventDefault();

  const id = document.getElementById("sectionId")?.value;
  const title = document.getElementById("sectionTitleInput")?.value?.trim();
  const display_order = Number(document.getElementById("sectionDisplayOrderInput")?.value) || 1;
  const see_all_url = document.getElementById("sectionSeeAllUrlInput")?.value?.trim() || "#katalog";
  let banner_image_url = document.getElementById("sectionBannerUrlInput")?.value?.trim() || "";
  const bg_color = document.getElementById("sectionBgColorInput")?.value || "auto";
  const is_active = document.getElementById("sectionIsActiveInput")?.checked;

  if (!title || (!selectedSectionBannerFile && !banner_image_url)) {
    showAdminToast("Judul dan gambar/URL banner wajib diisi!", "error");
    return;
  }

  const supabaseClient = getAdminSupabaseClient() || getSupabaseClient();
  if (!supabaseClient) return;

  const btn = document.getElementById("btnSaveSection");
  const originalHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Menyimpan...`;
  }

  try {
    if (selectedSectionBannerFile) {
      if (btn) {
        btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1.5"></i> Mengupload PNG...`;
      }
      banner_image_url = await uploadSectionBannerWithFallback(supabaseClient, selectedSectionBannerFile);
      const urlInput = document.getElementById("sectionBannerUrlInput");
      if (urlInput) urlInput.value = banner_image_url;
    }

    let sectionId = id;
    const sectionPayload = {
      title,
      display_order,
      see_all_url,
      banner_image_url,
      bg_color,
      is_active
    };

    if (sectionId) {
      // 1. Update Tabel promotional_sections
      let { error: updateError } = await supabaseClient
        .from("promotional_sections")
        .update(sectionPayload)
        .eq("id", sectionId);

      // Fallback jika kolom bg_color belum di-migration di DB pengguna
      if (updateError && String(updateError.message).includes("bg_color")) {
        delete sectionPayload.bg_color;
        const retryRes = await supabaseClient
          .from("promotional_sections")
          .update(sectionPayload)
          .eq("id", sectionId);
        updateError = retryRes.error;
      }

      if (updateError) throw updateError;

      // 2. Hapus relasi lama
      await supabaseClient
        .from("promotional_section_items")
        .delete()
        .eq("section_id", sectionId);
    } else {
      // Insert Seksi Baru
      let insertRes = await supabaseClient
        .from("promotional_sections")
        .insert([sectionPayload])
        .select()
        .single();

      // Fallback jika kolom bg_color belum ada
      if (insertRes.error && String(insertRes.error.message).includes("bg_color")) {
        delete sectionPayload.bg_color;
        insertRes = await supabaseClient
          .from("promotional_sections")
          .insert([sectionPayload])
          .select()
          .single();
      }

      if (insertRes.error) throw insertRes.error;
      sectionId = insertRes.data.id;
    }

    // 3. Masukkan item produk relasi
    if (selectedSectionProducts.length > 0) {
      const itemsPayload = selectedSectionProducts.map((p, idx) => ({
        section_id: sectionId,
        product_id: p.id,
        sort_order: idx + 1
      }));

      const { error: itemsError } = await supabaseClient
        .from("promotional_section_items")
        .insert(itemsPayload);

      if (itemsError) throw itemsError;
    }

    selectedSectionBannerFile = null;
    showAdminToast("Seksi Promo berhasil disimpan ke database!", "success");
    closeSectionModal();
    loadSupabaseSectionsList();
  } catch (err) {
    console.error("Gagal simpan seksi:", err);
    showAdminToast(`Gagal menyimpan: ${err.message || err}`, "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

/**
 * Toggle Status Aktif / Nonaktif Seksi Promo
 */
async function toggleSectionStatus(sectionId, newStatus) {
  const supabaseClient = getSupabaseClient();
  if (!supabaseClient) return;

  try {
    const { error } = await supabaseClient
      .from("promotional_sections")
      .update({ is_active: newStatus })
      .eq("id", sectionId);

    if (error) throw error;

    showAdminToast(`Seksi promo berhasil ${newStatus ? 'diaktifkan' : 'dinonaktifkan'}!`, "success");
    loadSupabaseSectionsList();
  } catch (err) {
    showAdminToast(`Gagal mengubah status: ${err.message}`, "error");
  }
}

/**
 * Hapus Seksi Promo dari Supabase
 */
async function deleteSectionFromSupabase(sectionId, title) {
  if (!confirm(`Apakah Anda yakin ingin menghapus seksi promo "${title}"?\nProduk di dalamnya tidak akan terhapus dari katalog.`)) {
    return;
  }

  const supabaseClient = getSupabaseClient();
  if (!supabaseClient) return;

  try {
    const { error } = await supabaseClient
      .from("promotional_sections")
      .delete()
      .eq("id", sectionId);

    if (error) throw error;

    showAdminToast("Seksi promo berhasil dihapus!", "success");
    loadSupabaseSectionsList();
  } catch (err) {
    showAdminToast(`Gagal menghapus seksi: ${err.message}`, "error");
  }
}

/**
 * ==============================================================================
 * MODAL PRODUCT PICKER (PENCARIAN & PEMILIHAN PRODUK)
 * ==============================================================================
 */
let activeProductPickerTarget = "website";
let selectedMobileSectionProducts = [];

function openProductPickerModal(target = "website") {
  activeProductPickerTarget = target;
  const modal = document.getElementById("productPickerModal");
  const modalTitle = document.getElementById("productPickerModalTitle");
  const searchInput = document.getElementById("productPickerSearchInput");

  if (modalTitle) {
    modalTitle.textContent = target === "mobile" 
      ? "Pilih Produk Seksi Promo Mobile (HP)" 
      : "Pilih Produk untuk Seksi Promo";
  }

  if (searchInput) searchInput.value = "";

  renderProductPickerList("");

  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeProductPickerModal() {
  const modal = document.getElementById("productPickerModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function filterProductPickerList() {
  const query = document.getElementById("productPickerSearchInput")?.value || "";
  const category = document.getElementById("productPickerCategoryFilter")?.value || "all";
  renderProductPickerList(query, category);
}

function renderProductPickerList(query = "", category = "all") {
  const container = document.getElementById("productPickerListContainer");
  if (!container) return;

  const q = (query || "").toLowerCase().trim();
  const selectedCat = (category || "all").toLowerCase().trim();
  const allProducts = liveSupabaseProducts || [];

  let filtered = allProducts;

  // Filter Kategori
  if (selectedCat && selectedCat !== "all") {
    filtered = filtered.filter((p) => (p.category || "").toLowerCase().trim() === selectedCat);
  }

  // Filter Nama / Teks
  if (q) {
    filtered = filtered.filter((p) => 
      (p.name || "").toLowerCase().includes(q) || 
      (p.category || "").toLowerCase().includes(q)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="text-center py-8 text-slate-400">
        <i class="fas fa-box-open text-2xl mb-2 text-slate-300 block"></i>
        Tidak ditemukan produk yang cocok ${q ? `dengan "${query}"` : ""} ${selectedCat !== 'all' ? `di kategori ini` : ""}.
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.slice(0, 150).map((prod) => {
    const isSelected = activeProductPickerTarget === "mobile"
      ? selectedMobileSectionProducts.some((p) => String(p.id) === String(prod.id))
      : selectedSectionProducts.some((p) => String(p.id) === String(prod.id));

    const pImg = formatGoogleDriveImageUrl(prod.image_url || prod.imageUrl);

    return `
      <div onclick="togglePickProduct('${prod.id}')"
        class="flex items-center justify-between p-2.5 rounded-2xl border cursor-pointer transition ${
          isSelected ? 'border-[#38b6ff] bg-sky-50/70 shadow-sm' : 'border-slate-100 hover:bg-slate-50'
        }">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-white border border-slate-200 overflow-hidden p-1 shrink-0">
            <img src="${pImg}" alt="${prod.name}" class="w-full h-full object-contain" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
          </div>
          <div>
            <div class="font-bold text-slate-800 text-xs">${prod.name}</div>
            <div class="text-[11px] text-slate-400 font-medium">
              <span class="text-[#0077d6] font-bold">${formatRupiah(prod.price)}</span> &bull; 
              <span class="capitalize text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded text-[10px]">${prod.category || 'Sembako'}</span>
            </div>
          </div>
        </div>

        <div class="w-6 h-6 rounded-full flex items-center justify-center text-xs font-black transition ${
          isSelected ? 'bg-[#38b6ff] text-white shadow-sm' : 'border-2 border-slate-300 text-transparent'
        }">
          ✓
        </div>
      </div>
    `;
  }).join("");
}

function togglePickProduct(productId) {
  const prod = liveSupabaseProducts.find((p) => String(p.id) === String(productId));
  if (!prod) return;

  if (activeProductPickerTarget === "mobile") {
    const existingIdx = selectedMobileSectionProducts.findIndex((p) => String(p.id) === String(productId));
    if (existingIdx > -1) {
      selectedMobileSectionProducts.splice(existingIdx, 1);
    } else {
      selectedMobileSectionProducts.push(prod);
    }
    filterProductPickerList();
    renderSelectedMobileProductsList();
  } else {
    const existingIdx = selectedSectionProducts.findIndex((p) => String(p.id) === String(productId));
    if (existingIdx > -1) {
      selectedSectionProducts.splice(existingIdx, 1);
    } else {
      selectedSectionProducts.push(prod);
    }
    filterProductPickerList();
    renderSelectedProductsList();
  }
}

function renderSelectedMobileProductsList() {
  const container = document.getElementById("selectedMobileProductsListContainer");
  const countBadge = document.getElementById("selectedMobileProductsCountBadge");
  if (!container) return;

  if (countBadge) countBadge.textContent = `${selectedMobileSectionProducts.length} Produk`;

  if (selectedMobileSectionProducts.length === 0) {
    container.innerHTML = `
      <span class="text-[11px] text-slate-400 mx-auto">Belum ada produk yang dipilih. Klik tombol "+ Pilih Produk" di atas.</span>
    `;
    return;
  }

  container.innerHTML = selectedMobileSectionProducts.map((p, idx) => {
    const pImg = formatGoogleDriveImageUrl(p.image_url || p.imageUrl);
    return `
      <div class="w-20 bg-slate-50 p-2 rounded-2xl border border-slate-200 text-center shrink-0 relative group shadow-sm">
        <img src="${pImg}" alt="${p.name}" class="w-12 h-12 object-contain mx-auto mb-1 rounded-lg" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
        <span class="block text-[10px] font-bold text-slate-700 truncate" title="${p.name}">${p.name}</span>
        <span class="block text-[9px] text-[#0077d6] font-semibold">${formatRupiah(p.price)}</span>
        
        <!-- Tombol Hapus Produk dari Seksi Mobile -->
        <button type="button" onclick="removeProductFromMobileSection(${idx})"
          class="absolute -top-1.5 -right-1.5 w-5 h-5 bg-pink-500 hover:bg-pink-600 text-white rounded-full text-[10px] font-black flex items-center justify-center shadow transition"
          title="Hapus Produk dari Seksi">
          ✕
        </button>
      </div>
    `;
  }).join("");
}

function removeProductFromMobileSection(idx) {
  selectedMobileSectionProducts.splice(idx, 1);
  renderSelectedMobileProductsList();
  if (typeof filterProductPickerList === "function") filterProductPickerList();
}

function toggleMobileSectionProductMode(mode) {
  const customWrapper = document.getElementById("mobileSectionCustomProductsWrapper");
  const catWrapper = document.getElementById("mobileSectionCategoryWrapper");
  const customRadio = document.getElementById("mobileProductModeCustom");
  const catRadio = document.getElementById("mobileProductModeCategory");

  if (mode === "custom") {
    if (customRadio) customRadio.checked = true;
    if (customWrapper) customWrapper.classList.remove("hidden");
    if (catWrapper) catWrapper.classList.add("hidden");
  } else {
    if (catRadio) catRadio.checked = true;
    if (customWrapper) customWrapper.classList.add("hidden");
    if (catWrapper) catWrapper.classList.remove("hidden");
  }
}

// =========================================================================
// MODUL KHUSUS: LIVE ORDERS, SINKRONISASI PRODUK & OPERASIONAL MOBILE APP
// =========================================================================

let liveAdminOrders = [];
let currentOrderFilter = "ALL";
let orderSoundEnabled = true;
let ordersRealtimeSub = null;
let selectedOrderForModal = null;
let liveStoreSettings = {
  is_store_open: true,
  auto_close_notes: "Toko sedang tutup sementara. Pesanan kilat akan dibuka kembali pukul 07.00 WIB.",
  base_delivery_fee: 10000,
  delivery_fee_per_km: 2500,
  max_delivery_distance_km: 10,
  free_delivery_min_spend: 30000,
  store_whatsapp: "6287782603733"
};

/**
 * Notifikasi Suara Chime Ramah Web Audio API (Tanpa perlu file audio eksternal)
 */
function playOrderBellSound() {
  if (!orderSoundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    const now = ctx.currentTime;

    // Nada 1: E5 (659.25 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.35);

    // Nada 2: B5 (987.77 Hz)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(987.77, now + 0.15);
    gain2.gain.setValueAtTime(0.3, now + 0.15);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.15);
    osc2.stop(now + 0.7);
  } catch (err) {
    console.warn("Audio Context playback error:", err);
  }
}

/**
 * Toggle Bunyi Suara Notifikasi Pesanan Baru
 */
function toggleOrderSound() {
  orderSoundEnabled = !orderSoundEnabled;
  const icon = document.getElementById("orderSoundIcon");
  const label = document.getElementById("orderSoundLabel");
  const btn = document.getElementById("orderSoundToggleBtn");
  if (orderSoundEnabled) {
    if (icon) icon.className = "fas fa-volume-up";
    if (label) label.textContent = "Suara: Nyala";
    if (btn) {
      btn.className = "px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 bg-pink-50 text-[#ff66c4] border-pink-200";
    }
    playOrderBellSound();
    showAdminToast("Notifikasi suara pesanan aktif", "info");
  } else {
    if (icon) icon.className = "fas fa-volume-mute";
    if (label) label.textContent = "Suara: Mute";
    if (btn) {
      btn.className = "px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 bg-slate-100 text-slate-500 border-slate-300";
    }
    showAdminToast("Notifikasi suara pesanan dimatikan", "info");
  }
}

/**
 * Normalisasi Status Pesanan ke Kategori Standar
 */
function normalizeOrderStatus(rawStatus) {
  const s = String(rawStatus || "PENDING").trim().toUpperCase();
  if (s === "PENDING") return "PENDING";
  if (["PAID", "SETTLEMENT", "CAPTURE", "DIPROSES", "PICKING"].includes(s)) return "PICKING";
  if (s === "SEDANG DIKEMAS") return "PACKING";
  if (["DIANTAR", "DELIVERING", "SHIPPED"].includes(s)) return "DELIVERING";
  if (["SELESAI", "COMPLETED", "DELIVERED", "SUCCESS"].includes(s)) return "COMPLETED";
  if (["BATAL", "CANCELLED", "EXPIRED", "DENY", "FAILURE"].includes(s)) return "CANCELLED";
  return s;
}

/**
 * Label & Badge Style sesuai Status Pesanan
 */
function getStatusBadgeConfig(status) {
  const norm = normalizeOrderStatus(status);
  switch (norm) {
    case "PENDING":
      return {
        label: "Menunggu Bayar",
        badgeClass: "bg-amber-100 text-amber-800 border-amber-300",
        icon: "fa-clock",
        cardBorder: "border-l-4 border-l-amber-400"
      };
    case "PICKING":
      return {
        label: "Perlu Disiapkan (Picking)",
        badgeClass: "bg-sky-100 text-[#0077d6] border-sky-300 font-extrabold",
        icon: "fa-box-open",
        cardBorder: "border-l-4 border-l-[#38b6ff]"
      };
    case "PACKING":
      return {
        label: "Sedang Dikemas",
        badgeClass: "bg-purple-100 text-purple-800 border-purple-300 font-extrabold",
        icon: "fa-box",
        cardBorder: "border-l-4 border-l-purple-400"
      };
    case "DELIVERING":
      return {
        label: "Sedang Diantar",
        badgeClass: "bg-blue-100 text-blue-800 border-blue-300 font-extrabold",
        icon: "fa-motorcycle",
        cardBorder: "border-l-4 border-l-blue-500"
      };
    case "COMPLETED":
      return {
        label: "Selesai",
        badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-300",
        icon: "fa-check-circle",
        cardBorder: "border-l-4 border-l-emerald-500"
      };
    case "CANCELLED":
      return {
        label: "Dibatalkan",
        badgeClass: "bg-rose-100 text-rose-800 border-rose-300",
        icon: "fa-times-circle",
        cardBorder: "border-l-4 border-l-rose-400"
      };
    default:
      return {
        label: status || "Pesanan",
        badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
        icon: "fa-receipt",
        cardBorder: "border-l-4 border-l-slate-300"
      };
  }
}

/**
 * Inisialisasi Supabase Realtime Subscription untuk Live Orders
 */
function initAdminOrdersRealtime() {
  const client = getAdminSupabaseClient();
  if (!client) return;

  if (ordersRealtimeSub) {
    try {
      client.removeChannel(ordersRealtimeSub);
    } catch (_) {}
    ordersRealtimeSub = null;
  }

  try {
    ordersRealtimeSub = client
      .channel("admin-orders-realtime-channel")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders"
        },
        async (payload) => {
          console.log("[Admin Realtime Orders Event]:", payload);
          const indicator = document.getElementById("realtimeLiveIndicator");
          if (indicator) {
            indicator.classList.remove("bg-emerald-100", "text-emerald-800");
            indicator.classList.add("bg-pink-100", "text-pink-800");
            setTimeout(() => {
              indicator.classList.remove("bg-pink-100", "text-pink-800");
              indicator.classList.add("bg-emerald-100", "text-emerald-800");
            }, 1500);
          }

          if (payload.eventType === "INSERT") {
            playOrderBellSound();
            showAdminToast(`🔔 Pesanan Baru Masuk! #${payload.new.order_number || payload.new.id}`, "success");
            await loadAdminOrdersList(true);
          } else if (payload.eventType === "UPDATE") {
            const idx = liveAdminOrders.findIndex(o => String(o.id) === String(payload.new.id));
            if (idx > -1) {
              liveAdminOrders[idx] = { ...liveAdminOrders[idx], ...payload.new };
              updateOrderStatsCards();
              renderAdminOrdersList();
              if (selectedOrderForModal && String(selectedOrderForModal.id) === String(payload.new.id)) {
                openOrderDetailModal(payload.new.id);
              }
            } else {
              await loadAdminOrdersList(true);
            }
          } else if (payload.eventType === "DELETE") {
            liveAdminOrders = liveAdminOrders.filter(o => String(o.id) !== String(payload.old.id));
            updateOrderStatsCards();
            renderAdminOrdersList();
          }
        }
      )
      .subscribe((status) => {
        console.log("[Admin Orders Realtime Status]:", status);
        const indicator = document.getElementById("realtimeLiveIndicator");
        if (indicator) {
          if (status === "SUBSCRIBED") {
            indicator.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span> Realtime Aktif`;
          } else {
            indicator.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span> ${status}`;
          }
        }
      });
  } catch (err) {
    console.error("Gagal inisialisasi Realtime orders:", err);
  }
}

/**
 * Muat daftar pesanan dari tabel Supabase 'orders'
 */
async function loadAdminOrdersList(silent = false) {
  const container = document.getElementById("adminOrdersContainer");
  const client = getAdminSupabaseClient();

  if (!client) {
    if (container && !silent) {
      container.innerHTML = `
        <div class="text-center py-10 text-slate-400 text-xs">
          <i class="fas fa-exclamation-circle text-amber-500 text-2xl mb-2 block"></i>
          Kredensial Supabase belum terkonfigurasi.
        </div>
      `;
    }
    return;
  }

  if (container && !silent && liveAdminOrders.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 text-slate-400 text-xs">
        <i class="fas fa-spinner fa-spin text-xl text-[#38b6ff] mb-2 block"></i>
        Memuat data pesanan live...
      </div>
    `;
  }

  try {
    const { data, error } = await client
      .from("orders")
      .select(`
        *,
        order_items (*)
      `)
      .order("created_at", { ascending: false });

    if (error) {
      if (String(error.message).includes("order_items") || error.code === "PGRST200") {
        const { data: rawOrders, error: rawError } = await client
          .from("orders")
          .select("*")
          .order("created_at", { ascending: false });
        if (rawError) throw rawError;
        liveAdminOrders = rawOrders || [];
      } else {
        throw error;
      }
    } else {
      liveAdminOrders = data || [];
    }

    updateOrderStatsCards();
    renderAdminOrdersList();

  } catch (err) {
    console.error("Gagal mengambil daftar pesanan:", err);
    if (container && !silent) {
      container.innerHTML = `
        <div class="text-center py-8 text-rose-500 text-xs">
          <i class="fas fa-exclamation-triangle text-xl mb-2 block"></i>
          Gagal mengambil data pesanan: ${err.message || "Periksa koneksi Supabase"}
        </div>
      `;
    }
  }
}

/**
 * Update Ringkasan Angka Status di Bagian Atas
 */
function updateOrderStatsCards() {
  const countAll = liveAdminOrders.length;
  const countPending = liveAdminOrders.filter(o => normalizeOrderStatus(o.status) === "PENDING").length;
  const countPicking = liveAdminOrders.filter(o => ["PICKING", "PACKING"].includes(normalizeOrderStatus(o.status))).length;
  const countDelivering = liveAdminOrders.filter(o => normalizeOrderStatus(o.status) === "DELIVERING").length;
  const countCompleted = liveAdminOrders.filter(o => normalizeOrderStatus(o.status) === "COMPLETED").length;

  const statAllEl = document.getElementById("statCountAll");
  const statPendingEl = document.getElementById("statCountPending");
  const statPickingEl = document.getElementById("statCountPicking");
  const statDeliveringEl = document.getElementById("statCountDelivering");
  const statCompletedEl = document.getElementById("statCountCompleted");
  const topBadgeEl = document.getElementById("adminOrdersLiveBadge");

  if (statAllEl) statAllEl.textContent = countAll;
  if (statPendingEl) statPendingEl.textContent = countPending;
  if (statPickingEl) statPickingEl.textContent = countPicking;
  if (statDeliveringEl) statDeliveringEl.textContent = countDelivering;
  if (statCompletedEl) statCompletedEl.textContent = countCompleted;

  if (topBadgeEl) {
    topBadgeEl.textContent = countPicking > 0 ? countPicking : countAll;
    if (countPicking > 0) {
      topBadgeEl.className = "bg-pink-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full ml-0.5 animate-pulse";
    } else {
      topBadgeEl.className = "bg-slate-200 text-slate-700 text-[10px] font-black px-2 py-0.5 rounded-full ml-0.5";
    }
  }
}

/**
 * Filter Tampilan Pesanan Berdasarkan Status
 */
function filterOrdersByStatus(filterStatus) {
  currentOrderFilter = filterStatus;

  const chips = ["ALL", "PENDING", "PICKING", "DELIVERING", "COMPLETED", "CANCELLED"];
  chips.forEach(chip => {
    const btn = document.getElementById(`orderFilterChip_${chip}`);
    if (btn) {
      if (chip === filterStatus) {
        btn.className = "px-3.5 py-1.5 rounded-xl font-bold bg-[#0077d6] text-white shadow-sm transition shrink-0";
      } else {
        btn.className = "px-3.5 py-1.5 rounded-xl font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 transition shrink-0";
      }
    }
  });

  renderAdminOrdersList();
}

/**
 * Render Kartu-Kartu Pesanan ke Kontainer
 */
function renderAdminOrdersList() {
  const container = document.getElementById("adminOrdersContainer");
  if (!container) return;

  let filtered = [...liveAdminOrders];

  if (currentOrderFilter !== "ALL") {
    if (currentOrderFilter === "PICKING") {
      filtered = filtered.filter(o => ["PICKING", "PACKING"].includes(normalizeOrderStatus(o.status)));
    } else {
      filtered = filtered.filter(o => normalizeOrderStatus(o.status) === currentOrderFilter);
    }
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 text-slate-400 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
        <i class="fas fa-shopping-bag text-3xl mb-2 text-slate-300 block"></i>
        <div class="font-bold text-slate-700 text-xs">Belum ada pesanan ${currentOrderFilter !== 'ALL' ? `dengan filter ${currentOrderFilter}` : ''}</div>
        <p class="text-[11px] text-slate-400 mt-0.5">Pesanan baru yang dibuat di aplikasi HP akan muncul otomatis di sini.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(order => renderOrderCardHtml(order)).join("");
}

/**
 * HTML Template untuk Satu Kartu Pesanan
 */
function renderOrderCardHtml(order) {
  const normStatus = normalizeOrderStatus(order.status);
  const cfg = getStatusBadgeConfig(order.status);
  const items = order.order_items || [];
  const itemCount = items.reduce((acc, i) => acc + (Number(i.quantity) || 1), 0);

  let itemsSummary = "";
  if (items.length > 0) {
    const names = items.slice(0, 2).map(i => `${i.quantity}x ${i.product_name}`).join(", ");
    itemsSummary = items.length > 2 ? `${names}, +${items.length - 2} item lainnya` : names;
  } else {
    itemsSummary = "Rincian produk tersimpan";
  }

  const dateFormatted = order.created_at
    ? new Date(order.created_at).toLocaleString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      })
    : "-";

  const customerName = order.customer_name || "Pelanggan Shinemart";
  const customerPhone = order.customer_phone || "-";
  const cleanPhone = customerPhone.replace(/[^0-9]/g, "");
  const waUrl = cleanPhone ? `https://wa.me/${cleanPhone.startsWith('0') ? '62' + cleanPhone.slice(1) : cleanPhone}?text=${encodeURIComponent(`Halo Kak ${customerName}, terima kasih sudah berbelanja di Shinemart! Mengenai pesanan #${order.order_number || order.id}:`)}` : "#";

  return `
    <div class="bg-white rounded-2xl p-4 border border-slate-200/90 hover:border-[#38b6ff] transition shadow-sm ${cfg.cardBorder} flex flex-col md:flex-row md:items-center justify-between gap-4">
      
      <!-- Kolom Info Pesanan -->
      <div class="space-y-1.5 flex-1 cursor-pointer" onclick="openOrderDetailModal('${order.id}')">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono font-black text-xs sm:text-sm text-slate-800">#${order.order_number || order.id}</span>
          <span class="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${cfg.badgeClass} flex items-center gap-1">
            <i class="fas ${cfg.icon} text-[9px]"></i> ${cfg.label}
          </span>
          <span class="text-[11px] text-slate-400 font-medium ml-auto md:ml-0 flex items-center gap-1">
            <i class="far fa-clock text-[10px]"></i> ${dateFormatted}
          </span>
        </div>

        <div class="flex items-center gap-2 text-xs">
          <span class="font-extrabold text-slate-800">${customerName}</span>
          <span class="text-slate-300">&bull;</span>
          <span class="text-slate-500 font-mono">${customerPhone}</span>
        </div>

        <div class="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-xl flex items-center gap-2 border border-slate-100">
          <i class="fas fa-boxes text-[#38b6ff]"></i>
          <span class="truncate flex-1 font-medium">${itemsSummary}</span>
          <span class="font-bold text-slate-500 shrink-0">(${itemCount} pcs)</span>
        </div>

        ${order.shipping_address ? `
          <div class="text-[11px] text-slate-500 flex items-start gap-1.5 line-clamp-1">
            <i class="fas fa-map-marker-alt text-pink-500 mt-0.5 text-[10px]"></i>
            <span class="truncate">${order.shipping_address}</span>
          </div>
        ` : ''}
      </div>

      <!-- Kolom Aksi & Total Tagihan -->
      <div class="flex md:flex-col items-center md:items-end justify-between gap-2.5 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
        <div class="text-left md:text-right">
          <span class="text-[10px] text-slate-400 uppercase font-bold block">Total Tagihan</span>
          <span class="font-black text-sm md:text-base text-[#0077d6]">${formatRupiah(order.total_amount || 0)}</span>
        </div>

        <div class="flex items-center gap-1.5">
          ${cleanPhone ? `
            <a href="${waUrl}" target="_blank" onclick="event.stopPropagation()"
              class="w-9 h-9 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white flex items-center justify-center text-sm shadow-sm transition"
              title="Chat WhatsApp Pembeli (${customerPhone})">
              <i class="fab fa-whatsapp"></i>
            </a>
          ` : ''}

          <button onclick="openOrderDetailModal('${order.id}')"
            class="px-3.5 py-2 bg-gradient-to-r from-[#0077d6] to-[#38b6ff] hover:from-[#38b6ff] hover:to-[#0077d6] text-white font-extrabold rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition">
            <i class="fas fa-clipboard-list text-xs"></i>
            <span>Picking &amp; Detail</span>
          </button>
        </div>
      </div>

    </div>
  `;
}

/**
 * Buka Modal Detail Pesanan & Checklist Picking Rak
 */
async function openOrderDetailModal(orderId) {
  const order = liveAdminOrders.find(o => String(o.id) === String(orderId));
  if (!order) {
    showAdminToast("Data pesanan tidak ditemukan!", "error");
    return;
  }

  selectedOrderForModal = order;

  const numEl = document.getElementById("modalOrderNumber");
  const badgeEl = document.getElementById("modalOrderStatusBadge");
  const timeEl = document.getElementById("modalOrderTimestamp");
  const nameEl = document.getElementById("modalCustomerName");
  const phoneLabelEl = document.getElementById("modalCustomerPhoneLabel");
  const addrEl = document.getElementById("modalShippingAddress");
  const notesEl = document.getElementById("modalDeliveryNotes");
  const totalEl = document.getElementById("modalOrderTotalAmount");

  const cfg = getStatusBadgeConfig(order.status);
  if (numEl) numEl.textContent = `#${order.order_number || order.id}`;
  if (badgeEl) {
    badgeEl.textContent = cfg.label;
    badgeEl.className = `text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase border ${cfg.badgeClass}`;
  }
  if (timeEl) {
    timeEl.textContent = order.created_at
      ? new Date(order.created_at).toLocaleString("id-ID", { dateStyle: "full", timeStyle: "short" })
      : "-";
  }
  if (nameEl) nameEl.textContent = order.customer_name || "Pelanggan Tanpa Nama";
  if (phoneLabelEl) phoneLabelEl.textContent = order.customer_phone ? `Chat WA (${order.customer_phone})` : "Chat via WhatsApp";
  if (addrEl) addrEl.textContent = order.shipping_address || "Ambil di Toko / Belum diatur";
  if (notesEl) notesEl.textContent = order.delivery_notes || "Tidak ada catatan khusus dari pembeli.";
  if (totalEl) totalEl.textContent = formatRupiah(order.total_amount || 0);

  let items = order.order_items || [];
  if (items.length === 0) {
    const client = getAdminSupabaseClient();
    if (client) {
      try {
        const { data: fetchedItems } = await client
          .from("order_items")
          .select("*")
          .eq("order_id", order.id);
        if (fetchedItems && fetchedItems.length > 0) {
          items = fetchedItems;
          order.order_items = fetchedItems;
        }
      } catch (_) {}
    }
  }

  renderPickingChecklist(order, items);

  const modal = document.getElementById("orderDetailModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

/**
 * Tutup Modal Detail Pesanan
 */
function closeOrderDetailModal() {
  const modal = document.getElementById("orderDetailModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
  selectedOrderForModal = null;
}

/**
 * State Checklist Picking Staf di LocalStorage
 */
function getStoredPickingState(orderId) {
  try {
    const raw = localStorage.getItem(`shinemart_picking_${orderId}`);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function saveStoredPickingState(orderId, state) {
  try {
    localStorage.setItem(`shinemart_picking_${orderId}`, JSON.stringify(state));
  } catch (_) {}
}

function togglePickingItem(orderId, itemIndex) {
  const state = getStoredPickingState(orderId);
  state[itemIndex] = !state[itemIndex];
  saveStoredPickingState(orderId, state);

  if (selectedOrderForModal && String(selectedOrderForModal.id) === String(orderId)) {
    renderPickingChecklist(selectedOrderForModal, selectedOrderForModal.order_items || []);
  }
}

function renderPickingChecklist(order, items) {
  const container = document.getElementById("modalOrderItemsContainer");
  const progressBadge = document.getElementById("modalPickingProgressBadge");
  if (!container) return;

  if (items.length === 0) {
    container.innerHTML = `
      <div class="p-6 text-center text-slate-400 text-xs">
        <i class="fas fa-box-open text-2xl mb-1 text-slate-300 block"></i>
        Tidak ada data rincian barang per item di database.
      </div>
    `;
    if (progressBadge) progressBadge.textContent = "0 / 0 Selesai";
    return;
  }

  const pickingState = getStoredPickingState(order.id);
  const checkedCount = items.filter((_, idx) => !!pickingState[idx]).length;

  if (progressBadge) {
    progressBadge.textContent = `${checkedCount} / ${items.length} Selesai`;
    if (checkedCount === items.length) {
      progressBadge.className = "bg-emerald-100 text-emerald-800 text-[10px] font-black px-2.5 py-0.5 rounded-full border border-emerald-300";
    } else {
      progressBadge.className = "bg-sky-50 text-[#0077d6] text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-sky-200";
    }
  }

  container.innerHTML = items.map((item, idx) => {
    const isChecked = !!pickingState[idx];
    const qty = Number(item.quantity) || 1;
    const price = Number(item.price) || 0;
    const subtotal = Number(item.subtotal) || (price * qty);

    return `
      <div onclick="togglePickingItem('${order.id}', ${idx})"
        class="p-3 flex items-center justify-between cursor-pointer transition select-none ${isChecked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'}">
        <div class="flex items-center gap-3">
          <input type="checkbox" ${isChecked ? 'checked' : ''} onclick="event.stopPropagation(); togglePickingItem('${order.id}', ${idx})"
            class="w-4 h-4 rounded text-[#0077d6] focus:ring-[#38b6ff] border-slate-300">
          <div>
            <div class="font-extrabold text-xs ${isChecked ? 'line-through text-slate-400' : 'text-slate-800'}">
              ${item.product_name || 'Produk Shinemart'}
            </div>
            <div class="text-[11px] text-slate-500 font-medium">
              <span class="font-bold text-[#0077d6] bg-sky-50 px-1.5 py-0.5 rounded text-[10px]">${qty} pcs</span> &times; ${formatRupiah(price)}
            </div>
          </div>
        </div>
        <div class="text-right font-black text-xs ${isChecked ? 'text-slate-400' : 'text-slate-700'}">
          ${formatRupiah(subtotal)}
        </div>
      </div>
    `;
  }).join("");
}

/**
 * Hubungi Pembeli via WhatsApp Langsung dari Modal Detail
 */
function openOrderCustomerWhatsApp() {
  if (!selectedOrderForModal) return;
  const rawPhone = selectedOrderForModal.customer_phone || "";
  const cleanPhone = rawPhone.replace(/[^0-9]/g, "");
  if (!cleanPhone) {
    showAdminToast("Nomor WhatsApp pelanggan tidak tersedia!", "error");
    return;
  }
  const formattedPhone = cleanPhone.startsWith("0") ? "62" + cleanPhone.slice(1) : cleanPhone;
  const customerName = selectedOrderForModal.customer_name || "Kak";
  const orderNum = selectedOrderForModal.order_number || selectedOrderForModal.id;
  const statusStr = selectedOrderForModal.status || "DIPROSES";

  const message = `Halo Kak ${customerName}! Terima kasih sudah berbelanja di Shinemart.\n\nKami menginformasikan bahwa pesanan #${orderNum} saat ini berstatus: *${statusStr}*.\n\nApakah ada hal lain yang bisa kami bantu? Terima kasih!`;
  const url = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`;
  window.open(url, "_blank");
}

/**
 * Update Status Pesanan oleh Admin / Staf Gudang
 */
async function updateOrderStatusFromModal(newStatus) {
  if (!selectedOrderForModal) return;
  const client = getAdminSupabaseClient();
  if (!client) {
    showAdminToast("Koneksi Supabase tidak tersedia!", "error");
    return;
  }

  const orderId = selectedOrderForModal.id;
  try {
    const { data, error } = await client
      .from("orders")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", orderId)
      .select();

    if (error) throw error;

    if (!data || data.length === 0) {
      throw new Error("Gagal mengupdate di Supabase: 0 baris terpengaruh (cek RLS UPDATE policy).");
    }

    showAdminToast(`Status pesanan berhasil diubah menjadi: ${newStatus}`, "success");

    const idx = liveAdminOrders.findIndex(o => String(o.id) === String(orderId));
    if (idx > -1) {
      liveAdminOrders[idx].status = newStatus;
    }
    selectedOrderForModal.status = newStatus;

    updateOrderStatsCards();
    renderAdminOrdersList();

    const badgeEl = document.getElementById("modalOrderStatusBadge");
    const cfg = getStatusBadgeConfig(newStatus);
    if (badgeEl) {
      badgeEl.textContent = cfg.label;
      badgeEl.className = `text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase border ${cfg.badgeClass}`;
    }

  } catch (err) {
    console.error("Gagal mengupdate status pesanan:", err);
    showAdminToast(`Gagal update status: ${err.message}`, "error");
  }
}

/**
 * Toggle Status Tayang Produk (is_active) di Aplikasi Mobile
 */
async function toggleProductActiveStatus(productId, isActive) {
  const client = getAdminSupabaseClient();
  if (!client) {
    showAdminToast("Client Supabase belum siap!", "error");
    return;
  }

  try {
    const { error } = await client
      .from("products")
      .update({ is_active: isActive })
      .eq("id", productId);

    if (error) {
      if (error.message?.includes("is_active") || error.code === "PGRST204") {
        showAdminToast("Kolom is_active belum dibuat di Supabase. Jalankan script mobile_settings.sql di SQL Editor!", "error");
        return;
      }
      throw error;
    }

    const prod = liveSupabaseProducts.find(p => String(p.id) === String(productId));
    if (prod) {
      prod.is_active = isActive;
    }

    showAdminToast(
      isActive 
        ? `Produk "${prod ? prod.name : productId}" sekarang TAYANG di Mobile App` 
        : `Produk "${prod ? prod.name : productId}" DISEMBUNYIKAN dari Mobile App`, 
      "info"
    );

  } catch (err) {
    console.error("Gagal mengubah status aktif produk:", err);
    showAdminToast(`Gagal: ${err.message}`, "error");
  }
}

/**
 * Tampilan UI Buka/Tutup Toko
 */
function updateStoreOpenStatusUI() {
  const toggle = document.getElementById("settingStoreOpenToggle");
  const badgeBox = document.getElementById("storeOpenBadgeBox");
  const statusText = document.getElementById("storeOpenStatusText");
  const isOpen = toggle ? toggle.checked : true;

  if (isOpen) {
    if (badgeBox) badgeBox.className = "p-3 rounded-xl bg-emerald-100/70 border border-emerald-300 text-emerald-800 text-xs font-bold flex items-center gap-2";
    if (statusText) statusText.textContent = "Toko Sedang BUKA (Menerima Pesanan Instan)";
  } else {
    if (badgeBox) badgeBox.className = "p-3 rounded-xl bg-rose-100/70 border border-rose-300 text-rose-800 text-xs font-bold flex items-center gap-2";
    if (statusText) statusText.textContent = "Toko Sedang TUTUP (Pesanan Instan Ditolak Sementara)";
  }
}

/**
 * Muat Pengaturan Toko & Lokasi Toko dari Supabase
 */
async function loadStoreOperationalSettings() {
  const client = getAdminSupabaseClient();
  if (!client) return;

  try {
    const { data, error } = await client
      .from("store_settings")
      .select("*")
      .in("id", ["main_store", "store_location"]);

    if (data && data.length > 0) {
      const mainRow = data.find(r => r.id === "main_store");
      const locRow = data.find(r => r.id === "store_location");

      if (mainRow) {
        liveStoreSettings = { ...liveStoreSettings, ...mainRow };
      }

      let locObj = {
        name: "Shinemart Hub Utama",
        address: "Jl. Jenderal Sudirman No. 10, Samarinda Kota",
        lat: -0.502106,
        lng: 117.153709
      };
      if (locRow && locRow.auto_close_notes) {
        try {
          const parsed = JSON.parse(locRow.auto_close_notes);
          if (parsed && parsed.lat !== undefined && parsed.lng !== undefined) {
            locObj = { ...locObj, ...parsed };
          }
        } catch (_) {}
      }

      const toggle = document.getElementById("settingStoreOpenToggle");
      const notes = document.getElementById("settingStoreCloseNotes");
      const baseFee = document.getElementById("settingBaseDeliveryFee");
      const feePerKm = document.getElementById("settingDeliveryFeePerKm");
      const maxDist = document.getElementById("settingMaxDistanceKm");
      const minFree = document.getElementById("settingFreeDeliveryMinSpend");
      const waInput = document.getElementById("settingStoreWhatsapp");
      const storeNameInput = document.getElementById("settingStoreName");
      const storeAddrInput = document.getElementById("settingStoreAddress");
      const storeLatInput = document.getElementById("settingStoreLat");
      const storeLngInput = document.getElementById("settingStoreLng");

      if (toggle) toggle.checked = !!liveStoreSettings.is_store_open;
      if (notes) notes.value = liveStoreSettings.auto_close_notes || "";
      if (baseFee) baseFee.value = liveStoreSettings.base_delivery_fee ?? 10000;
      if (feePerKm) feePerKm.value = liveStoreSettings.delivery_fee_per_km ?? 2500;
      if (maxDist) maxDist.value = liveStoreSettings.max_delivery_distance_km ?? 10;
      if (minFree) minFree.value = liveStoreSettings.free_delivery_min_spend ?? 30000;
      if (waInput && liveStoreSettings.store_whatsapp) waInput.value = liveStoreSettings.store_whatsapp;
      if (storeNameInput) storeNameInput.value = locObj.name || "Shinemart Hub Utama";
      if (storeAddrInput) storeAddrInput.value = locObj.address || "";
      if (storeLatInput) storeLatInput.value = locObj.lat ?? -0.502106;
      if (storeLngInput) storeLngInput.value = locObj.lng ?? 117.153709;

      updateStoreOpenStatusUI();
    }
  } catch (err) {
    console.warn("Gagal memuat store_settings:", err);
  } finally {
    loadAdminStoreBranches();
  }
}

/**
 * Cari Titik Koordinat Lokasi Toko di Web Admin via OpenStreetMap
 */
async function searchAdminStoreLocation() {
  const input = document.getElementById("settingStoreSearchInput");
  const resultsBox = document.getElementById("settingStoreSearchResults");
  if (!input || !resultsBox) return;

  const q = input.value.trim();
  if (!q) {
    showAdminToast("Masukkan nama jalan atau daerah toko yang ingin dicari.", "info");
    return;
  }

  // Cek apakah input langsung berupa koordinat lat,lng
  const coordMatch = q.match(/(-?\d{1,2}\.\d{3,10})\s*,\s*(-?\d{1,3}\.\d{3,10})/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lng = parseFloat(coordMatch[2]);
    const latEl = document.getElementById("settingStoreLat");
    const lngEl = document.getElementById("settingStoreLng");
    if (latEl) latEl.value = lat;
    if (lngEl) lngEl.value = lng;
    resultsBox.classList.add("hidden");
    showAdminToast(`Koordinat (${lat}, ${lng}) berhasil diterapkan!`, "success");
    return;
  }

  resultsBox.classList.remove("hidden");
  resultsBox.innerHTML = `<div class="p-3 text-slate-400 text-xs"><i class="fas fa-spinner fa-spin mr-1.5"></i> Mencari titik lokasi...</div>`;

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&countrycodes=id&limit=5`);
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      resultsBox.innerHTML = `<div class="p-3 text-rose-500 text-xs">Lokasi tidak ditemukan. Coba kata kunci yang lebih umum.</div>`;
      return;
    }

    resultsBox.innerHTML = list.map((item) => {
      const safeName = String(item.display_name || "").replace(/'/g, "\\'");
      return `
        <div onclick="applyAdminStoreLocationResult(${parseFloat(item.lat)}, ${parseFloat(item.lon)}, '${safeName}')"
          class="p-2.5 hover:bg-sky-50 cursor-pointer transition flex items-center justify-between gap-2">
          <div class="truncate">
            <div class="font-bold text-slate-800 text-xs truncate">${item.display_name}</div>
            <div class="text-[10px] text-slate-400 font-mono">Lat: ${item.lat}, Lng: ${item.lon}</div>
          </div>
          <span class="px-2.5 py-1 bg-sky-100 text-[#0077d6] font-extrabold rounded-lg text-[10px] shrink-0">Pilih Titik</span>
        </div>
      `;
    }).join("");
  } catch (err) {
    resultsBox.innerHTML = `<div class="p-3 text-rose-500 text-xs">Gagal mencari lokasi: ${err.message}</div>`;
  }
}

function applyAdminStoreLocationResult(lat, lng, displayName) {
  const latEl = document.getElementById("settingStoreLat");
  const lngEl = document.getElementById("settingStoreLng");
  const addrEl = document.getElementById("settingStoreAddress");
  const resultsBox = document.getElementById("settingStoreSearchResults");

  if (latEl) latEl.value = Number(lat).toFixed(6);
  if (lngEl) lngEl.value = Number(lng).toFixed(6);
  if (addrEl && displayName) addrEl.value = displayName;
  if (resultsBox) resultsBox.classList.add("hidden");

  showAdminToast("Titik lokasi toko berhasil dipilih! Klik Simpan Pengaturan.", "info");
}

function detectAdminStoreGps() {
  if (!navigator.geolocation) {
    showAdminToast("Browser tidak mendukung Geolocation GPS.", "error");
    return;
  }
  showAdminToast("Mendeteksi titik GPS Anda saat ini...", "info");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      const latEl = document.getElementById("settingStoreLat");
      const lngEl = document.getElementById("settingStoreLng");
      const addrEl = document.getElementById("settingStoreAddress");
      if (latEl) latEl.value = lat;
      if (lngEl) lngEl.value = lng;

      try {
        const rev = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
        const revData = await rev.json();
        if (revData && revData.display_name && addrEl) {
          addrEl.value = revData.display_name;
        }
      } catch (_) {}

      showAdminToast(`Titik GPS (${lat}, ${lng}) diterapkan! Klik Simpan Pengaturan.`, "success");
    },
    (err) => {
      showAdminToast(`Gagal mengambil GPS: ${err.message}`, "error");
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

/**
 * Simpan Pengaturan Operasional Toko & Lokasi Toko ke Supabase
 */
async function saveStoreOperationalSettings() {
  const client = getAdminSupabaseClient();
  if (!client) {
    showAdminToast("Koneksi Supabase tidak tersedia!", "error");
    return;
  }

  const toggle = document.getElementById("settingStoreOpenToggle");
  const notes = document.getElementById("settingStoreCloseNotes");
  const baseFee = document.getElementById("settingBaseDeliveryFee");
  const feePerKm = document.getElementById("settingDeliveryFeePerKm");
  const maxDist = document.getElementById("settingMaxDistanceKm");
  const minFree = document.getElementById("settingFreeDeliveryMinSpend");
  const waInput = document.getElementById("settingStoreWhatsapp");
  const storeNameInput = document.getElementById("settingStoreName");
  const storeAddrInput = document.getElementById("settingStoreAddress");
  const storeLatInput = document.getElementById("settingStoreLat");
  const storeLngInput = document.getElementById("settingStoreLng");

  const nowIso = new Date().toISOString();

  const mainPayload = {
    id: "main_store",
    is_store_open: toggle ? toggle.checked : true,
    auto_close_notes: notes ? notes.value.trim() : "",
    base_delivery_fee: Number(baseFee?.value) || 0,
    delivery_fee_per_km: Number(feePerKm?.value) || 0,
    max_delivery_distance_km: Number(maxDist?.value) || 10,
    free_delivery_min_spend: Number(minFree?.value) || 0,
    store_whatsapp: waInput ? waInput.value.trim() : "6287782603733",
    updated_at: nowIso
  };

  const locPayload = {
    id: "store_location",
    is_store_open: true,
    auto_close_notes: JSON.stringify({
      name: storeNameInput ? storeNameInput.value.trim() : "Shinemart Hub Utama",
      address: storeAddrInput ? storeAddrInput.value.trim() : "",
      lat: parseFloat(storeLatInput?.value) || -0.502106,
      lng: parseFloat(storeLngInput?.value) || 117.153709
    }),
    base_delivery_fee: mainPayload.base_delivery_fee,
    delivery_fee_per_km: mainPayload.delivery_fee_per_km,
    max_delivery_distance_km: mainPayload.max_delivery_distance_km,
    free_delivery_min_spend: mainPayload.free_delivery_min_spend,
    store_whatsapp: mainPayload.store_whatsapp,
    updated_at: nowIso
  };

  try {
    const { error } = await client
      .from("store_settings")
      .upsert([mainPayload, locPayload], { onConflict: "id" });

    if (error) {
      if (error.message?.includes("store_settings") || error.code === "PGRST205") {
        showAdminToast("Tabel store_settings belum dibuat di Supabase. Jalankan script mobile_settings.sql di SQL Editor!", "error");
        return;
      }
      throw error;
    }

    liveStoreSettings = { ...liveStoreSettings, ...mainPayload };
    updateStoreOpenStatusUI();
    showAdminToast("Lokasi toko & pengaturan tarif ongkir berhasil disimpan!", "success");

  } catch (err) {
    console.error("Gagal menyimpan store_settings:", err);
    showAdminToast(`Gagal menyimpan: ${err.message}`, "error");
  }
}

/* ==============================================================================
 * MODUL PENGELOLAAN CABANG TOKO & MULTI-HUB SHINEMART (MOBILE APP & ADMIN)
 * ============================================================================== */

let adminStoreBranchesList = [];

/**
 * Muat Seluruh Cabang Toko dari Supabase
 */
async function loadAdminStoreBranches() {
  const container = document.getElementById("adminBranchesListContainer");
  const countBadge = document.getElementById("adminBranchesCountBadge");
  const client = getAdminSupabaseClient();
  if (!client) return;

  if (container) {
    container.innerHTML = `
      <div class="col-span-full py-8 text-center text-slate-400 text-xs">
        <i class="fas fa-spinner fa-spin mr-2"></i> Memuat daftar cabang Shinemart...
      </div>
    `;
  }

  try {
    // 1. Coba baca dari tabel store_branches
    const { data, error } = await client
      .from("store_branches")
      .select("*")
      .order("is_main_branch", { ascending: false })
      .order("created_at", { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      adminStoreBranchesList = data;
    } else {
      // 2. Fallback baca dari store_settings id: store_branches_list
      const { data: fallbackData } = await client
        .from("store_settings")
        .select("*")
        .eq("id", "store_branches_list")
        .maybeSingle();

      if (fallbackData && fallbackData.auto_close_notes) {
        try {
          const parsed = JSON.parse(fallbackData.auto_close_notes);
          if (Array.isArray(parsed) && parsed.length > 0) {
            adminStoreBranchesList = parsed;
          }
        } catch (_) {}
      }
    }

    if (!adminStoreBranchesList || adminStoreBranchesList.length === 0) {
      // Seed default cabang
      adminStoreBranchesList = [
        {
          id: "hub-kalideres-1",
          branch_code: "HUB-KALIDERES",
          name: "Shinemart Hub 1 (Utanjati Kalideres)",
          address: "Jl. Utanjati Rt.003/011, no.32a, Kalideres, Jakarta Barat",
          latitude: -6.1432,
          longitude: 106.7025,
          max_delivery_distance_km: 10,
          base_delivery_fee: 10000,
          delivery_fee_per_km: 2500,
          free_delivery_min_spend: 30000,
          store_whatsapp: "6287782603733",
          is_active: true,
          is_main_branch: true
        },
        {
          id: "hub-puri-2",
          branch_code: "HUB-PURI",
          name: "Shinemart Hub 2 (Puri Kembangan)",
          address: "Jl. Puri Indah Raya Blok U1, Kembangan Selatan, Jakarta Barat",
          latitude: -6.1878,
          longitude: 106.7345,
          max_delivery_distance_km: 10,
          base_delivery_fee: 10000,
          delivery_fee_per_km: 2500,
          free_delivery_min_spend: 30000,
          store_whatsapp: "6287782603733",
          is_active: true,
          is_main_branch: false
        },
        {
          id: "hub-kebonjeruk-3",
          branch_code: "HUB-KEBONJERUK",
          name: "Shinemart Hub 3 (Kebon Jeruk)",
          address: "Jl. Panjang No. 18, Kedoya Selatan, Kebon Jeruk, Jakarta Barat",
          latitude: -6.185,
          longitude: 106.768,
          max_delivery_distance_km: 10,
          base_delivery_fee: 10000,
          delivery_fee_per_km: 2500,
          free_delivery_min_spend: 30000,
          store_whatsapp: "6287782603733",
          is_active: true,
          is_main_branch: false
        }
      ];
    }

    if (countBadge) {
      countBadge.textContent = `${adminStoreBranchesList.length} Cabang`;
    }

    renderAdminStoreBranchesList();

  } catch (err) {
    console.error("Gagal loadAdminStoreBranches:", err);
    if (container) {
      container.innerHTML = `
        <div class="col-span-full py-6 text-center text-rose-500 text-xs">
          Gagal memuat cabang: ${err.message}
        </div>
      `;
    }
  }
}

/**
 * Render Kartu-Kartu Cabang Toko di Web Admin
 */
function renderAdminStoreBranchesList() {
  const container = document.getElementById("adminBranchesListContainer");
  const countBadge = document.getElementById("adminBranchesCountBadge");
  if (!container) return;

  if (countBadge) {
    countBadge.textContent = `${adminStoreBranchesList.length} Cabang`;
  }

  if (adminStoreBranchesList.length === 0) {
    container.innerHTML = `
      <div class="col-span-full py-12 text-center text-slate-400 space-y-3">
        <div class="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400 text-xl">
          <i class="fas fa-store-slash"></i>
        </div>
        <p class="text-xs font-bold text-slate-600">Belum ada cabang toko yang terdaftar.</p>
        <button type="button" onclick="openBranchModal()" class="px-4 py-2 bg-[#0077d6] text-white font-extrabold rounded-xl text-xs">
          + Tambah Cabang Pertama
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = adminStoreBranchesList.map(b => {
    const isMain = !!b.is_main_branch;
    const isActive = !!b.is_active;
    const baseFeeFmt = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(b.base_delivery_fee || 10000);
    const perKmFmt = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(b.delivery_fee_per_km || 2500);
    const minSpendFmt = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(b.free_delivery_min_spend || 30000);

    return `
      <div class="bg-white rounded-2xl border ${isMain ? 'border-amber-300 ring-2 ring-amber-100' : 'border-slate-200'} p-4 shadow-xs flex flex-col justify-between gap-3 transition hover:shadow-md">
        <div>
          <!-- Header Card Cabang -->
          <div class="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-2 py-0.5 rounded-md font-mono font-bold text-[10px] bg-slate-100 text-slate-700 border border-slate-200">
                ${b.branch_code || 'HUB'}
              </span>
              ${isMain ? `
                <span class="px-2 py-0.5 rounded-md font-extrabold text-[10px] bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                  <i class="fas fa-star text-amber-500"></i> Hub Utama
                </span>
              ` : ''}
              <span class="px-2 py-0.5 rounded-md font-bold text-[10px] ${isActive ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-slate-200 text-slate-600 border border-slate-300'}">
                ${isActive ? 'BUKA' : 'TUTUP'}
              </span>
            </div>

            <!-- Tombol Aksi Cepat Edit & Hapus -->
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" onclick="openBranchModal('${b.id}')"
                class="w-7 h-7 rounded-lg bg-sky-50 hover:bg-sky-100 text-[#0077d6] flex items-center justify-center text-xs transition" title="Edit Detail Cabang">
                <i class="fas fa-pencil-alt"></i>
              </button>
              <button type="button" onclick="deleteBranch('${b.id}')"
                class="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center text-xs transition" title="Hapus Cabang">
                <i class="fas fa-trash-alt"></i>
              </button>
            </div>
          </div>

          <!-- Nama & Alamat Cabang -->
          <div class="mt-2.5">
            <h3 class="font-extrabold text-slate-800 text-sm leading-snug">${b.name}</h3>
            <p class="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed flex items-start gap-1.5">
              <i class="fas fa-map-marker-alt text-rose-500 mt-0.5 shrink-0"></i>
              <span>${b.address}</span>
            </p>
          </div>

          <!-- Koordinat & Jarak Radius -->
          <div class="mt-3 grid grid-cols-2 gap-2 text-[11px]">
            <div class="p-2 bg-slate-50 rounded-xl border border-slate-100">
              <span class="text-slate-400 block text-[10px]">Titik GPS (Lat, Lng):</span>
              <a href="https://www.google.com/maps?q=${b.latitude},${b.longitude}" target="_blank"
                class="font-mono font-bold text-[#0077d6] hover:underline truncate block" title="Buka di Google Maps">
                ${Number(b.latitude).toFixed(4)}, ${Number(b.longitude).toFixed(4)} <i class="fas fa-external-link-alt text-[9px]"></i>
              </a>
            </div>
            <div class="p-2 bg-slate-50 rounded-xl border border-slate-100">
              <span class="text-slate-400 block text-[10px]">Radius Maksimal:</span>
              <span class="font-extrabold text-slate-700">${b.max_delivery_distance_km || 10} KM</span>
            </div>
          </div>

          <!-- Spesifikasi Tarif Pengiriman -->
          <div class="mt-2 p-2 bg-sky-50/60 rounded-xl border border-sky-100 text-[11px] space-y-1">
            <div class="flex items-center justify-between">
              <span class="text-slate-500">Tarif Ongkir Kilat:</span>
              <span class="font-bold text-slate-800">${baseFeeFmt} + (${perKmFmt}/KM)</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-slate-500">Gratis Ongkir Min.:</span>
              <span class="font-extrabold text-emerald-600">${minSpendFmt}</span>
            </div>
            ${b.store_whatsapp ? `
              <div class="flex items-center justify-between pt-1 border-t border-sky-200/50">
                <span class="text-slate-500">WA Cabang:</span>
                <a href="https://wa.me/${b.store_whatsapp}" target="_blank" class="font-bold text-[#25D366] hover:underline flex items-center gap-1">
                  <i class="fab fa-whatsapp"></i> ${b.store_whatsapp}
                </a>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Tombol Aksi Bawah: Toggle Buka/Tutup & Jadikan Hub Utama -->
        <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
          <button type="button" onclick="toggleBranchStatus('${b.id}')"
            class="px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition ${isActive ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'}">
            <i class="fas ${isActive ? 'fa-door-closed' : 'fa-door-open'}"></i>
            <span>${isActive ? 'Set Tutup' : 'Set Buka'}</span>
          </button>

          ${!isMain ? `
            <button type="button" onclick="setMainBranch('${b.id}')"
              class="px-3 py-1.5 rounded-xl font-bold text-xs bg-slate-100 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200 text-slate-600 border border-slate-200 flex items-center gap-1 transition" title="Jadikan cabang ini sebagai Hub Utama">
              <i class="far fa-star"></i>
              <span>Hub Utama</span>
            </button>
          ` : `
            <span class="text-[11px] font-extrabold text-amber-600 flex items-center gap-1">
              <i class="fas fa-check-circle"></i> Default Pusat
            </span>
          `}
        </div>
      </div>
    `;
  }).join("");
}

/**
 * Buka Modal Tambah atau Edit Cabang
 */
function openBranchModal(branchId = null) {
  const modal = document.getElementById("branchModal");
  const title = document.getElementById("branchModalTitle");
  const form = document.getElementById("branchForm");
  const resultsBox = document.getElementById("branchFormSearchResults");
  if (!modal || !form) return;

  if (resultsBox) resultsBox.classList.add("hidden");

  if (branchId) {
    const branch = adminStoreBranchesList.find(b => String(b.id) === String(branchId));
    if (branch) {
      if (title) title.textContent = "Edit Cabang Toko";
      document.getElementById("branchFormId").value = branch.id;
      document.getElementById("branchFormCode").value = branch.branch_code || "";
      document.getElementById("branchFormName").value = branch.name || "";
      document.getElementById("branchFormAddress").value = branch.address || "";
      document.getElementById("branchFormLat").value = branch.latitude ?? -6.1432;
      document.getElementById("branchFormLng").value = branch.longitude ?? 106.7025;
      document.getElementById("branchFormMaxDist").value = branch.max_delivery_distance_km ?? 10;
      document.getElementById("branchFormBaseFee").value = branch.base_delivery_fee ?? 10000;
      document.getElementById("branchFormFeePerKm").value = branch.delivery_fee_per_km ?? 2500;
      document.getElementById("branchFormMinSpend").value = branch.free_delivery_min_spend ?? 30000;
      document.getElementById("branchFormWhatsapp").value = branch.store_whatsapp || "6287782603733";
      document.getElementById("branchFormIsActive").checked = !!branch.is_active;
      document.getElementById("branchFormIsMain").checked = !!branch.is_main_branch;
    }
  } else {
    if (title) title.textContent = "Tambah Cabang Toko Baru";
    form.reset();
    document.getElementById("branchFormId").value = "";
    document.getElementById("branchFormCode").value = `HUB-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
    document.getElementById("branchFormMaxDist").value = "10";
    document.getElementById("branchFormBaseFee").value = "10000";
    document.getElementById("branchFormFeePerKm").value = "2500";
    document.getElementById("branchFormMinSpend").value = "30000";
    document.getElementById("branchFormWhatsapp").value = "6287782603733";
    document.getElementById("branchFormIsActive").checked = true;
    document.getElementById("branchFormIsMain").checked = adminStoreBranchesList.length === 0;
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeBranchModal() {
  const modal = document.getElementById("branchModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

/**
 * Cari Alamat Cabang di Peta OpenStreetMap (Modal)
 */
async function searchBranchModalLocation() {
  const input = document.getElementById("branchFormSearchInput");
  const resultsBox = document.getElementById("branchFormSearchResults");
  if (!input || !resultsBox) return;

  const q = input.value.trim();
  if (!q) {
    showAdminToast("Masukkan nama jalan atau daerah cabang yang dicari.", "info");
    return;
  }

  // Cek apakah koordinat langsung
  const coordMatch = q.match(/(-?\d{1,2}\.\d{3,10})\s*,\s*(-?\d{1,3}\.\d{3,10})/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lng = parseFloat(coordMatch[2]);
    document.getElementById("branchFormLat").value = lat;
    document.getElementById("branchFormLng").value = lng;
    resultsBox.classList.add("hidden");
    showAdminToast(`Koordinat (${lat}, ${lng}) diterapkan!`, "success");
    return;
  }

  resultsBox.classList.remove("hidden");
  resultsBox.innerHTML = `<div class="p-2.5 text-slate-400 text-xs"><i class="fas fa-spinner fa-spin mr-1"></i> Mencari alamat...</div>`;

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&countrycodes=id&limit=5`);
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      resultsBox.innerHTML = `<div class="p-2.5 text-rose-500 text-xs">Alamat tidak ditemukan. Coba kata kunci yang lebih umum.</div>`;
      return;
    }

    resultsBox.innerHTML = list.map(item => {
      const safeName = String(item.display_name || "").replace(/'/g, "\\'");
      return `
        <div onclick="applyBranchModalSearchResult(${parseFloat(item.lat)}, ${parseFloat(item.lon)}, '${safeName}')"
          class="p-2 hover:bg-sky-50 cursor-pointer transition flex items-center justify-between gap-2">
          <div class="truncate">
            <div class="font-bold text-slate-800 text-xs truncate">${item.display_name}</div>
            <div class="text-[10px] text-slate-400 font-mono">Lat: ${item.lat}, Lng: ${item.lon}</div>
          </div>
          <span class="px-2 py-0.5 bg-sky-100 text-[#0077d6] font-bold rounded text-[10px] shrink-0">Pilih</span>
        </div>
      `;
    }).join("");
  } catch (err) {
    resultsBox.innerHTML = `<div class="p-2.5 text-rose-500 text-xs">Gagal mencari alamat: ${err.message}</div>`;
  }
}

function applyBranchModalSearchResult(lat, lng, displayName) {
  const latEl = document.getElementById("branchFormLat");
  const lngEl = document.getElementById("branchFormLng");
  const addrEl = document.getElementById("branchFormAddress");
  const resultsBox = document.getElementById("branchFormSearchResults");

  if (latEl) latEl.value = Number(lat).toFixed(6);
  if (lngEl) lngEl.value = Number(lng).toFixed(6);
  if (addrEl && displayName) addrEl.value = displayName;
  if (resultsBox) resultsBox.classList.add("hidden");

  showAdminToast("Titik koordinat & alamat cabang berhasil dipilih!", "success");
}

function detectBranchModalGps() {
  if (!navigator.geolocation) {
    showAdminToast("Browser Anda tidak mendukung Geolocation GPS.", "error");
    return;
  }
  showAdminToast("Mendeteksi titik GPS saat ini...", "info");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      const latEl = document.getElementById("branchFormLat");
      const lngEl = document.getElementById("branchFormLng");
      const addrEl = document.getElementById("branchFormAddress");

      if (latEl) latEl.value = lat;
      if (lngEl) lngEl.value = lng;

      try {
        const rev = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
        const revData = await rev.json();
        if (revData && revData.display_name && addrEl) {
          addrEl.value = revData.display_name;
        }
      } catch (_) {}

      showAdminToast(`Titik GPS (${lat}, ${lng}) berhasil diterapkan!`, "success");
    },
    (err) => {
      showAdminToast(`Gagal mendeteksi GPS: ${err.message}`, "error");
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

/**
 * Simpan Data Cabang dari Modal ke Supabase
 */
async function handleSaveBranchModal(event) {
  event.preventDefault();
  const client = getAdminSupabaseClient();
  if (!client) {
    showAdminToast("Koneksi database Supabase tidak tersedia!", "error");
    return;
  }

  const idVal = document.getElementById("branchFormId")?.value.trim();
  const codeVal = document.getElementById("branchFormCode")?.value.trim().toUpperCase();
  const nameVal = document.getElementById("branchFormName")?.value.trim();
  const addrVal = document.getElementById("branchFormAddress")?.value.trim();
  const latVal = parseFloat(document.getElementById("branchFormLat")?.value);
  const lngVal = parseFloat(document.getElementById("branchFormLng")?.value);
  const maxDistVal = parseFloat(document.getElementById("branchFormMaxDist")?.value) || 10;
  const baseFeeVal = parseFloat(document.getElementById("branchFormBaseFee")?.value) || 10000;
  const feePerKmVal = parseFloat(document.getElementById("branchFormFeePerKm")?.value) || 2500;
  const minSpendVal = parseFloat(document.getElementById("branchFormMinSpend")?.value) || 30000;
  const waVal = document.getElementById("branchFormWhatsapp")?.value.trim() || "6287782603733";
  const isActiveVal = document.getElementById("branchFormIsActive")?.checked ?? true;
  const isMainVal = document.getElementById("branchFormIsMain")?.checked ?? false;

  if (!codeVal || !nameVal || !addrVal || isNaN(latVal) || isNaN(lngVal)) {
    showAdminToast("Harap isi Kode Cabang, Nama, Alamat, dan Titik Koordinat Lat/Lng dengan benar!", "error");
    return;
  }

  const btn = document.getElementById("saveBranchSubmitBtn");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin mr-1"></i> Menyimpan...`;
  }

  const branchPayload = {
    branch_code: codeVal,
    name: nameVal,
    address: addrVal,
    latitude: latVal,
    longitude: lngVal,
    max_delivery_distance_km: maxDistVal,
    base_delivery_fee: baseFeeVal,
    delivery_fee_per_km: feePerKmVal,
    free_delivery_min_spend: minSpendVal,
    store_whatsapp: waVal,
    is_active: isActiveVal,
    is_main_branch: isMainVal,
    updated_at: new Date().toISOString()
  };

  if (idVal) {
    branchPayload.id = idVal;
  }

  try {
    // 1. Jika dijadikan Hub Utama, set is_main_branch = false untuk cabang lainnya
    if (isMainVal) {
      try {
        await client
          .from("store_branches")
          .update({ is_main_branch: false })
          .neq("branch_code", codeVal);
      } catch (_) {}

      adminStoreBranchesList.forEach(b => {
        if (b.branch_code !== codeVal) b.is_main_branch = false;
      });
    }

    // 2. Simpan ke tabel store_branches
    let saveError = null;
    try {
      const { data, error } = await client
        .from("store_branches")
        .upsert(branchPayload, { onConflict: "branch_code" })
        .select()
        .single();

      if (error) saveError = error;
      else if (data) {
        branchPayload.id = data.id;
      }
    } catch (err) {
      saveError = err;
    }

    // 3. Update list lokal
    const existingIdx = adminStoreBranchesList.findIndex(b =>
      (idVal && b.id === idVal) || b.branch_code === codeVal
    );

    if (existingIdx >= 0) {
      adminStoreBranchesList[existingIdx] = {
        ...adminStoreBranchesList[existingIdx],
        ...branchPayload
      };
    } else {
      if (!branchPayload.id) {
        branchPayload.id = `branch-${Date.now()}`;
      }
      adminStoreBranchesList.push(branchPayload);
    }

    // 4. Sinkronisasi fail-safe ke store_settings id: store_branches_list
    try {
      await client
        .from("store_settings")
        .upsert({
          id: "store_branches_list",
          is_store_open: true,
          auto_close_notes: JSON.stringify(adminStoreBranchesList),
          updated_at: new Date().toISOString()
        }, { onConflict: "id" });
    } catch (_) {}

    // 5. Jika ini adalah Hub Utama, perbarui juga settingStore di web admin
    if (isMainVal) {
      const nameInput = document.getElementById("settingStoreName");
      const addrInput = document.getElementById("settingStoreAddress");
      const latInput = document.getElementById("settingStoreLat");
      const lngInput = document.getElementById("settingStoreLng");
      if (nameInput) nameInput.value = nameVal;
      if (addrInput) addrInput.value = addrVal;
      if (latInput) latInput.value = latVal;
      if (lngInput) lngInput.value = lngVal;
    }

    closeBranchModal();
    renderAdminStoreBranchesList();
    showAdminToast(`Cabang "${nameVal}" berhasil disimpan ke Supabase!`, "success");

  } catch (err) {
    console.error("Gagal menyimpan cabang:", err);
    showAdminToast(`Gagal menyimpan cabang: ${err.message}`, "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<i class="fas fa-save mr-1"></i> Simpan Cabang`;
    }
  }
}

/**
 * Toggle Status Buka / Tutup Cabang
 */
async function toggleBranchStatus(branchId) {
  const branch = adminStoreBranchesList.find(b => String(b.id) === String(branchId));
  if (!branch) return;

  const newStatus = !branch.is_active;
  branch.is_active = newStatus;
  renderAdminStoreBranchesList();

  const client = getAdminSupabaseClient();
  if (!client) return;

  try {
    // 1. Update tabel store_branches
    try {
      await client
        .from("store_branches")
        .update({ is_active: newStatus, updated_at: new Date().toISOString() })
        .eq("id", branch.id);
    } catch (_) {}

    // 2. Update store_settings store_branches_list
    await client
      .from("store_settings")
      .upsert({
        id: "store_branches_list",
        is_store_open: true,
        auto_close_notes: JSON.stringify(adminStoreBranchesList),
        updated_at: new Date().toISOString()
      }, { onConflict: "id" });

    showAdminToast(`Status ${branch.name} diubah menjadi: ${newStatus ? 'BUKA' : 'TUTUP'}`, "info");
  } catch (err) {
    console.error("Gagal toggle cabang:", err);
  }
}

/**
 * Jadikan Cabang Sebagai Hub Utama
 */
async function setMainBranch(branchId) {
  const branch = adminStoreBranchesList.find(b => String(b.id) === String(branchId));
  if (!branch) return;

  adminStoreBranchesList.forEach(b => {
    b.is_main_branch = (String(b.id) === String(branchId));
  });
  renderAdminStoreBranchesList();

  const client = getAdminSupabaseClient();
  if (!client) return;

  try {
    // 1. Update di store_branches
    try {
      await client.from("store_branches").update({ is_main_branch: false }).neq("id", branch.id);
      await client.from("store_branches").update({ is_main_branch: true }).eq("id", branch.id);
    } catch (_) {}

    // 2. Update store_settings
    await client
      .from("store_settings")
      .upsert({
        id: "store_branches_list",
        is_store_open: true,
        auto_close_notes: JSON.stringify(adminStoreBranchesList),
        updated_at: new Date().toISOString()
      }, { onConflict: "id" });

    // 3. Update field Hub Utama di Web Admin form
    const nameInput = document.getElementById("settingStoreName");
    const addrInput = document.getElementById("settingStoreAddress");
    const latInput = document.getElementById("settingStoreLat");
    const lngInput = document.getElementById("settingStoreLng");
    if (nameInput) nameInput.value = branch.name;
    if (addrInput) addrInput.value = branch.address;
    if (latInput) latInput.value = branch.latitude;
    if (lngInput) lngInput.value = branch.longitude;

    showAdminToast(`"${branch.name}" sekarang dijadikan Hub Utama Shinemart!`, "success");
  } catch (err) {
    console.error("Gagal setMainBranch:", err);
  }
}

/**
 * Hapus Cabang Toko
 */
async function deleteBranch(branchId) {
  const branch = adminStoreBranchesList.find(b => String(b.id) === String(branchId));
  if (!branch) return;

  if (branch.is_main_branch) {
    showAdminToast("Cabang Hub Utama tidak dapat dihapus. Tentukan Hub Utama lain terlebih dahulu!", "warning");
    return;
  }

  if (!confirm(`Apakah Anda yakin ingin menghapus cabang "${branch.name}" (${branch.branch_code})?`)) {
    return;
  }

  adminStoreBranchesList = adminStoreBranchesList.filter(b => String(b.id) !== String(branchId));
  renderAdminStoreBranchesList();

  const client = getAdminSupabaseClient();
  if (!client) return;

  try {
    try {
      await client.from("store_branches").delete().eq("id", branch.id);
    } catch (_) {}

    await client
      .from("store_settings")
      .upsert({
        id: "store_branches_list",
        is_store_open: true,
        auto_close_notes: JSON.stringify(adminStoreBranchesList),
        updated_at: new Date().toISOString()
      }, { onConflict: "id" });

    showAdminToast(`Cabang "${branch.name}" berhasil dihapus dari database!`, "success");
  } catch (err) {
    console.error("Gagal menghapus cabang:", err);
    showAdminToast(`Gagal menghapus: ${err.message}`, "error");
  }
}

/* ==============================================================================
 * MODUL PENGELOLAAN DYNAMIC BANNERS & SEKSI PROMO TERPISAH (MOBILE VS WEB)
 * ============================================================================== */

let currentBannerPlatform = "web";
let currentSectionPlatform = "web";
let liveMobileBanners = [];
let liveMobileSections = [];

// 1. SWITCHER PLATFORM UNTUK BANNER (WEBSITE VS MOBILE)
function switchBannerPlatformTab(platform) {
  currentBannerPlatform = platform;
  const btnWeb = document.getElementById("subTabBtnBannerWeb");
  const btnMobile = document.getElementById("subTabBtnBannerMobile");
  const badgeWeb = document.getElementById("supabaseBannersCountBadge");
  const badgeMobile = document.getElementById("mobileBannerCountBadge");
  const webWrapper = document.getElementById("bannerPlatformWebWrapper");
  const mobileWrapper = document.getElementById("bannerPlatformMobileWrapper");
  const btnTopAddBanner = document.getElementById("btnTopAddBanner");

  const activeBtnClass = "px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 bg-white text-[#ff66c4] shadow-sm";
  const inactiveBtnClass = "px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 text-slate-600 hover:text-slate-900";
  const activeBadgeClass = "bg-pink-50 text-[#ff66c4] text-[10px] font-black px-2 py-0.5 rounded-full border border-pink-200";
  const inactiveBadgeClass = "bg-slate-200 text-slate-700 text-[10px] font-black px-2 py-0.5 rounded-full";

  if (platform === "mobile") {
    if (btnWeb) btnWeb.className = inactiveBtnClass;
    if (btnMobile) btnMobile.className = activeBtnClass;
    if (badgeWeb) badgeWeb.className = inactiveBadgeClass;
    if (badgeMobile) badgeMobile.className = activeBadgeClass;
    if (webWrapper) webWrapper.classList.add("hidden");
    if (mobileWrapper) mobileWrapper.classList.remove("hidden");
    if (btnTopAddBanner) {
      btnTopAddBanner.onclick = openAddMobileBannerModal;
      btnTopAddBanner.innerHTML = '<i class="fas fa-plus"></i><span>Tambah Banner Mobile</span>';
    }
    loadMobileBannersList();
  } else {
    if (btnWeb) btnWeb.className = activeBtnClass;
    if (btnMobile) btnMobile.className = inactiveBtnClass;
    if (badgeWeb) badgeWeb.className = activeBadgeClass;
    if (badgeMobile) badgeMobile.className = inactiveBadgeClass;
    if (webWrapper) webWrapper.classList.remove("hidden");
    if (mobileWrapper) mobileWrapper.classList.add("hidden");
    if (btnTopAddBanner) {
      btnTopAddBanner.onclick = openAddBannerModal;
      btnTopAddBanner.innerHTML = '<i class="fas fa-plus"></i><span>Tambah Banner Web</span>';
    }
    loadSupabaseBannersList();
  }
}

// 2. SWITCHER PLATFORM UNTUK SEKSI PROMO (WEBSITE VS MOBILE)
function switchSectionPlatformTab(platform) {
  currentSectionPlatform = platform;
  const btnWeb = document.getElementById("subTabBtnSectionWeb");
  const btnMobile = document.getElementById("subTabBtnSectionMobile");
  const badgeWeb = document.getElementById("supabaseSectionsCountBadge");
  const badgeMobile = document.getElementById("mobileSectionCountBadge");
  const webWrapper = document.getElementById("sectionPlatformWebWrapper");
  const mobileWrapper = document.getElementById("sectionPlatformMobileWrapper");
  const btnTopAddSection = document.getElementById("btnTopAddSection");

  const activeBtnClass = "px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 bg-white text-[#0077d6] shadow-sm";
  const inactiveBtnClass = "px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 text-slate-600 hover:text-slate-900";
  const activeBadgeClass = "bg-sky-50 text-[#0077d6] text-[10px] font-black px-2 py-0.5 rounded-full border border-sky-200";
  const inactiveBadgeClass = "bg-slate-200 text-slate-700 text-[10px] font-black px-2 py-0.5 rounded-full";

  if (platform === "mobile") {
    if (btnWeb) btnWeb.className = inactiveBtnClass;
    if (btnMobile) btnMobile.className = activeBtnClass;
    if (badgeWeb) badgeWeb.className = inactiveBadgeClass;
    if (badgeMobile) badgeMobile.className = activeBadgeClass;
    if (webWrapper) webWrapper.classList.add("hidden");
    if (mobileWrapper) mobileWrapper.classList.remove("hidden");
    if (btnTopAddSection) {
      btnTopAddSection.onclick = openAddMobileSectionModal;
      btnTopAddSection.innerHTML = '<i class="fas fa-plus"></i><span>Buat Seksi Promo Mobile</span>';
    }
    loadMobileSectionsList();
  } else {
    if (btnWeb) btnWeb.className = activeBtnClass;
    if (btnMobile) btnMobile.className = inactiveBtnClass;
    if (badgeWeb) badgeWeb.className = activeBadgeClass;
    if (badgeMobile) badgeMobile.className = inactiveBadgeClass;
    if (webWrapper) webWrapper.classList.remove("hidden");
    if (mobileWrapper) mobileWrapper.classList.add("hidden");
    if (btnTopAddSection) {
      btnTopAddSection.onclick = openAddSectionModal;
      btnTopAddSection.innerHTML = '<i class="fas fa-plus"></i><span>Tambah Seksi Promo Web</span>';
    }
    loadSupabaseSectionsList();
  }
}

// ==============================================================================
// 3. LOGIKA CRUD DYNAMIC BANNER KHUSUS MOBILE APP (public.mobile_banners)
// ==============================================================================

async function loadMobileBannersList() {
  const tbody = document.getElementById("mobileBannersTableBody");
  const countBadge = document.getElementById("mobileBannerCountBadge");
  const countText = document.getElementById("mobileBannersCountText");
  const appSettingsBadge = document.getElementById("appSettingsMobileBannerCount");
  const summaryEl = document.getElementById("activeMobileBannersSummary");

  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="6" class="text-center py-8 text-xs text-slate-400">
        <i class="fas fa-spinner fa-spin mr-1.5 text-pink-500"></i> Memuat daftar banner mobile dari Supabase...
      </td>
    </tr>
  `;

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-xs text-pink-500 font-bold">Kredensial Supabase belum terkonfigurasi.</td></tr>`;
    return;
  }

  try {
    const { data, error } = await supabaseClient
      .from("mobile_banners")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      if (error.code === "PGRST205" || String(error.message).includes("schema cache") || String(error.message).includes("mobile_banners")) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" class="text-center py-8 px-4">
              <div class="max-w-md mx-auto space-y-3">
                <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-xl mx-auto">
                  <i class="fas fa-mobile-alt"></i>
                </div>
                <h4 class="font-extrabold text-slate-800 text-sm">Tabel "mobile_banners" Belum Ada di Supabase</h4>
                <p class="text-xs text-slate-500 leading-relaxed">
                  Jalankan script <code>mobile_promos.sql</code> di SQL Editor Supabase untuk membuat tabel banner khusus Mobile App.
                </p>
                <button onclick="openSqlGuideModal('mobile')" class="px-4 py-2 bg-gradient-to-r from-pink-500 to-rose-600 text-white font-extrabold rounded-xl text-xs shadow transition">
                  <i class="fas fa-code mr-1.5"></i> Salin SQL mobile_promos.sql
                </button>
              </div>
            </td>
          </tr>
        `;
        if (countBadge) countBadge.textContent = "0";
        if (countText) countText.textContent = "0 banner";
        if (appSettingsBadge) appSettingsBadge.textContent = "0 banner";
        return;
      }
      throw error;
    }

    liveMobileBanners = data || [];
    renderMobileBannersTable(liveMobileBanners);

    const activeCount = liveMobileBanners.filter(b => b.is_active).length;
    if (countBadge) countBadge.textContent = liveMobileBanners.length;
    if (countText) countText.textContent = `${liveMobileBanners.length} banner (${activeCount} aktif)`;
    if (appSettingsBadge) appSettingsBadge.textContent = `${activeCount} banner aktif`;
    if (summaryEl) summaryEl.textContent = `${activeCount} dari ${liveMobileBanners.length} banner aktif di aplikasi HP`;

  } catch (err) {
    console.error("Gagal memuat mobile_banners:", err);
    tbody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-xs text-pink-600 font-bold">Error: ${err.message}</td></tr>`;
  }
}

function renderMobileBannersTable(banners) {
  const tbody = document.getElementById("mobileBannersTableBody");
  if (!tbody) return;

  if (!banners || banners.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center py-10 px-4 text-xs text-slate-400">
          <div class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center text-xl mx-auto mb-2">
            <i class="fas fa-mobile-alt"></i>
          </div>
          <span class="font-bold text-slate-600 block mb-1">Belum ada banner untuk Mobile App</span>
          <span>Klik tombol <strong>+ Tambah Banner Mobile</strong> di atas untuk membuat banner promosi pertama.</span>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = banners.map((b, idx) => {
    const imgUrl = formatGoogleDriveImageUrl(b.image_url);
    const actionDesc = b.action_type === 'voucher' 
      ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-50 text-pink-700 font-mono text-[11px] font-bold border border-pink-200"><i class="fas fa-ticket-alt"></i> Kupon: ${escapeHtml(b.action_value || '-')}</span>`
      : `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-[#0077d6] text-[11px] font-bold border border-sky-200"><i class="fas fa-th-large"></i> Kategori: ${escapeHtml(b.action_value || 'all')}</span>`;

    return `
      <tr class="border-b border-slate-100 hover:bg-slate-50/70 transition">
        <td class="py-3 px-3 text-center font-extrabold text-slate-700 text-xs">
          ${b.sort_order || idx + 1}
        </td>
        <td class="py-3 px-3">
          <div class="w-28 h-16 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative group">
            <img src="${imgUrl}" alt="${escapeHtml(b.title)}" class="w-full h-full object-cover" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
            <a href="${imgUrl}" target="_blank" class="absolute inset-0 bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition text-xs font-bold" title="Lihat Foto Full">
              <i class="fas fa-external-link-alt"></i>
            </a>
            <span class="absolute bottom-1 right-1 px-1 bg-black/60 text-white text-[8px] font-mono rounded">16:9</span>
          </div>
        </td>
        <td class="py-3 px-3">
          <div class="space-y-0.5">
            <span class="inline-block px-2 py-0.5 bg-pink-100 text-[#ff66c4] font-black text-[9px] rounded-md uppercase tracking-wider">
              ${escapeHtml(b.badge || 'PROMO')}
            </span>
            <div class="font-bold text-slate-900 text-xs line-clamp-1">${escapeHtml(b.title)}</div>
          </div>
        </td>
        <td class="py-3 px-3">
          ${actionDesc}
        </td>
        <td class="py-3 px-3 text-center">
          <button type="button" onclick="toggleMobileBannerActive('${b.id}', ${b.is_active})"
            class="px-3 py-1 rounded-full text-[11px] font-bold transition inline-flex items-center gap-1.5 ${
              b.is_active 
                ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' 
                : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
            }">
            <i class="fas ${b.is_active ? 'fa-check-circle' : 'fa-times-circle'} text-[10px]"></i>
            <span>${b.is_active ? 'Tayang di HP' : 'Nonaktif'}</span>
          </button>
        </td>
        <td class="py-3 px-3 text-center">
          <div class="flex items-center justify-center gap-1.5">
            <button onclick="openEditMobileBannerModal('${b.id}')" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-sky-50 hover:text-[#0077d6] text-slate-600 flex items-center justify-center transition" title="Edit Banner Mobile">
              <i class="fas fa-edit text-xs"></i>
            </button>
            <button onclick="deleteMobileBanner('${b.id}', '${escapeHtml(b.title)}')" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-pink-50 hover:text-pink-600 text-slate-600 flex items-center justify-center transition" title="Hapus Banner Mobile">
              <i class="fas fa-trash-alt text-xs"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function filterMobileBannersTable() {
  const query = (document.getElementById("mobileBannerSearchInput")?.value || "").toLowerCase().trim();
  if (!query) {
    renderMobileBannersTable(liveMobileBanners);
    return;
  }
  const filtered = liveMobileBanners.filter(b => 
    (b.title || "").toLowerCase().includes(query) ||
    (b.badge || "").toLowerCase().includes(query) ||
    (b.action_value || "").toLowerCase().includes(query)
  );
  renderMobileBannersTable(filtered);
}

function openAddMobileBannerModal() {
  document.getElementById("mobileBannerId").value = "";
  document.getElementById("mobileBannerExistingImageUrl").value = "";
  document.getElementById("mobileBannerTitleInput").value = "";
  document.getElementById("mobileBannerBadgeInput").value = "⚡ FLASH SALE • DISKON 40%";
  document.getElementById("mobileBannerImageUrlInput").value = "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80";
  document.getElementById("mobileBannerActionTypeInput").value = "category";
  document.getElementById("mobileBannerActionValueInput").value = "sembako";
  document.getElementById("mobileBannerSortOrderInput").value = (liveMobileBanners.length + 1).toString();
  document.getElementById("mobileBannerIsActiveInput").checked = true;
  document.getElementById("mobileBannerModalTitle").textContent = "Tambah Banner Mobile Baru";
  handleMobileBannerActionTypeChange();
  updateMobileBannerLivePreview();

  const modal = document.getElementById("mobileBannerModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function openEditMobileBannerModal(id) {
  const banner = liveMobileBanners.find(b => String(b.id) === String(id));
  if (!banner) return;

  document.getElementById("mobileBannerId").value = banner.id;
  document.getElementById("mobileBannerExistingImageUrl").value = banner.image_url || "";
  document.getElementById("mobileBannerTitleInput").value = banner.title || "";
  document.getElementById("mobileBannerBadgeInput").value = banner.badge || "";
  document.getElementById("mobileBannerImageUrlInput").value = banner.image_url || "";
  document.getElementById("mobileBannerActionTypeInput").value = banner.action_type || "category";
  document.getElementById("mobileBannerActionValueInput").value = banner.action_value || "";
  document.getElementById("mobileBannerSortOrderInput").value = (banner.sort_order || 1).toString();
  document.getElementById("mobileBannerIsActiveInput").checked = !!banner.is_active;
  document.getElementById("mobileBannerModalTitle").textContent = "Edit Banner Mobile";
  handleMobileBannerActionTypeChange();
  updateMobileBannerLivePreview();

  const modal = document.getElementById("mobileBannerModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeMobileBannerModal() {
  const modal = document.getElementById("mobileBannerModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function handleMobileBannerActionTypeChange() {
  const type = document.getElementById("mobileBannerActionTypeInput")?.value;
  const label = document.getElementById("mobileBannerActionValueLabel");
  const input = document.getElementById("mobileBannerActionValueInput");
  if (!label || !input) return;

  if (type === "voucher") {
    label.textContent = "Kode Kupon Diskon (Misal: ONGKIRGRATIS)";
    input.placeholder = "Contoh: ONGKIRGRATIS";
  } else {
    label.textContent = "Target Kategori Produk (Misal: sembako, frozen)";
    input.placeholder = "Contoh: sembako";
  }
}

function updateMobileBannerLivePreview() {
  const title = document.getElementById("mobileBannerTitleInput")?.value || "Judul Banner Promo Mobile";
  const badge = document.getElementById("mobileBannerBadgeInput")?.value || "⚡ FLASH SALE";
  const rawUrl = document.getElementById("mobileBannerImageUrlInput")?.value || "";
  const finalUrl = formatGoogleDriveImageUrl(rawUrl);

  const prevTitle = document.getElementById("previewMobileBannerTitle");
  const prevBadge = document.getElementById("previewMobileBannerBadge");
  const prevImg = document.getElementById("previewMobileBannerImg");

  if (prevTitle) prevTitle.textContent = title;
  if (prevBadge) prevBadge.textContent = badge;
  if (prevImg) prevImg.src = finalUrl;
}

async function handleMobileBannerFileSelected(input) {
  const file = input.files?.[0];
  if (!file) return;

  const label = document.getElementById("mobileBannerImageFileLabel");
  if (label) label.textContent = "Mengunggah...";

  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) throw new Error("Supabase belum terkonfigurasi!");

    const ext = file.name.split('.').pop() || 'png';
    const fileName = `mobile_banner_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;

    const { error: uploadError } = await supabaseClient.storage
      .from('banners')
      .upload(fileName, file, { cacheControl: '3600', upsert: true });

    if (uploadError) throw uploadError;

    const { data: publicData } = supabaseClient.storage
      .from('banners')
      .getPublicUrl(fileName);

    if (publicData?.publicUrl) {
      document.getElementById("mobileBannerImageUrlInput").value = publicData.publicUrl;
      updateMobileBannerLivePreview();
      if (label) label.textContent = file.name;
      showAdminToast("Foto banner mobile berhasil diunggah!", "success");
    }
  } catch (err) {
    console.error("Gagal upload banner mobile:", err);
    showAdminToast(`Gagal upload foto: ${err.message}`, "error");
    if (label) label.textContent = "Pilih File Foto";
  }
}

async function handleSaveMobileBanner(event) {
  event.preventDefault();
  const btn = document.getElementById("btnSaveMobileBanner");
  const originalHtml = btn?.innerHTML || "Simpan";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Menyimpan...';
  }

  const id = document.getElementById("mobileBannerId")?.value.trim();
  const title = document.getElementById("mobileBannerTitleInput")?.value.trim();
  const badge = document.getElementById("mobileBannerBadgeInput")?.value.trim() || "⚡ PROMO";
  const rawUrl = document.getElementById("mobileBannerImageUrlInput")?.value.trim();
  const actionType = document.getElementById("mobileBannerActionTypeInput")?.value || "category";
  const actionValue = document.getElementById("mobileBannerActionValueInput")?.value.trim() || "all";
  const sortOrder = parseInt(document.getElementById("mobileBannerSortOrderInput")?.value) || 1;
  const isActive = document.getElementById("mobileBannerIsActiveInput")?.checked ?? true;

  if (!title || !rawUrl) {
    showAdminToast("Judul promo dan foto banner wajib diisi!", "warning");
    if (btn) { btn.disabled = false; btn.innerHTML = originalHtml; }
    return;
  }

  const formattedImageUrl = formatGoogleDriveImageUrl(rawUrl);

  const payload = {
    title,
    badge,
    image_url: formattedImageUrl,
    action_type: actionType,
    action_value: actionValue,
    sort_order: sortOrder,
    is_active: isActive
  };

  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) throw new Error("Supabase client belum siap!");

    let resError = null;
    if (id) {
      const { error } = await supabaseClient.from("mobile_banners").update(payload).eq("id", id);
      resError = error;
    } else {
      const { error } = await supabaseClient.from("mobile_banners").insert([payload]);
      resError = error;
    }

    if (resError) throw resError;

    showAdminToast("Banner Mobile App berhasil disimpan!", "success");
    closeMobileBannerModal();
    loadMobileBannersList();
    loadSupabaseBannersList();

  } catch (err) {
    console.error("Gagal simpan banner mobile:", err);
    showAdminToast(`Gagal menyimpan banner mobile: ${err.message}`, "error");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = originalHtml; }
  }
}

async function toggleMobileBannerActive(id, currentStatus) {
  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) return;
    const nextStatus = !currentStatus;
    const { error } = await supabaseClient.from("mobile_banners").update({ is_active: nextStatus }).eq("id", id);
    if (error) throw error;
    showAdminToast(`Status tayang banner mobile diubah menjadi ${nextStatus ? 'Aktif' : 'Nonaktif'}`, "success");
    loadMobileBannersList();
    loadSupabaseBannersList();
  } catch (err) {
    console.error("Gagal toggle status:", err);
    showAdminToast(`Gagal update status: ${err.message}`, "error");
  }
}

async function deleteMobileBanner(id, title) {
  if (!confirm(`Hapus banner mobile "${title}"?`)) return;
  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) return;
    const { error } = await supabaseClient.from("mobile_banners").delete().eq("id", id);
    if (error) throw error;
    showAdminToast("Banner mobile berhasil dihapus!", "success");
    loadMobileBannersList();
    loadSupabaseBannersList();
  } catch (err) {
    console.error("Gagal menghapus banner mobile:", err);
    showAdminToast(`Gagal menghapus: ${err.message}`, "error");
  }
}


// ==============================================================================
// 4. LOGIKA CRUD SEKSI PROMO KHUSUS MOBILE APP (public.mobile_promotional_sections)
// ==============================================================================

async function loadMobileSectionsList() {
  const tbody = document.getElementById("mobileSectionsTableBody");
  const countBadge = document.getElementById("mobileSectionCountBadge");
  const countText = document.getElementById("mobileSectionsCountText");
  const appSettingsBadge = document.getElementById("appSettingsMobileSectionCount");

  if (!tbody) return;

  tbody.innerHTML = `
    <tr>
      <td colspan="8" class="text-center py-8 text-xs text-slate-400">
        <i class="fas fa-spinner fa-spin mr-1.5 text-sky-500"></i> Memuat daftar seksi promo mobile dari Supabase...
      </td>
    </tr>
  `;

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center py-6 text-xs text-pink-500 font-bold">Kredensial Supabase belum terkonfigurasi.</td></tr>`;
    return;
  }

  try {
    const { data, error } = await supabaseClient
      .from("mobile_promotional_sections")
      .select("*")
      .order("sort_order", { ascending: true });

    if (error) {
      if (error.code === "PGRST205" || String(error.message).includes("schema cache") || String(error.message).includes("mobile_promotional_sections")) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" class="text-center py-8 px-4">
              <div class="max-w-md mx-auto space-y-3">
                <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-xl mx-auto">
                  <i class="fas fa-layer-group"></i>
                </div>
                <h4 class="font-extrabold text-slate-800 text-sm">Tabel "mobile_promotional_sections" Belum Ada</h4>
                <p class="text-xs text-slate-500 leading-relaxed">
                  Jalankan script <code>mobile_promos.sql</code> di SQL Editor Supabase untuk membuat tabel seksi promo khusus Mobile App.
                </p>
                <button onclick="openSqlGuideModal('mobile')" class="px-4 py-2 bg-gradient-to-r from-[#0077d6] to-[#38b6ff] text-white font-extrabold rounded-xl text-xs shadow transition">
                  <i class="fas fa-code mr-1.5"></i> Salin SQL mobile_promos.sql
                </button>
              </div>
            </td>
          </tr>
        `;
        if (countBadge) countBadge.textContent = "0";
        if (countText) countText.textContent = "0 Seksi";
        if (appSettingsBadge) appSettingsBadge.textContent = "0 seksi";
        return;
      }
      throw error;
    }

    liveMobileSections = data || [];
    renderMobileSectionsTable(liveMobileSections);

    const activeCount = liveMobileSections.filter(s => s.is_active).length;
    if (countBadge) countBadge.textContent = liveMobileSections.length;
    if (countText) countText.textContent = `${liveMobileSections.length} Seksi (${activeCount} aktif)`;
    if (appSettingsBadge) appSettingsBadge.textContent = `${activeCount} seksi aktif`;

  } catch (err) {
    console.error("Gagal memuat mobile_promotional_sections:", err);
    tbody.innerHTML = `<tr><td colspan="8" class="text-center py-6 text-xs text-pink-600 font-bold">Error: ${err.message}</td></tr>`;
  }
}

function renderMobileSectionsTable(sections) {
  const tbody = document.getElementById("mobileSectionsTableBody");
  if (!tbody) return;

  if (!sections || sections.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="text-center py-10 px-4 text-xs text-slate-400">
          <div class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center text-xl mx-auto mb-2">
            <i class="fas fa-layer-group"></i>
          </div>
          <span class="font-bold text-slate-600 block mb-1">Belum ada seksi promo untuk Mobile App</span>
          <span>Klik tombol <strong>+ Buat Seksi Promo Mobile</strong> di atas untuk membuat seksi pertama.</span>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = sections.map((s, idx) => {
    const posterUrl = formatGoogleDriveImageUrl(s.poster_image);
    return `
      <tr class="border-b border-slate-100 hover:bg-slate-50/70 transition">
        <td class="py-3 px-3 text-center font-extrabold text-slate-700 text-xs">
          ${s.sort_order || idx + 1}
        </td>
        <td class="py-3 px-3">
          <div class="w-20 h-28 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative group">
            <img src="${posterUrl}" alt="${escapeHtml(s.title)}" class="w-full h-full object-cover" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=500';">
            <a href="${posterUrl}" target="_blank" class="absolute inset-0 bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition text-xs font-bold" title="Lihat Foto Poster">
              <i class="fas fa-external-link-alt"></i>
            </a>
            <span class="absolute bottom-1 right-1 px-1 bg-black/60 text-white text-[8px] font-mono rounded">3:4</span>
          </div>
        </td>
        <td class="py-3 px-4">
          <div class="space-y-0.5">
            <div class="font-extrabold text-slate-900 text-xs">${escapeHtml(s.title)}</div>
            <div class="text-[11px] text-slate-500 line-clamp-1">${escapeHtml(s.subtitle || '-')}</div>
          </div>
        </td>
        <td class="py-3 px-3">
          <div class="flex items-center gap-1.5">
            <div class="w-7 h-7 rounded-lg flex items-center justify-center text-sm shadow-xs" style="background:${escapeHtml(s.icon_bg || '#0077D6')};">
              ${escapeHtml(s.icon || '🔥')}
            </div>
            <span class="px-2 py-0.5 bg-pink-100 text-[#ff66c4] font-black text-[9px] rounded uppercase">
              ${escapeHtml(s.badge || 'PROMO')}
            </span>
          </div>
        </td>
        <td class="py-3 px-3">
          ${(() => {
            const isCustom = (s.category_filter && String(s.category_filter).startsWith('custom:')) || (Array.isArray(s.product_ids) && s.product_ids.length > 0);
            if (isCustom) {
              let count = 0;
              if (Array.isArray(s.product_ids)) count = s.product_ids.length;
              else if (String(s.category_filter).startsWith('custom:')) count = String(s.category_filter).replace('custom:', '').split(',').filter(Boolean).length;
              return `
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold text-[11px] border border-emerald-200">
                  <i class="fas fa-check-double text-[10px]"></i> ${count} Produk Pilihan
                </span>
              `;
            }
            return `
              <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-[#0077d6] font-bold text-[11px] border border-sky-200">
                <i class="fas fa-tag text-[10px]"></i> ${escapeHtml(s.category_filter || 'all')}
              </span>
            `;
          })()}
        </td>
        <td class="py-3 px-3 text-center font-bold text-slate-700 text-xs">
          ${s.sort_order || 1}
        </td>
        <td class="py-3 px-3 text-center">
          <button type="button" onclick="toggleMobileSectionActive('${s.id}', ${s.is_active})"
            class="px-3 py-1 rounded-full text-[11px] font-bold transition inline-flex items-center gap-1.5 ${
              s.is_active 
                ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' 
                : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
            }">
            <i class="fas ${s.is_active ? 'fa-check-circle' : 'fa-times-circle'} text-[10px]"></i>
            <span>${s.is_active ? 'Aktif di HP' : 'Nonaktif'}</span>
          </button>
        </td>
        <td class="py-3 px-4 text-center">
          <div class="flex items-center justify-center gap-1.5">
            <button onclick="openEditMobileSectionModal('${s.id}')" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-sky-50 hover:text-[#0077d6] text-slate-600 flex items-center justify-center transition" title="Edit Seksi Promo Mobile">
              <i class="fas fa-edit text-xs"></i>
            </button>
            <button onclick="deleteMobileSection('${s.id}', '${escapeHtml(s.title)}')" class="w-8 h-8 rounded-xl bg-slate-100 hover:bg-pink-50 hover:text-pink-600 text-slate-600 flex items-center justify-center transition" title="Hapus Seksi Promo Mobile">
              <i class="fas fa-trash-alt text-xs"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function openAddMobileSectionModal() {
  document.getElementById("mobileSectionId").value = "";
  document.getElementById("mobileSectionExistingImageUrl").value = "";
  document.getElementById("mobileSectionTitleInput").value = "Sembako Murah";
  document.getElementById("mobileSectionSubtitleInput").value = "Koleksi promo pilihan hemat Shinemart";
  document.getElementById("mobileSectionBadgeInput").value = "PROMO SPESIAL";
  document.getElementById("mobileSectionIconInput").value = "🔥";
  document.getElementById("mobileSectionIconBgInput").value = "#0077D6";
  document.getElementById("mobileSectionPosterUrlInput").value = "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80";
  document.getElementById("mobileSectionCategoryFilterInput").value = "sembako";
  document.getElementById("mobileSectionSortOrderInput").value = (liveMobileSections.length + 1).toString();
  document.getElementById("mobileSectionIsActiveInput").checked = true;
  document.getElementById("mobileSectionModalTitle").textContent = "Buat Seksi Promo Mobile Baru";

  selectedMobileSectionProducts = [];
  toggleMobileSectionProductMode("custom");
  renderSelectedMobileProductsList();
  updateMobileSectionLivePreview();

  const modal = document.getElementById("mobileSectionModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function openEditMobileSectionModal(id) {
  const section = liveMobileSections.find(s => String(s.id) === String(id));
  if (!section) return;

  document.getElementById("mobileSectionId").value = section.id;
  document.getElementById("mobileSectionExistingImageUrl").value = section.poster_image || "";
  document.getElementById("mobileSectionTitleInput").value = section.title || "";
  document.getElementById("mobileSectionSubtitleInput").value = section.subtitle || "";
  document.getElementById("mobileSectionBadgeInput").value = section.badge || "PROMO SPESIAL";
  document.getElementById("mobileSectionIconInput").value = section.icon || "🔥";
  document.getElementById("mobileSectionIconBgInput").value = section.icon_bg || "#0077D6";
  document.getElementById("mobileSectionPosterUrlInput").value = section.poster_image || "";
  document.getElementById("mobileSectionCategoryFilterInput").value = section.category_filter || "sembako";
  document.getElementById("mobileSectionSortOrderInput").value = (section.sort_order || 1).toString();
  document.getElementById("mobileSectionIsActiveInput").checked = !!section.is_active;
  document.getElementById("mobileSectionModalTitle").textContent = "Edit Seksi Promo Mobile";

  // Muat produk yang sudah dipilih sebelumnya
  selectedMobileSectionProducts = [];
  let foundIds = [];
  if (Array.isArray(section.product_ids) && section.product_ids.length > 0) {
    foundIds = section.product_ids.map(String);
  } else if (typeof section.product_ids === "string") {
    try {
      const parsed = JSON.parse(section.product_ids);
      if (Array.isArray(parsed)) foundIds = parsed.map(String);
    } catch (_) {}
  }

  if (foundIds.length === 0 && section.category_filter && String(section.category_filter).startsWith("custom:")) {
    foundIds = String(section.category_filter)
      .replace("custom:", "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
  }

  if (foundIds.length > 0) {
    const prodMap = new Map((liveSupabaseProducts || []).map(p => [String(p.id), p]));
    selectedMobileSectionProducts = foundIds.map(fid => prodMap.get(fid)).filter(Boolean);
    toggleMobileSectionProductMode("custom");
  } else {
    toggleMobileSectionProductMode("category");
  }

  renderSelectedMobileProductsList();
  updateMobileSectionLivePreview();

  const modal = document.getElementById("mobileSectionModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeMobileSectionModal() {
  const modal = document.getElementById("mobileSectionModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function selectMobileSectionEmoji(emoji) {
  const input = document.getElementById("mobileSectionIconInput");
  if (input) {
    input.value = emoji;
    updateMobileSectionLivePreview();
  }
}

function selectMobileSectionColor(color) {
  const input = document.getElementById("mobileSectionIconBgInput");
  if (input) {
    input.value = color;
    updateMobileSectionLivePreview();
  }
}

function updateMobileSectionLivePreview() {
  const title = document.getElementById("mobileSectionTitleInput")?.value || "Sembako Murah";
  const sub = document.getElementById("mobileSectionSubtitleInput")?.value || "Koleksi promo pilihan hemat Shinemart";
  const badge = document.getElementById("mobileSectionBadgeInput")?.value || "PROMO SPESIAL";
  const icon = document.getElementById("mobileSectionIconInput")?.value || "🔥";
  const iconBg = document.getElementById("mobileSectionIconBgInput")?.value || "#0077D6";
  const rawUrl = document.getElementById("mobileSectionPosterUrlInput")?.value || "";
  const finalUrl = formatGoogleDriveImageUrl(rawUrl);

  const prevTitle = document.getElementById("previewMobileSectionTitle");
  const prevSub = document.getElementById("previewMobileSectionSub");
  const prevPosterTitle = document.getElementById("previewMobileSectionPosterTitle");
  const prevBadge = document.getElementById("previewMobileSectionBadge");
  const prevEmoji = document.getElementById("previewMobileSectionEmoji");
  const prevIconBox = document.getElementById("previewMobileSectionIconBox");
  const prevPosterImg = document.getElementById("previewMobileSectionPosterImg");

  if (prevTitle) prevTitle.textContent = title;
  if (prevSub) prevSub.textContent = sub;
  if (prevPosterTitle) prevPosterTitle.textContent = title;
  if (prevBadge) prevBadge.textContent = badge;
  if (prevEmoji) prevEmoji.textContent = icon;
  if (prevIconBox) prevIconBox.style.backgroundColor = iconBg;
  if (prevPosterImg) prevPosterImg.src = finalUrl;
}

async function handleMobileSectionFileSelected(input) {
  const file = input.files?.[0];
  if (!file) return;

  const label = document.getElementById("mobileSectionPosterFileLabel");
  if (label) label.textContent = "Mengunggah...";

  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) throw new Error("Supabase belum terkonfigurasi!");

    const ext = file.name.split('.').pop() || 'png';
    const fileName = `mobile_section_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;

    const { error: uploadError } = await supabaseClient.storage
      .from('banners')
      .upload(fileName, file, { cacheControl: '3600', upsert: true });

    if (uploadError) throw uploadError;

    const { data: publicData } = supabaseClient.storage
      .from('banners')
      .getPublicUrl(fileName);

    if (publicData?.publicUrl) {
      document.getElementById("mobileSectionPosterUrlInput").value = publicData.publicUrl;
      updateMobileSectionLivePreview();
      if (label) label.textContent = file.name;
      showAdminToast("Foto poster mobile berhasil diunggah!", "success");
    }
  } catch (err) {
    console.error("Gagal upload poster mobile:", err);
    showAdminToast(`Gagal upload poster: ${err.message}`, "error");
    if (label) label.textContent = "Pilih File Poster";
  }
}

async function handleSaveMobileSection(event) {
  event.preventDefault();
  const btn = document.getElementById("btnSaveMobileSection");
  const originalHtml = btn?.innerHTML || "Simpan";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Menyimpan...';
  }

  const id = document.getElementById("mobileSectionId")?.value.trim();
  const title = document.getElementById("mobileSectionTitleInput")?.value.trim();
  const subtitle = document.getElementById("mobileSectionSubtitleInput")?.value.trim();
  const badge = document.getElementById("mobileSectionBadgeInput")?.value.trim() || "PROMO SPESIAL";
  const icon = document.getElementById("mobileSectionIconInput")?.value.trim() || "🔥";
  const iconBg = document.getElementById("mobileSectionIconBgInput")?.value.trim() || "#0077D6";
  const rawPoster = document.getElementById("mobileSectionPosterUrlInput")?.value.trim();
  const sortOrder = parseInt(document.getElementById("mobileSectionSortOrderInput")?.value) || 1;
  const isActive = document.getElementById("mobileSectionIsActiveInput")?.checked ?? true;

  if (!title || !rawPoster) {
    showAdminToast("Judul seksi dan foto poster card wajib diisi!", "warning");
    if (btn) { btn.disabled = false; btn.innerHTML = originalHtml; }
    return;
  }

  const isCustomMode = document.getElementById("mobileProductModeCustom")?.checked;
  let finalCategoryFilter = "sembako";
  let productIdsToSave = [];

  if (isCustomMode) {
    if (!selectedMobileSectionProducts || selectedMobileSectionProducts.length === 0) {
      showAdminToast("Mohon pilih minimal 1 produk untuk seksi promo HP ini!", "warning");
      if (btn) { btn.disabled = false; btn.innerHTML = originalHtml; }
      return;
    }
    productIdsToSave = selectedMobileSectionProducts.map(p => String(p.id));
    finalCategoryFilter = "custom:" + productIdsToSave.join(",");
  } else {
    finalCategoryFilter = document.getElementById("mobileSectionCategoryFilterInput")?.value || "sembako";
    productIdsToSave = [];
  }

  const formattedPoster = formatGoogleDriveImageUrl(rawPoster);

  const payload = {
    title,
    subtitle,
    badge,
    icon,
    icon_bg: iconBg,
    poster_image: formattedPoster,
    category_filter: finalCategoryFilter,
    product_ids: productIdsToSave,
    sort_order: sortOrder,
    is_active: isActive
  };

  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) throw new Error("Supabase client belum siap!");

    let resError = null;
    if (id) {
      let { error } = await supabaseClient.from("mobile_promotional_sections").update(payload).eq("id", id);
      // Fallback jika kolom product_ids belum ada di skema DB remote
      if (error && String(error.message).includes("product_ids")) {
        delete payload.product_ids;
        const retry = await supabaseClient.from("mobile_promotional_sections").update(payload).eq("id", id);
        error = retry.error;
      }
      resError = error;
    } else {
      let { error } = await supabaseClient.from("mobile_promotional_sections").insert([payload]);
      // Fallback jika kolom product_ids belum ada di skema DB remote
      if (error && String(error.message).includes("product_ids")) {
        delete payload.product_ids;
        const retry = await supabaseClient.from("mobile_promotional_sections").insert([payload]);
        error = retry.error;
      }
      resError = error;
    }

    if (resError) throw resError;

    showAdminToast("Seksi Promo Mobile App berhasil disimpan!", "success");
    closeMobileSectionModal();
    loadMobileSectionsList();
    loadSupabaseSectionsList();

  } catch (err) {
    console.error("Gagal simpan seksi promo mobile:", err);
    showAdminToast(`Gagal menyimpan seksi promo mobile: ${err.message}`, "error");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = originalHtml; }
  }
}

async function toggleMobileSectionActive(id, currentStatus) {
  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) return;
    const nextStatus = !currentStatus;
    const { error } = await supabaseClient.from("mobile_promotional_sections").update({ is_active: nextStatus }).eq("id", id);
    if (error) throw error;
    showAdminToast(`Status seksi promo mobile diubah menjadi ${nextStatus ? 'Aktif' : 'Nonaktif'}`, "success");
    loadMobileSectionsList();
    loadSupabaseSectionsList();
  } catch (err) {
    console.error("Gagal toggle status seksi promo:", err);
    showAdminToast(`Gagal update status: ${err.message}`, "error");
  }
}

async function deleteMobileSection(id, title) {
  if (!confirm(`Hapus seksi promo mobile "${title}"?`)) return;
  try {
    const supabaseClient = getAdminSupabaseClient();
    if (!supabaseClient) return;
    const { error } = await supabaseClient.from("mobile_promotional_sections").delete().eq("id", id);
    if (error) throw error;
    showAdminToast("Seksi promo mobile berhasil dihapus!", "success");
    loadMobileSectionsList();
    loadSupabaseSectionsList();
  } catch (err) {
    console.error("Gagal menghapus seksi promo mobile:", err);
    showAdminToast(`Gagal menghapus: ${err.message}`, "error");
  }
}

// Inisialisasi awal sinkronisasi badge counter saat script dimuat
function initAllPromoBadges() {
  if (typeof loadSupabaseBannersList === "function") loadSupabaseBannersList();
  if (typeof loadMobileBannersList === "function") loadMobileBannersList();
  if (typeof loadSupabaseSectionsList === "function") loadSupabaseSectionsList();
  if (typeof loadMobileSectionsList === "function") loadMobileSectionsList();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => setTimeout(initAllPromoBadges, 600));
} else {
  setTimeout(initAllPromoBadges, 600);
}

/* ==============================================================================
   MONITORING PROMOSI & PEMBUAT PROMO MASSAL (MULTI-PRODUK + PERIODE OTOMATIS)
   ============================================================================== */

let promoMonitorTypeFilter = "all";
let selectedMonitorPromoIds = new Set();
let selectedBulkPromoIds = new Set();
let promoWatcherIntervalId = null;

function escapeAdminHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateTimeLocalValue(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatHumanPromoDateTime(rawStr) {
  const ms = parsePromoDateBoundary(rawStr, false);
  if (ms === null) return "";
  const d = new Date(ms);
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatPromoPeriodSummary(meta) {
  if (!meta || !meta.promo) return "-";
  if (!meta.startAt && !meta.endAt) {
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold text-[10px]">
      <i class="fas fa-infinity text-[9px]"></i> Aktif Selamanya
    </span>`;
  }

  const now = Date.now();
  const startTxt = meta.startAt ? formatHumanPromoDateTime(meta.startAt) : "Sekarang";
  const endTxt = meta.endAt ? formatHumanPromoDateTime(meta.endAt) : "Tanpa Batas";

  let statusPill = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-extrabold text-[9px]">AKTIF</span>`;
  if (meta.status === "scheduled" && meta.startMs) {
    statusPill = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 text-[#0077d6] font-extrabold text-[9px]">TERJADWAL</span>`;
  } else if (meta.endMs) {
    const diffHours = Math.max(0, Math.round((meta.endMs - now) / 3600000));
    if (diffHours <= 24) {
      statusPill = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-600 font-extrabold text-[9px]">Sisa ${Math.max(1, diffHours)} jam</span>`;
    } else {
      const diffDays = Math.ceil((meta.endMs - now) / 86400000);
      statusPill = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-extrabold text-[9px]">Sisa ${diffDays} hari</span>`;
    }
  }

  return `
    <div class="space-y-1">
      <div>${statusPill}</div>
      <div class="text-[10px] text-slate-500 font-semibold leading-tight">
        ${escapeAdminHtml(startTxt)} &ndash; ${escapeAdminHtml(endTxt)}
      </div>
    </div>
  `;
}

function handleEditPromoPeriodToggle() {
  const hasPeriod = !!document.getElementById("editPromoHasPeriod")?.checked;
  const inputsWrap = document.getElementById("editPromoPeriodInputs");
  if (!inputsWrap) return;
  inputsWrap.classList.toggle("hidden", !hasPeriod);
}

/**
 * Helper terpusat untuk update kolom stock produk ke Supabase & sinkronisasi cache lokal
 */
async function updateProductsStockBatch(updates) {
  if (!Array.isArray(updates) || updates.length === 0) return 0;
  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) return 0;

  const chunkSize = 10;
  let successCount = 0;

  for (let i = 0; i < updates.length; i += chunkSize) {
    const chunk = updates.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map(async (u) => {
        const { error } = await supabaseClient
          .from("products")
          .update({ stock: u.stock })
          .eq("id", u.id);
        return { id: u.id, stock: u.stock, error };
      })
    );

    results.forEach((r) => {
      if (!r.error) {
        successCount++;
        const idx = liveSupabaseProducts.findIndex((p) => String(p.id) === String(r.id));
        if (idx !== -1) {
          liveSupabaseProducts[idx] = { ...liveSupabaseProducts[idx], stock: r.stock };
        }
      }
    });
  }

  // Sinkronkan juga cache offline jika ada
  try {
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (stored) {
      const localData = JSON.parse(stored);
      if (Array.isArray(localData)) {
        const map = new Map(updates.map((u) => [String(u.id), u.stock]));
        let changed = false;
        localData.forEach((p, idx) => {
          const nextStock = map.get(String(p.id));
          if (nextStock !== undefined) {
            localData[idx].stock = nextStock;
            changed = true;
          }
        });
        if (changed) localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localData));
      }
    }
  } catch (e) {
    console.warn("Gagal sinkronisasi cache promo:", e);
  }

  return successCount;
}

/**
 * Otomatis mengembalikan produk yang masa promonya sudah habis ke harga normal di Supabase
 */
async function autoRevertExpiredPromosInSupabase() {
  if (!Array.isArray(liveSupabaseProducts) || liveSupabaseProducts.length === 0) return 0;

  const expiredUpdates = [];
  liveSupabaseProducts.forEach((p) => {
    const meta = parsePromoMeta(p.stock);
    if (meta.status === "expired") {
      expiredUpdates.push({ id: p.id, stock: meta.cleanStock || "Ready", name: p.name });
    }
  });

  if (expiredUpdates.length === 0) return 0;

  const reverted = await updateProductsStockBatch(expiredUpdates);
  if (reverted > 0) {
    const infoEl = document.getElementById("promoAutoRevertInfo");
    if (infoEl) {
      infoEl.textContent = `${reverted} promo yang telah berakhir otomatis dikembalikan ke harga normal.`;
    }
    showAdminToast(`${reverted} promo telah berakhir & otomatis kembali ke harga normal.`, "success");
  }
  return reverted;
}

function startPromoExpirationWatcher() {
  if (promoWatcherIntervalId) return;
  promoWatcherIntervalId = setInterval(async () => {
    if (!Array.isArray(liveSupabaseProducts) || liveSupabaseProducts.length === 0) return;
    const reverted = await autoRevertExpiredPromosInSupabase();
    if (reverted > 0) {
      applyAdminProductsFilter();
      renderPromoMonitoringSection();
    }
  }, 60000);
}

function setPromoMonitorTypeFilter(type) {
  promoMonitorTypeFilter = type || "all";
  const styles = {
    all:     "border-2 border-[#0077d6] bg-sky-50/80 shadow-sm",
    percent: "border-2 border-[#ff66c4] bg-pink-50/80 shadow-sm",
    b1g1:    "border-2 border-amber-500 bg-amber-50/80 shadow-sm",
    nominal: "border-2 border-emerald-500 bg-emerald-50/80 shadow-sm"
  };

  ["all", "percent", "b1g1", "nominal"].forEach((key) => {
    const el = document.getElementById(`promoFilterCard_${key}`);
    if (!el) return;
    const isActive = key === promoMonitorTypeFilter;
    el.className = `p-3.5 rounded-2xl text-left transition ${isActive ? styles[key] : "border border-slate-200 bg-white hover:border-slate-300"}`;
  });

  renderPromoMonitoringSection();
}

function renderPromoMonitoringSection() {
  const tbody = document.getElementById("promoMonitoringTableBody");
  if (!tbody) return;

  const allItems = Array.isArray(liveSupabaseProducts) ? liveSupabaseProducts : [];
  const promoEntries = [];
  const counts = { all: 0, percent: 0, b1g1: 0, nominal: 0 };

  allItems.forEach((item) => {
    const meta = parsePromoMeta(item.stock);
    if (!meta.promo || (meta.status !== "active" && meta.status !== "scheduled")) return;
    const type = meta.promo.type;
    if (counts[type] !== undefined) {
      counts[type]++;
      counts.all++;
    }
    promoEntries.push({ item, meta });
  });

  const setCount = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setCount("promoStatAll", counts.all);
  setCount("promoStatPercent", counts.percent);
  setCount("promoStatB1G1", counts.b1g1);
  setCount("promoStatNominal", counts.nominal);

  const totalBadge = document.getElementById("promoMonitoringTotalBadge");
  if (totalBadge) totalBadge.textContent = `${counts.all} promo`;

  const searchQ = (document.getElementById("promoMonitorSearchInput")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("promoMonitorStatusFilter")?.value || "all";

  const filtered = promoEntries.filter(({ item, meta }) => {
    if (promoMonitorTypeFilter !== "all" && meta.promo.type !== promoMonitorTypeFilter) return false;
    if (statusFilter !== "all" && meta.status !== statusFilter) return false;
    if (searchQ) {
      const hay = `${item.name || ""} ${item.category || ""}`.toLowerCase();
      if (!hay.includes(searchQ)) return false;
    }
    return true;
  });

  // Bersihkan ID tercentang yang tidak lagi berada di promoEntries
  const validIds = new Set(promoEntries.map((e) => String(e.item.id)));
  Array.from(selectedMonitorPromoIds).forEach((id) => {
    if (!validIds.has(id)) selectedMonitorPromoIds.delete(id);
  });
  updateBulkEndMonitorButton();

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center py-8 text-xs text-slate-400">
          ${counts.all === 0
            ? 'Belum ada produk yang sedang promo. Klik <b>"Buat Promo Massal (Multi-Produk)"</b> untuk memulai.'
            : "Tidak ada produk promo yang sesuai filter pencarian ini."}
        </td>
      </tr>
    `;
    const masterCb = document.getElementById("promoMonitorSelectAll");
    if (masterCb) masterCb.checked = false;
    return;
  }

  tbody.innerHTML = filtered.map(({ item, meta }) => {
    const idStr = String(item.id);
    const checked = selectedMonitorPromoIds.has(idStr) ? "checked" : "";
    const imgUrl = formatGoogleDriveImageUrl(item.image_url || item.imageUrl);
    const details = getPromoDetails(item.price, meta.promo);

    let typeBadge = "";
    let priceCompare = "";
    if (details.promoType === "percent") {
      typeBadge = `<span class="inline-flex items-center gap-1 bg-pink-100 text-[#e043a5] font-black text-[10px] px-2 py-0.5 rounded-full"><i class="fas fa-percentage"></i> Diskon ${details.promoValue}%</span>`;
      priceCompare = `<span class="text-[10px] text-slate-400 line-through">${formatRupiah(item.price)}</span> <i class="fas fa-arrow-right text-[9px] text-slate-400 mx-1"></i> <b class="text-pink-600">${formatRupiah(details.finalPrice)}</b>`;
    } else if (details.promoType === "b1g1") {
      typeBadge = `<span class="inline-flex items-center gap-1 bg-amber-100 text-amber-800 font-black text-[10px] px-2 py-0.5 rounded-full"><i class="fas fa-gift"></i> Buy 1 Get 1</span>`;
      priceCompare = `<b class="text-[#0077d6]">${formatRupiah(item.price)}</b> <span class="text-[10px] text-amber-700 font-bold">(+1 Gratis)</span>`;
    } else {
      typeBadge = `<span class="inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 font-black text-[10px] px-2 py-0.5 rounded-full"><i class="fas fa-tags"></i> -${formatRupiah(details.discountAmount)}</span>`;
      priceCompare = `<span class="text-[10px] text-slate-400 line-through">${formatRupiah(item.price)}</span> <i class="fas fa-arrow-right text-[9px] text-slate-400 mx-1"></i> <b class="text-emerald-600">${formatRupiah(details.finalPrice)}</b>`;
    }

    return `
      <tr class="hover:bg-pink-50/30 border-b border-slate-100 transition text-xs">
        <td class="py-2.5 px-3 text-center">
          <input type="checkbox" ${checked} onchange="toggleSingleMonitorPromoCheckbox('${escapeAdminHtml(idStr)}', this.checked)"
            class="accent-[#ff66c4] cursor-pointer">
        </td>
        <td class="py-2.5 px-3">
          <div class="flex items-center gap-2.5 min-w-[180px]">
            <img src="${escapeAdminHtml(imgUrl)}" alt="" class="w-10 h-10 rounded-xl object-contain bg-white border border-slate-200 p-0.5 shrink-0">
            <div class="min-w-0">
              <div class="font-bold text-slate-800 truncate max-w-[230px]">${escapeAdminHtml(item.name)}</div>
              <div class="text-[10px] text-slate-400 capitalize">${escapeAdminHtml(item.category || "-")}</div>
            </div>
          </div>
        </td>
        <td class="py-2.5 px-3 whitespace-nowrap">${typeBadge}</td>
        <td class="py-2.5 px-3 whitespace-nowrap">${priceCompare}</td>
        <td class="py-2.5 px-3">${formatPromoPeriodSummary(meta)}</td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          <div class="inline-flex items-center gap-1">
            <button type="button" onclick="openEditProductModal('${escapeAdminHtml(idStr)}')"
              class="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-[#38b6ff] text-[#0077d6] hover:text-white font-bold text-[11px] transition"
              title="Ubah promo atau periode">
              <i class="fas fa-edit"></i>
            </button>
            <button type="button" onclick="endSingleProductPromo('${escapeAdminHtml(idStr)}')"
              class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-500 text-rose-600 hover:text-white font-bold text-[11px] transition"
              title="Akhiri promo sekarang & kembalikan harga normal">
              <i class="fas fa-stop mr-1"></i>Akhiri
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  const masterCb = document.getElementById("promoMonitorSelectAll");
  if (masterCb) {
    masterCb.checked = filtered.length > 0 && filtered.every(({ item }) => selectedMonitorPromoIds.has(String(item.id)));
  }
}

function updateBulkEndMonitorButton() {
  const btn = document.getElementById("btnBulkEndMonitorPromos");
  const label = document.getElementById("btnBulkEndMonitorLabel");
  if (!btn) return;
  if (selectedMonitorPromoIds.size > 0) {
    btn.classList.remove("hidden");
    btn.classList.add("inline-flex");
    if (label) label.textContent = `Akhiri ${selectedMonitorPromoIds.size} Promo`;
  } else {
    btn.classList.add("hidden");
    btn.classList.remove("inline-flex");
  }
}

function toggleSingleMonitorPromoCheckbox(idStr, checked) {
  if (checked) selectedMonitorPromoIds.add(String(idStr));
  else selectedMonitorPromoIds.delete(String(idStr));
  updateBulkEndMonitorButton();
}

function toggleSelectAllMonitorPromos(checked) {
  const searchQ = (document.getElementById("promoMonitorSearchInput")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("promoMonitorStatusFilter")?.value || "all";
  (liveSupabaseProducts || []).forEach((item) => {
    const meta = parsePromoMeta(item.stock);
    if (!meta.promo || (meta.status !== "active" && meta.status !== "scheduled")) return;
    if (promoMonitorTypeFilter !== "all" && meta.promo.type !== promoMonitorTypeFilter) return;
    if (statusFilter !== "all" && meta.status !== statusFilter) return;
    if (searchQ && !`${item.name || ""} ${item.category || ""}`.toLowerCase().includes(searchQ)) return;
    if (checked) selectedMonitorPromoIds.add(String(item.id));
    else selectedMonitorPromoIds.delete(String(item.id));
  });
  renderPromoMonitoringSection();
}

async function revertProductIdsToNormal(ids) {
  const updates = [];
  ids.forEach((id) => {
    const prod = liveSupabaseProducts.find((p) => String(p.id) === String(id));
    if (!prod) return;
    const meta = parsePromoMeta(prod.stock);
    updates.push({ id: prod.id, stock: meta.cleanStock || "Ready" });
  });
  if (updates.length === 0) return 0;

  const done = await updateProductsStockBatch(updates);
  applyAdminProductsFilter();
  renderPromoMonitoringSection();
  return done;
}

async function endSingleProductPromo(productId) {
  const prod = liveSupabaseProducts.find((p) => String(p.id) === String(productId));
  if (!prod) return;
  if (!confirm(`Akhiri promo "${prod.name}" dan kembalikan ke harga normal?`)) return;

  const done = await revertProductIdsToNormal([productId]);
  selectedMonitorPromoIds.delete(String(productId));
  updateBulkEndMonitorButton();
  if (done > 0) {
    showAdminToast(`Promo "${prod.name}" diakhiri. Harga kembali normal.`, "success");
  }
}

async function bulkEndSelectedMonitorPromos() {
  const ids = Array.from(selectedMonitorPromoIds);
  if (ids.length === 0) return;
  if (!confirm(`Akhiri ${ids.length} promo terpilih dan kembalikan ke harga normal?`)) return;

  const done = await revertProductIdsToNormal(ids);
  selectedMonitorPromoIds.clear();
  updateBulkEndMonitorButton();
  showAdminToast(`${done} promo berhasil diakhiri dan kembali ke harga normal.`, "success");
}

/* ---------- MODAL BUAT PROMO MASSAL (MULTI-PRODUK + PERIODE) ---------- */
function openBulkPromoModal() {
  selectedBulkPromoIds.clear();

  // Isi opsi kategori dari liveSupabaseProducts
  const catSelect = document.getElementById("bulkPromoCategoryFilter");
  if (catSelect) {
    const catMap = new Map();
    (liveSupabaseProducts || []).forEach((p) => {
      const raw = String(p.category || "Lainnya").trim();
      const key = raw.toLowerCase();
      if (!catMap.has(key)) catMap.set(key, raw);
    });
    const sortedCats = Array.from(catMap.entries()).sort((a, b) => a[1].localeCompare(b[1]));
    catSelect.innerHTML = `<option value="__all__">Semua Kategori</option>` +
      sortedCats.map(([k, lbl]) => `<option value="${escapeAdminHtml(k)}">${escapeAdminHtml(lbl)}</option>`).join("");
  }

  const searchEl = document.getElementById("bulkPromoProductSearch");
  const existingEl = document.getElementById("bulkPromoExistingFilter");
  const noExpiryCb = document.getElementById("bulkPromoNoExpiryCheckbox");
  if (searchEl) searchEl.value = "";
  if (existingEl) existingEl.value = "all";
  if (noExpiryCb) noExpiryCb.checked = false;

  toggleBulkPromoPeriodMode();
  setBulkPromoDurationDays(7);
  setBulkPromoType("percent");

  const modal = document.getElementById("bulkPromoModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeBulkPromoModal() {
  const modal = document.getElementById("bulkPromoModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function setBulkPromoType(type) {
  const hiddenType = document.getElementById("bulkPromoTypeInput");
  if (hiddenType) hiddenType.value = type;

  document.querySelectorAll("[data-bulk-promo-type]").forEach((btn) => {
    const t = btn.getAttribute("data-bulk-promo-type");
    const active = t === type;
    btn.className = active
      ? "p-2 rounded-xl border-2 border-[#e043a5] bg-pink-50 text-[#b82b82] font-extrabold text-[11px] text-center transition shadow-sm"
      : "p-2 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-slate-600 font-bold text-[11px] text-center transition";
  });

  const valGroup = document.getElementById("bulkPromoValueGroup");
  const valLabel = document.getElementById("bulkPromoValueLabel");
  const valInput = document.getElementById("bulkPromoValueInput");
  const valUnit = document.getElementById("bulkPromoValueUnit");
  const presetsWrap = document.getElementById("bulkPromoQuickPresets");
  const b1g1Info = document.getElementById("bulkPromoB1G1Info");

  if (type === "b1g1") {
    if (valGroup) valGroup.classList.add("hidden");
    if (b1g1Info) b1g1Info.classList.remove("hidden");
  } else if (type === "nominal") {
    if (valGroup) valGroup.classList.remove("hidden");
    if (b1g1Info) b1g1Info.classList.add("hidden");
    if (valLabel) valLabel.textContent = "Nominal Potongan (Rp)";
    if (valUnit) valUnit.textContent = "Rp";
    if (valInput) {
      valInput.min = "100";
      valInput.removeAttribute("max");
      valInput.step = "500";
      if (!valInput.value || Number(valInput.value) < 100) valInput.value = "2000";
    }
    if (presetsWrap) {
      presetsWrap.innerHTML = [1000, 2000, 3000, 5000, 10000].map((v) =>
        `<button type="button" onclick="setBulkPromoQuickPreset(${v})" class="px-2 py-1 bg-white hover:bg-pink-50 border border-slate-200 rounded-lg font-bold text-[10px] text-slate-700">-Rp ${v.toLocaleString("id-ID")}</button>`
      ).join("");
    }
  } else {
    if (valGroup) valGroup.classList.remove("hidden");
    if (b1g1Info) b1g1Info.classList.add("hidden");
    if (valLabel) valLabel.textContent = "Besar Diskon (%)";
    if (valUnit) valUnit.textContent = "%";
    if (valInput) {
      valInput.min = "1";
      valInput.max = "99";
      valInput.step = "1";
      if (!valInput.value || Number(valInput.value) > 99) valInput.value = "15";
    }
    if (presetsWrap) {
      presetsWrap.innerHTML = [5, 10, 15, 20, 25, 30, 50].map((v) =>
        `<button type="button" onclick="setBulkPromoQuickPreset(${v})" class="px-2.5 py-1 bg-white hover:bg-pink-50 border border-slate-200 rounded-lg font-bold text-[10px] text-slate-700">${v}%</button>`
      ).join("");
    }
  }

  renderBulkPromoProductChecklist();
}

function setBulkPromoQuickPreset(val) {
  const valInput = document.getElementById("bulkPromoValueInput");
  if (valInput) valInput.value = String(val);
  renderBulkPromoProductChecklist();
}

function toggleBulkPromoPeriodMode() {
  const noExpiry = !!document.getElementById("bulkPromoNoExpiryCheckbox")?.checked;
  const fields = document.getElementById("bulkPromoPeriodFields");
  if (fields) fields.classList.toggle("hidden", noExpiry);
}

function setBulkPromoDurationDays(days) {
  const now = new Date();
  const startInput = document.getElementById("bulkPromoStartInput");
  const endInput = document.getElementById("bulkPromoEndInput");
  const noExpiryCb = document.getElementById("bulkPromoNoExpiryCheckbox");
  if (noExpiryCb && noExpiryCb.checked) {
    noExpiryCb.checked = false;
    toggleBulkPromoPeriodMode();
  }
  if (startInput && !startInput.value) {
    startInput.value = formatDateTimeLocalValue(now);
  }
  const end = new Date(now);
  if (days > 1) {
    end.setDate(end.getDate() + (days - 1));
  }
  end.setHours(23, 59, 0, 0);
  if (endInput) endInput.value = formatDateTimeLocalValue(end);
}

function setBulkPromoDurationEndOfMonth() {
  const now = new Date();
  const startInput = document.getElementById("bulkPromoStartInput");
  const endInput = document.getElementById("bulkPromoEndInput");
  const noExpiryCb = document.getElementById("bulkPromoNoExpiryCheckbox");
  if (noExpiryCb && noExpiryCb.checked) {
    noExpiryCb.checked = false;
    toggleBulkPromoPeriodMode();
  }
  if (startInput && !startInput.value) {
    startInput.value = formatDateTimeLocalValue(now);
  }
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 0, 0);
  if (endInput) endInput.value = formatDateTimeLocalValue(end);
}

function getFilteredBulkPromoProducts() {
  const q = (document.getElementById("bulkPromoProductSearch")?.value || "").trim().toLowerCase();
  const cat = document.getElementById("bulkPromoCategoryFilter")?.value || "__all__";
  const existing = document.getElementById("bulkPromoExistingFilter")?.value || "all";

  return (liveSupabaseProducts || []).filter((p) => {
    if (cat !== "__all__" && String(p.category || "Lainnya").trim().toLowerCase() !== cat) return false;
    const meta = parsePromoMeta(p.stock);
    const hasActiveOrSched = Boolean(meta.promo && (meta.status === "active" || meta.status === "scheduled"));
    if (existing === "no_promo" && hasActiveOrSched) return false;
    if (existing === "has_promo" && !hasActiveOrSched) return false;
    if (q && !`${p.name || ""} ${p.category || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function updateBulkPromoSelectionCounters() {
  const count = selectedBulkPromoIds.size;
  const badge = document.getElementById("bulkPromoSelectedCountBadge");
  const footerSummary = document.getElementById("bulkPromoFooterSummary");
  const btnApply = document.getElementById("btnApplyBulkPromo");

  if (badge) badge.textContent = `${count} produk dipilih`;
  if (footerSummary) {
    footerSummary.textContent = count > 0
      ? `Siap menerapkan promo ke ${count} produk terpilih secara bersamaan.`
      : "Pilih minimal 1 produk untuk menerapkan promo.";
  }
  if (btnApply) btnApply.disabled = count === 0;
}

function renderBulkPromoProductChecklist() {
  const listEl = document.getElementById("bulkPromoProductList");
  const infoEl = document.getElementById("bulkPromoVisibleInfo");
  if (!listEl) return;

  const filtered = getFilteredBulkPromoProducts();
  if (infoEl) infoEl.textContent = `Menampilkan ${Math.min(filtered.length, 150)} dari ${filtered.length} produk`;

  const promoType = document.getElementById("bulkPromoTypeInput")?.value || "percent";
  const promoVal = Number(document.getElementById("bulkPromoValueInput")?.value) || 0;
  const shown = filtered.slice(0, 150);

  if (shown.length === 0) {
    listEl.innerHTML = `<div class="text-center py-10 text-xs text-slate-400">Tidak ada produk yang cocok dengan filter.</div>`;
    updateBulkPromoSelectionCounters();
    return;
  }

  listEl.innerHTML = shown.map((p) => {
    const idStr = String(p.id);
    const isChecked = selectedBulkPromoIds.has(idStr);
    const imgUrl = formatGoogleDriveImageUrl(p.image_url || p.imageUrl);
    const sim = getPromoDetails(p.price, { type: promoType, value: promoVal });
    const simText = promoType === "b1g1"
      ? `${formatRupiah(p.price)} + 1 Gratis`
      : `${formatRupiah(sim.finalPrice)}`;

    const curMeta = parsePromoMeta(p.stock);
    const existingBadge = (curMeta.promo && curMeta.status !== "expired")
      ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[9px] shrink-0">Sudah Promo</span>`
      : "";

    return `
      <label class="p-2 rounded-xl border cursor-pointer transition flex items-center gap-2.5 ${isChecked ? 'border-[#0077d6] bg-sky-50/70' : 'border-slate-200 bg-white hover:border-[#38b6ff]'}">
        <input type="checkbox" ${isChecked ? "checked" : ""} onchange="toggleBulkPromoProductSelection('${escapeAdminHtml(idStr)}', this.checked)"
          class="w-4 h-4 accent-[#0077d6] shrink-0">
        <img src="${escapeAdminHtml(imgUrl)}" alt="" class="w-9 h-9 rounded-lg object-contain bg-white border border-slate-100 shrink-0">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="font-bold text-slate-800 text-xs truncate">${escapeAdminHtml(p.name)}</span>
            ${existingBadge}
          </div>
          <div class="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5">
            <span class="capitalize">${escapeAdminHtml(p.category || "-")}</span>
            <span>Normal: ${formatRupiah(p.price)}</span>
          </div>
        </div>
        <div class="text-right shrink-0">
          <div class="text-[9px] text-slate-400 font-bold">Setelah Promo</div>
          <div class="font-black text-[#e043a5] text-xs">${simText}</div>
        </div>
      </label>
    `;
  }).join("");

  updateBulkPromoSelectionCounters();
}

function toggleBulkPromoProductSelection(idStr, checked) {
  if (checked) selectedBulkPromoIds.add(String(idStr));
  else selectedBulkPromoIds.delete(String(idStr));
  updateBulkPromoSelectionCounters();
}

function selectAllVisibleBulkPromoProducts(selectAll) {
  if (!selectAll) {
    selectedBulkPromoIds.clear();
  } else {
    getFilteredBulkPromoProducts().forEach((p) => selectedBulkPromoIds.add(String(p.id)));
  }
  renderBulkPromoProductChecklist();
}

async function applyBulkPromoToSelected() {
  const ids = Array.from(selectedBulkPromoIds);
  if (ids.length === 0) {
    showAdminToast("Pilih minimal 1 produk!", "error");
    return;
  }

  const promoType = document.getElementById("bulkPromoTypeInput")?.value || "percent";
  const promoValue = Number(document.getElementById("bulkPromoValueInput")?.value) || 0;
  const noExpiry = !!document.getElementById("bulkPromoNoExpiryCheckbox")?.checked;
  const startAt = noExpiry ? "" : (document.getElementById("bulkPromoStartInput")?.value || "").trim();
  const endAt = noExpiry ? "" : (document.getElementById("bulkPromoEndInput")?.value || "").trim();

  if (promoType === "percent" && (promoValue < 1 || promoValue > 99)) {
    showAdminToast("Diskon persen harus antara 1% hingga 99%!", "error");
    return;
  }
  if (promoType === "nominal" && promoValue <= 0) {
    showAdminToast("Nominal potongan harus lebih dari Rp 0!", "error");
    return;
  }
  if (!noExpiry) {
    if (!startAt && !endAt) {
      showAdminToast("Isi tanggal mulai/selesai atau centang Aktif Selamanya!", "error");
      return;
    }
    const sMs = parsePromoDateBoundary(startAt, false);
    const eMs = parsePromoDateBoundary(endAt, true);
    if (sMs !== null && eMs !== null && eMs <= sMs) {
      showAdminToast("Waktu selesai promo harus lebih lambat dari waktu mulai!", "error");
      return;
    }
  }

  const btn = document.getElementById("btnApplyBulkPromo");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> <span>Menyimpan ${ids.length} produk...</span>`;
  }

  try {
    const updates = ids.map((id) => {
      const prod = liveSupabaseProducts.find((p) => String(p.id) === String(id));
      const meta = parsePromoMeta(prod ? prod.stock : "Ready");
      return {
        id: prod ? prod.id : id,
        stock: buildPromoStockString(meta.cleanStock, promoType, promoValue, startAt, endAt)
      };
    });

    const updatedCount = await updateProductsStockBatch(updates);
    applyAdminProductsFilter();
    renderPromoMonitoringSection();
    closeBulkPromoModal();
    showAdminToast(`Berhasil menerapkan promo ke ${updatedCount} produk!`, "success");
  } catch (err) {
    console.error("Gagal menerapkan promo massal:", err);
    showAdminToast(`Gagal menerapkan promo: ${err.message}`, "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

/* ==============================================================================
   IMPORT & UPDATE KOLOM BARCODE MASSAL DARI EXCEL
   ============================================================================== */
let pendingBulkBarcodeUpdates = [];

function openBulkBarcodeModal() {
  pendingBulkBarcodeUpdates = [];
  const input = document.getElementById("bulkBarcodeFileInput");
  const previewBox = document.getElementById("bulkBarcodePreviewBox");
  const tbody = document.getElementById("bulkBarcodePreviewBody");
  const btn = document.getElementById("btnApplyBulkBarcode");
  if (input) input.value = "";
  if (previewBox) previewBox.classList.add("hidden");
  if (tbody) tbody.innerHTML = "";
  if (btn) btn.disabled = true;

  const modal = document.getElementById("bulkBarcodeModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function closeBulkBarcodeModal() {
  const modal = document.getElementById("bulkBarcodeModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function normalizeBarcodeMatchKey(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/\(\*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function handleBulkBarcodeFileSelect(event) {
  const file = event?.target?.files?.[0];
  if (!file) return;
  if (typeof XLSX === "undefined") {
    alert("Library SheetJS belum siap. Silakan muat ulang halaman.");
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = new Uint8Array(e.target.result);
      const wb = XLSX.read(data, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval: "", raw: true });

      const byId = new Map();
      const byExactName = new Map();
      (liveSupabaseProducts || []).forEach((p) => {
        byId.set(String(p.id), p);
        byExactName.set(normalizeBarcodeMatchKey(p.name), p);
      });

      const updates = [];
      const seenProductIds = new Set();
      let skippedCount = 0;

      rows.forEach((r) => {
        const rawBc = r["Barcode"] ?? r["barcode"] ?? r["EAN"] ?? r["ean"] ?? "";
        const bc = cleanBarcodeValue(rawBc);
        if (!bc) {
          skippedCount++;
          return;
        }

        const rawId = r["ID"] ?? r["id"] ?? "";
        const rawName = r["Nama Produk"] ?? r["nama"] ?? r["name"] ?? r["Nama"] ?? "";
        const rawSource = r["Sumber & Status"] ?? r["Sumber"] ?? "File Excel";

        let matchedProd = rawId ? byId.get(String(rawId).trim()) : null;
        if (!matchedProd && rawName) {
          matchedProd = byExactName.get(normalizeBarcodeMatchKey(rawName));
        }

        if (!matchedProd || seenProductIds.has(String(matchedProd.id))) {
          skippedCount++;
          return;
        }

        seenProductIds.add(String(matchedProd.id));
        updates.push({
          id: matchedProd.id,
          name: matchedProd.name,
          barcode: bc,
          source: String(rawSource || "Excel")
        });
      });

      pendingBulkBarcodeUpdates = updates;

      const previewBox = document.getElementById("bulkBarcodePreviewBox");
      const summaryBadge = document.getElementById("bulkBarcodeSummaryBadge");
      const unmatchedBadge = document.getElementById("bulkBarcodeUnmatchedBadge");
      const tbody = document.getElementById("bulkBarcodePreviewBody");
      const btn = document.getElementById("btnApplyBulkBarcode");

      if (previewBox) previewBox.classList.remove("hidden");
      if (summaryBadge) summaryBadge.textContent = `${updates.length} produk siap diisi barcode`;
      if (unmatchedBadge) unmatchedBadge.textContent = `${skippedCount} baris tanpa barcode / tidak cocok`;
      if (btn) btn.disabled = updates.length === 0;

      if (tbody) {
        if (updates.length === 0) {
          tbody.innerHTML = `<tr><td colspan="3" class="py-6 text-center text-slate-400">Tidak ada baris produk+barcode yang cocok dengan daftar Supabase saat ini.</td></tr>`;
        } else {
          const sample = updates.slice(0, 120);
          tbody.innerHTML = sample.map((u) => `
            <tr class="border-b border-slate-100 text-[11px]">
              <td class="py-2 px-3 font-bold text-slate-800">${escapeHtml(u.name)}</td>
              <td class="py-2 px-3 font-mono font-bold text-[#0077d6]">${escapeHtml(u.barcode)}</td>
              <td class="py-2 px-3 text-slate-500">${escapeHtml(u.source)}</td>
            </tr>
          `).join("") + (updates.length > 120 ? `<tr><td colspan="3" class="py-2 px-3 text-center text-[10px] font-bold text-slate-400">...dan ${updates.length - 120} produk lainnya akan ikut disimpan.</td></tr>` : "");
        }
      }
    } catch (err) {
      console.error("Gagal membaca Excel barcode:", err);
      showAdminToast("Gagal membaca file Excel barcode.", "error");
    }
  };
  reader.readAsArrayBuffer(file);
}

async function applyBulkBarcodeImport() {
  if (!Array.isArray(pendingBulkBarcodeUpdates) || pendingBulkBarcodeUpdates.length === 0) return;

  const supabaseClient = getAdminSupabaseClient();
  if (!supabaseClient) {
    showAdminToast("Client Supabase tidak tersedia.", "error");
    return;
  }

  const btn = document.getElementById("btnApplyBulkBarcode");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> <span>Menyimpan ${pendingBulkBarcodeUpdates.length} barcode...</span>`;
  }

  let savedCount = 0;
  let schemaMissing = false;

  try {
    const chunkSize = 15;
    for (let i = 0; i < pendingBulkBarcodeUpdates.length; i += chunkSize) {
      const chunk = pendingBulkBarcodeUpdates.slice(i, i + chunkSize);
      const results = await Promise.all(
        chunk.map(async (u) => {
          const { error } = await supabaseClient
            .from("products")
            .update({ barcode: u.barcode })
            .eq("id", u.id);
          return { u, error };
        })
      );

      for (const r of results) {
        if (r.error) {
          const msg = String(r.error.message || "").toLowerCase();
          if (msg.includes("barcode") && (msg.includes("column") || msg.includes("schema"))) {
            schemaMissing = true;
            break;
          }
        } else {
          savedCount++;
          const idx = liveSupabaseProducts.findIndex((p) => String(p.id) === String(r.u.id));
          if (idx !== -1) {
            liveSupabaseProducts[idx] = { ...liveSupabaseProducts[idx], barcode: r.u.barcode };
          }
        }
      }
      if (schemaMissing) break;
    }

    if (schemaMissing) {
      showAdminToast("Kolom 'barcode' belum dibuat di tabel products Supabase! Jalankan SQL '6. tambah_barcode.sql' dulu.", "error");
      closeBulkBarcodeModal();
      openSqlGuideModal("barcode");
      return;
    }

    applyAdminProductsFilter();
    closeBulkBarcodeModal();
    showAdminToast(`Berhasil menyimpan ${savedCount} barcode ke database Supabase!`, "success");
  } catch (err) {
    console.error("Gagal simpan barcode massal:", err);
    showAdminToast(`Gagal menyimpan barcode: ${err.message}`, "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

/* ==============================================================================
 * WEBSITE SEASONAL THEME MANAGER (Tab: Tema Website)
 * Themes: default, ramadhan, natal, kemerdekaan
 * Stored in Supabase `store_settings` with id = 'website_theme'
 * ============================================================================== */
let adminThemeDraft = {
  theme: "default",
  intensity: "medium",
  enable_particles: true,
  enable_ornaments: true,
  enable_fireworks: true,
  notice_badge: "",
  notice_text: "",
  start_date: "",
  end_date: ""
};
let adminThemePreviewCtrl = null;

function getAdminThemePresets() {
  return (window.ShinemartSeasonalTheme && window.ShinemartSeasonalTheme.PRESETS) || {};
}

function updateAdminThemeSidebarBadge(cfg) {
  const badge = document.getElementById("adminThemeActiveBadge");
  if (!badge || !window.ShinemartSeasonalTheme) return;
  const normalized = window.ShinemartSeasonalTheme.normalizeConfig(cfg);
  const preset = window.ShinemartSeasonalTheme.PRESETS[normalized.theme] || window.ShinemartSeasonalTheme.PRESETS.default;
  badge.textContent = preset.shortLabel || preset.label;
  if (normalized.theme === "natal") {
    badge.className = "sidebar-badge bg-rose-100 text-rose-700 text-[10px] font-black px-2 py-0.5 rounded-full";
  } else if (normalized.theme === "ramadhan") {
    badge.className = "sidebar-badge bg-emerald-100 text-emerald-700 text-[10px] font-black px-2 py-0.5 rounded-full";
  } else if (normalized.theme === "kemerdekaan") {
    badge.className = "sidebar-badge bg-red-100 text-red-700 text-[10px] font-black px-2 py-0.5 rounded-full";
  } else {
    badge.className = "sidebar-badge bg-slate-100 text-slate-600 text-[10px] font-black px-2 py-0.5 rounded-full";
  }
}

async function syncAdminThemeBadgeOnly() {
  const client = getAdminSupabaseClient();
  if (!client || !window.ShinemartSeasonalTheme) return;
  try {
    const { data } = await client
      .from("store_settings")
      .select("auto_close_notes")
      .eq("id", "website_theme")
      .maybeSingle();
    if (data && data.auto_close_notes) {
      updateAdminThemeSidebarBadge(data.auto_close_notes);
    } else {
      updateAdminThemeSidebarBadge({ theme: "default" });
    }
  } catch (_) {}
}

function renderAdminThemeCards() {
  const grid = document.getElementById("adminThemeCardsGrid");
  const presets = getAdminThemePresets();
  if (!grid) return;

  grid.innerHTML = Object.values(presets).map((preset) => {
    const isSelected = adminThemeDraft.theme === preset.id;
    return `
      <button type="button" onclick="selectAdminThemeCard('${preset.id}')"
        class="text-left p-4 rounded-2xl border-2 transition cursor-pointer ${
          isSelected
            ? "border-[#0077d6] bg-sky-50/70 shadow-sm"
            : "border-slate-200 bg-white hover:border-sky-300"
        }">
        <div class="flex items-center justify-between gap-2 mb-2">
          <div class="flex items-center">
            <span class="w-5 h-5 rounded-full border border-black/15" style="background:${preset.swatch[0]}"></span>
            <span class="w-5 h-5 rounded-full border border-black/15 -ml-2" style="background:${preset.swatch[1]}"></span>
          </div>
          <span class="text-[10px] font-black px-2 py-0.5 rounded-full ${
            isSelected ? "bg-[#0077d6] text-white" : "bg-slate-100 text-slate-500"
          }">${isSelected ? "Dipilih" : "Pilih"}</span>
        </div>
        <div class="text-xs font-extrabold text-slate-900">${preset.label}</div>
        <div class="text-[11px] text-slate-500 mt-1 leading-snug">${preset.desc}</div>
      </button>
    `;
  }).join("");
}

function populateAdminThemeFormFields() {
  const badgeInput = document.getElementById("themeNoticeBadgeInput");
  const textInput = document.getElementById("themeNoticeTextInput");
  const partChk = document.getElementById("themeEnableParticles");
  const ornChk = document.getElementById("themeEnableOrnaments");
  const fwChk = document.getElementById("themeEnableFireworks");
  const startInput = document.getElementById("themeStartDateInput");
  const endInput = document.getElementById("themeEndDateInput");

  if (badgeInput) badgeInput.value = adminThemeDraft.notice_badge || "";
  if (textInput) textInput.value = adminThemeDraft.notice_text || "";
  if (partChk) partChk.checked = adminThemeDraft.enable_particles !== false;
  if (ornChk) ornChk.checked = adminThemeDraft.enable_ornaments !== false;
  if (fwChk) fwChk.checked = adminThemeDraft.enable_fireworks !== false;
  if (startInput) startInput.value = adminThemeDraft.start_date || "";
  if (endInput) endInput.value = adminThemeDraft.end_date || "";

  document.querySelectorAll(".admin-theme-intensity-btn").forEach((btn) => {
    const active = btn.dataset.themeIntensity === adminThemeDraft.intensity;
    btn.className = `admin-theme-intensity-btn py-2 px-3 rounded-xl border font-bold transition ${
      active
        ? "border-[#0077d6] bg-[#0077d6] text-white shadow-sm"
        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
    }`;
  });
}

function readAdminThemeDraftFromForm() {
  adminThemeDraft.notice_badge = (document.getElementById("themeNoticeBadgeInput")?.value || "").trim();
  adminThemeDraft.notice_text = (document.getElementById("themeNoticeTextInput")?.value || "").trim();
  adminThemeDraft.enable_particles = Boolean(document.getElementById("themeEnableParticles")?.checked);
  adminThemeDraft.enable_ornaments = Boolean(document.getElementById("themeEnableOrnaments")?.checked);
  adminThemeDraft.enable_fireworks = Boolean(document.getElementById("themeEnableFireworks")?.checked);
  adminThemeDraft.start_date = (document.getElementById("themeStartDateInput")?.value || "").trim();
  adminThemeDraft.end_date = (document.getElementById("themeEndDateInput")?.value || "").trim();
}

function selectAdminThemeCard(themeId) {
  const presets = getAdminThemePresets();
  if (!presets[themeId]) return;

  const prevPreset = presets[adminThemeDraft.theme];
  const nextPreset = presets[themeId];
  adminThemeDraft.theme = themeId;

  // Auto-fill default greeting copy when empty or still matching previous preset default
  const badgeInput = document.getElementById("themeNoticeBadgeInput");
  const textInput = document.getElementById("themeNoticeTextInput");
  const curBadge = (badgeInput?.value || "").trim();
  const curText = (textInput?.value || "").trim();

  if (!curBadge || (prevPreset && curBadge === prevPreset.noticeBadge)) {
    adminThemeDraft.notice_badge = nextPreset.noticeBadge;
    if (badgeInput) badgeInput.value = nextPreset.noticeBadge;
  }
  if (!curText || (prevPreset && curText === prevPreset.noticeText)) {
    adminThemeDraft.notice_text = nextPreset.noticeText;
    if (textInput) textInput.value = nextPreset.noticeText;
  }

  renderAdminThemeCards();
  updateAdminThemePreview();
}

function setAdminThemeIntensity(level) {
  if (!["low", "medium", "high"].includes(level)) return;
  adminThemeDraft.intensity = level;
  populateAdminThemeFormFields();
  updateAdminThemePreview();
}

function fillAdminThemeDefaultNotice() {
  const presets = getAdminThemePresets();
  const preset = presets[adminThemeDraft.theme] || presets.default;
  if (!preset) return;
  adminThemeDraft.notice_badge = preset.noticeBadge;
  adminThemeDraft.notice_text = preset.noticeText;
  populateAdminThemeFormFields();
  updateAdminThemePreview();
}

function clearAdminThemeSchedule() {
  adminThemeDraft.start_date = "";
  adminThemeDraft.end_date = "";
  const startInput = document.getElementById("themeStartDateInput");
  const endInput = document.getElementById("themeEndDateInput");
  if (startInput) startInput.value = "";
  if (endInput) endInput.value = "";
  updateAdminThemePreview();
}

function updateAdminThemePreview() {
  if (!window.ShinemartSeasonalTheme) return;
  readAdminThemeDraftFromForm();

  const preset = window.ShinemartSeasonalTheme.PRESETS[adminThemeDraft.theme] || window.ShinemartSeasonalTheme.PRESETS.default;

  const fwRow = document.getElementById("themeFireworksRow");
  if (fwRow) fwRow.classList.toggle("hidden", !preset.hasFireworks);

  const partLabel = document.getElementById("themeParticlesToggleLabel");
  if (partLabel) partLabel.textContent = preset.particleLabel || "Efek Partikel Musiman";

  const previewLabel = document.getElementById("adminThemePreviewLabel");
  if (previewLabel) previewLabel.textContent = preset.label;

  const surface = document.getElementById("adminThemePreviewSurface");
  if (surface) surface.style.background = preset.surfaceBg;

  const noticeBar = document.getElementById("adminThemePreviewNoticeBar");
  if (noticeBar) noticeBar.style.background = preset.noticeGradient;

  const badgeEl = document.getElementById("adminThemePreviewBadge");
  if (badgeEl) badgeEl.textContent = adminThemeDraft.notice_badge || preset.noticeBadge;

  const textEl = document.getElementById("adminThemePreviewText");
  if (textEl) textEl.textContent = adminThemeDraft.notice_text || preset.noticeText;

  const header = document.getElementById("adminThemePreviewHeader");
  if (header) {
    header.style.background = preset.headerBg;
    header.style.borderColor = preset.headerBorder;
  }

  const cartEl = document.getElementById("adminThemePreviewCart");
  if (cartEl) {
    cartEl.style.color = preset.primary;
    cartEl.style.borderColor = preset.headerBorder;
    cartEl.style.background = "#ffffff";
  }

  const waEl = document.getElementById("adminThemePreviewWa");
  if (waEl) waEl.style.background = preset.primary;

  const hero = document.getElementById("adminThemePreviewHero");
  if (hero) hero.style.background = preset.heroGradient;

  const heroTitle = document.getElementById("adminThemePreviewHeroTitle");
  if (heroTitle) heroTitle.textContent = preset.heroTitle;

  const ornamentsEl = document.getElementById("adminThemePreviewOrnaments");
  if (ornamentsEl) {
    if (adminThemeDraft.theme !== "default" && adminThemeDraft.enable_ornaments) {
      ornamentsEl.innerHTML = window.ShinemartSeasonalTheme.renderOrnamentsMarkup(adminThemeDraft.theme, window.innerWidth < 640);
    } else {
      ornamentsEl.innerHTML = "";
    }
  }

  const canvasEl = document.getElementById("adminThemePreviewCanvas");
  if (canvasEl) {
    if (!adminThemePreviewCtrl) {
      adminThemePreviewCtrl = window.ShinemartSeasonalTheme.createCanvasController(canvasEl);
    }
    adminThemePreviewCtrl.start(adminThemeDraft);
  }
}

async function loadWebsiteThemeSettings() {
  if (!window.ShinemartSeasonalTheme) return;
  const client = getAdminSupabaseClient();
  if (!client) return;

  try {
    const { data, error } = await client
      .from("store_settings")
      .select("auto_close_notes")
      .eq("id", "website_theme")
      .maybeSingle();

    if (error) throw error;
    if (data && data.auto_close_notes) {
      adminThemeDraft = window.ShinemartSeasonalTheme.normalizeConfig(data.auto_close_notes);
    } else {
      adminThemeDraft = window.ShinemartSeasonalTheme.normalizeConfig({ theme: "default" });
    }
  } catch (err) {
    console.warn("Gagal memuat konfigurasi tema website:", err);
  }

  updateAdminThemeSidebarBadge(adminThemeDraft);
  renderAdminThemeCards();
  populateAdminThemeFormFields();
  updateAdminThemePreview();
}

async function initAdminThemeTab() {
  renderAdminThemeCards();
  populateAdminThemeFormFields();
  await loadWebsiteThemeSettings();
}

async function saveWebsiteThemeSettings() {
  if (!window.ShinemartSeasonalTheme) return;
  const client = getAdminSupabaseClient();
  if (!client) {
    showAdminToast("Koneksi Supabase belum terkonfigurasi.", "error");
    return;
  }

  readAdminThemeDraftFromForm();
  const payloadCfg = window.ShinemartSeasonalTheme.normalizeConfig(adminThemeDraft);

  if (payloadCfg.start_date && payloadCfg.end_date && payloadCfg.end_date < payloadCfg.start_date) {
    showAdminToast("Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.", "error");
    return;
  }

  const btn = document.getElementById("btnSaveWebsiteTheme");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> <span>Menyimpan...</span>`;
  }

  try {
    const { error } = await client
      .from("store_settings")
      .upsert({
        id: "website_theme",
        is_store_open: true,
        auto_close_notes: JSON.stringify(payloadCfg),
        updated_at: new Date().toISOString()
      }, { onConflict: "id" });

    if (error) throw error;

    try {
      localStorage.setItem(window.ShinemartSeasonalTheme.CACHE_KEY, JSON.stringify(payloadCfg));
    } catch (_) {}

    updateAdminThemeSidebarBadge(payloadCfg);
    const preset = window.ShinemartSeasonalTheme.PRESETS[payloadCfg.theme] || window.ShinemartSeasonalTheme.PRESETS.default;
    showAdminToast(`Tema "${preset.label}" berhasil diterapkan ke website!`, "success");
  } catch (err) {
    console.error("Gagal menyimpan tema website:", err);
    showAdminToast(`Gagal menyimpan tema: ${err.message}`, "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function resetWebsiteThemeToDefault() {
  if (!window.ShinemartSeasonalTheme) return;
  const def = window.ShinemartSeasonalTheme.PRESETS.default;
  adminThemeDraft = window.ShinemartSeasonalTheme.normalizeConfig({
    theme: "default",
    intensity: "medium",
    enable_particles: true,
    enable_ornaments: true,
    enable_fireworks: true,
    notice_badge: def.noticeBadge,
    notice_text: def.noticeText,
    start_date: "",
    end_date: ""
  });
  renderAdminThemeCards();
  populateAdminThemeFormFields();
  updateAdminThemePreview();
  await saveWebsiteThemeSettings();
}

window.initAdminThemeTab = initAdminThemeTab;
window.selectAdminThemeCard = selectAdminThemeCard;
window.setAdminThemeIntensity = setAdminThemeIntensity;
window.fillAdminThemeDefaultNotice = fillAdminThemeDefaultNotice;
window.clearAdminThemeSchedule = clearAdminThemeSchedule;
window.updateAdminThemePreview = updateAdminThemePreview;
window.saveWebsiteThemeSettings = saveWebsiteThemeSettings;
window.resetWebsiteThemeToDefault = resetWebsiteThemeToDefault;
window.syncAdminThemeBadgeOnly = syncAdminThemeBadgeOnly;




