import { memo } from 'react'
import { useTema } from './TemaSarmalayici'
import AltinParilti from './AltinParilti'
import HavaiFisek from './HavaiFisek'
import YilbasiSapka from './YilbasiSapka'
import { AyYildizSeridi, KarTepeleri, AltinIsikHuzmesi } from './TemaDekor'

// Özel Günler Tema Sistemi — WEB SİTESİ (ana sayfa / herkese açık sayfalar)
// Tema aktif değilse tüm parçalar null döner; mevcut tasarım hiç değişmez.

// Üst duyuru şeridi: sitenin en üstünde ince, kurumsal kutlama bandı
export const TemaDuyuruSeridi = memo(function TemaDuyuruSeridi() {
  const tema = useTema()
  if (!tema.aktif) return null
  const { k, ton } = tema
  return (
    <div
      className="relative z-30 overflow-hidden border-b"
      style={{ background: ton.banner, borderColor: ton.cerceve }}
    >
      <div className="tema-hareketli pointer-events-none absolute inset-0 opacity-70" style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.08), transparent)' }} />
      <div className="relative max-w-7xl mx-auto px-4 py-2 flex items-center justify-center gap-2 text-center">
        <span className="text-base leading-none" aria-hidden="true">{k.ikon}</span>
        <span className="text-[12px] sm:text-sm font-medium text-white/95 tracking-wide">
          <span className="font-bold" style={{ color: ton.parlak }}>{k.kisa}</span>
          <span className="mx-2 opacity-50">•</span>
          {k.mesaj}
        </span>
      </div>
    </div>
  )
})

// Hero alanının üzerine bindirilen katman (çağıran: <div className="relative"> içinde section'dan sonra)
export const TemaHeroOverlay = memo(function TemaHeroOverlay() {
  const tema = useTema()
  if (!tema.aktif) return null
  const { k, ton, tonAdi, efektler, yil, ayar } = tema
  return (
    <div aria-hidden="false" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      <AltinIsikHuzmesi renk={tonAdi === 'kirmizi' ? 'rgba(248,113,113,0.20)' : tonAdi === 'siyah' ? 'rgba(226,232,240,0.12)' : 'rgba(253,224,71,0.20)'} />
      {efektler.parilti && <AltinParilti renk={ton.parlak} adet={16} />}
      {efektler.bayrak && <AyYildizSeridi ton={tonAdi} />}
      {efektler.fisek && <HavaiFisek ton={tonAdi} yil={null} />}

      {/* Büyük altın yıl yazısı (yalnızca yıl tanımlı temalarda, ör. 2027) */}
      {yil != null && (
        <span
          className="tema-hareketli tema-altin-yazi absolute right-[5%] top-[6%] hidden lg:block font-black italic tracking-tight"
          style={{ fontSize: 'clamp(72px, 9.5vw, 150px)', lineHeight: 1, fontFamily: 'Georgia, "Times New Roman", serif', opacity: 0.95 }}
        >
          {yil}
        </span>
      )}

      {/* Kutlama yazısı: sol üstte, mevcut başlığın üstünde durmaması için sağ-alt bölgeye ince şerit */}
      <div className="absolute right-[6%] top-[38%] hidden xl:flex items-center gap-2 rounded-full px-4 py-1.5 border backdrop-blur-sm"
        style={{ borderColor: ton.cerceve, background: 'rgba(7,26,58,0.55)' }}>
        <span style={{ color: ton.parlak }}>{k.ikon}</span>
        <span className="text-sm font-semibold" style={{ color: ton.parlak }}>{k.selamlama}</span>
        <span className="text-xs text-white/80">{k.altYazi}</span>
      </div>

      {/* Kar tepeleri (hero içeriğinin okunabilirliğini bozmamak için hafif) */}
      <KaplanmisKar tonAdi={tonAdi} />
      {efektler.kar && <KarTepeleri opaklik={0.55} />}

      {/* Kalem maskotu + yılbaşı şapkası */}
      <span className="absolute right-[3%] bottom-0 hidden lg:block w-[132px] xl:w-[172px] aspect-square">
        <img src="/mascot-kalem.png" alt="" draggable="false" className="absolute inset-0 w-full h-full object-contain drop-shadow-[0_14px_24px_rgba(0,0,0,0.45)]" />
        {efektler.sapka && <YilbasiSapka style={{ position: 'absolute', left: '36%', top: '-15%', width: '34%' }} />}
      </span>
    </div>
  )
})

// Yılbaşı temasında hero zemini buz mavisi/altın parıltıyla hafifçe aydınlanır.
// (Yalnızca hafif bir ışık katmanı; lacivert zemin korunur.)
function KaplanmisKar({ tonAdi }) {
  if (tonAdi === 'kirmizi') {
    return <div className="absolute inset-x-0 bottom-0 h-[36%]" style={{ background: 'linear-gradient(180deg, transparent, rgba(127,29,29,0.35))' }} />
  }
  if (tonAdi === 'siyah') return null
  return <div className="absolute inset-x-0 bottom-0 h-[42%]" style={{ background: 'linear-gradient(180deg, transparent, rgba(125,211,252,0.10) 55%, rgba(224,242,254,0.16))' }} />
}

// Hero'daki "Yeni Nesil ERP Sistemi" rozetinin tema aktifken yılbaşı sürümü.
// Home.jsx rozeti tema aktifken bununla değiştirir.
export const TemaHeroRozet = memo(function TemaHeroRozet() {
  const tema = useTema()
  if (!tema.aktif) return null
  const { k, ton, yil } = tema
  return (
    <div
      className="inline-flex items-center gap-2 rounded-full px-4 py-2 mb-7 border backdrop-blur-sm"
      style={{ borderColor: ton.cerceve, background: 'rgba(7,26,58,0.60)' }}
    >
      <span className="text-base leading-none" aria-hidden="true">{k.ikon}</span>
      <span className="text-sm font-semibold tracking-wide" style={{ color: ton.parlak }}>
        {yil != null ? `${yil} ${k.kisa}` : k.kisa}
      </span>
      <span className="hidden sm:inline text-sm text-blue-100/90">— {k.altYazi}</span>
    </div>
  )
})
