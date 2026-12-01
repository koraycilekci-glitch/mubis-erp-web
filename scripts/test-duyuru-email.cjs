const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const { createAnnouncementEmailHtml } = await import('../src/utils/announcementEmail.js')
  const html = createAnnouncementEmailHtml({ subject: '<Önemli>', message: 'Sayın <Müşteri>,\nİkinci satır & bilgi' })
  assert.match(html, /&lt;Önemli&gt;/)
  assert.match(html, /Sayın &lt;Müşteri&gt;,<br>İkinci satır &amp; bilgi/)
  assert.match(html, /https:\/\/mubiserp\.com\/mascot-kalem\.png/)
  assert.doesNotMatch(html, /<Müşteri>/)

  const source = fs.readFileSync('src/services/whatsappService.js', 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/^import .*\n/gm, '')
    .replaceAll('export async function', 'async function')
    .replaceAll('export function', 'function')
  const calls = []
  let fallback = false
  const context = {
    console: { warn() {}, error() {} },
    supabase: { from: () => ({ insert: async () => ({}) }) },
    getSMTPConfig: () => ({ host: 'smtp.example.test', user: 'test', pass: 'test', port: 465 }),
    getSettings: async () => ({}),
    createAnnouncementEmailHtml,
    gibYardimciIs: async (action, payload) => {
      calls.push({ action, payload })
      return fallback ? { ok: false } : { ok: true }
    },
    fetch: async (url, options) => {
      calls.push({ url, body: JSON.parse(options.body) })
      return { ok: true, json: async () => ({ ok: true }) }
    }
  }
  const { sendEmail } = vm.runInNewContext(source + '\n({ sendEmail })', context)
  await sendEmail({ toEmail: 'test@example.test', subject: 'Duyuru', message: 'Merhaba', emailStyle: 'announcement' })
  assert.equal(calls[0].payload.mesaj, 'Merhaba')
  assert.match(calls[0].payload.html, /MUBİS maskotu/)
  await sendEmail({ toEmail: 'test@example.test', subject: 'Belge', message: 'Metin' })
  assert.equal(calls[1].payload.html, undefined)
  fallback = true
  await sendEmail({ toEmail: 'test@example.test', subject: 'Duyuru', message: 'Merhaba', emailStyle: 'announcement' })
  assert.equal(calls[3].body.emailStyle, 'announcement')
  assert.equal(calls[3].body.message, 'Merhaba')
  for (const path of ['functions/api/send-email.js', 'api/send-email.js']) {
    const endpoint = fs.readFileSync(path, 'utf8')
    assert.match(endpoint, /emailStyle === 'announcement' \? createAnnouncementEmailHtml/)
    assert.match(endpoint, /text: `\$\{message \|\| ''\}/)
  }
  console.log('Duyuru e-posta şablonu, metin alternatifi ve gönderim yolları doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
