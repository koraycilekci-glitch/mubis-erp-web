import { memo, useId } from 'react'

// Özel Günler Tema Sistemi — Havai fişek patlaması (üst banner)
// Banner'ın sağ üst bölgesine (büyük yazının çevresine) üç farklı renkte,
// sırayla patlayan SVG havai fişekler yerleştirir. `absolute inset-0` bir
// kapsayıcının içine konur; tıklamayı engellemez.
function Fisek({ renk = '#fde68a', renk2 = '#fbbf24', merkez = '#fffbe6' }) {
  const id = useId().replace(/:/g, '')
  const isinlar = []
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + (i % 2) * 0.09
    const ic = 34 + (i % 3) * 4
    const dis = 86 + (i % 4) * 6
    isinlar.push(
      <line
        key={`l${i}`}
        x1={100 + Math.cos(a) * ic}
        y1={100 + Math.sin(a) * ic}
        x2={100 + Math.cos(a) * dis}
        y2={100 + Math.sin(a) * dis}
        stroke={`url(#g${id})`}
        strokeWidth={i % 3 === 0 ? 3 : 2}
        strokeLinecap="round"
      />
    )
    isinlar.push(
      <circle key={`c${i}`} cx={100 + Math.cos(a) * (dis + 7)} cy={100 + Math.sin(a) * (dis + 7)} r={i % 4 === 0 ? 3.2 : 2.2} fill={i % 2 ? renk : merkez} opacity="0.95" />
    )
  }
  return (
    <svg viewBox="0 0 200 200" className="w-full h-full overflow-visible" aria-hidden="true">
      <defs>
        <radialGradient id={`g${id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={merkez} stopOpacity="1" />
          <stop offset="55%" stopColor={renk} stopOpacity="0.95" />
          <stop offset="100%" stopColor={renk2} stopOpacity="0.15" />
        </radialGradient>
        <radialGradient id={`h${id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={merkez} stopOpacity="0.95" />
          <stop offset="35%" stopColor={renk} stopOpacity="0.5" />
          <stop offset="100%" stopColor={renk} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="96" fill={`url(#h${id})`} opacity="0.55" />
      {isinlar}
    </svg>
  )
}

function HavaiFisek({ ton = 'altin', yil = null }) {
  const renkler = ton === 'kirmizi'
    ? [['#fecaca', '#ef4444', '#fff5f5'], ['#fde68a', '#f59e0b', '#fffbeb'], ['#fca5a5', '#dc2626', '#fff1f2']]
    : ton === 'siyah'
      ? [['#e2e8f0', '#94a3b8', '#ffffff'], ['#cbd5e1', '#64748b', '#f8fafc'], ['#e2e8f0', '#94a3b8', '#ffffff']]
      : [['#fde68a', '#f59e0b', '#fffbe6'], ['#fef3c7', '#fbbf24', '#ffffff'], ['#fcd34d', '#d97706', '#fffbeb']]
  const yerler = [
    { left: '76%', top: '30%', boy: 170, sure: 5.6, gecikme: 0 },
    { left: '90%', top: '18%', boy: 120, sure: 5.2, gecikme: 1.7 },
    { left: '61%', top: '12%', boy: 104, sure: 6.4, gecikme: 3.1 }
  ]
  return (
    <div aria-hidden="true" className="tema-hareketli pointer-events-none absolute inset-0 overflow-hidden hidden sm:block">
      {yerler.map((y, i) => {
        const [renk, renk2, merkez] = renkler[i % renkler.length]
        return (
          <span
            key={i}
            className="tema-fisek"
            style={{
              left: y.left,
              top: y.top,
              width: y.boy,
              height: y.boy,
              '--fisek-sure': `${y.sure}s`,
              '--fisek-gecikme': `${y.gecikme}s`
            }}
          >
            <Fisek renk={renk} renk2={renk2} merkez={merkez} />
          </span>
        )
      })}
      {yil != null && (
        <span
          className="tema-altin-yazi absolute right-[4%] top-[16%] hidden lg:block font-black italic tracking-tight select-none"
          style={{ fontSize: 'clamp(44px, 6vw, 92px)', lineHeight: 1, fontFamily: 'Georgia, "Times New Roman", serif' }}
        >
          {yil}
        </span>
      )}
    </div>
  )
}

export default memo(HavaiFisek)
