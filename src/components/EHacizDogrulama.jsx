import { useEffect, useRef, useState } from 'react'
import { ehacizDogrulamaGorseli, ehacizDogrulamaIptal, ehacizDogrulamaYanitla } from '../services/ehacizDogrulamaService'

export default function EHacizDogrulama({ isId, onTamamlandi, onIptal }) {
  const [gorsel, setGorsel] = useState('')
  const [sonTarih, setSonTarih] = useState(0)
  const [kod, setKod] = useState('')
  const [hata, setHata] = useState('')
  const [mesgul, setMesgul] = useState(false)
  const controllerRef = useRef(null)
  const gorselRef = useRef('')

  useEffect(() => {
    const controller = new AbortController()
    controllerRef.current = controller
    let url = ''
    setGorsel('')
    setKod('')
    setHata('')
    setMesgul(false)
    setSonTarih(0)
    ehacizDogrulamaGorseli(isId, controller.signal).then(sonuc => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(sonuc.gorsel)
      gorselRef.current = url
      setGorsel(url)
      setSonTarih(sonuc.sonTarih)
    }).catch(error => { if (!controller.signal.aborted) setHata(error.message || 'Görsel alınamadı.') })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
      if (gorselRef.current === url) gorselRef.current = ''
    }
  }, [isId])

  useEffect(() => {
    if (!sonTarih) return
    const timer = setTimeout(() => {
      if (gorselRef.current) URL.revokeObjectURL(gorselRef.current)
      gorselRef.current = ''
      setGorsel('')
      setKod('')
      setHata('Doğrulama süresi doldu. Sorguyu yeniden başlatın.')
    }, Math.max(0, sonTarih - Date.now()))
    return () => clearTimeout(timer)
  }, [sonTarih])

  const gonder = async event => {
    event.preventDefault()
    if (mesgul || !gorsel || Date.now() >= sonTarih) return
    const controller = controllerRef.current
    if (!controller || controller.signal.aborted) return
    setMesgul(true)
    setHata('')
    try {
      await ehacizDogrulamaYanitla(isId, kod, controller.signal)
      if (!controller.signal.aborted) { setKod(''); onTamamlandi() }
    } catch (error) {
      if (!controller.signal.aborted) setHata(error.message || 'Doğrulama tamamlanamadı.')
    } finally { if (!controller.signal.aborted) setMesgul(false) }
  }
  const iptal = async () => {
    if (mesgul) return
    const controller = controllerRef.current
    if (!controller || controller.signal.aborted) return
    setMesgul(true)
    setHata('')
    setKod('')
    try {
      await ehacizDogrulamaIptal(isId, controller.signal)
      if (!controller.signal.aborted) onIptal()
    } catch (error) {
      if (!controller.signal.aborted) setHata(error.message || 'İptal işlemi doğrulanamadı.')
    } finally { if (!controller.signal.aborted) setMesgul(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="ehaciz-dogrulama-baslik" className="w-full max-w-md rounded-2xl border border-blue-700/50 bg-blue-950 p-5 text-white shadow-2xl">
        <h2 id="ehaciz-dogrulama-baslik" className="text-lg font-semibold">GİB doğrulama kodu</h2>
        <p className="mt-2 text-sm text-gray-300">Görseldeki kodu girin. Şifrenizi veya kodu sohbet üzerinden paylaşmayın.</p>
        <form onSubmit={gonder} className="mt-4 space-y-4">
          {gorsel ? <img src={gorsel} alt="GİB doğrulama görseli" className="max-h-32 max-w-full rounded bg-white p-2" /> : !hata && <p role="status" className="text-sm text-gray-300">Doğrulama görseli alınıyor.</p>}
          <label className="block text-sm">Görseldeki kod
            <input value={kod} onChange={event => setKod(event.target.value)} autoComplete="off" maxLength={32} disabled={!gorsel || mesgul} className="mt-1 block w-full rounded-lg border border-blue-700 bg-blue-900 px-3 py-2 text-white disabled:opacity-50" />
          </label>
          {hata && <p role="alert" className="text-sm text-amber-300">{hata}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={iptal} disabled={mesgul} className="rounded-lg border border-blue-600 px-4 py-2 text-sm disabled:opacity-50">İptal</button>
            <button type="submit" disabled={!gorsel || mesgul || !kod.trim()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm disabled:opacity-50">Doğrula</button>
          </div>
        </form>
      </section>
    </div>
  )
}
