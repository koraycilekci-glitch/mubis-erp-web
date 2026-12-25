'use strict'

const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

async function ehacizOzelTarayiciAc({ launch, executablePath }) {
  if (typeof launch !== 'function' || typeof executablePath !== 'string' || !path.isAbsolute(executablePath)) {
    throw new Error('Güvenli e-Haciz tarayıcısı yapılandırılmamış.')
  }
  if (process.platform === 'linux' && (typeof process.geteuid !== 'function' || process.geteuid() === 0)) {
    throw new Error('e-Haciz tarayıcısı root yetkisiyle çalıştırılamaz.')
  }
  const profil = await fs.mkdtemp(path.join(os.tmpdir(), 'mubis-ehaciz-'))
  let browser
  try {
    await fs.chmod(profil, 0o700)
    browser = await launch({
      executablePath,
      headless: 'new',
      pipe: true,
      userDataDir: profil,
      ...(process.platform === 'linux' ? { env: { PATH: '/usr/bin:/bin', HOME: profil, XDG_CONFIG_HOME: path.join(profil, 'config'), XDG_CACHE_HOME: path.join(profil, 'cache'), TMPDIR: profil, LANG: 'C.UTF-8' } } : {}),
      args: ['--disable-dev-shm-usage', '--disable-background-networking', '--disable-extensions', '--disable-sync', '--no-first-run']
    })
    if (!browser || typeof browser.wsEndpoint !== 'function' || browser.wsEndpoint() || typeof browser.close !== 'function' || (typeof browser.createBrowserContext !== 'function' && typeof browser.createIncognitoBrowserContext !== 'function')) {
      throw new Error('Güvenli e-Haciz tarayıcısı doğrulanamadı.')
    }
  } catch {
    if (browser && typeof browser.close === 'function') {
      try { await browser.close() } catch { throw new Error('e-Haciz tarayıcısı güvenli biçimde kapatılamadı.') }
    }
    await fs.rm(profil, { recursive: true, force: true })
    throw new Error('Güvenli e-Haciz tarayıcısı başlatılamadı.')
  }
  let kapandi = false
  return {
    browser,
    async kapat() {
      if (kapandi) return
      try {
        await browser.close()
        await fs.rm(profil, { recursive: true, force: true })
        kapandi = true
      } catch {
        throw new Error('e-Haciz tarayıcısı güvenli biçimde kapatılamadı.')
      }
    }
  }
}

module.exports = { ehacizOzelTarayiciAc }
