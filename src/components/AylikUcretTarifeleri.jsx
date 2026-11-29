import { ucretTarifeleri } from '../utils/muhasebeUcretleri'
import { formatMoney } from '../utils/numberFormat'
import { Trash2 } from 'lucide-react'

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

export default function AylikUcretTarifeleri({ fee, onSelect, onDelete }) {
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
            <div key={tarife.donem} className="flex items-center gap-1 rounded px-1 hover:bg-blue-800/40">
              <button type="button" onClick={() => onSelect(tarife)}
                className="flex flex-1 items-center justify-between gap-3 rounded px-1 py-1.5 text-left text-sm text-gray-200">
                <span>{AYLAR[ay - 1]} {yil} {sonraki ? `– ${AYLAR[sonrakiAy - 1]} ${sonrakiYil} öncesi` : '– sonraki değişikliğe kadar'}</span>
                <span className="whitespace-nowrap font-medium">₺ {formatMoney(tarife.tutar)}</span>
              </button>
              {onDelete && (
                <button type="button" onClick={() => onDelete(tarife)} title={`${AYLAR[ay - 1]} ${yil} tarifesini sil`}
                  className="rounded p-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-300">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-gray-400">Bir tarifeye tıklayarak başlangıç ayındaki tutarı düzenleyebilirsiniz{onDelete ? '; çöp kutusu ile silebilirsiniz.' : '.'}</p>
    </div>
  )
}
