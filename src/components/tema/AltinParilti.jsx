import { memo, useState } from 'react'

// Özel Günler Tema Sistemi — Altın parıltılar
// Karşılama alanlarının (banner) üzerine serpiştirilen 4 köşeli yıldız
// kırpışmalarıdır. Konteyner `absolute inset-0` olduğundan çağıran bileşenin
// `relative overflow-hidden` bir kapsayıcısının içine konur.
function rastgele(seed) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function Yildiz({ renk = '#fde68a' }) {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true">
      <path d="M12 0 C 12.9 7.2 16.8 11.1 24 12 C 16.8 12.9 12.9 16.8 12 24 C 11.1 16.8 7.2 12.9 0 12 C 7.2 11.1 11.1 7.2 12 0 Z" fill={renk} />
      <circle cx="12" cy="12" r="3.2" fill="#fffbe6" opacity="0.9" />
    </svg>
  )
}

function AltinParilti({ adet = 14, renk = '#fde68a', seed = 777 }) {
  const [noktalar] = useState(() => {
    const r = rastgele(seed)
    const liste = []
    for (let i = 0; i < adet; i++) {
      liste.push({
        id: i,
        left: +(4 + r() * 92).toFixed(2),
        top: +(6 + r() * 82).toFixed(2),
        boyut: +(7 + r() * 13).toFixed(1), // 7 – 20 px
        sure: +(2.4 + r() * 2.8).toFixed(2),
        gecikme: +(-r() * 5).toFixed(2),
        dikey: r() > 0.55
      })
    }
    return liste
  })

  return (
    <div aria-hidden="true" className="tema-hareketli pointer-events-none absolute inset-0 overflow-hidden">
      {noktalar.map(n => (
        <span
          key={n.id}
          className="absolute"
          style={{ left: `${n.left}%`, top: `${n.top}%`, width: n.boyut, height: n.dikey ? n.boyut * 1.7 : n.boyut, opacity: 0.85 }}
        >
          <span
            className="tema-parilti block w-full h-full"
            style={{ '--par-sure': `${n.sure}s`, '--par-gecikme': `${n.gecikme}s` }}
          >
            <Yildiz renk={renk} />
          </span>
        </span>
      ))}
    </div>
  )
}

export default memo(AltinParilti)
