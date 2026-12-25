import { memo, useId } from 'react'

// Özel Günler Tema Sistemi — Noel Baba şapkası (MUBİS kalem karakteri için)
// Yalnızca SVG: kırmızı külah + beyaz kürk bant + ponpon. Kalem maskotunun
// (mascot-kalem.png) üst kısmına göre konumlanır (ölçüm: üst bant x≈%53, y≈%2).
// `sallan` true ise mascot'un nefes animasyonuyla uyumlu hafif salınım yapar.
// Gradyan kimlikleri her örnekte benzersizdir (aynı sayfada birden fazla şapka
// olabildiğinden sabit id çakışması gradyanın kaybolmasına yol açıyordu).
function YilbasiSapka({ className = '', style = {}, sallan = true }) {
  const uid = useId().replace(/:/g, '')
  const govde = `temaSapkaGovde${uid}`
  const kurk = `temaSapkaKurk${uid}`
  const ponpon = `temaSapkaPonpon${uid}`
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none select-none ${sallan ? 'tema-hareketli' : ''} ${className}`}
      style={{ lineHeight: 0, ...style }}
    >
      <span className={`block w-full h-full ${sallan ? 'tema-sapka-sallanma' : ''}`}>
        <svg viewBox="0 0 110 92" className="w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={govde} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#991b1b" />
              <stop offset="40%" stopColor="#dc2626" />
              <stop offset="74%" stopColor="#ef4444" />
              <stop offset="100%" stopColor="#b91c1c" />
            </linearGradient>
            <linearGradient id={kurk} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="55%" stopColor="#f1f5f9" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <radialGradient id={ponpon} cx="38%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="60%" stopColor="#f1f5f9" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </radialGradient>
          </defs>
          {/* Külah: soldan yükselip sağa doğru kıvrılan uç */}
          <path
            d="M18 62 C 20 36, 40 12, 66 7 C 78 5, 90 11, 97 24 C 88 22, 80 25, 70 34 C 57 43, 49 51, 45 66 Z"
            fill={`url(#${govde})`}
          />
          {/* Kıvrım gölgesi (uç altı) */}
          <path
            d="M70 34 C 80 25, 88 22, 97 24 C 90 12, 80 6, 68 8 C 76 15, 76 25, 70 34 Z"
            fill="#7f1d1d"
            opacity="0.35"
          />
          {/* Parlama */}
          <path
            d="M27 52 C 30 36, 42 20, 58 13 C 50 22, 44 36, 42 56 Z"
            fill="#ffffff"
            opacity="0.18"
          />
          {/* Kürk bant */}
          <path
            d="M10 60 C 28 50, 64 50, 90 59 C 97 61, 99 69, 93 74 C 70 83, 32 83, 9 74 C 3 70, 4 62, 10 60 Z"
            fill={`url(#${kurk})`}
          />
          {/* Kürk bant tarak izleri */}
          <g stroke="#cbd5e1" strokeWidth="1.4" strokeLinecap="round" opacity="0.75">
            <path d="M22 62.5 C 20 66, 20 69, 22 72" fill="none" />
            <path d="M34 59.5 C 32 64, 32 69, 34 74" fill="none" />
            <path d="M47 58 C 45 63, 45 69, 47 76" fill="none" />
            <path d="M60 58 C 58 63, 58 69, 60 76" fill="none" />
            <path d="M73 59.5 C 72 64, 72 69, 73 74" fill="none" />
            <path d="M84 62 C 84 66, 84 69, 83 72" fill="none" />
          </g>
          {/* Ponpon (külah ucunda, kıvrımın hemen yanında) */}
          <circle cx="96" cy="26" r="8.5" fill={`url(#${ponpon})`} />
          <circle cx="93.5" cy="23.5" r="2.6" fill="#ffffff" opacity="0.85" />
        </svg>
      </span>
    </span>
  )
}

export default memo(YilbasiSapka)
