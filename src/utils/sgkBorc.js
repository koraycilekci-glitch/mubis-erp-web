// SGK borç kaydı düzeltmesi (2.8.483).
// Eski VPS yardımcısı SGK'nın iç içe tablolarında aynı borç satırını birden
// fazla kez okuyup toplamı 2-3 katına çıkarıyordu (ör. 130.351,68 -> 260.039,59)
// ve kalemlerin sonuna dönemi boş bir kopya satır ekliyordu. VPS tarafı
// düzeltildi; bu fonksiyon buluttaki eski/bozuk kayıtları okurken de doğru
// tutarı göstermek için kullanılır.
export function sgkBorcKaydiDuzelt(kayit) {
  if (!kayit) return kayit
  const kalemler = Array.isArray(kayit.kalemler) ? kayit.kalemler : []
  const kopyaSatir = kalemler.some(k => k && (k.donem == null || String(k.donem).trim() === '') && (Number(k.borc) || 0) !== 0)
  if (!kopyaSatir) return kayit
  const temizKalemler = kalemler.filter(k => !(k && (k.donem == null || String(k.donem).trim() === '') && (Number(k.borc) || 0) !== 0))
  const yuvarla = (v) => Math.round((Number(v) || 0) * 100) / 100
  // Dönemli satırlardaki pozitif borçlar SGK'nın "Sadece Borçlar Toplamı"dır;
  // eski dönemlerin küçük negatif/düzeltme satırları toplama dahil edilmez.
  const sadeceBorclar = yuvarla(temizKalemler.filter(k => (Number(k.borc) || 0) > 0).reduce((a, k) => a + (Number(k.borc) || 0), 0))
  const gz = yuvarla(temizKalemler.reduce((a, k) => a + (Number(k.gz) || 0), 0))
  return {
    ...kayit,
    kalemler: temizKalemler,
    toplam: yuvarla(sadeceBorclar + gz),
    sadeceBorclar,
    gz,
    duzeltildi: true
  }
}
