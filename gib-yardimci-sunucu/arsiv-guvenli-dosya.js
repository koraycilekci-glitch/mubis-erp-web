'use strict'

const fs = require('fs')
const path = require('path')

function arsivDosyasiniGuvenleAc(istenenYol, kokler) {
  if (process.platform !== 'linux' || typeof istenenYol !== 'string' || !path.isAbsolute(istenenYol) || !Array.isArray(kokler)) throw new Error('Arşiv dosyası doğrulanamadı.')
  const aday = path.resolve(istenenYol)
  const iceride = (yol, kok) => yol.startsWith(kok + path.sep)
  const guvenliKokler = kokler.flatMap(kok => {
    try {
      if (typeof kok !== 'string' || !path.isAbsolute(kok)) return []
      const tanimliKok = path.resolve(kok)
      const gercekKok = fs.realpathSync(tanimliKok)
      if (tanimliKok === path.parse(tanimliKok).root || gercekKok === path.parse(gercekKok).root || !fs.statSync(gercekKok).isDirectory()) return []
      return [{ tanimliKok, gercekKok }]
    } catch {
      return []
    }
  })
  if (!guvenliKokler.some(kok => iceride(aday, kok.tanimliKok))) throw new Error('Arşiv dosyası doğrulanamadı.')
  let fd
  try {
    fd = fs.openSync(aday, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
    const bilgi = fs.fstatSync(fd)
    const gercekYol = fs.realpathSync(`/proc/self/fd/${fd}`)
    if (!bilgi.isFile() || !guvenliKokler.some(kok => iceride(aday, kok.tanimliKok) && iceride(gercekYol, kok.gercekKok))) throw new Error('Arşiv dosyası doğrulanamadı.')
    return { fd, boyut: bilgi.size }
  } catch {
    if (fd !== undefined) fs.closeSync(fd)
    throw new Error('Arşiv dosyası doğrulanamadı.')
  }
}

module.exports = { arsivDosyasiniGuvenleAc }
