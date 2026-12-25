'use strict'

const { randomUUID } = require('node:crypto')

function ehacizDogrulamaKanaliOlustur({ yetkiDogrula, timeoutMs = 120000, maxBekleyen = 100 }) {
  if (typeof yetkiDogrula !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300000 || !Number.isSafeInteger(maxBekleyen) || maxBekleyen < 1 || maxBekleyen > 1000) throw new Error('Doğrulama kanalı yapılandırılamadı.')
  const bekleyenler = new Map()
  const kimlikGecerli = userId => typeof userId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)
  const erisimDogrula = async (kayit, userId, yetkiBaglami) => {
    if (!kayit || !kimlikGecerli(userId) || kayit.userId !== userId || Date.now() >= kayit.sonTarih) return false
    try { return await yetkiDogrula({ userId, clientId: kayit.clientId, yetkiBaglami }) === true } catch { return false }
  }
  const bitir = (isId, hata, kod) => {
    const kayit = bekleyenler.get(isId)
    if (!kayit) return false
    bekleyenler.delete(isId)
    clearTimeout(kayit.timer)
    if (kayit.signal && kayit.iptal) kayit.signal.removeEventListener('abort', kayit.iptal)
    if (kayit.gorsel) kayit.gorsel.fill(0)
    kayit.gorsel = null
    if (kayit.reject && hata) kayit.reject(new Error('Doğrulama tamamlanamadı.'))
    else if (kayit.resolve) kayit.resolve(kod)
    return true
  }
  return {
    async olustur({ userId, clientId, yetkiBaglami }) {
      if (!kimlikGecerli(userId) || !Number.isSafeInteger(clientId) || clientId <= 0 || bekleyenler.size >= maxBekleyen) throw new Error('Doğrulama başlatılamadı.')
      const kayit = { userId, clientId, sonTarih: Date.now() + timeoutMs, gorsel: null, resolve: null, reject: null, signal: null, iptal: null, timer: null }
      if (!await erisimDogrula(kayit, userId, yetkiBaglami)) throw new Error('Doğrulama başlatılamadı.')
      if (bekleyenler.size >= maxBekleyen || Date.now() >= kayit.sonTarih) throw new Error('Doğrulama başlatılamadı.')
      const isId = randomUUID()
      kayit.timer = setTimeout(() => bitir(isId, true), Math.max(1, kayit.sonTarih - Date.now()))
      bekleyenler.set(isId, kayit)
      return {
        isId,
        sonlandir() { bitir(isId, true) },
        async iste({ gorsel, signal }) {
          if (bekleyenler.get(isId) !== kayit || kayit.resolve || !Buffer.isBuffer(gorsel) || gorsel.length < 8 || gorsel.length > 300000 || !gorsel.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || !signal || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function' || signal.aborted || Date.now() >= kayit.sonTarih) {
            bitir(isId, true)
            throw new Error('Doğrulama başlatılamadı.')
          }
          kayit.gorsel = Buffer.from(gorsel)
          kayit.signal = signal
          return new Promise((resolve, reject) => {
            kayit.resolve = resolve
            kayit.reject = reject
            kayit.iptal = () => bitir(isId, true)
            signal.addEventListener('abort', kayit.iptal, { once: true })
            if (signal.aborted) kayit.iptal()
          })
        }
      }
    },
    async gorselAl({ isId, userId, yetkiBaglami }) {
      const kayit = bekleyenler.get(isId)
      if (!await erisimDogrula(kayit, userId, yetkiBaglami) || bekleyenler.get(isId) !== kayit || Date.now() >= kayit.sonTarih || !kayit.gorsel) throw new Error('Doğrulama bulunamadı veya yetkiniz yok.')
      return { gorsel: Buffer.from(kayit.gorsel), sonTarih: kayit.sonTarih }
    },
    async yanitla({ isId, userId, kod, yetkiBaglami }) {
      const kayit = bekleyenler.get(isId)
      if (!await erisimDogrula(kayit, userId, yetkiBaglami) || bekleyenler.get(isId) !== kayit || Date.now() >= kayit.sonTarih || !kayit.gorsel || typeof kod !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(kod)) throw new Error('Doğrulama bulunamadı veya yetkiniz yok.')
      bitir(isId, false, kod)
    },
    async iptalEt({ isId, userId, yetkiBaglami }) {
      const kayit = bekleyenler.get(isId)
      if (!await erisimDogrula(kayit, userId, yetkiBaglami) || bekleyenler.get(isId) !== kayit || Date.now() >= kayit.sonTarih) throw new Error('Doğrulama bulunamadı veya yetkiniz yok.')
      bitir(isId, true)
    }
  }
}

module.exports = { ehacizDogrulamaKanaliOlustur }
