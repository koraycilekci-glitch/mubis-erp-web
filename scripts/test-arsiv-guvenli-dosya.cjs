'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { arsivDosyasiniGuvenleAc } = require('../gib-yardimci-sunucu/arsiv-guvenli-dosya')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mubis-arsiv-test-'))
try {
  const kok = path.join(tmp, 'arsiv')
  const diger = path.join(tmp, 'arsiv-disinda')
  fs.mkdirSync(kok)
  fs.mkdirSync(diger)
  const izinli = path.join(kok, 'bildiri.pdf')
  const gizli = path.join(diger, 'gizli.pdf')
  fs.writeFileSync(izinli, 'izinli')
  fs.writeFileSync(gizli, 'gizli')
  if (process.platform !== 'linux') {
    assert.throws(() => arsivDosyasiniGuvenleAc(izinli, [kok]), /doğrulanamadı/)
  } else {
    const sonuc = arsivDosyasiniGuvenleAc(izinli, [kok])
    assert.equal(sonuc.boyut, 6)
    assert.equal(fs.readFileSync(sonuc.fd, 'utf8'), 'izinli')
    fs.closeSync(sonuc.fd)
    for (const [yol, kokler] of [[gizli, [kok]], [izinli, ['/']], [izinli, []], ['bildiri.pdf', [kok]], [kok, [kok]], [path.join(kok, '..', 'arsiv-disinda', 'gizli.pdf'), [kok]]]) {
      assert.throws(() => arsivDosyasiniGuvenleAc(yol, kokler), /doğrulanamadı/)
    }
    fs.symlinkSync(gizli, path.join(kok, 'link.pdf'))
    fs.symlinkSync(diger, path.join(kok, 'link-klasor'))
    assert.throws(() => arsivDosyasiniGuvenleAc(path.join(kok, 'link.pdf'), [kok]), /doğrulanamadı/)
    assert.throws(() => arsivDosyasiniGuvenleAc(path.join(kok, 'link-klasor', 'gizli.pdf'), [kok]), /doğrulanamadı/)
    const sabit = arsivDosyasiniGuvenleAc(izinli, [kok])
    fs.renameSync(izinli, path.join(kok, 'eski.pdf'))
    fs.symlinkSync(gizli, izinli)
    assert.equal(fs.readFileSync(sabit.fd, 'utf8'), 'izinli')
    fs.closeSync(sabit.fd)
  }
  console.log('Arşiv dosyası erişim sınırı testleri geçti')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
