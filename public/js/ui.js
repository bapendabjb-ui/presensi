/* ============================================================
   ui.js — helper bersama: API, format, toast, modal, grafik
   ============================================================ */
(function () {
  /* --------------------------- Alamat ------------------------------ */
  /**
   * Awalan alamat bila aplikasi dipasang di sub-folder (mis. "/presensi").
   * Disisipkan server ke <meta name="base-path">; kosong bila di akar domain.
   */
  const BASE = document.querySelector('meta[name="base-path"]')?.content || "";

  /** Path absolut aplikasi -> path lengkap. appUrl("/kiosk") -> "/presensi/kiosk". */
  function appUrl(path) {
    return BASE + path;
  }

  /* ------------------------------ API ------------------------------ */
  async function api(path, options = {}) {
    const res = await fetch(appUrl(path), {
      headers: options.body ? { "Content-Type": "application/json" } : {},
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (res.status === 401) {
      location.href = appUrl("/login") + "?next=" + encodeURIComponent(location.pathname + location.hash);
      throw new Error("Sesi berakhir.");
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Balasan bukan JSON (mis. halaman galat dari proxy) — tetap beri pesan yang jelas.
    }
    if (!res.ok) {
      const err = new Error(data?.error || "Permintaan gagal (" + res.status + ").");
      err.status = res.status;
      err.field = data?.field || null; // field form yang bermasalah, bila ada
      throw err;
    }
    return data;
  }

  api.get = (p) => api(p);
  api.post = (p, body) => api(p, { method: "POST", body });
  api.put = (p, body) => api(p, { method: "PUT", body });
  api.del = (p) => api(p, { method: "DELETE" });

  /* --------------------------- Escaping ---------------------------- */
  const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(value) {
    return value == null ? "" : String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
  }

  /* ---------------------------- Format ----------------------------- */
  const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

  /** MySQL DATETIME ("2026-08-28 09:30:00") -> objek Date lokal. */
  function toDate(value) {
    if (!value) return null;
    const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }

  const pad = (n) => String(n).padStart(2, "0");

  function fmtDate(value, withTime = false) {
    const d = toDate(value);
    if (!d) return "—";
    const base = d.getDate() + " " + BULAN[d.getMonth()] + " " + d.getFullYear();
    return withTime ? base + ", " + pad(d.getHours()) + ":" + pad(d.getMinutes()) : base;
  }

  function fmtTime(value) {
    const d = toDate(value);
    return d ? pad(d.getHours()) + ":" + pad(d.getMinutes()) : "—";
  }

  function fmtDayLong(value) {
    const d = toDate(value);
    if (!d) return "—";
    return HARI[d.getDay()] + ", " + d.getDate() + " " + BULAN[d.getMonth()] + " " + d.getFullYear();
  }

  const BULAN_LENGKAP = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli",
    "Agustus", "September", "Oktober", "November", "Desember"];

  /** "Kamis, 3 Desember 2026" — tanpa jam, bulan ditulis lengkap (poster & halaman tamu). */
  function fmtDateFull(value) {
    const d = toDate(value);
    if (!d) return "—";
    return HARI[d.getDay()] + ", " + d.getDate() + " " + BULAN_LENGKAP[d.getMonth()] + " " + d.getFullYear();
  }

  /** "3 menit lalu", "2 jam lalu", … */
  function fmtRelative(value) {
    const d = toDate(value);
    if (!d) return "—";
    const detik = Math.floor((Date.now() - d.getTime()) / 1000);
    if (detik < 45) return "baru saja";
    if (detik < 3600) return Math.floor(detik / 60) + " menit lalu";
    if (detik < 86400) return Math.floor(detik / 3600) + " jam lalu";
    if (detik < 604800) return Math.floor(detik / 86400) + " hari lalu";
    return fmtDate(value);
  }

  function fmtNumber(n) {
    return new Intl.NumberFormat("id-ID").format(Number(n) || 0);
  }

  /** Inisial untuk avatar, maks 2 huruf. */
  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
  }

  /** Warna avatar deterministik dari nama, supaya konsisten antar-render. */
  const AVATAR_TONES = [
    "bg-brand-500/15 text-brand-700 dark:text-brand-300",
    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
    "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    "bg-sky-500/15 text-sky-700 dark:text-sky-400",
    "bg-rose-500/15 text-rose-700 dark:text-rose-400",
    "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  ];
  function avatarTone(name) {
    let hash = 0;
    for (const ch of String(name || "")) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return AVATAR_TONES[hash % AVATAR_TONES.length];
  }

  /* ----------------------------- Toast ----------------------------- */
  const TOAST_STYLE = {
    success: ["circle-check", "text-emerald-500"],
    error: ["circle-x", "text-rose-500"],
    warning: ["triangle-alert", "text-amber-500"],
    info: ["info", "text-brand-500"],
  };

  function toast(message, type = "success") {
    const root = document.getElementById("toast-root");
    const [icon, tone] = TOAST_STYLE[type] || TOAST_STYLE.info;

    const el = document.createElement("div");
    el.className =
      "card pointer-events-auto flex items-start gap-3 px-4 py-3 max-w-sm shadow-[var(--shadow-lift)] animate-rise";
    el.innerHTML =
      '<i data-lucide="' + icon + '" class="h-[18px] w-[18px] shrink-0 mt-px ' + tone + '"></i>' +
      '<p class="text-sm font-medium text-strong leading-snug">' + esc(message) + "</p>";

    root.appendChild(el);
    lucide.createIcons({ nameAttr: "data-lucide" });

    setTimeout(() => {
      el.style.transition = "opacity .3s, transform .3s";
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  /* ----------------------------- Modal ----------------------------- */
  let openModal = null;

  /**
   * Menampilkan modal. `render` menerima helper close() dan mengembalikan HTML.
   * Mengembalikan Promise yang resolve dengan nilai yang dikirim ke close().
   */
  function modal({ title, subtitle, body, footer, size = "md", onMount }) {
    return new Promise((resolve) => {
      const width = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];

      const wrap = document.createElement("div");
      wrap.className = "fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-6";
      wrap.innerHTML =
        '<div data-backdrop class="absolute inset-0 bg-black/45 backdrop-blur-[3px] opacity-0 transition-opacity duration-200"></div>' +
        '<div data-panel class="relative w-full ' + width + ' card rounded-b-none sm:rounded-2xl ' +
        'max-h-[92vh] flex flex-col translate-y-4 opacity-0 transition-all duration-200 shadow-[var(--shadow-lift)]">' +
          '<div class="flex items-start gap-4 px-6 pt-5 pb-4 border-b line shrink-0">' +
            '<div class="min-w-0 flex-1">' +
              '<h3 class="text-base font-bold">' + esc(title) + "</h3>" +
              (subtitle ? '<p class="text-[13px] text-muted mt-0.5">' + esc(subtitle) + "</p>" : "") +
            "</div>" +
            '<button data-close class="btn btn-ghost btn-icon -mr-1.5 -mt-1" aria-label="Tutup">' +
              '<i data-lucide="x" class="h-4 w-4"></i></button>' +
          "</div>" +
          '<div data-body class="px-6 py-5 overflow-y-auto">' + body + "</div>" +
          (footer ? '<div class="px-6 py-4 border-t line surface-sunken rounded-b-2xl shrink-0 flex justify-end gap-2">' + footer + "</div>" : "") +
        "</div>";

      document.getElementById("modal-root").appendChild(wrap);
      lucide.createIcons({ nameAttr: "data-lucide" });

      requestAnimationFrame(() => {
        wrap.querySelector("[data-backdrop]").style.opacity = "1";
        const panel = wrap.querySelector("[data-panel]");
        panel.style.transform = "translateY(0)";
        panel.style.opacity = "1";
      });

      function close(value) {
        if (openModal !== close) return;
        openModal = null;
        document.removeEventListener("keydown", onKey);
        wrap.querySelector("[data-backdrop]").style.opacity = "0";
        const panel = wrap.querySelector("[data-panel]");
        panel.style.transform = "translateY(8px)";
        panel.style.opacity = "0";
        setTimeout(() => wrap.remove(), 180);
        resolve(value);
      }

      function onKey(e) {
        if (e.key === "Escape") close(null);
      }

      openModal = close;
      document.addEventListener("keydown", onKey);
      wrap.querySelector("[data-backdrop]").addEventListener("click", () => close(null));
      wrap.querySelectorAll("[data-close]").forEach((b) =>
        b.addEventListener("click", () => close(null))
      );

      if (onMount) onMount(wrap, close);
      // Fokus ke isian pertama yang bisa diketik — bukan kolom baca-saja
      // (mis. tautan pendaftaran), yang kalau difokuskan tampak seperti sedang diedit.
      wrap.querySelector("input:not([readonly]):not([type=hidden]),select,textarea:not([readonly])")?.focus();
    });
  }

  /** Dialog konfirmasi ringkas. */
  function confirmDialog({ title, message, confirmText = "Hapus", danger = true }) {
    return modal({
      title,
      body:
        '<div class="flex gap-4">' +
          '<div class="grid place-items-center h-11 w-11 rounded-xl shrink-0 ' +
          (danger ? "bg-rose-500/12 text-rose-600 dark:text-rose-400" : "bg-brand-500/12 text-brand-600") + '">' +
            '<i data-lucide="' + (danger ? "trash-2" : "circle-help") + '" class="h-5 w-5"></i>' +
          "</div>" +
          '<p class="text-sm leading-relaxed pt-2">' + esc(message) + "</p>" +
        "</div>",
      footer:
        '<button data-close class="btn btn-outline">Batal</button>' +
        '<button data-confirm class="btn ' + (danger ? "btn-danger" : "btn-primary") + '">' + esc(confirmText) + "</button>",
      onMount(wrap, close) {
        wrap.querySelector("[data-confirm]").addEventListener("click", () => close(true));
      },
    });
  }

  /* -------------------- Grafik area (SVG murni) -------------------- */
  /**
   * Grafik garis + area halus tanpa pustaka eksternal.
   * points: [{ bucket, jumlah }]
   */
  function areaChart(points, { height = 190 } = {}) {
    if (!points.length) {
      return '<div class="h-[190px] grid place-items-center text-sm text-muted">Belum ada data check-in.</div>';
    }

    const W = 640;
    const H = height;
    const padX = 26; // ruang agar label paling kiri/kanan tidak terpotong
    const padTop = 14;
    const padBottom = 26;
    const max = Math.max(1, ...points.map((p) => Number(p.jumlah)));
    const stepX = points.length > 1 ? (W - padX * 2) / (points.length - 1) : 0;

    const coords = points.map((p, i) => [
      padX + i * stepX,
      padTop + (1 - Number(p.jumlah) / max) * (H - padTop - padBottom),
    ]);

    // Kurva Catmull-Rom disederhanakan jadi kubik Bézier — garis mulus tanpa overshoot berlebihan.
    let d = "M " + coords[0][0] + " " + coords[0][1];
    for (let i = 0; i < coords.length - 1; i++) {
      const [x0, y0] = coords[Math.max(0, i - 1)];
      const [x1, y1] = coords[i];
      const [x2, y2] = coords[i + 1];
      const [x3, y3] = coords[Math.min(coords.length - 1, i + 2)];
      const c1x = x1 + (x2 - x0) / 6;
      const c1y = y1 + (y2 - y0) / 6;
      const c2x = x2 - (x3 - x1) / 6;
      const c2y = y2 - (y3 - y1) / 6;
      d += " C " + c1x + " " + c1y + ", " + c2x + " " + c2y + ", " + x2 + " " + y2;
    }
    const baseline = H - padBottom;
    const area = d + " L " + coords[coords.length - 1][0] + " " + baseline + " L " + coords[0][0] + " " + baseline + " Z";

    // Tampilkan sebagian label agar sumbu X tidak berdesakan.
    const every = Math.ceil(points.length / 8);
    const last = points.length - 1;
    const labels = points
      .map((p, i) => {
        if (i % every !== 0 && i !== last) return "";
        // Label ujung dirapatkan ke tepi supaya tidak keluar dari bidang gambar.
        const anchor = i === 0 ? "start" : i === last ? "end" : "middle";
        return '<text x="' + coords[i][0] + '" y="' + (H - 7) + '" text-anchor="' + anchor + '" ' +
          'font-size="10" font-weight="600" fill="var(--text-muted)">' + esc(p.bucket) + "</text>";
      })
      .join("");

    const dots = points
      .map((p, i) =>
        Number(p.jumlah) > 0
          ? '<circle cx="' + coords[i][0] + '" cy="' + coords[i][1] + '" r="3.5" ' +
            'fill="var(--surface-card)" stroke="var(--color-brand-500)" stroke-width="2.5">' +
            "<title>" + esc(p.bucket) + " · " + esc(p.jumlah) + " check-in</title></circle>"
          : ""
      )
      .join("");

    const grid = [0, 0.5, 1]
      .map((t) => {
        const y = padTop + t * (H - padTop - padBottom);
        return '<line x1="0" y1="' + y + '" x2="' + W + '" y2="' + y +
          '" stroke="var(--line)" stroke-width="1" stroke-dasharray="3 5"/>';
      })
      .join("");

    // Skala seragam (tanpa preserveAspectRatio="none") supaya teks dan titik
    // tidak ikut melar saat kartu melebar.
    return (
      '<svg viewBox="0 0 ' + W + " " + H + '" class="w-full h-auto" role="img" ' +
        'aria-label="Grafik tren check-in">' +
        "<defs><linearGradient id=\"areaFill\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\">" +
          '<stop offset="0%" stop-color="var(--color-brand-500)" stop-opacity="0.28"/>' +
          '<stop offset="100%" stop-color="var(--color-brand-500)" stop-opacity="0"/>' +
        "</linearGradient></defs>" +
        grid +
        '<path d="' + area + '" fill="url(#areaFill)"/>' +
        '<path d="' + d + '" fill="none" stroke="var(--color-brand-500)" stroke-width="2.5" ' +
          'stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
        dots + labels +
      "</svg>"
    );
  }

  /** Cincin progres untuk persentase kehadiran. */
  function progressRing(percent, { size = 132, stroke = 11 } = {}) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - Math.min(100, Math.max(0, percent)) / 100);
    return (
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + " " + size + '" class="-rotate-90">' +
        '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" ' +
          'stroke="var(--surface-sunken)" stroke-width="' + stroke + '"/>' +
        '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" ' +
          'stroke="var(--color-brand-500)" stroke-width="' + stroke + '" stroke-linecap="round" ' +
          'stroke-dasharray="' + c + '" stroke-dashoffset="' + c + '" ' +
          'style="transition:stroke-dashoffset 1s cubic-bezier(.16,1,.3,1)" ' +
          'data-ring-target="' + offset + '"/>' +
      "</svg>"
    );
  }

  /** Jalankan animasi semua ring yang baru dirender. */
  function animateRings(scope = document) {
    requestAnimationFrame(() => {
      scope.querySelectorAll("[data-ring-target]").forEach((el) => {
        el.style.strokeDashoffset = el.getAttribute("data-ring-target");
      });
    });
  }

  /** Placeholder kosong yang seragam di semua tabel/daftar. */
  function emptyState({ icon = "inbox", title, message, action = "" }) {
    return (
      '<div class="py-16 px-6 text-center">' +
        '<div class="mx-auto grid place-items-center h-14 w-14 rounded-2xl surface-sunken text-muted mb-4">' +
          '<i data-lucide="' + icon + '" class="h-6 w-6"></i>' +
        "</div>" +
        '<p class="font-bold text-strong">' + esc(title) + "</p>" +
        '<p class="text-sm text-muted mt-1.5 max-w-sm mx-auto leading-relaxed">' + esc(message) + "</p>" +
        (action ? '<div class="mt-5">' + action + "</div>" : "") +
      "</div>"
    );
  }

  /* ===================== Dropdown & tanggal custom ===================== */
  /*
   * Menggantikan tampilan bawaan browser: popup <select> bergaya sistem
   * operasi dan kalender berbahasa Inggris ("dd/mm/yyyy"). Elemen aslinya
   * tetap ada tetapi disembunyikan — nilai, FormData, dan event "change"
   * tetap lewat elemen asli, jadi kode halaman tidak perlu tahu bedanya.
   * Dipasang otomatis untuk setiap <select class="input">,
   * <input type="date" class="input">, dan type="datetime-local".
   */
  const ICON = {
    chevron: '<path d="m6 9 6 6 6-6"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  };
  function svg(name, cls = "") {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="' + cls + '">' +
      ICON[name] + "</svg>";
  }

  /** Kabari kode halaman seolah pengguna mengubah elemen aslinya. */
  function fire(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** Perubahan .value lewat kode (bukan oleh pengguna) juga memperbarui tampilan. */
  function watchProp(el, proto, prop, refresh) {
    const d = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(el, prop, {
      configurable: true,
      get() { return d.get.call(this); },
      set(v) { d.set.call(this, v); refresh(); },
    });
  }

  /* --------------------------- Panel melayang --------------------------- */
  let openPopover = null;

  /** Panel di bawah (atau di atas, bila tak muat) anchor; dipasang di <body>. */
  function popover(anchor, panel, { onClose, matchWidth = true } = {}) {
    openPopover?.close();
    panel.classList.add("popover");
    document.body.appendChild(panel);

    function place() {
      if (!anchor.isConnected) return close();
      const r = anchor.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      if (matchWidth) panel.style.minWidth = Math.min(vw - 16, r.width) + "px";
      panel.style.maxWidth = vw - 16 + "px";
      const h = panel.offsetHeight;
      const w = panel.offsetWidth;
      const below = vh - r.bottom - 8;
      const top = h <= below || below >= r.top ? r.bottom + 6 : r.top - 6 - h;
      panel.style.top = Math.max(8, Math.min(top, vh - 8 - h)) + "px";
      panel.style.left = Math.max(8, Math.min(r.left, vw - 8 - w)) + "px";
    }
    function onDown(e) {
      if (!panel.contains(e.target) && !anchor.contains(e.target)) close();
    }
    function onKey(e) {
      if (e.key !== "Escape") return;
      // Jangan sampai Escape ikut menutup modal di bawahnya.
      e.stopImmediatePropagation();
      close();
      anchor.focus();
    }
    function close() {
      if (openPopover !== self) return;
      openPopover = null;
      watcher.disconnect();
      panel.remove();
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      onClose?.();
    }
    function onScroll(e) {
      if (!panel.contains(e.target)) place();
    }

    // Tombol pemicunya hilang (modal ditutup, halaman digambar ulang, pindah
    // halaman) -> panel ikut ditutup, jangan sampai tertinggal melayang.
    const watcher = new MutationObserver(() => {
      if (!anchor.isConnected) close();
    });

    const self = { close, place };
    openPopover = self;
    watcher.observe(document.body, { childList: true, subtree: true });
    place();
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return self;
  }

  /* ------------------------------ Dropdown ------------------------------ */
  function enhanceSelect(select) {
    select.dataset.enhanced = "1";
    const hadFocus = document.activeElement === select;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = select.className + " select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    if (select.getAttribute("aria-label")) trigger.setAttribute("aria-label", select.getAttribute("aria-label"));
    trigger.innerHTML = '<span class="select-value"></span>' + svg("chevron", "trigger-icon");
    const valueEl = trigger.firstChild;

    select.classList.add("hidden");
    select.after(trigger);
    select._trigger = trigger;
    if (hadFocus) trigger.focus();

    let pop = null;

    function refresh() {
      const current = select.options[select.selectedIndex];
      valueEl.innerHTML = "";
      for (const o of select.options) {
        const s = document.createElement("span");
        s.className = "sizer";
        s.textContent = o.text;
        valueEl.appendChild(s);
      }
      const label = document.createElement("span");
      label.textContent = current ? current.text : "";
      valueEl.appendChild(label);
      // Abu-abu hanya untuk pilihan ajakan seperti "Pilih jawaban" — bukan untuk
      // pilihan sah bernilai kosong seperti "Semua status".
      trigger.classList.toggle("is-placeholder", !current || current.hasAttribute("data-placeholder"));
      trigger.disabled = select.disabled;
    }

    function choose(index) {
      const changed = select.selectedIndex !== index;
      select.selectedIndex = index;
      pop?.close();
      trigger.focus();
      if (changed) fire(select);
    }

    function open() {
      if (select.disabled) return;
      const list = document.createElement("div");
      list.className = "select-list";
      list.setAttribute("role", "listbox");
      [...select.options].forEach((o, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "select-option" + (i === select.selectedIndex ? " is-selected" : "");
        b.dataset.i = i;
        b.disabled = o.disabled;
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(i === select.selectedIndex));
        b.innerHTML = '<span class="flex-1 truncate"></span>' + (i === select.selectedIndex ? svg("check") : "");
        b.firstChild.textContent = o.text;
        list.appendChild(b);
      });

      list.addEventListener("click", (e) => {
        const b = e.target.closest(".select-option");
        if (b) choose(Number(b.dataset.i));
      });

      // Panah atas/bawah, Home/End, dan ketik huruf awal untuk melompat.
      list.addEventListener("keydown", (e) => {
        const items = [...list.querySelectorAll(".select-option:not(:disabled)")];
        const at = items.indexOf(document.activeElement);
        let next = null;
        if (e.key === "ArrowDown") next = items[Math.min(items.length - 1, at + 1)];
        else if (e.key === "ArrowUp") next = items[Math.max(0, at - 1)];
        else if (e.key === "Home") next = items[0];
        else if (e.key === "End") next = items[items.length - 1];
        else if (e.key === "Tab") return pop?.close();
        else if (e.key.length === 1 && /\S/.test(e.key)) {
          const k = e.key.toLowerCase();
          const after = items.slice(at + 1).concat(items.slice(0, at + 1));
          next = after.find((b) => b.textContent.trim().toLowerCase().startsWith(k));
        }
        if (next) {
          e.preventDefault();
          next.focus();
        }
      });

      pop = popover(trigger, list, {
        onClose() {
          pop = null;
          trigger.classList.remove("is-open");
          trigger.setAttribute("aria-expanded", "false");
        },
      });
      trigger.classList.add("is-open");
      trigger.setAttribute("aria-expanded", "true");

      const current = list.querySelector(".is-selected") || list.querySelector(".select-option:not(:disabled)");
      current?.focus({ preventScroll: true });
      current?.scrollIntoView({ block: "nearest" });
    }

    trigger.addEventListener("click", () => (pop ? pop.close() : open()));
    trigger.addEventListener("keydown", (e) => {
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !pop) {
        e.preventDefault();
        open();
      }
    });

    watchProp(select, HTMLSelectElement.prototype, "value", refresh);
    watchProp(select, HTMLSelectElement.prototype, "selectedIndex", refresh);
    // Pilihan yang diisi belakangan (mis. daftar event, daftar kamera).
    new MutationObserver(refresh).observe(select, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"],
    });
    refresh();
  }

  /* --------------------------- Pemilih tanggal --------------------------- */
  const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli",
    "Agustus", "September", "Oktober", "November", "Desember"];
  const HARI_PENDEK = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

  const two = (n) => String(n).padStart(2, "0");
  const isoDate = (y, m, d) => y + "-" + two(m + 1) + "-" + two(d);

  function parseValue(value, withTime) {
    const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return {
      y: +m[1], m: +m[2] - 1, d: +m[3],
      h: withTime && m[4] != null ? +m[4] : 8,
      mi: withTime && m[5] != null ? +m[5] : 0,
    };
  }

  function enhanceDate(input) {
    const withTime = input.type === "datetime-local";
    input.dataset.enhanced = "1";
    const hadFocus = document.activeElement === input;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = input.className + " date-trigger";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.innerHTML = '<span class="flex-1 truncate tabular-nums"></span>' + svg("calendar", "trigger-icon");
    const textEl = trigger.firstChild;

    // Tetap berupa <input>, hanya tak terlihat: nilainya ikut FormData seperti biasa.
    input.type = "hidden";
    input.after(trigger);
    input._trigger = trigger;
    if (hadFocus) trigger.focus();

    function refresh() {
      const v = parseValue(input.value, withTime);
      textEl.textContent = v
        ? two(v.d) + "/" + two(v.m + 1) + "/" + v.y + (withTime ? " " + two(v.h) + ":" + two(v.mi) : "")
        : withTime ? "DD/MM/YYYY --:--" : "DD/MM/YYYY";
      trigger.classList.toggle("is-placeholder", !v);
      trigger.disabled = input.disabled;
    }
    watchProp(input, HTMLInputElement.prototype, "value", refresh);

    let pop = null;

    function open() {
      const now = new Date();
      const today = { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
      let picked = parseValue(input.value, withTime);
      let time = picked ? { h: picked.h, mi: picked.mi } : { h: 8, mi: 0 };
      let view = picked ? { y: picked.y, m: picked.m } : { y: today.y, m: today.m };
      let focusDay = picked ? { ...picked } : { ...today };
      let mode = "days"; // days | months | years

      const panel = document.createElement("div");
      panel.className = "datepicker";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "Pilih tanggal");

      function commit() {
        const v = picked
          ? isoDate(picked.y, picked.m, picked.d) + (withTime ? "T" + two(time.h) + ":" + two(time.mi) : "")
          : "";
        if (input.value !== v) {
          input.value = v;
          fire(input);
        }
      }

      function head(title, canZoom) {
        return (
          '<div class="flex items-center gap-1 mb-2">' +
            '<button type="button" class="dp-nav" data-nav="-1" aria-label="Sebelumnya">' + svg("left") + "</button>" +
            '<button type="button" class="dp-title flex-1"' + (canZoom ? ' data-zoom' : " disabled") + ">" + title + "</button>" +
            '<button type="button" class="dp-nav" data-nav="1" aria-label="Berikutnya">' + svg("right") + "</button>" +
          "</div>"
        );
      }

      function render() {
        let html = "";
        if (mode === "days") {
          html += head(BULAN_PANJANG[view.m] + " " + view.y, true);
          html += '<div class="dp-week">' + HARI_PENDEK.map((h) => "<span>" + h + "</span>").join("") + "</div>";
          const first = new Date(view.y, view.m, 1);
          const start = new Date(view.y, view.m, 1 - ((first.getDay() + 6) % 7)); // minggu dimulai Senin
          html += '<div class="grid grid-cols-7 gap-0.5">';
          for (let i = 0; i < 42; i++) {
            const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
            const same = (o) => o && o.y === y && o.m === m && o.d === day;
            html +=
              '<button type="button" class="dp-day' +
                (m !== view.m ? " is-other" : "") +
                (same(today) ? " is-today" : "") +
                (same(picked) ? " is-selected" : "") +
              '" data-day="' + isoDate(y, m, day) + '" tabindex="' + (same(focusDay) ? "0" : "-1") + '">' + day + "</button>";
          }
          html += "</div>";
          if (withTime) {
            html +=
              '<div class="flex items-center gap-2 mt-3 pt-3 border-t">' +
                '<span class="text-[13px] font-semibold mr-auto">Jam</span>' +
                '<input data-t="h" class="input h-9 w-14 text-center tabular-nums" inputmode="numeric" maxlength="2" ' +
                  'aria-label="Jam" value="' + two(time.h) + '" />' +
                '<span class="font-bold text-muted">:</span>' +
                '<input data-t="mi" class="input h-9 w-14 text-center tabular-nums" inputmode="numeric" maxlength="2" ' +
                  'aria-label="Menit" value="' + two(time.mi) + '" />' +
              "</div>";
          }
        } else if (mode === "months") {
          html += head(String(view.y), true);
          html += '<div class="grid grid-cols-3 gap-1">' +
            BULAN_PANJANG.map((b, i) =>
              '<button type="button" class="dp-cell' + (picked && picked.y === view.y && picked.m === i ? " is-selected" : "") +
              '" data-month="' + i + '">' + b.slice(0, 3) + "</button>"
            ).join("") + "</div>";
        } else {
          const from = view.y - (view.y % 12);
          html += head(from + " – " + (from + 11), false);
          html += '<div class="grid grid-cols-3 gap-1">';
          for (let y = from; y < from + 12; y++) {
            html += '<button type="button" class="dp-cell' + (picked && picked.y === y ? " is-selected" : "") +
              '" data-year="' + y + '">' + y + "</button>";
          }
          html += "</div>";
        }
        html +=
          '<div class="flex items-center gap-2 mt-3 pt-3 border-t">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-act="clear">Hapus</button>' +
            '<button type="button" class="btn btn-ghost btn-sm mr-auto" data-act="today">Hari ini</button>' +
            (withTime ? '<button type="button" class="btn btn-primary btn-sm" data-act="done">Selesai</button>' : "") +
          "</div>";
        panel.innerHTML = html;
        pop?.place();
      }

      function focusGrid() {
        (panel.querySelector('.dp-day[tabindex="0"]') || panel.querySelector(".dp-cell.is-selected") ||
          panel.querySelector(".dp-cell"))?.focus({ preventScroll: true });
      }

      function pickDay(iso) {
        const [y, m, d] = iso.split("-").map(Number);
        picked = { y, m: m - 1, d };
        focusDay = { ...picked };
        commit();
        if (!withTime) {
          pop?.close();
          trigger.focus();
          return;
        }
        view = { y: picked.y, m: picked.m };
        render();
        focusGrid();
      }

      function readTime(el) {
        const max = el.dataset.t === "h" ? 23 : 59;
        const n = Math.min(max, Math.max(0, parseInt(el.value, 10) || 0));
        time[el.dataset.t] = n;
        el.value = two(n);
        if (picked) commit();
      }

      panel.addEventListener("click", (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if (t.dataset.day) return pickDay(t.dataset.day);
        if (t.dataset.nav) {
          const step = Number(t.dataset.nav);
          if (mode === "days") {
            const d = new Date(view.y, view.m + step, 1);
            view = { y: d.getFullYear(), m: d.getMonth() };
          } else {
            view.y += mode === "months" ? step : step * 12;
          }
        } else if (t.hasAttribute("data-zoom")) {
          mode = mode === "days" ? "months" : "years";
        } else if (t.dataset.month) {
          view.m = Number(t.dataset.month);
          mode = "days";
        } else if (t.dataset.year) {
          view.y = Number(t.dataset.year);
          mode = "months";
        } else if (t.dataset.act === "today") {
          view = { y: today.y, m: today.m };
          mode = "days";
          return pickDay(isoDate(today.y, today.m, today.d));
        } else if (t.dataset.act === "clear") {
          picked = null;
          commit();
          pop?.close();
          return trigger.focus();
        } else if (t.dataset.act === "done") {
          pop?.close();
          return trigger.focus();
        }
        render();
        // Panel digambar ulang: kembalikan fokus ke tombol panah yang sama, atau ke kalender.
        if (t.dataset.nav) panel.querySelector('[data-nav="' + t.dataset.nav + '"]')?.focus();
        else focusGrid();
      });

      panel.addEventListener("input", (e) => {
        if (e.target.dataset.t) e.target.value = e.target.value.replace(/\D/g, "").slice(0, 2);
      });
      panel.addEventListener("focusout", (e) => {
        if (e.target.dataset.t) readTime(e.target);
      });

      panel.addEventListener("keydown", (e) => {
        // Jam/menit: panah atas/bawah menambah/mengurangi.
        if (e.target.dataset.t && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault();
          e.target.value = (parseInt(e.target.value, 10) || 0) + (e.key === "ArrowUp" ? 1 : -1);
          readTime(e.target);
          return;
        }
        if (e.target.dataset.t && e.key === "Enter") {
          readTime(e.target);
          pop?.close();
          return trigger.focus();
        }
        // Panah di kalender memindah hari; PageUp/PageDown memindah bulan.
        if (!e.target.classList.contains("dp-day")) return;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        const month = { PageUp: -1, PageDown: 1 }[e.key];
        if (step == null && month == null) return;
        e.preventDefault();
        const base = new Date(focusDay.y, focusDay.m + (month || 0), focusDay.d + (step || 0));
        focusDay = { y: base.getFullYear(), m: base.getMonth(), d: base.getDate() };
        view = { y: focusDay.y, m: focusDay.m };
        render();
        focusGrid();
      });

      pop = popover(trigger, panel, {
        matchWidth: false,
        onClose() {
          pop = null;
          trigger.classList.remove("is-open");
        },
      });
      trigger.classList.add("is-open");
      render();
      focusGrid();
    }

    trigger.addEventListener("click", () => (pop ? pop.close() : open()));
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && !pop) {
        e.preventDefault();
        open();
      }
    });
    refresh();
  }

  /* ---------------------- Pemasangan otomatis ---------------------- */
  const CUSTOM_SELECTOR =
    'select.input:not([data-enhanced]), input.input[type="date"]:not([data-enhanced]), ' +
    'input.input[type="datetime-local"]:not([data-enhanced])';

  function enhance(root) {
    if (root.nodeType !== 1) return;
    const found = root.matches(CUSTOM_SELECTOR) ? [root] : [...root.querySelectorAll(CUSTOM_SELECTOR)];
    for (const el of found) {
      if (el.tagName === "SELECT") enhanceSelect(el);
      else enhanceDate(el);
    }
  }

  enhance(document.body);
  new MutationObserver((records) => {
    for (const r of records) r.addedNodes.forEach(enhance);
  }).observe(document.body, { childList: true, subtree: true });

  // <label for="…"> yang menunjuk elemen asli (kini tersembunyi) -> fokus ke tombolnya.
  document.addEventListener("click", (e) => {
    const label = e.target.closest("label[for]");
    const target = label && document.getElementById(label.htmlFor);
    if (target?._trigger) {
      e.preventDefault();
      target._trigger.focus();
    }
  });

  /* ------------------------------ Salin ------------------------------ */
  /**
   * Salin teks ke clipboard. navigator.clipboard hanya ada di halaman HTTPS
   * (atau localhost) — di server kantor yang masih http:// ia tidak tersedia,
   * jadi dipakai cara lama: pilih teks lalu execCommand("copy").
   * @returns {Promise<boolean>} true bila berhasil tersalin.
   */
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch { /* lanjut ke cara lama */ }
    }

    const span = document.createElement("span");
    span.textContent = text;
    span.style.cssText =
      "position:fixed;top:0;left:0;white-space:pre;clip:rect(0,0,0,0);" +
      "user-select:text;-webkit-user-select:text";
    document.body.appendChild(span);
    const selection = window.getSelection();
    const sebelumnya = selection.rangeCount ? selection.getRangeAt(0) : null;
    const range = document.createRange();
    range.selectNodeContents(span);
    selection.removeAllRanges();
    selection.addRange(range);

    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }

    selection.removeAllRanges();
    if (sebelumnya) selection.addRange(sebelumnya);
    span.remove();
    return ok;
  }

  /* ------------------- Jawaban form pendaftaran -------------------- */
  /** Satu jawaban sebagai teks tampilan. Tanda tangan ditangani terpisah (gambar). */
  function answerText(field, value) {
    if (value == null || value === "" || value === false) return "";
    if (Array.isArray(value)) return value.join(", ");
    if (field.type === "date") return fmtDate(value);
    if (field.type === "signature") return "Ada";
    return String(value);
  }

  /** Daftar { label, text } untuk jawaban yang terisi, selain tanda tangan. */
  function answerLines(form, answers) {
    if (!form?.fields?.length || !answers) return [];
    return form.fields
      .filter((f) => f.type !== "signature")
      .map((f) => ({ label: f.label, text: answerText(f, answers[f.id]) }))
      .filter((a) => a.text);
  }

  /** URL gambar tanda tangan seorang peserta (khusus panitia yang sudah login). */
  function signatureUrl(participantId, fieldId) {
    return appUrl("/api/participants/" + participantId + "/signatures/" + fieldId + ".png");
  }

  window.UI = {
    appUrl, api, esc, toast, modal, confirmDialog, copyText,
    answerText, answerLines, signatureUrl,
    fmtDate, fmtTime, fmtDayLong, fmtDateFull, fmtRelative, fmtNumber, toDate,
    initials, avatarTone, areaChart, progressRing, animateRings, emptyState,
  };
})();
