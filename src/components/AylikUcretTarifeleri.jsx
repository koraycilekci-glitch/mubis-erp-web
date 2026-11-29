import { ucretTarifeleri } from '../utils/muhasebeUcretleri'
import { formatMoney } from '../utils/numberFormat'

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

export default function AylikUcretTarifeleri({ fee, onSelect }) {
  const tarifeler = ucretTarifeleri(fee)
  if (!tarifeler.length) return null

  return (
    <div className="rounded-lg border border-blue-700/40 bg-blue-900/20 p-3">
      <p className="mb-2 text-sm font-medium text-gray-200">Aylık ücret geçmişi</p>
      <div className="max-h-40 space-y-1 overflow-y-auto">
        {tarifeler.map((tarife, index) => {
          const [yil, ay] = tarife.donem.split('-').map(Number)
          const sonraki = tarifeler[index + 1]
          const [sonrakiYil, sonrakiAy] = sonraki ? sonraki.donem.split('-').map(Number) : []
          return (
            <button key={tarife.donem} type="button" onClick={() => onSelect(tarife)}
              className="flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm text-gray-200 hover:bg-blue-800/40">
              <span>{AYLAR[ay - 1]} {yil} {sonraki ? `– ${AYLAR[sonrakiAy - 1]} ${sonrakiYil} öncesi` : '– sonraki değişikliğe kadar'}</span>
              <span className="whitespace-nowrap font-medium">₺ {formatMoney(tarife.tutar)}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-gray-400">Bir tarifeye tıklayarak başlangıç ayındaki tutarı düzenleyebilirsiniz.</p>
    </div>
  )
}
