import assert from 'node:assert/strict'
import { validateTamiPaymentLink } from '../src/utils/tamiPaymentLink.js'

assert.equal(validateTamiPaymentLink(' https://portal.tami.com.tr/payment/abc '), 'https://portal.tami.com.tr/payment/abc')
for (const value of ['', 'javascript:alert(1)', 'http://tami.com.tr/link', 'https://tami.com.tr.evil.example/link', 'https://evil.example@tami.com.tr/link', 'https://tami.com.tr:444/link']) {
  assert.throws(() => validateTamiPaymentLink(value))
}
