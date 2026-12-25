# SGK / Vergi Sorgulamalar — Borcu Yok & Mükellefiyet

## Ne yapıldı
Menü: **SGK / Vergi Sorgulamalar** (admin + personel + müşteri portalı)
- `e-Haciz (Araç/Banka)` → `/admin/sgk-vergi-sorgulamalar/ehaciz`
- `Borcu Yok (SGK/Vergi)` → `/admin/sgk-vergi-sorgulamalar/borcu-yok` (SGK + Vergi + Mükellefiyet sekmeleri)
- `Mükellefiyet (Vergi)` → `/admin/sgk-vergi-sorgulamalar/mukellefiyet`

Admin/personel ekranı: soldan müşteri seçimi, sağda belge paneli.
Müşteri portalı: `SGK / Vergi Belgeleri` sekmesi (yalnızca kendi kayıtları).

### SGK e-Borcu Yoktur
- İşyeri (müşteri kartındaki SGK işyerleri), E-Borcu Yoktur işlemi (9 seçenek),
  döküm tipi (Barkodlu/Barkodsuz Döküm · Barkodlu · Barkodsuz).
- "Belgeyi İndir" → VPS SGK İşveren Sistemi'ne girer, PDF'i indirir, arşive kaydeder.

### Vergi Borcu Yok / Mükellefiyet (DVS dilekçe)
- "Yeni Talep" penceresi: T.C. kimlik (otomatik), Dilekçenin Verileceği Kurum,
  Yazı Talep Nedeni, e-posta (müşteri kartındaki adres, boşsa varsayılan).
- "Talep Oluştur" → DVS'ye otomatik girilir, form doldurulur, talep açılır.
  Uyarı: "Belge, belirttiğiniz e-posta adresine en kısa sürede gönderilecektir."
- "Yenile" → DVS listesi (Dilekçe Adı · Onay Tarihi · e-Posta · Onay Durumu) çekilir.
- Her satırda: Görüntüle (göz), İndir, WhatsApp, E-posta. WhatsApp'ta telefon,
  e-postada adres sorulur.

## Dosyalar
- `supabase/migrations/20261208100000_borcu_yok_talepleri.sql`
- `src/services/borcuYokService.js`
- `src/components/BorcuYokIcerik.jsx`
- `src/pages/SgkVergiSorgulamalar.jsx`
- `src/App.jsx`, `src/components/AdminSidebar.jsx`, `src/pages/ClientPortal.jsx`
- `functions/api/borcu-yok-belge-kaydet.js`
- `functions/api/yardimci/[[path]].js` (kimlik enjeksiyonu: admin/personel + müşteri)
- `gib-yardimci-sunucu/borcu-yok.js` (DVS dilekçe + SGK e-Borcu Yoktur otomasyonu)
- `gib-yardimci-sunucu/index.js` (yeni işler: `sgk-borcu-yoktur-indir`,
  `dvs-dilekce-talep`, `dvs-dilekce-listele`, `dvs-dilekce-indir`)

## Yayın sonrası 2 adım (kritik)
1. **Supabase migration**: `supabase/migrations/20261208100000_borcu_yok_talepleri.sql`
   dosyasını Supabase SQL Editor'de çalıştırın. Tablo olmadan panel
   "Talepler alınamadı: relation does not exist" uyarısı verir.
2. **VPS yardımcı sunucusu**: `gib-yardimci-sunucu/index.js` ve
   `gib-yardimci-sunucu/borcu-yok.js` dosyalarını VPS'e kopyalayıp
   `mubis-yardimci` servisini yeniden başlatın. (Cloudflare Pages deploy'u
   yalnızca web + functions'ı yayınlar.)

## Test
- Admin > SGK / Vergi Sorgulamalar > Borcu Yok: müşteri seç, SGK sekmesinde
  işyeri/işlem/döküm seç → Belgeyi İndir. Vergi sekmesinde Yeni Talep → Talep Oluştur.
- Portal > SGK / Vergi Belgeleri: yalnızca kendi belgeleri görünür.
