'use strict'

function ehacizIsYoneticisiOlustur({ dogrulamaApi, calistir, maxIs = 50, saklamaMs = 600000 }) {
  if (!dogrulamaApi || typeof dogrulamaApi.olustur !== 'function' || typeof dogrulamaApi.yetkiKontrol !== 'function' || typeof calistir !== 'function' || !Number.isSafeInteger(maxIs) || maxIs < 1 || maxIs > 100 || !Number.isSafeInteger(saklamaMs) || saklamaMs < 1000 || saklamaMs > 3600000) throw new Error('e-Haciz iş yöneticisi hazır değil.')
  const isler = new Map()
  const musteriler = new Set()
  async function yetki(authorization, kayit) {
    return kayit && await dogrulamaApi.yetkiKontrol({ authorization, userId: kayit.userId, clientId: kayit.clientId }) === true
  }
  return {
    async baslat({ authorization, clientId }) {
      if (!Number.isSafeInteger(clientId) || clientId <= 0 || isler.size >= maxIs) throw new Error('Sorgu başlatılamadı.')
      const dogrulama = await dogrulamaApi.olustur({ authorization, clientId })
      if (isler.size >= maxIs || musteriler.has(clientId)) {
        dogrulama.sonlandir()
        throw new Error('Bu müşteri için e-Haciz sorgusu devam ediyor.')
      }
      const controller = new AbortController()
      const kayit = { userId: dogrulama.userId, clientId, durum: 'calisiyor', controller }
      isler.set(dogrulama.isId, kayit)
      musteriler.add(clientId)
      Promise.resolve().then(async () => {
        try {
          await calistir({ clientId, signal: controller.signal, dogrulamaIste: async ({ gorsel, signal }) => {
            if (controller.signal.aborted) throw new Error('Sorgu durduruldu.')
            kayit.durum = 'dogrulama-bekleniyor'
            try { return await dogrulama.iste({ gorsel, signal }) }
            finally { if (!controller.signal.aborted) kayit.durum = 'calisiyor' }
          } })
          kayit.durum = controller.signal.aborted ? 'durduruldu' : 'tamamlandi'
        } catch {
          kayit.durum = controller.signal.aborted ? 'durduruldu' : 'hata'
        } finally {
          controller.abort()
          dogrulama.sonlandir()
          musteriler.delete(clientId)
          const timer = setTimeout(() => { if (isler.get(dogrulama.isId) === kayit) isler.delete(dogrulama.isId) }, saklamaMs)
          timer.unref?.()
        }
      })
      return { isId: dogrulama.isId }
    },
    async durum({ authorization, isId }) {
      const kayit = isler.get(isId)
      if (!await yetki(authorization, kayit) || isler.get(isId) !== kayit) throw new Error('Sorgu bulunamadı veya yetkiniz yok.')
      return { durum: kayit.durum }
    },
    async durdur({ authorization, isId }) {
      const kayit = isler.get(isId)
      if (!await yetki(authorization, kayit) || isler.get(isId) !== kayit) throw new Error('Sorgu bulunamadı veya yetkiniz yok.')
      if (['calisiyor', 'dogrulama-bekleniyor'].includes(kayit.durum)) {
        kayit.durum = 'durduruluyor'
        kayit.controller.abort()
      }
      return { durum: kayit.durum }
    }
  }
}

module.exports = { ehacizIsYoneticisiOlustur }
