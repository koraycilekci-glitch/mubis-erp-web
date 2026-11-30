const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function dosyaOzeti(yol) {
  const once = fs.statSync(yol);
  if (!once.isFile()) throw new Error("Belge bulunamadi.");
  const veri = fs.readFileSync(yol);
  const sonra = fs.statSync(yol);
  if (once.size !== sonra.size || once.mtimeMs !== sonra.mtimeMs) throw new Error("Belge hâlâ yazılıyor; tamamlanmadan kopyalanmadı.");
  return { boyut: veri.length, sha256: crypto.createHash("sha256").update(veri).digest("hex") };
}

function ozetleriDogrula(bir, diger) {
  if (bir.boyut !== diger.boyut || bir.sha256 !== diger.sha256) throw new Error("Belge içerik doğrulaması başarısız.");
}

function arsiveGuvenliKopyala(kaynak, hedef) {
  const kaynakOzet = dosyaOzeti(kaynak);
  if (fs.existsSync(hedef)) {
    ozetleriDogrula(kaynakOzet, dosyaOzeti(hedef));
    return { hedef, zatenVar: true };
  }
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  const gecici = path.join(path.dirname(hedef), `.${path.basename(hedef)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    fs.copyFileSync(kaynak, gecici, fs.constants.COPYFILE_EXCL);
    ozetleriDogrula(kaynakOzet, dosyaOzeti(gecici));
    ozetleriDogrula(kaynakOzet, dosyaOzeti(kaynak));
    try {
      fs.renameSync(gecici, hedef);
    } catch (e) {
      if (!fs.existsSync(hedef)) throw e;
      ozetleriDogrula(kaynakOzet, dosyaOzeti(hedef));
    }
    return { hedef, zatenVar: false };
  } finally {
    if (fs.existsSync(gecici)) fs.unlinkSync(gecici);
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
