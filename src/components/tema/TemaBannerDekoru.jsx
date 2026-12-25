import { memo } from 'react'
import AltinParilti from './AltinParilti'
import HavaiFisek from './HavaiFisek'
import { AyYildizSeridi, KarTepeleri, AltinIsikHuzmesi } from './TemaDekor'

// Özel Günler Tema Sistemi — karşılama şeritlerinin (yönetici / müşteri
// panelleri) içine konan dekor katmanı. Çağıran kapsayıcı `relative` ve
// `overflow-hidden` olmalıdır (mevcut şeritlerde zaten öyle).
function TemaBannerDekoru({ tonAdi = 'altin', ton, efektler = {}, yil = null }) {
  if (!ton) return null
  const huzmeRenk = tonAdi === 'kirmizi'
    ? 'rgba(248,113,113,0.22)'
    : tonAdi === 'siyah'
      ? 'rgba(226,232,240,0.12)'
      : 'rgba(253,224,71,0.22)'
  return (
    <div aria-hidden="true" className="tema-hareketli pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
      <AltinIsikHuzmesi renk={huzmeRenk} />
      {efektler.parilti && <AltinParilti renk={ton.parlak} adet={14} />}
      {efektler.bayrak && <AyYildizSeridi ton={tonAdi} />}
      {efektler.fisek && <HavaiFisek ton={tonAdi} yil={null} />}
      {(efektler.kar || tonAdi === 'altin') && <KarTepeleri opaklik={0.6} />}
    </div>
  )
}

export default memo(TemaBannerDekoru)
