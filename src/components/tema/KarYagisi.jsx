import { memo, useState } from 'react'

// Özel Günler Tema Sistemi — Hafif kar yağışı
// Tüm ekranın üzerine, tıklamayı engellemeyen (pointer-events: none) kar taneleri
// serper. Tane sayısı küçük ekranlarda azaltılır; konumlar bileşen ilk kez
// kurulurken bir kere üretilir, böylece yeniden render'da kar "zıplamaz".
function rastgele(seed) {
  // deterministik pseudo-random (her açılışta kar aynı yerde başlar, ucuz)
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function KarYagisi({ adet = 54, seed = 2027 }) {
  const [taneler] = useState(() => {
    const kucukEkran = typeof window !== 'undefined' && window.innerWidth < 640
    const n = kucukEkran ? Math.max(18, Math.round(adet * 0.45)) : adet
    const r = rastgele(seed)
    const liste = []
    for (let i = 0; i < n; i++) {
      const boyut = 2.2 + r() * 4.6 // 2.2 – 6.8 px
      const buyuk = boyut > 5.6
      liste.push({
        id: i,
        left: +(r() * 100).toFixed(2),
        boyut: +boyut.toFixed(2),
        sure: +(9 + r() * 12).toFixed(2), // 9 – 21 sn
        gecikme: +(-r() * 22).toFixed(2), // negatif: sayfa açılırken kar zaten yağıyor
        savrulma: +((r() * 2 - 1) * 46).toFixed(1),
        opaklik: +(0.45 + r() * 0.45).toFixed(2),
        bulanik: buyuk ? 1 : 0
      })
    }
    return liste
  })

  return (
    <div
      aria-hidden="true"
      data-tema-katmani="kar"
      className="tema-hareketli pointer-events-none fixed inset-0 z-[45] overflow-hidden select-none"
      style={{ contain: 'strict' }}
    >
      {taneler.map(t => (
        <span
          key={t.id}
          className="tema-kar-tanesi"
          style={{
            left: `${t.left}%`,
            width: t.boyut,
            height: t.boyut,
            animationDuration: `${t.sure}s`,
            animationDelay: `${t.gecikme}s`,
            '--kar-savrulma': `${t.savrulma}px`,
            '--kar-op': t.opaklik,
            filter: t.bulanik ? 'blur(1.2px)' : undefined
          }}
        />
      ))}
    </div>
  )
}

export default memo(KarYagisi)
