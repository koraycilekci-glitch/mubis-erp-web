'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const caller = fs.readFileSync(path.join(root, 'src', 'utils', 'gibOdemeHelper.js'), 'utf8')
assert.match(caller, /tarih1: ilkGun,\s*tarih2: sonGun,\s*tarih: sonGun,/)

for (const relativePath of ['gib-yardimci/index.js', 'gib-yardimci-sunucu/index.js']) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8')
  assert.match(source, /const tarih = String\(p\.tarih \|\| p\.tarih2 \|\| tarih1\)\.trim\(\);/)
}

const tarih1 = '01.10.2026'
const tarih2 = '31.10.2026'
const resolvedEnd = ({ tarih, tarih2, tarih1 }) => String(tarih || tarih2 || tarih1).trim()
assert.equal(resolvedEnd({ tarih1, tarih2 }), tarih2)
assert.equal(resolvedEnd({ tarih1, tarih: tarih2 }), tarih2)
assert.equal(resolvedEnd({ tarih1 }), tarih1)

console.log('SGK rapor sorgusu dönem sonu iletiliyor ve iki yardımcı sürümünde korunuyor')
