/* ============================================================
   register.js — halaman pendaftaran mandiri (publik).
   Dibuka pengunjung dari HP setelah memindai QR event.
   Isi form mengikuti susunan yang diatur panitia di menu
   Event → Form (lihat server/form.js).
   ============================================================ */
(function () {
  const { appUrl, api, esc, fmtDateFull, fmtTime, emptyState } = window.UI;

  const token = decodeURIComponent(location.pathname.split("/").pop());
  const root = document.getElementById("root");

  const DEFAULT_FORM = {
    title: "Pendaftaran Peserta",
    intro: "",
    name: { show: true },
    email: { show: true, required: false },
    phone: { show: true, required: true },
    org: { show: true, required: false, label: "Alamat" },
    fields: [],
  };

  function icons() {
    lucide.createIcons({ nameAttr: "data-lucide" });
  }

  function card(inner, extra = "") {
    return '<div class="card p-6 sm:p-7 animate-rise ' + extra + '">' + inner + "</div>";
  }

  function header(event) {
    const waktu = event.starts_at
      ? esc(fmtDateFull(event.starts_at))
      : null;

    return (
      '<div class="text-center mb-6">' +
        '<div class="mx-auto grid place-items-center h-14 w-14 rounded-2xl bg-brand-600 text-white ' +
          'shadow-lg shadow-brand-600/25 mb-4">' +
          '<i data-lucide="scan-line" class="h-6 w-6"></i>' +
        "</div>" +
        '<p class="text-[10px] font-extrabold uppercase tracking-[0.18em] text-brand-500">' +
          esc((event.form && event.form.title) || DEFAULT_FORM.title) + "</p>" +
        '<h1 class="text-[22px] font-extrabold leading-tight mt-2">' + esc(event.name) + "</h1>" +
        (waktu ? '<p class="text-[13px] text-muted mt-2">' + waktu + "</p>" : "") +
        (event.location
          ? '<p class="text-[13px] text-muted mt-0.5 flex items-center justify-center gap-1.5">' +
            '<i data-lucide="map-pin" class="h-3.5 w-3.5"></i>' + esc(event.location) + "</p>"
          : "") +
      "</div>"
    );
  }

  /* --------------------------- Potongan field --------------------------- */
  const wajib = '<span class="text-rose-500 ml-0.5" aria-hidden="true">*</span>';

  /** Pembungkus satu pertanyaan: judul, keterangan, isian, tempat pesan galat. */
  function block(key, label, required, control, help) {
    return (
      '<div data-key="' + esc(key) + '">' +
        '<label class="label" for="r-' + esc(key) + '">' + esc(label) + (required ? wajib : "") + "</label>" +
        (help ? '<p class="text-[12px] text-muted -mt-0.5 mb-2 leading-relaxed whitespace-pre-line">' + esc(help) + "</p>" : "") +
        control +
        '<p class="field-error hidden" role="alert"></p>' +
      "</div>"
    );
  }

  function textInput(key, attrs) {
    return '<input id="r-' + esc(key) + '" name="' + esc(key) + '" class="input h-11" ' + attrs + " />";
  }

  function customControl(f) {
    const name = "q:" + f.id;
    const id = "r-" + f.id;

    switch (f.type) {
      case "text":
        return '<input id="' + id + '" name="' + name + '" class="input h-11" maxlength="500" placeholder="Jawaban Anda" />';

      case "paragraph":
        return '<textarea id="' + id + '" name="' + name + '" rows="3" class="input" maxlength="2000" ' +
          'placeholder="Jawaban Anda"></textarea>';

      case "date":
        return '<input id="' + id + '" name="' + name + '" type="date" class="input h-11" />';

      case "select":
        return (
          '<select id="' + id + '" name="' + name + '" class="input h-11">' +
            '<option value="" data-placeholder>Pilih jawaban</option>' +
            f.options.map((o) => '<option value="' + esc(o) + '">' + esc(o) + "</option>").join("") +
          "</select>"
        );

      case "radio":
      case "checkbox":
        return (
          '<div class="space-y-2" id="' + id + '">' +
            f.options.map((o) =>
              '<label class="choice"><input type="' + f.type + '" name="' + name + '" value="' + esc(o) + '" />' +
              "<span>" + esc(o) + "</span></label>"
            ).join("") +
          "</div>"
        );

      case "signature":
        return (
          '<div data-sig="' + esc(f.id) + '" id="' + id + '">' +
            '<div class="relative rounded-xl border bg-white overflow-hidden">' +
              '<canvas class="block w-full h-44 touch-none cursor-crosshair" aria-label="Area tanda tangan"></canvas>' +
              '<div class="absolute left-5 right-5 bottom-9 border-b border-dashed border-zinc-300 pointer-events-none"></div>' +
              '<p data-sig-hint class="absolute inset-x-0 bottom-3 text-center text-[11px] text-zinc-400 pointer-events-none">' +
                "Tanda tangan dengan jari di area ini</p>" +
            "</div>" +
            '<button type="button" data-sig-clear class="btn btn-ghost btn-sm mt-2">' +
              '<i data-lucide="eraser" class="h-4 w-4"></i> Ulangi tanda tangan</button>' +
          "</div>"
        );
    }
    return "";
  }

  /* ---------------------------- Tanda tangan ---------------------------- */
  /**
   * Area tanda tangan dengan jari/stylus/mouse. Coretan disimpan sebagai titik
   * relatif (0..1), jadi tetap utuh saat ukuran berubah (layar diputar,
   * keyboard HP muncul). Diekspor sebagai PNG berlatar putih, lebar 600px.
   */
  function signaturePad(wrap) {
    const canvas = wrap.querySelector("canvas");
    const hint = wrap.querySelector("[data-sig-hint]");
    const ctx = canvas.getContext("2d");
    const strokes = [];
    let drawing = false;
    let width = 0;
    let height = 0;
    let onChange = () => {};

    function style(c, scale) {
      c.lineWidth = 2.4 * scale;
      c.lineCap = "round";
      c.lineJoin = "round";
      c.strokeStyle = "#111827";
      c.fillStyle = "#111827";
    }

    function paint(c, w, h, scale) {
      style(c, scale);
      for (const s of strokes) {
        if (s.length === 1) {
          c.beginPath();
          c.arc(s[0][0] * w, s[0][1] * h, c.lineWidth / 2, 0, Math.PI * 2);
          c.fill();
          continue;
        }
        c.beginPath();
        c.moveTo(s[0][0] * w, s[0][1] * h);
        for (let i = 1; i < s.length; i++) c.lineTo(s[i][0] * w, s[i][1] * h);
        c.stroke();
      }
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || (rect.width === width && rect.height === height)) return;
      width = rect.width;
      height = rect.height;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      paint(ctx, width, height, 1);
    }

    function point(e) {
      const rect = canvas.getBoundingClientRect();
      return [(e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height];
    }

    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drawing = true;
      strokes.push([point(e)]);
      hint.classList.add("hidden");
      paint(ctx, width, height, 1);
      onChange();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const s = strokes[strokes.length - 1];
      const prev = s[s.length - 1];
      const p = point(e);
      s.push(p);
      style(ctx, 1);
      ctx.beginPath();
      ctx.moveTo(prev[0] * width, prev[1] * height);
      ctx.lineTo(p[0] * width, p[1] * height);
      ctx.stroke();
    });
    const stop = () => { drawing = false; };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);

    wrap.querySelector("[data-sig-clear]").addEventListener("click", () => {
      strokes.length = 0;
      ctx.clearRect(0, 0, width, height);
      hint.classList.remove("hidden");
      onChange();
    });

    window.addEventListener("resize", resize);
    resize();

    return {
      isEmpty: () => strokes.length === 0,
      onChange: (fn) => { onChange = fn; },
      toPng() {
        if (!strokes.length) return "";
        const outW = 600;
        const outH = Math.round(outW * (height / width || 0.3));
        const out = document.createElement("canvas");
        out.width = outW;
        out.height = outH;
        const c = out.getContext("2d");
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, outW, outH);
        paint(c, outW, outH, outW / width);
        return out.toDataURL("image/png");
      },
    };
  }

  /* ------------------------------ Form isi ------------------------------ */
  function renderForm(event) {
    const form = event.form || DEFAULT_FORM;
    const tombol = event.mode === "hadir" ? "Daftar & check-in" : "Daftar sekarang";

    root.innerHTML =
      header(event) +
      card(
        (form.intro
          ? '<p class="text-[14px] leading-relaxed whitespace-pre-line pb-5 mb-5 border-b line">' + esc(form.intro) + "</p>"
          : "") +
        '<form id="form" class="space-y-5" novalidate>' +
          (form.name.show
            ? block("name", "Nama lengkap", true,
                textInput("name", 'required maxlength="180" autocomplete="name" placeholder="Nama sesuai identitas"'))
            : "") +
          (form.email.show
            ? block("email", "Email", form.email.required,
                textInput("email", 'type="email" maxlength="190" autocomplete="email" inputmode="email" placeholder="Contoh: nama@email.com"'))
            : "") +
          (form.phone.show
            ? block("phone", "Nomor Telepon", form.phone.required,
                textInput("phone", 'maxlength="40" autocomplete="tel" inputmode="tel" placeholder="Contoh: 08xxxxxxxxxx"'))
            : "") +
          (form.org.show
            ? block("org", form.org.label, form.org.required,
                textInput("org", 'maxlength="190" autocomplete="street-address"' +
                  (form.org.required ? "" : ' placeholder="Opsional"')))
            : "") +

          form.fields.map((f) => block(f.id, f.label, f.required, customControl(f), f.help)).join("") +

          /* Umpan honeypot — disembunyikan dari manusia, sering diisi bot. */
          '<div class="hidden" aria-hidden="true">' +
            '<input name="website" tabindex="-1" autocomplete="off" /></div>' +

          '<p id="error" class="hidden items-start gap-2 text-sm text-rose-600 dark:text-rose-400 font-medium">' +
            '<i data-lucide="circle-alert" class="h-4 w-4 shrink-0 mt-0.5"></i><span></span></p>' +

          '<button type="submit" id="submit" class="btn btn-primary w-full h-12 text-[15px]">' +
            '<span class="label-text">' + tombol + "</span>" +
            '<i data-lucide="arrow-right" class="h-4 w-4"></i></button>' +
        "</form>"
      ) +
      '<p class="text-[12px] text-muted text-center mt-5 leading-relaxed px-4">' +
        (event.mode === "hadir"
          ? "Kehadiran Anda langsung tercatat begitu formulir dikirim."
          : "Simpan kode peserta yang muncul setelah mendaftar — tunjukkan saat masuk.") +
      "</p>";

    icons();

    const formEl = document.getElementById("form");
    const button = document.getElementById("submit");
    const errorEl = document.getElementById("error");

    const pads = {};
    formEl.querySelectorAll("[data-sig]").forEach((wrap) => {
      const pad = signaturePad(wrap);
      pad.onChange(() => clearError(wrap.dataset.sig));
      pads[wrap.dataset.sig] = pad;
    });

    function fieldBox(key) {
      return formEl.querySelector('[data-key="' + CSS.escape(key) + '"]');
    }

    function setError(key, message) {
      const box = fieldBox(key);
      if (!box) return false;
      box.classList.add("has-error");
      const p = box.querySelector(".field-error");
      p.textContent = message;
      p.classList.remove("hidden");
      return true;
    }

    function clearError(key) {
      const box = fieldBox(key);
      if (!box) return;
      box.classList.remove("has-error");
      box.querySelector(".field-error").classList.add("hidden");
      // Ringkasan "Ada N bagian…" ikut hilang begitu semua bagian sudah dibetulkan.
      if (!formEl.querySelector(".has-error")) {
        errorEl.classList.add("hidden");
        errorEl.classList.remove("flex");
      }
    }

    function showError(message) {
      errorEl.querySelector("span").textContent = message;
      errorEl.classList.remove("hidden");
      errorEl.classList.add("flex");
    }

    function focusFirstError() {
      const box = formEl.querySelector(".has-error");
      if (!box) return;
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      box.querySelector(".select-trigger,.date-trigger,input:not([type=radio]):not([type=checkbox]):not([type=hidden]),textarea")?.focus({ preventScroll: true });
    }

    // Galat di satu field hilang begitu field itu diisi ulang.
    formEl.addEventListener("input", (e) => {
      const box = e.target.closest("[data-key]");
      if (box) clearError(box.dataset.key);
    });

    function collect() {
      const data = new FormData(formEl);
      const payload = {
        name: String(data.get("name") || ""),
        email: String(data.get("email") || ""),
        phone: String(data.get("phone") || ""),
        org: String(data.get("org") || ""),
        website: String(data.get("website") || ""),
        answers: {},
      };
      for (const f of form.fields) {
        if (f.type === "checkbox") payload.answers[f.id] = data.getAll("q:" + f.id).map(String);
        else if (f.type === "signature") payload.answers[f.id] = pads[f.id].toPng();
        else payload.answers[f.id] = String(data.get("q:" + f.id) || "");
      }
      return payload;
    }

    /** Pemeriksaan di HP sebelum dikirim — server tetap memeriksa ulang. */
    function check(p) {
      const errors = [];
      const name = p.name.trim();
      const email = p.email.trim();
      if (form.name.show && name.length < 3) errors.push(["name", "Nama minimal 3 huruf."]);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.push(["email", "Format email tidak valid."]);
      if (form.email.show && form.email.required && !email) errors.push(["email", "Email wajib diisi."]);
      if (form.phone.show && form.phone.required && !p.phone.trim()) errors.push(["phone", "Nomor telepon wajib diisi."]);
      if (form.org.show && form.org.required && !p.org.trim()) errors.push(["org", "Bagian ini wajib diisi."]);

      for (const f of form.fields) {
        if (!f.required) continue;
        const v = p.answers[f.id];
        const kosong = Array.isArray(v) ? !v.length : !String(v || "").trim();
        if (!kosong) continue;
        errors.push([f.id,
          f.type === "signature" ? "Tanda tangan belum dibuat."
          : f.type === "checkbox" ? "Centang minimal satu jawaban."
          : f.type === "radio" || f.type === "select" ? "Pilih salah satu jawaban."
          : "Bagian ini wajib diisi."]);
      }
      return errors;
    }

    formEl.addEventListener("submit", async function (e) {
      e.preventDefault();
      errorEl.classList.add("hidden");
      errorEl.classList.remove("flex");
      formEl.querySelectorAll(".has-error").forEach((b) => clearError(b.dataset.key));

      const payload = collect();
      const errors = check(payload);
      if (errors.length) {
        errors.forEach(([key, message]) => setError(key, message));
        showError(errors.length === 1 ? errors[0][1] : "Ada " + errors.length + " bagian yang perlu dilengkapi.");
        focusFirstError();
        return;
      }

      button.disabled = true;
      button.querySelector(".label-text").textContent = "Mengirim…";

      try {
        const res = await api.post("/api/public/register/" + encodeURIComponent(token), payload);
        renderSuccess(res, event);
      } catch (err) {
        if (err.field && setError(err.field, err.message)) focusFirstError();
        showError(err.message);
        button.disabled = false;
        button.querySelector(".label-text").textContent = tombol;
      }
    });

    document.getElementById("r-name")?.focus();
  }

  /* ---------------------------- Layar berhasil ---------------------------- */
  function renderSuccess(res, event) {
    const p = res.participant;
    const hadir = res.checkin;

    const judul = hadir
      ? hadir.baru ? "Check-in berhasil" : "Anda sudah tercatat hadir"
      : res.sudahTerdaftar ? "Anda sudah terdaftar" : "Pendaftaran berhasil";

    const pesan = hadir
      ? hadir.baru
        ? "Silakan masuk ke ruang acara."
        : "Kehadiran Anda tercatat pada " + esc(fmtTime(hadir.at)) + ". Silakan masuk."
      : res.sudahTerdaftar
        ? "Data Anda sudah ada sebelumnya, jadi kami pakai kode yang lama."
        : "Tunjukkan QR di bawah kepada petugas saat masuk.";

    root.innerHTML =
      card(
        '<div class="text-center">' +
          '<div class="mx-auto grid place-items-center h-16 w-16 rounded-3xl mb-4 animate-pop ' +
            'bg-emerald-500/12 text-emerald-500">' +
            '<i data-lucide="circle-check" class="h-8 w-8"></i>' +
          "</div>" +
          '<h1 class="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">' + esc(judul) + "</h1>" +
          '<p class="text-[13px] text-muted mt-2 leading-relaxed">' + pesan + "</p>" +

          '<div class="mt-6 pt-6 border-t line">' +
            '<p class="text-xl font-extrabold text-strong leading-tight">' + esc(p.name) + "</p>" +
            (p.org ? '<p class="text-[13px] text-muted mt-1">' + esc(p.org) + "</p>" : "") +
            '<p class="text-[13px] text-muted mt-1">' + esc(event.name) + "</p>" +
          "</div>" +

          '<div class="mt-6 inline-block p-3 bg-white rounded-2xl border line">' +
            '<img src="' + appUrl("/api/public/qr/" + encodeURIComponent(p.code) + ".png?size=440") + '" ' +
              'alt="QR peserta" class="h-44 w-44 block" />' +
          "</div>" +

          '<p class="mt-4 text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Kode peserta</p>' +
          '<p class="text-2xl font-extrabold text-strong tracking-[0.14em] mt-1">' + esc(p.code) + "</p>" +

          '<div class="mt-6 rounded-xl surface-sunken p-4 flex gap-3 text-left">' +
            '<i data-lucide="camera" class="h-4 w-4 text-brand-500 shrink-0 mt-0.5"></i>' +
            '<p class="text-[12px] leading-relaxed text-muted">' +
              "Simpan tangkapan layar halaman ini. Kalau QR tidak terbaca, " +
              "sebutkan saja kode peserta di atas kepada petugas." +
            "</p>" +
          "</div>" +

          '<button id="lagi" class="btn btn-outline w-full mt-4">' +
            '<i data-lucide="user-plus" class="h-4 w-4"></i> Daftarkan orang lain</button>' +
        "</div>"
      );

    icons();
    window.scrollTo({ top: 0, behavior: "smooth" });

    document.getElementById("lagi").addEventListener("click", () => renderForm(event));
  }

  /* -------------------------------- Muat -------------------------------- */
  (async function init() {
    root.innerHTML = '<div class="card h-96 skeleton border-0"></div>';

    try {
      const event = await api.get("/api/public/event/" + encodeURIComponent(token));
      document.title = ((event.form && event.form.title) || DEFAULT_FORM.title) + " · " + event.name;
      renderForm(event);
    } catch (err) {
      root.innerHTML =
        '<div class="card">' +
        emptyState({
          icon: "link-2-off",
          title: "Pendaftaran tidak tersedia",
          message: err.message,
        }) +
        "</div>";
      icons();
    }
  })();
})();
