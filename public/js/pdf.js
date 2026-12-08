/* ============================================================
   pdf.js — ekspor LPJ: daftar peserta sebagai "Daftar Hadir" A4
   berkop BPPRD, mengikuti formulir kertas kantor. Tersedia dalam
   PDF (siap cetak) dan Excel .xlsx (bisa disunting / ditambah manual).

   Berkas dibuat di browser panitia, bukan di server: gambar tanda tangan
   kiriman tamu dibaca oleh browser, sehingga berkas yang rusak paling
   jauh menghasilkan sel kosong — tidak bisa menjatuhkan aplikasi.
   ============================================================ */
(function () {
  const { appUrl, api, answerText, signatureUrl } = window.UI;

  const KOP = {
    pemda: "PEMERINTAH KOTA BANJARBARU",
    badan: "BADAN PENGELOLAAN PAJAK DAN RETRIBUSI DAERAH",
    alamat: "Jalan Panglima Batur No.3 Banjarbaru Kode Pos 70711 Telepon (0511) 4773615",
    laman: ["Laman : ", "https://bpprd.banjarbarukota.go.id/", " Email : bpprd@banjarbarukota.go.id"],
  };

  /* Ukuran dalam mm, diambil dari formulir kertas. */
  const LEFT = 28;
  const RIGHT = 190;
  const BOTTOM = 272; // batas bawah baris tabel
  const ROW_H = 12.4;
  const BLANK_ROWS = 15; // baris kosong bila belum ada peserta
  const COLUMNS = [
    { key: "no", label: "No", width: 12, align: "center" },
    { key: "nama", label: "Nama", width: 45 },
    { key: "instansi", label: "Instansi/Alamat", width: 43 },
    { key: "kelamin", label: "Jenis Kelamin", width: 29, align: "center" },
    { key: "ttd", label: "Tanda Tangan", width: 33 },
  ];

  /* Kolom diisi dari pertanyaan form yang judulnya cocok. */
  const IS_KELAMIN = /\bkelamin\b|\bgender\b/i;
  const IS_INSTANSI = /instansi|jabatan|unit kerja|satuan kerja|\bskpd\b|\bopd\b|dinas|kantor|lembaga|organisasi|perusahaan|\basal\b/i;
  const TEXTUAL = new Set(["text", "paragraph", "radio", "select", "checkbox"]);

  /* ----------------------------- Pustaka jsPDF ----------------------------- */
  /** ?v=<versi aset> milik halaman ini — aset di-cache setahun, jadi harus ikut versi. */
  const assetUrl = (path) =>
    appUrl(path) + new URL(document.querySelector('script[src*="/js/pdf.js"]').src).search;

  const libraries = {};
  /** Muat skrip vendor saat pertama dipakai saja (jsPDF ±400 KB, ExcelJS ±950 KB). */
  function loadScript(file, pick, what) {
    libraries[file] ||= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = assetUrl("/vendor/" + file);
      s.onload = () => (pick() ? resolve(pick()) : s.onerror());
      s.onerror = () => {
        delete libraries[file]; // boleh dicoba lagi
        s.remove();
        reject(new Error("Pembuat " + what + " gagal dimuat. Coba lagi."));
      };
      document.head.appendChild(s);
    });
    return libraries[file];
  }
  const loadLibrary = () => loadScript("jspdf.umd.min.js", () => window.jspdf?.jsPDF, "PDF");
  const loadExcel = () => loadScript("exceljs.min.js", () => window.ExcelJS, "Excel");

  /* -------------------------------- Gambar -------------------------------- */
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Gambar tidak terbaca."));
      img.src = src;
    });
  }

  function drawOnWhite(img, sx, sy, sw, sh, width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  const picture = (canvas, quality) => ({
    data: canvas.toDataURL("image/jpeg", quality),
    width: canvas.width,
    height: canvas.height,
  });

  /** Tanda tangan tanpa ruang kosong di sekelilingnya, supaya terbaca di sel yang kecil. */
  function trimSignature(img) {
    const scale = Math.min(1, 600 / img.naturalWidth, 600 / img.naturalHeight);
    const full = drawOnWhite(img, 0, 0, img.naturalWidth, img.naturalHeight,
      img.naturalWidth * scale, img.naturalHeight * scale);
    const { width, height } = full;
    const px = full.getContext("2d").getImageData(0, 0, width, height).data;

    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (px[(y * width + x) * 4] > 200) continue; // putih / hampir putih
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return null; // kosong

    const pad = 6;
    x0 = Math.max(0, x0 - pad);
    y0 = Math.max(0, y0 - pad);
    const w = Math.min(width, x1 + pad) - x0;
    const h = Math.min(height, y1 + pad) - y0;
    return picture(drawOnWhite(full, x0, y0, w, h, w, h), 0.85);
  }

  /** Ambil tanda tangan semua baris, beberapa sekaligus. */
  async function loadSignatures(rows, sigFields) {
    const found = new Map();
    let failed = 0;
    const queue = rows
      .map((r) => ({ id: r.id, field: sigFields.find((f) => r.answers?.[f.id]) }))
      .filter((x) => x.field);

    async function worker() {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const pic = trimSignature(await loadImage(signatureUrl(job.id, job.field.id)));
          if (pic) found.set(job.id, pic);
        } catch {
          failed++;
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    return { found, failed };
  }

  /* --------------------------------- Isi --------------------------------- */
  /** Huruf bawaan PDF hanya mengenal aksara Latin; selebihnya (mis. emoji) dibuang. */
  function plain(value) {
    return String(value ?? "")
      .normalize("NFC")
      .replace(/[^\x00-\xff–—‘’“”•…€]/g, (c) => c.normalize("NFD").replace(/[^\x20-\x7e]/g, ""))
      .replace(/[\x00-\x1f\x7f-\xa0]+/g, " ")
      .replace(/ {2,}/g, " ")
      .trim();
  }

  /** Untuk Excel: semua aksara boleh, hanya karakter kendali yang dibuang. */
  const tidy = (value) => String(value ?? "").replace(/[\x00-\x1f\x7f]+/g, " ").replace(/ {2,}/g, " ").trim();

  function toRows(form, rows, clean = plain) {
    const fields = (form?.fields || []).filter((f) => TEXTUAL.has(f.type));
    const kelamin = fields.filter((f) => IS_KELAMIN.test(f.label));
    const instansi = fields.filter((f) => IS_INSTANSI.test(f.label) && !IS_KELAMIN.test(f.label));
    // Kolom Alamat bisa diberi judul lain oleh panitia, mis. "Asal instansi".
    const orgIsInstansi = !instansi.length || IS_INSTANSI.test(form?.org?.label || "");

    return rows.map((r, i) => {
      const jawaban = (list) => list.map((f) => clean(answerText(f, r.answers?.[f.id]))).filter(Boolean);
      return {
        id: r.id,
        no: String(i + 1),
        nama: clean(r.name),
        instansi: [...new Set([orgIsInstansi ? clean(r.org) : "", ...jawaban(instansi)].filter(Boolean))].join(" / "),
        kelamin: jawaban(kelamin)[0] || "",
      };
    });
  }

  /* ------------------------------- Menggambar ------------------------------- */
  const PT = 25.4 / 72; // 1 pt dalam mm

  function drawLetterhead(doc, lambang) {
    if (lambang) {
      const w = 18.5;
      doc.addImage(lambang.data, "JPEG", LEFT + 0.5, 7, w, (w * lambang.height) / lambang.width);
    }
    const cx = LEFT + 91;
    doc.setFont("helvetica", "bold").setFontSize(12);
    doc.text(KOP.pemda, cx, 11.4, { align: "center" });
    doc.setFontSize(14.1);
    doc.text(KOP.badan, cx, 17.8, { align: "center" });
    doc.setFont("helvetica", "normal").setFontSize(8.9);
    doc.text(KOP.alamat, cx, 22.8, { align: "center" });

    let x = cx - doc.getTextWidth(KOP.laman.join("")) / 2;
    KOP.laman.forEach((part, i) => {
      doc.text(part, x, 27);
      const w = doc.getTextWidth(part);
      if (i === 1) doc.setLineWidth(0.2).line(x, 27.5, x + w, 27.5);
      x += w;
    });
    doc.setLineWidth(0.9).line(LEFT, 33.2, RIGHT, 33.2);
  }

  /** Judul serta baris Kegiatan & Tanggal. Mengembalikan posisi y awal tabel. */
  function drawTitle(doc, event) {
    doc.setFont("helvetica", "bold").setFontSize(12);
    doc.text("DAFTAR HADIR", (LEFT + RIGHT) / 2, 42, { align: "center" });

    let y = 52.2;
    for (const [label, value] of [["Kegiatan", plain(event.name)], ["Tanggal", ""]]) { // Tanggal sengaja dikosongkan: diisi manual
      doc.setFont("helvetica", "bold");
      doc.text(label, LEFT, y);
      doc.text(":", LEFT + 25.5, y);
      doc.setFont("helvetica", "normal");
      const lines = value ? doc.splitTextToSize(value, RIGHT - LEFT - 29) : [""];
      doc.text(lines, LEFT + 29, y, { lineHeightFactor: 1.25 });
      y += 7.6 + (lines.length - 1) * 12 * PT * 1.25;
    }
    return y + 3;
  }

  function drawCells(doc, y, height) {
    doc.setLineWidth(0.25);
    let x = LEFT;
    for (const c of COLUMNS) {
      doc.rect(x, y, c.width, height);
      x += c.width;
    }
  }

  /** Teks (satu/beberapa baris) di tengah tinggi sel. */
  function drawText(doc, lines, x, y, col, height, size) {
    const step = size * PT * 1.2;
    let ty = y + (height - lines.length * step) / 2 + step * 0.78;
    for (const line of lines) {
      if (col.align === "center") doc.text(line, x + col.width / 2, ty, { align: "center" });
      else doc.text(line, x + 2, ty);
      ty += step;
    }
  }

  function drawHead(doc, y) {
    const height = 9.7;
    drawCells(doc, y, height);
    doc.setFont("helvetica", "bold").setFontSize(10.5);
    let x = LEFT;
    for (const c of COLUMNS) {
      drawText(doc, [c.label], x, y, { ...c, align: "center" }, height, 10.5);
      x += c.width;
    }
    return y + height;
  }

  function drawRow(doc, y, row, pic) {
    const size = 10.5;
    doc.setFont("helvetica", "normal").setFontSize(size);
    const cells = COLUMNS.map((c) =>
      !row[c.key] ? [] : c.key === "no" ? [row[c.key]] : doc.splitTextToSize(row[c.key], c.width - 4),
    ); // nomor urut tidak pernah dipenggal
    const most = Math.max(...cells.map((l) => l.length));
    const height = Math.max(ROW_H, most * size * PT * 1.2 + 3);

    if (y + height > BOTTOM) {
      doc.addPage();
      y = drawHead(doc, 20);
      doc.setFont("helvetica", "normal").setFontSize(size);
    }

    drawCells(doc, y, height);
    let x = LEFT;
    COLUMNS.forEach((c, i) => {
      if (c.key === "ttd" && pic) {
        const boxW = c.width - 4;
        const boxH = height - 2;
        const k = Math.min(boxW / pic.width, boxH / pic.height);
        const w = pic.width * k;
        const h = pic.height * k;
        doc.addImage(pic.data, "JPEG", x + (c.width - w) / 2, y + (height - h) / 2, w, h);
      } else {
        drawText(doc, cells[i], x, y, c, height, size);
      }
      x += c.width;
    });
    return y + height;
  }

  function drawPageNumbers(doc) {
    const total = doc.getNumberOfPages();
    if (total < 2) return;
    doc.setFont("helvetica", "normal").setFontSize(9);
    for (let i = 1; i <= total; i++) {
      doc.setPage(i);
      doc.text("Halaman " + i + " dari " + total, RIGHT, 285, { align: "right" });
    }
  }

  /* --------------------------------- Ekspor --------------------------------- */
  /**
   * Data bersama PDF & Excel: laporan event, baris terpilih, tanda tangan, lambang.
   * @param {{ status?: string, ids?: Set<string> }} options  status: ""|"hadir"|"belum";
   *        ids: batasi ke peserta tertentu (hasil pencarian).
   */
  async function loadReport(eventId, { status = "", ids = null } = {}) {
    const [report, lambangImg] = await Promise.all([
      api.get("/api/reports/event/" + eventId + (status ? "?status=" + status : "")),
      loadImage(assetUrl("/img/lambang.webp")).catch(() => null),
    ]);
    const { event, form } = report;
    const source = ids ? report.rows.filter((r) => ids.has(String(r.id))) : report.rows;
    const sigFields = (form?.fields || []).filter((f) => f.type === "signature");
    const { found, failed } = await loadSignatures(source, sigFields);
    const lambang = lambangImg &&
      picture(drawOnWhite(lambangImg, 0, 0, lambangImg.naturalWidth, lambangImg.naturalHeight,
        400, (400 * lambangImg.naturalHeight) / lambangImg.naturalWidth), 0.92);
    return { event, form, source, found, failed, lambang };
  }

  /**
   * Buat & unduh PDF daftar hadir satu event.
   * @returns {Promise<{ jumlah: number, gagal: number }>} gagal = tanda tangan yang tak terbaca.
   */
  async function exportPdf(eventId, options) {
    const [JsPDF, { event, form, source, found, failed, lambang }] =
      await Promise.all([loadLibrary(), loadReport(eventId, options)]);

    const doc = new JsPDF({ unit: "mm", format: "a4", compress: true });
    doc.setProperties({ title: "Daftar Hadir - " + plain(event.name) });
    drawLetterhead(doc, lambang);

    let y = drawHead(doc, drawTitle(doc, event));
    const rows = source.length ? toRows(form, source) : Array(BLANK_ROWS).fill({});
    for (const row of rows) y = drawRow(doc, y, row, found.get(row.id));
    drawPageNumbers(doc);

    doc.save("daftar-hadir-" + event.slug + ".pdf");
    return { jumlah: source.length, gagal: failed };
  }

  /* ---------------------------------- Excel ---------------------------------- */
  /* Lebar kolom dalam satuan karakter Excel (≈ 1,85 mm), setara lebar kolom PDF. */
  const XL_WIDTH = { no: 6.5, nama: 24, instansi: 23, kelamin: 15.5, ttd: 18 };
  const XL_FONT = "Arial";
  const XL_SIZE = 10.5;
  const XL_HEAD = 12; // baris judul tabel
  const XL_EXTRA = 10; // baris kosong berbingkai untuk peserta tambahan
  const EMU = 9525; // 1 px dalam satuan gambar Excel
  const THIN = { style: "thin" };
  const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };

  const font = (extra) => ({ name: XL_FONT, size: XL_SIZE, ...extra });
  const colPx = (width) => Math.round(width * 7 + 5);
  const ptToPx = (pt) => (pt * 96) / 72;

  /** Perkiraan jumlah baris teks terbungkus, supaya tinggi baris Excel pas. */
  let measurer;
  function lineCount(text, widthPx, size = XL_SIZE, bold = false) {
    if (!text) return 1;
    measurer ||= document.createElement("canvas").getContext("2d");
    measurer.font = (bold ? "bold " : "") + ptToPx(size) + "px " + XL_FONT;
    const width = (s) => measurer.measureText(s).width;
    let lines = 1;
    let line = "";
    for (const word of String(text).split(" ")) {
      const next = line ? line + " " + word : word;
      if (width(next) <= widthPx) { line = next; continue; }
      if (line) lines++;
      lines += Math.max(0, Math.ceil(width(word) / widthPx) - 1); // kata yang lebih panjang dari sel
      line = word;
    }
    return lines;
  }

  function addPicture(wb, ws, pic, { col, row, left, top, width, height }) {
    const id = wb.addImage({ base64: pic.data, extension: "jpeg" });
    ws.addImage(id, {
      tl: { nativeCol: col, nativeColOff: Math.round(left * EMU), nativeRow: row, nativeRowOff: Math.round(top * EMU) },
      ext: { width, height },
      editAs: "oneCell", // ikut bergeser bila baris disisipkan di atasnya
    });
  }

  function xlLetterhead(wb, ws, lambang) {
    const small = font({ size: 8.5 });
    const lines = [
      [KOP.pemda, font({ size: 12, bold: true }), 17],
      [KOP.badan, font({ size: 13, bold: true }), 20],
      [KOP.alamat, small, 13],
      [{ richText: [
        { text: KOP.laman[0], font: small },
        { text: KOP.laman[1], font: { ...small, underline: true } },
        { text: KOP.laman[2], font: small },
      ] }, small, 13],
    ];
    lines.forEach(([value, f, height], i) => {
      ws.mergeCells(i + 1, 2, i + 1, COLUMNS.length);
      const cell = ws.getCell(i + 1, 2);
      cell.value = value;
      cell.font = f;
      cell.alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(i + 1).height = height;
    });
    // Garis tebal di bawah kop.
    ws.getRow(5).height = 6;
    for (let c = 1; c <= COLUMNS.length; c++) ws.getCell(5, c).border = { top: { style: "thick" } };

    if (lambang) {
      const kopPx = ptToPx(lines.reduce((sum, l) => sum + l[2], 0));
      const width = 60;
      const height = Math.min(kopPx - 4, (width * lambang.height) / lambang.width);
      addPicture(wb, ws, lambang, {
        col: 0, row: 0, left: 0, top: (kopPx - height) / 2,
        width: (height * lambang.width) / lambang.height, height,
      });
    }
  }

  function xlTitle(ws, event) {
    const full = COLUMNS.reduce((sum, c) => sum + colPx(XL_WIDTH[c.key]), 0);
    ws.getRow(6).height = 8;
    ws.mergeCells(7, 1, 7, COLUMNS.length);
    Object.assign(ws.getCell(7, 1), {
      value: "DAFTAR HADIR",
      font: font({ size: 12, bold: true }),
      alignment: { horizontal: "center", vertical: "middle" },
    });
    ws.getRow(7).height = 20;
    ws.getRow(8).height = 8;

    // Tanggal sengaja dikosongkan: diisi manual.
    [["Kegiatan : ", tidy(event.name)], ["Tanggal   : ", ""]].forEach(([label, value], i) => {
      const r = 9 + i;
      ws.mergeCells(r, 1, r, COLUMNS.length);
      Object.assign(ws.getCell(r, 1), {
        value: { richText: [
          { text: label, font: font({ size: 12, bold: true }) },
          { text: value || " ", font: font({ size: 12 }) },
        ] },
        alignment: { vertical: "top", wrapText: true },
      });
      ws.getRow(r).height = Math.max(20, lineCount(label + value, full - 10, 12) * 15 + 5);
    });
    ws.getRow(11).height = 8;
  }

  function xlHead(ws) {
    const row = ws.getRow(XL_HEAD);
    row.height = 27;
    COLUMNS.forEach((c, i) => {
      Object.assign(row.getCell(i + 1), {
        value: c.label,
        font: font({ bold: true }),
        alignment: { horizontal: "center", vertical: "middle", wrapText: true },
        border: BOX,
      });
    });
  }

  function xlRow(wb, ws, r, row, pic) {
    const lines = Math.max(...COLUMNS.map((c) =>
      c.key === "ttd" || c.key === "no" ? 1 : lineCount(row[c.key], colPx(XL_WIDTH[c.key]) - 14)));
    const height = Math.max(35, lines * XL_SIZE * 1.25 + 8); // ≥ 12,4 mm seperti PDF
    const line = ws.getRow(r);
    line.height = height;

    COLUMNS.forEach((c, i) => {
      const cell = line.getCell(i + 1);
      const value = row[c.key];
      cell.value = c.key === "no" ? (value ? Number(value) : null) : c.key === "ttd" ? null : value || null;
      cell.font = font();
      cell.border = BOX;
      cell.alignment = c.align === "center"
        ? { horizontal: "center", vertical: "middle", wrapText: true }
        : { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 };
    });

    if (pic) {
      const ttd = COLUMNS.findIndex((c) => c.key === "ttd");
      const boxW = colPx(XL_WIDTH.ttd) - 8;
      const boxH = ptToPx(height) - 6;
      const k = Math.min(boxW / pic.width, boxH / pic.height);
      const width = pic.width * k;
      const h = pic.height * k;
      addPicture(wb, ws, pic, {
        col: ttd, row: r - 1,
        left: (colPx(XL_WIDTH.ttd) - width) / 2, top: (ptToPx(height) - h) / 2,
        width, height: h,
      });
    }
  }

  function saveBlob(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /**
   * Buat & unduh daftar hadir sebagai Excel (.xlsx) — tata letak sama dengan PDF,
   * tetapi isinya bisa disunting, dan ada baris kosong berbingkai untuk tambahan manual.
   * @returns {Promise<{ jumlah: number, gagal: number }>}
   */
  async function exportXlsx(eventId, options) {
    const [ExcelJS, { event, form, source, found, failed, lambang }] =
      await Promise.all([loadExcel(), loadReport(eventId, options)]);

    const wb = new ExcelJS.Workbook();
    wb.title = "Daftar Hadir - " + tidy(event.name);
    const ws = wb.addWorksheet("Daftar Hadir", {
      views: [{ showGridLines: false }],
      pageSetup: {
        paperSize: 9, // A4
        orientation: "portrait",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: { left: 1.1, right: 0.79, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
        printTitlesRow: XL_HEAD + ":" + XL_HEAD, // judul tabel diulang di tiap halaman
      },
      headerFooter: { oddFooter: '&R&"' + XL_FONT + '"&9Halaman &P dari &N' },
    });
    ws.columns = COLUMNS.map((c) => ({ width: XL_WIDTH[c.key] }));

    xlLetterhead(wb, ws, lambang);
    xlTitle(ws, event);
    xlHead(ws);

    const rows = source.length
      ? [...toRows(form, source, tidy), ...Array(XL_EXTRA).fill({})]
      : Array(BLANK_ROWS).fill({});
    rows.forEach((row, i) => xlRow(wb, ws, XL_HEAD + 1 + i, row, found.get(row.id)));

    const buffer = await wb.xlsx.writeBuffer();
    saveBlob(
      new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      "daftar-hadir-" + event.slug + ".xlsx",
    );
    return { jumlah: source.length, gagal: failed };
  }

  window.PdfDaftarHadir = { exportPdf, exportXlsx };
})();
