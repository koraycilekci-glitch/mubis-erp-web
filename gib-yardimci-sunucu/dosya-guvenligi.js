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
  // 2.8.5xx: Kaynak, kopyalama sırasında değişebiliyor (bulut klasörü yerinde
  // açılıyor, antivirüs dokunuyor, indirme geç bitiyor). Eskiden "Belge içerik
  // doğrulaması başarısız" hatası verilip dosya atlanıyordu (örn. 26/32).
  // Artık kaynak sabitlenene kadar birkaç kez baştan denenir.
  let sonHata = null;
  for (let tur = 1; tur <= 6; tur++) {
    const gecici = hedef + ".mubis-" + process.pid + "-" + crypto.randomBytes(6).toString("hex") + ".tmp";
    try {
      const kaynakOzet = dosyaOzeti(kaynak);
      const mevcut = hedefOzeti(hedef);
      if (mevcut) {
        ozetleriDogrula(kaynakOzet, mevcut);
        return { hedef, zatenVar: true };
      }
      fs.mkdirSync(path.dirname(hedef), { recursive: true });
      kopyalaDeneme(kaynak, gecici);
      ozetleriDogrula(kaynakOzet, dosyaOzeti(gecici));
      // Kaynak kopyalama boyunca değişmiş olabilir; son hâliyle eşleşmeli.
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
    } catch (e) {
      sonHata = e;
      try { if (fs.existsSync(gecici)) fs.unlinkSync(gecici); } catch { /* yoksay */ }
      if (tur < 6) sabitBekle(400 * tur);
    } finally {
      try { if (fs.existsSync(gecici)) fs.unlinkSync(gecici); } catch { /* yoksay */ }
    }
  }
  throw sonHata || new Error("Arşive kopyalama tamamlanamadı.");
}

function belgeImzasiGecerli(buffer, ad = "") {
  if (!buffer || buffer.length < 4) return false;
  const uzanti = String(ad || "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
  const ilk = buffer.subarray(0, 8).toString("latin1");
  if (uzanti === "pdf") return ilk.startsWith("%PDF-");
  if (uzanti === "zip" || uzanti === "xlsx" || uzanti === "docx") return ilk.startsWith("PK");
  if (uzanti === "xml" || uzanti === "html" || uzanti === "htm") {
    const metin = buffer.subarray(0, 400).toString("utf8").replace(/^\uFEFF/, "").trimStart();
    return metin.startsWith("<");
  }
  return true;
}

async function indirVeDogrula(url, beklenen = {}) {
  let sonHata;
  let sonGecerli = null;
  const beklenenBoyut = Number(beklenen.boyut) || 0;
  for (let deneme = 1; deneme <= 3; deneme++) {
    const controller = new AbortController();
    const zaman = setTimeout(() => controller.abort(), 60000);
    try {
      // Ayni adresin onbellekteki eski/yarim kopyasini getirmemesi icin
      // yeniden denemelerde adrese zaman damgasi eklenir.
      const adres = deneme === 1
        ? url
        : url + (url.includes("?") ? "&" : "?") + "_mubis=" + Date.now();
      const yanit = await fetch(adres, { signal: controller.signal, cache: "no-store" });
      if (!yanit.ok) {
        const hata = new Error("HTTP " + yanit.status);
        hata.tekrarDenenebilir = yanit.status === 408 || yanit.status === 429 || yanit.status >= 500;
        throw hata;
      }
      // Sunucunun bildirdigi uzunluk: govde bu kadarsa indirme KESILMEMIS demektir.
      const sunucuBoyutu = Number(yanit.headers.get("content-length") || 0);
      const buffer = Buffer.from(await yanit.arrayBuffer());
      if (!buffer.length) throw new Error("Belge bo\u015F indi.");
      if (sunucuBoyutu > 0 && buffer.length !== sunucuBoyutu) {
        throw new Error("Belge kesik indi (" + buffer.length + "/" + sunucuBoyutu + " bayt).");
      }
      if (beklenenBoyut > 0 && buffer.length !== beklenenBoyut) {
        // 2.8.406: Boyut uyu\u015Fmazl\u0131\u011F\u0131 her zaman bozuk indirme demek
        // de\u011Fildir: Luca ayn\u0131 belgeyi yeniden \u00FCretti\u011Finde PDF birka\u00E7
        // bayt farkl\u0131 olabiliyor ve kay\u0131ttaki boyut eski kal\u0131yor. Govde
        // sunucunun bildirdi\u011Fi uzunlukla tamamsa ve dosya imzas\u0131
        // ge\u00E7erliyse belge kabul edilir (uyar\u0131 loglan\u0131r); aksi halde
        // tekrar denenir.
        sonHata = new Error("Belge boyutu kaynakla uyu\u015Fmuyor.");
        if (belgeImzasiGecerli(buffer, beklenen.ad)) sonGecerli = buffer;
        throw sonHata;
      }
      return buffer;
    } catch (e) {
      sonHata = e.code === "ABORT_ERR" ? new Error("Belge indirme zaman a\u015F\u0131m\u0131na u\u011Frad\u0131.") : e;
      if (deneme === 3 || e.tekrarDenenebilir === false) break;
      await new Promise((resolve) => setTimeout(resolve, deneme * 500));
    } finally {
      clearTimeout(zaman);
    }
  }
  if (sonGecerli) {
    console.log("[dosya-guvenligi] boyut kay\u0131ttan farkl\u0131 ama belge tam ve ge\u00E7erli; kabul edildi:", beklenen.ad || "", "kay\u0131t:", beklenenBoyut, "ger\u00E7ek:", sonGecerli.length);
    return sonGecerli;
  }
  throw sonHata;
}

module.exports = { dosyaOzeti, ozetleriDogrula, arsiveGuvenliKopyala, indirVeDogrula };
