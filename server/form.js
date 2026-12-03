/* ============================================================
   Form pendaftaran per event — susunan pertanyaan & jawaban.

   Susunan disimpan sebagai JSON di events.form_config:
     {
       title: "Buku Tamu",               // judul kecil di atas nama acara
       intro: "Teks pembuka di atas form",
       name:  { show: true },
       email: { show: true, required: false },
       phone: { show: true, required: true },
       org:   { show: true, required: false, label: "Alamat" },
       fields: [
         { id: "f_k3x9q2", type: "radio", label: "Keperluan",
           help: "", required: true, options: ["Rapat", "Audiensi"] },
         …
       ]
     }

   Nama, Email, Nomor Telepon, dan Alamat (kolom `org`) adalah
   pertanyaan bawaan: kolom tetap di tabel participants, tidak termasuk
   `fields`, dan masing-masing bisa dihapus dari form (`show: false`).
   Email/telepon yang diisi dipakai mencegah pendaftaran ganda; bila
   keduanya dihapus atau dikosongkan, tamu yang memindai dua kali akan
   tercatat dua kali. Bila Nama dihapus, lihat guestName().

   Jawaban disimpan sebagai JSON di participants.answers, berkunci id
   pertanyaan. Tanda tangan tidak ikut di JSON (terlalu besar untuk
   dibawa di setiap daftar peserta); jawabannya cukup `true`, dan
   gambarnya ada di tabel signatures.
   ============================================================ */

export const FIELD_TYPES = ["text", "paragraph", "radio", "checkbox", "select", "date", "signature"];
const WITH_OPTIONS = new Set(["radio", "checkbox", "select"]);

const LIMIT = {
  fields: 30,
  options: 50,
  label: 200,
  help: 300,
  option: 120,
  title: 60,
  intro: 2000,
  text: 500,
  paragraph: 2000,
  signatureBytes: 300 * 1024,
};

const DEFAULT_TITLE = "Pendaftaran Peserta";
const DEFAULT_ORG = { show: true, required: false, label: "Alamat" };
/** Label bawaan versi lama — susunan yang masih memakainya ikut berganti ke "Alamat". */
const OLD_ORG_LABEL = "Instansi / asal";
const DEFAULT_REQUIRED = { email: false, phone: true };

export function defaultConfig() {
  return {
    title: DEFAULT_TITLE,
    intro: "",
    name: { show: true },
    email: { show: true, required: DEFAULT_REQUIRED.email },
    phone: { show: true, required: DEFAULT_REQUIRED.phone },
    org: { ...DEFAULT_ORG },
    fields: [],
  };
}

/** Galat yang pesannya aman ditampilkan ke pengguna (dibalas 400). */
export class FormError extends Error {
  constructor(message, field = null) {
    super(message);
    this.field = field;
  }
}

const str = (v) => (v == null ? "" : String(v)).trim();

/**
 * Baca form_config dari database. Tidak pernah melempar galat: isi yang
 * rusak atau kosong menghasilkan susunan bawaan, supaya halaman
 * pendaftaran tetap bisa dibuka.
 */
export function parseConfig(text) {
  if (!text) return defaultConfig();
  try {
    return sanitizeConfig(JSON.parse(text));
  } catch {
    return defaultConfig();
  }
}

/** Validasi susunan form kiriman panitia. Melempar FormError bila tidak sah. */
export function sanitizeConfig(input) {
  if (!input || typeof input !== "object") throw new FormError("Susunan form tidak valid.");

  // Judul kecil di atas nama acara pada halaman tamu, mis. "Buku Tamu".
  const title = str(input.title) || DEFAULT_TITLE;
  if (title.length > LIMIT.title) throw new FormError(`Judul form maksimal ${LIMIT.title} karakter.`);

  const intro = str(input.intro);
  if (intro.length > LIMIT.intro) throw new FormError(`Deskripsi form maksimal ${LIMIT.intro} karakter.`);

  const orgIn = input.org && typeof input.org === "object" ? input.org : {};
  const orgLabel = str(orgIn.label).slice(0, LIMIT.label);
  const org = {
    show: orgIn.show !== false,
    required: orgIn.show !== false && orgIn.required === true,
    label: !orgLabel || orgLabel === OLD_ORG_LABEL ? DEFAULT_ORG.label : orgLabel,
  };

  // Tampil & wajibnya pertanyaan bawaan diatur masing-masing. Susunan lama
  // (sebelum pengaturan ini ada) memakai bawaan: tampil.
  const bawaan = (key) => {
    const v = input[key] && typeof input[key] === "object" ? input[key] : { required: DEFAULT_REQUIRED[key] };
    const show = v.show !== false;
    return { show, required: show && v.required === true };
  };
  const name = { show: bawaan("name").show };
  const email = bawaan("email");
  const phone = bawaan("phone");

  const list = Array.isArray(input.fields) ? input.fields : [];
  if (list.length > LIMIT.fields) throw new FormError(`Maksimal ${LIMIT.fields} pertanyaan.`);

  const seen = new Set();
  const fields = list.map((f, i) => {
    const nomor = `Pertanyaan ${i + 1}`;
    if (!f || typeof f !== "object") throw new FormError(`${nomor} tidak valid.`);

    const id = str(f.id);
    if (!/^f_[a-z0-9]{4,12}$/.test(id) || seen.has(id)) throw new FormError(`${nomor}: id tidak valid.`);
    seen.add(id);

    if (!FIELD_TYPES.includes(f.type)) throw new FormError(`${nomor}: jenis pertanyaan tidak dikenal.`);

    const label = str(f.label);
    if (!label) throw new FormError(`${nomor} belum diberi judul.`, id);
    if (label.length > LIMIT.label) throw new FormError(`${nomor}: judul maksimal ${LIMIT.label} karakter.`, id);

    const help = str(f.help);
    if (help.length > LIMIT.help) throw new FormError(`${nomor}: keterangan maksimal ${LIMIT.help} karakter.`, id);

    const field = { id, type: f.type, label, help, required: f.required === true };

    if (WITH_OPTIONS.has(f.type)) {
      const options = (Array.isArray(f.options) ? f.options : []).map(str).filter(Boolean);
      if (!options.length) throw new FormError(`"${label}" belum punya pilihan jawaban.`, id);
      if (options.length > LIMIT.options) throw new FormError(`"${label}": maksimal ${LIMIT.options} pilihan.`, id);
      if (options.some((o) => o.length > LIMIT.option)) {
        throw new FormError(`"${label}": tiap pilihan maksimal ${LIMIT.option} karakter.`, id);
      }
      if (new Set(options).size !== options.length) {
        throw new FormError(`"${label}" punya pilihan yang sama persis lebih dari sekali.`, id);
      }
      field.options = options;
    }
    return field;
  });

  if (!fields.length && ![name, email, phone, org].some((q) => q.show)) {
    throw new FormError("Form minimal berisi satu pertanyaan.");
  }

  return { title, intro, name, email, phone, org, fields };
}

