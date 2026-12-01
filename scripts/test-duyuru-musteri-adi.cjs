const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const { createAnnouncementEmailHtml } = await import('../src/utils/announcementEmail.js')
  const source = fs.readFileSync('src/services/announcementService.js', 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/^import .*\n/gm, '')
    .replaceAll('export async function', 'async function')
    .replaceAll('export function', 'function')
    .replace("  const { sendEmail } = await import('./whatsappService')", '  const sendEmail = mockSendEmail')
  const announcement = { title: 'Beyanname Hatırlatma', message: 'Sayin {musteri_adi},\n\nYaklasan beyanname donemi hatirlatmasidir.\n\nSaygilarimizla,\nMUBiS ERP', sent_count: 0, failed_count: 0 }
  const recipients = [
    { id: 1, channel: 'email', clients: { name: 'Ayşe Örnek', email: 'ayse@example.test' } },
    { id: 2, channel: 'email', clients: { company: 'Örnek İşletme', email: 'isletme@example.test' } }
  ]
  const sent = []
  const supabase = {
    from(table) {
      return {
        select() { return { eq() { return table === 'announcements' ? { single: async () => ({ data: announcement }) } : { eq: async () => ({ data: recipients }) } } } },
        update() { return { eq: async () => ({ error: null }) } }
      }
    }
  }
  const context = {
    supabase,
    console,
    mockSendEmail: async payload => { sent.push(payload); return { ok: true } }
  }
  const { sendAnnouncementToRecipients } = vm.runInNewContext(source + '\n({ sendAnnouncementToRecipients })', context)
  const result = await sendAnnouncementToRecipients('test', {})
  assert.equal(result.sent, 2)
  assert.equal(result.failed, 0)
  assert.equal(sent[0].message, announcement.message.replaceAll('{musteri_adi}', 'Ayşe Örnek'))
  assert.equal(sent[1].message, announcement.message.replaceAll('{musteri_adi}', 'Örnek İşletme'))
  for (const email of sent) {
    assert.doesNotMatch(email.message, /\{musteri_adi\}/)
    assert.doesNotMatch(createAnnouncementEmailHtml(email), /\{musteri_adi\}/)
  }
  console.log('Her müşteri için e-posta kişiselleştirmesi doğrulandı; gerçek e-posta gönderilmedi.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
