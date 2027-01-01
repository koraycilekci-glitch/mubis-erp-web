// butunluk.js — SHA256 manifestosu uretir (yardimci acilista karsilastirir).
// Kullanim: node butunluk.js <KLASOR> <dosya1> [dosya2 ...]
// Listelenen dosyalardan biri eksikse HATA verir (kurulum yarida kalmis demektir).
const fs = require("fs"), path = require("path"), crypto = require("crypto")
const [kok, ...dosyalar] = process.argv.slice(2)
if (!kok || !dosyalar.length) { console.error("Kullanim: node butunluk.js <KLASOR> <dosya1> [dosya2 ...]"); process.exit(1) }
const manifest = {}
let sorun = false
for (const ad of dosyalar) {
  const yol = path.join(kok, ad)
  if (!fs.existsSync(yol)) { console.error("EKSIK:", yol); sorun = true; continue }
  manifest[ad] = crypto.createHash("sha256").update(fs.readFileSync(yol)).digest("hex").toUpperCase()
  console.log(ad, "->", manifest[ad].slice(0, 16) + "...")
}
if (sorun) { console.error("Bazi dosyalar eksik — manifest yazilmadi."); process.exit(1) }
const cikti = path.join(kok, "butunluk.json")
fs.writeFileSync(cikti, JSON.stringify(manifest, null, 2))
console.log("Yazildi:", cikti)
