const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// GİB'ten indirilen belgeler kopyalanmaya çalışıldığı sırada kısa süreliğine
// değişebiliyor (yazımın geç bitmesi, Google Drive'ın klasörü yerinde açması,
// antivirüs taraması). Eskiden ilk değişimde hata fırlatılıp belge tamamen
// atlanıyordu. Artık dosya sabitleşene kadar kısa aralarla yeniden denenir ve
// yalnızca deneme limiti biterse hata verilir.
const SABITLEME_DENEME = Number(process.env.MUBIS_DOSYA_DENEME || 40);
const SABITLEME_BEKLEME_MS = Number(process.env.MUBIS_DOSYA_BEKLEME_MS || 250);

function sabitBekle(ms) {
  const sure = Math.max(0, Math.min(5000, Math.round(ms) || 0));
  if (!sure) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, sure);
  } catch (e) {
    const bitis = Date.now() + sure;
    while (Date.now() < bitis) {
      // bloklayıcı bekleme (yardımcı tek işçiyle çalışır, gecikme zararsızdır)
    }
  }
}

function geciciHataMu(hata) {
  const kod = String((hata && hata.code) || "");
  const mesaj = String((hata && hata.message) || hata || "");
  if (["ENOENT", "EBUSY", "EPERM", "EAGAIN", "EACCES", "ENOTDIR", "ESTALE", "ENOSPC", "EIO"].includes(kod)) return true;
  return /yaz\u0131l\u0131yor|bo\u015F belge/i.test(mesaj);
}

function dosyaOzeti(yol, secenekler = {}) {
  const denemeLimiti = Math.max(1, Number(secenekler.denemeLimiti) || SABITLEME_DENEME);
  const bekleme = Math.max(0, Number(secenekler.beklemeMs) || SABITLEME_BEKLEME_MS);
  let sonHata = null;
  for (let deneme = 1; deneme <= denemeLimiti; deneme++) {
    try {
      const once = fs.statSync(yol);
      if (!once.isFile()) throw new Error("Belge bulunamadi.");
      if (!once.size) throw new Error("Bo\u015F belge dosyas\u0131 h\u00E2l\u00E2 yaz\u0131l\u0131yor.");
      const veri = fs.readFileSync(yol);
      const sonra = fs.statSync(yol);
      if (once.size !== sonra.size || once.mtimeMs !== sonra.mtimeMs) {
        throw new Error("Belge h\u00E2l\u00E2 yaz\u0131l\u0131yor; tamamlanmadan kopyalanmad\u0131.");
      }
      // Okuma bitti; kısa bir aradan sonra da sabitse belge tamamlanmış sayılır.
      sabitBekle(Math.min(80, bekleme));
      const kontrol = fs.statSync(yol);
      if (kontrol.size !== sonra.size || kontrol.mtimeMs !== sonra.mtimeMs) {
        throw new Error("Belge h\u00E2l\u00E2 yaz\u0131l\u0131yor; tamamlanmadan kopyalanmad\u0131.");
      }
      return { boyut: veri.length, sha256: crypto.createHash("sha256").update(veri).digest("hex") };
    } catch (hata) {
      sonHata = hata;
      if (!geciciHataMu(hata)) throw hata;
      if (deneme < denemeLimiti) sabitBekle(bekleme);
    }
  }
  throw sonHata || new Error("Belge okunamad\u0131.");
}

function ozetleriDogrula(bir, diger) {
  if (bir.boyut !== diger.boyut || bir.sha256 !== diger.sha256) throw new Error("Belge içerik doğrulaması başarısız.");
}

// Hedef okunabiliyor ve sabitse özetini döndürür; yoksa ya da bulut sınıfı
// henüz indirilmiyor/yerinde açıyorsa null döndürür (kopyalama denenir).
function hedefOzeti(yol) {
  try {
    return dosyaOzeti(yol, { denemeLimiti: 4, beklemeMs: 150 });
  } catch (e) {
    return null;
  }
}

function kopyalaDeneme(kaynak, gecici) {
  let sonHata = null;
  for (let deneme = 1; deneme <= 6; deneme++) {
    try {
      if (fs.existsSync(gecici)) fs.unlinkSync(gecici);
      fs.copyFileSync(kaynak, gecici, fs.constants.COPYFILE_EXCL);
      return;
    } catch (hata) {
      sonHata = hata;
      sabitBekle(deneme * 250);
    }
  }
  throw sonHata;
}

function arsiveGuvenliKopyala(kaynak, hedef) {
  const kaynakOzet = dosyaOzeti(kaynak);
  const mevcut = hedefOzeti(hedef);
  if (mevcut) {
    ozetleriDogrula(kaynakOzet, mevcut);
    return { hedef, zatenVar: true };
  }
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  const gecici = path.join(path.dirname(hedef), `.${path.basename(hedef)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    kopyalaDeneme(kaynak, gecici);
    ozetleriDogrula(kaynakOzet, dosyaOzeti(gecici));
    ozetleriDogrula(kaynakOzet, dosyaOzeti(kaynak));
    let sonAd = null;
    for (let deneme = 1; deneme <= 6; deneme++) {
      try {
        fs.renameSync(gecici, hedef);
        sonAd = null;
        break;
      } catch (e) {
        sonAd = e;
        // Hedef bu arada oluştuysa ve aynıysa işlem zaten tamamdır.
        const olusan = hedefOzeti(hedef);
        if (olusan) {
          ozetleriDogrula(kaynakOzet, olusan);
          sonAd = null;
          break;
        }
        if (!fs.existsSync(gecici)) {
          // Adlandırma hedefi yuttuysa belge arşivdedir.
          if (fs.existsSync(hedef)) {
            sonAd = null;
            break;
          }
          throw e;
        }
        sabitBekle(deneme * 250);
      }
    }
    if (sonAd) throw sonAd;
    return { hedef, zatenVar: false };
  } finally {
    try {
      if (fs.existsSync(gecici)) fs.unlinkSync(gecici);
    } catch (e) {
      // temizlik başarısızlığı kopyalamayı geçersiz kılmaz
    }
  }
}

async function indirVeDogrula(url, beklenen = {}) {
  let sonHata;
  for (let deneme = 1; deneme <= 3; deneme++) {
    const controller = new AbortController();
    const zaman = setTimeout(() => controller.abort(), 60000);
    try {
      const yanit = await fetch(url, { signal: controller.signal });
      if (!yanit.ok) {
        const hata = new Error("HTTP " + yanit.status);
        hata.tekrarDenenebilir = yanit.status === 408 || yanit.status === 429 || yanit.status >= 500;
        throw hata;
      }
      const buffer = Buffer.from(await yanit.arrayBuffer());
      if (Number.isFinite(Number(beklenen.boyut)) && Number(beklenen.boyut) > 0 && buffer.length !== Number(beklenen.boyut)) throw new Error("Belge boyutu kaynakla uyuşmuyor.");
      return buffer;
    } catch (e) {
      sonHata = e;
      if (deneme === 3 || e.tekrarDenenebilir === false) break;
      await new Promise((resolve) => setTimeout(resolve, deneme * 500));
    } finally {
      clearTimeout(zaman);
    }
  }
  throw sonHata;
}

module.exports = { dosyaOzeti, ozetleriDogrula, arsiveGuvenliKopyala, indirVeDogrula };
