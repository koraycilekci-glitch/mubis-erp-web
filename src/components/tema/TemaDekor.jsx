import { memo } from 'react'

// Özel Günler Tema Sistemi — ortak dekor parçaları
// (banner arka plan süsleri; hiçbiri tıklamayı engellemez, hepsi aria-hidden)

// Kırmızı-beyaz bayrak şeridi + ay-yıldız (23 Nisan, 19 Mayıs, 30 Ağustos, 29 Ekim)
export const AyYildizSeridi = memo(function AyYildizSeridi({ ton = 'kirmizi' }) {
  return (
    <>
      <div className="tema-hareketli pointer-events-none absolute inset-x-0 top-0 h-1.5 overflow-hidden">
        <div
          className="tema-bayrak-dalga h-full w-full"
          style={{ background: 'repeating-linear-gradient(90deg, #dc2626 0 30px, #f8fafc 30px 60px)', opacity: 0.9 }}
        />
      </div>
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        className="pointer-events-none absolute right-4 top-3 w-10 h-10 md:w-12 md:h-12 opacity-90 drop-shadow-[0_2px_6px_rgba(0,0,0,0.4)]"
      >
        <circle cx="32" cy="32" r="30" fill="#dc2626" />
        <path d="M36 16 A 17 17 0 1 0 36 48 A 13.5 13.5 0 1 1 36 16 Z" fill="#ffffff" />
        <path d="M45 27.2 L 47.6 33 L 53.8 33.6 L 49.1 37.7 L 50.5 43.8 L 45 40.6 L 39.5 43.8 L 40.9 37.7 L 36.2 33.6 L 42.4 33 Z" fill="#ffffff" />
      </svg>
    </>
  )
})

// Kar tepeleri + çam siluetleri (banner alt kenarı). Renk tonu `buz` ile uyumlu.
export const KarTepeleri = memo(function KarTepeleri({ opaklik = 1 }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 150"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-[26%] select-none"
      style={{ opacity: opaklik }}
    >
      {/* uzak tepe */}
      <path d="M0 112 C 140 70, 250 104, 380 86 C 520 66, 640 112, 780 96 C 920 80, 1060 112, 1200 84 L1200 150 L0 150 Z" fill="rgba(125,211,252,0.16)" />
      {/* çam siluetleri (sol) */}
      <g fill="rgba(8,47,73,0.55)">
        <polygon points="58,124 82,66 106,124" />
        <polygon points="82,132 112,58 142,132" />
        <polygon points="128,124 148,80 168,124" />
        <polygon points="1010,120 1034,70 1058,120" />
        <polygon points="1042,128 1074,58 1106,128" />
        <polygon points="1094,122 1114,82 1134,122" />
      </g>
      {/* kar başlıkları */}
      <g fill="rgba(224,242,254,0.75)">
        <polygon points="112,58 105,74 119,74" />
        <polygon points="1074,58 1065,76 1083,76" />
        <polygon points="82,66 76,80 88,80" />
        <polygon points="1034,70 1028,83 1040,83" />
      </g>
      {/* yakın kar tepesi */}
      <path d="M0 134 C 170 104, 330 132, 500 116 C 680 100, 830 134, 1000 116 C 1100 106, 1170 120, 1200 112 L1200 150 L0 150 Z" fill="rgba(224,242,254,0.32)" />
    </svg>
  )
})

// Altın ışık huzmesi (banner üstünde yumuşak ışık yelpazesi)
export const AltinIsikHuzmesi = memo(function AltinIsikHuzmesi({ renk = 'rgba(253, 224, 71, 0.18)' }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
      style={{ background: `radial-gradient(ellipse 55% 90% at 85% 0%, ${renk}, transparent 62%), radial-gradient(ellipse 45% 70% at 8% 100%, rgba(125,211,252,0.10), transparent 60%)` }}
    />
  )
})
