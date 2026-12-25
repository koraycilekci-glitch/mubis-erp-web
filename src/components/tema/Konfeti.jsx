import { memo, useState } from 'react'

// Özel Günler Tema Sistemi — Konfeti animasyonu
// YALNIZCA 31 Aralık ve 1 Ocak günlerinde (ve tema ayarında konfeti açıksa)
// çağıran bileşen tarafından render edilir. Tüm ekranın üzerine düşen renkli
// kağıt parçaları; tıklamayı engellemez.
function rastgele(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

const RENKLER = ['#fbbf24', '#fde68a', '#7dd3fc', '#38bdf8', '#f87171', '#ffffff', '#f59e0b', '#a5b4fc']

function Konfeti({ adet = 80, ton = 'altin' }) {
  const [parcalar] = useState(() => {
    const kucukEkran = typeof window !== 'undefined' && window.innerWidth < 640
    const n = kucukEkran ? Math.round(adet * 0.55) : adet
    const r = rastgele(3131)
    const palet = ton === 'kirmizi' ? ['#fecaca', '#ef4444', '#ffffff', '#fde68a', '#fca5a5'] : RENKLER
    const liste = []
    for (let i = 0; i < n; i++) {
      const tur = r()
      liste.push({
        id: i,
        left: +(r() * 100).toFixed(2),
        renk: palet[Math.floor(r() * palet.length)],
        sure: +(5 + r() * 5.5).toFixed(2),
        gecikme: +(-r() * 12).toFixed(2),
        savrulma: +((r() * 2 - 1) * 140).toFixed(0),
        tur: tur < 0.55 ? 'serit' : tur < 0.85 ? 'kare' : 'daire',
        genislik: tur < 0.55 ? 4 : 6 + r() * 5,
        yukseklik: tur < 0.55 ? 12 + r() * 10 : tur < 0.85 ? 6 + r() * 4 : 5 + r() * 3
      })
    }
    return liste
  })

  return (
    <div
      aria-hidden="true"
      data-tema-katmani="konfeti"
      className="tema-hareketli pointer-events-none fixed inset-0 z-[46] overflow-hidden select-none"
      style={{ contain: 'strict' }}
    >
      {parcalar.map(p => (
        <span
          key={p.id}
          className="tema-konfeti"
          style={{
            left: `${p.left}%`,
            width: p.genislik,
            height: p.yukseklik,
            backgroundColor: p.renk,
            borderRadius: p.tur === 'daire' ? '9999px' : p.tur === 'serit' ? '1px' : '2px',
            animationDuration: `${p.sure}s`,
            animationDelay: `${p.gecikme}s`,
            '--konf-savrulma': `${p.savrulma}px`,
            boxShadow: '0 0 4px rgba(255,255,255,0.18)'
          }}
        />
      ))}
    </div>
  )
}

export default memo(Konfeti)