/** Judul "Nama …" yang bukan nama orang. */
const BUKAN_NAMA_ORANG =
  /instansi|lembaga|organisasi|perusahaan|usaha|toko|kantor|dinas|unit|sekolah|kampus|universitas|acara|kegiatan/i;

/**
 * Nama peserta bila pertanyaan "Nama Lengkap" dihapus dari form — kolom
 * participants.name wajib terisi. Diambil dari pertanyaan teks singkat buatan
 * panitia yang judulnya diawali "Nama"; bila tidak ada, "Tamu <kode>".
 */
export function guestName(config, answers, code) {
  const f = config.fields.find(
    (q) => q.type === "text" && /^nama\b/i.test(q.label) && !BUKAN_NAMA_ORANG.test(q.label) && answers[q.id]
  );
  return f ? answers[f.id].slice(0, 180) : `Tamu ${code}`;
}

/** Baca participants.answers. Isi rusak dianggap kosong. */
export function parseAnswers(text) {
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** "data:image/png;base64,…" -> Buffer PNG, atau null bila bukan PNG yang wajar. */
function decodeSignature(value) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(value));
  if (!m) return null;
  const buf = Buffer.from(m[1], "base64");
  const isPng = buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return isPng && buf.length <= LIMIT.signatureBytes ? buf : null;
}

/**
 * Periksa jawaban tamu terhadap susunan form.
 * @returns {{ answers: object, signatures: { fieldId: string, image: Buffer }[] }}
 * @throws {FormError} dengan `field` = id pertanyaan yang bermasalah.
 */
export function validateAnswers(config, raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const answers = {};
  const signatures = [];

  for (const f of config.fields) {
    const value = input[f.id];
    const kosong = (pesan) => {
      if (f.required) throw new FormError(pesan || `"${f.label}" wajib diisi.`, f.id);
    };

    switch (f.type) {
      case "text":
      case "paragraph": {
        const s = str(value);
        if (!s) { kosong(); break; }
        const max = LIMIT[f.type];
        if (s.length > max) throw new FormError(`"${f.label}" maksimal ${max} karakter.`, f.id);
        answers[f.id] = s;
        break;
      }
      case "radio":
      case "select": {
        const s = str(value);
        if (!s) { kosong(`Pilih salah satu jawaban untuk "${f.label}".`); break; }
        if (!f.options.includes(s)) throw new FormError(`Pilihan untuk "${f.label}" tidak dikenal.`, f.id);
        answers[f.id] = s;
        break;
      }
      case "checkbox": {
        const list = (Array.isArray(value) ? value : value ? [value] : []).map(str).filter(Boolean);
        if (!list.length) { kosong(`Centang minimal satu jawaban untuk "${f.label}".`); break; }
        if (list.some((s) => !f.options.includes(s))) {
          throw new FormError(`Pilihan untuk "${f.label}" tidak dikenal.`, f.id);
        }
        // Urutkan sesuai urutan pilihan di form, buang duplikat.
        answers[f.id] = f.options.filter((o) => list.includes(o));
        break;
      }
      case "date": {
        const s = str(value);
        if (!s) { kosong(); break; }
        const d = new Date(s + "T00:00:00Z");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
          throw new FormError(`Tanggal untuk "${f.label}" tidak valid.`, f.id);
        }
        answers[f.id] = s;
        break;
      }
      case "signature": {
        if (!value) { kosong(`Tanda tangan untuk "${f.label}" belum dibuat.`); break; }
        const image = decodeSignature(value);
        if (!image) throw new FormError(`Tanda tangan untuk "${f.label}" tidak terbaca. Coba ulangi.`, f.id);
        answers[f.id] = true;
        signatures.push({ fieldId: f.id, image });
        break;
      }
    }
  }

  return { answers, signatures };
}

/** Jawaban sebagai teks biasa — untuk CSV dan tampilan ringkas. */
export function answerText(field, value) {
  if (value == null || value === "" || value === false) return "";
  if (field.type === "signature") return "Ada";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}
