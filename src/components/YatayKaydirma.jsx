import { useRef, useState } from 'react'

/**
 * Fareyle tutup sağa/sola sürükleyerek yatay kaydırılabilen kapsayıcı.
 *
 * - Masaüstünde tabloları sürükle-kaydır (grab) ile sağa/sola hareket ettirir.
 * - Shift + fare tekeri ve yatay teker (deltaX) desteklenir.
 * - Sürükleme başlamadan (hareket eşiği aşılmadan) pointer capture ALINMAZ;
 *   böylece içerideki buton/hücre tıklamaları normal şekilde çalışır.
 * - Sürükleme sırasında oluşan tıklama, içerideki buton/hücre tıklamasını
 *   tetiklemez (yanlışlıkla durum değiştirmeyi engeller).
 * - Dokunmatik cihazlarda tarayıcının kendi kaydırması kullanılır.
 */
const ESIK = 6

export default function YatayKaydirma({ className = '', children, ...props }) {
  const kaydiriciRef = useRef(null)
  const surukleRef = useRef({ basili: false, aktif: false, baslaX: 0, baslaScroll: 0, hareket: 0, pointerId: null })
  const [surukleniyor, setSurukleniyor] = useState(false)

  const baslat = (olay) => {
    if (olay.pointerType !== 'mouse' || olay.button !== 0) return
    const el = kaydiriciRef.current
    if (!el) return
    surukleRef.current = {
      basili: true,
      aktif: false,
      baslaX: olay.clientX,
      baslaScroll: el.scrollLeft,
      hareket: 0,
      pointerId: olay.pointerId
    }
  }
  const hareket = (olay) => {
    const durum = surukleRef.current
    if (!durum.basili) return
    const el = kaydiriciRef.current
    if (!el) return
    const fark = olay.clientX - durum.baslaX
    const mutlak = Math.abs(fark)
    if (!durum.aktif) {
      if (mutlak <= ESIK) return
      // Gerçek sürükleme başladı: ancak şimdi pointer capture al.
      durum.aktif = true
      setSurukleniyor(true)
      try { el.setPointerCapture?.(olay.pointerId) } catch { /* yoksay */ }
    }
    durum.hareket = Math.max(durum.hareket, mutlak)
    el.scrollLeft = durum.baslaScroll - fark
  }
  const bitir = (olay) => {
    const durum = surukleRef.current
    if (!durum.basili) return
    durum.basili = false
    if (durum.aktif) {
      durum.aktif = false
      setSurukleniyor(false)
      const el = kaydiriciRef.current
      try { if (el?.hasPointerCapture?.(olay.pointerId)) el.releasePointerCapture(olay.pointerId) } catch { /* yoksay */ }
    }
  }
  const tiklama = (olay) => {
    if (surukleRef.current.hareket > ESIK) {
      olay.preventDefault()
      olay.stopPropagation()
      surukleRef.current.hareket = 0
    }
  }
  const tekerlek = (olay) => {
    const el = kaydiriciRef.current
    if (!el) return
    const yatay = Math.abs(olay.deltaX) > Math.abs(olay.deltaY)
    if (!yatay && !olay.shiftKey) return
    const miktar = yatay ? olay.deltaX : olay.deltaY
    if (!miktar) return
    if (el.scrollWidth <= el.clientWidth) return
    olay.preventDefault()
    el.scrollLeft += miktar
  }

  return (
    <div
      ref={kaydiriciRef}
      onPointerDown={baslat}
      onPointerMove={hareket}
      onPointerUp={bitir}
      onPointerCancel={bitir}
      onClickCapture={tiklama}
      onWheel={tekerlek}
      className={`${className} ${surukleniyor ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
      {...props}
    >
      {children}
    </div>
  )
}
