/* ============================================================
   Akun admin — ganti password dari panel.
   ============================================================ */
import { Router } from "express";
import { requireAuth, checkPassword, passwordProblem, setAdminPassword, issueSession } from "../auth.js";

const router = Router();
router.use(requireAuth);

router.post("/password", async (req, res) => {
  const current = String(req.body?.current ?? "");
  const next = String(req.body?.next ?? "");
  const tolak = (error, field) => res.status(400).json({ error, field });

  if (!current) return tolak("Password saat ini wajib diisi.", "current");
  if (!(await checkPassword(current))) return tolak("Password saat ini salah.", "current");

  const masalah = passwordProblem(next);
  if (masalah) return tolak(masalah, "next");
  if (next === current) return tolak("Password baru harus berbeda dari password saat ini.", "next");

  await setAdminPassword(next);
  // Perangkat lain otomatis keluar (versi sesi naik); perangkat ini tetap masuk
  // dengan cookie baru.
  issueSession(res, req.user?.name);
  res.json({ ok: true });
});

export default router;
