const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const source = fs.readFileSync('src/services/announcementService.js', 'utf8')
  .replace(/^import .*\n/gm, '')
  .replaceAll('export async function', 'async function')
  .replaceAll('export function', 'function')
  .replace("  const { sendEmail } = await import('./whatsappService')", '  const sendEmail = mockSendEmail')

function setup({ recipients = [], webResult = { ok: true, otomatik: true }, desktopResult = { ok: true, gonderildi: true }, apiResult = { ok: true, messages: [{ id: 'mock-id' }] }, emailFails = false, insertError = false } = {}) {
  const updates = []
  const calls = []
  const announcement = { title: 'Test', message: 'Sayın {musteri_adi}', sent_count: 0, failed_count: 0 }
  const supabase = {
    from(table) {
      return {
        select() {
          return { eq() { return table === 'announcements' ? { single: async () => ({ data: announcement }) } : { eq: async () => ({ data: recipients }) } } }
        },
        insert(rows) { return { select: async () => insertError ? { error: { message: 'izin yok' } } : { data: rows } } },
        update(payload) { return { eq: async (_, id) => { updates.push({ table, payload, id }); return { error: null } } } }
      }
    }
  }
  const context = {
    supabase,
    console: { error() {}, warn() {} },
    getWhatsAppChannel: settings => settings.whatsapp_channel || 'api',
    getWhatsAppConfig: () => ({ phoneNumberId: 'test', accessToken: 'test' }),
    openWhatsAppWeb: async args => { calls.push({ channel: 'web', ...args }); return typeof webResult === 'function' ? webResult(args) : webResult },
    yardimciIsYerel: async (action, args) => { calls.push({ channel: 'desktop', action, ...args }); return desktopResult },
    mockSendEmail: async args => { calls.push({ channel: 'email', ...args }); if (emailFails) throw new Error('SMTP hatası'); return { ok: true } },
    fetch: async (_, options) => { calls.push({ channel: 'api', body: JSON.parse(options.body) }); return { ok: apiResult.ok, status: apiResult.ok ? 200 : 400, json: async () => apiResult } },
    localStorage: (() => {
      const values = new Map()
      return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
    })()
  }
  const service = vm.runInNewContext(source + '\n({ sendAnnouncementToRecipients, addRecipients, getAnnouncementTemplates, addCustomTemplate, updateAnnouncementTemplate, deleteCustomTemplate })', context)
  return { ...service, updates, calls }
}

const client = { name: 'Ayşe Örnek', phone: '05000000001', phonenumbers: [{ isWhatsapp: true, phone: '905000000001' }, { isWhatsapp: true, phone: '05000000002' }] }
const recipient = { id: 1, channel: 'whatsapp', clients: client }

async function main() {
  const success = setup({ recipients: [recipient] })
  const result = await success.sendAnnouncementToRecipients('test', { whatsapp_channel: 'web', whatsapp_web_kaynak: 'vps' })
  assert.equal(result.sent, 1)
  assert.equal(result.failed, 0)
  assert.equal(success.calls.length, 2)
  assert.equal(success.calls[0].message, 'Sayın Ayşe Örnek')
  assert.equal(success.calls[0].kaynak, 'vps')
  assert.equal(success.updates[0].payload.status, 'gonderildi')

  const failed = setup({ recipients: [recipient], webResult: { ok: false, not: 'QR gerekli' } })
  const failure = await failed.sendAnnouncementToRecipients('test', { whatsapp_channel: 'web' })
  assert.equal(failure.sent, 0)
  assert.equal(failure.failed, 1)
  assert.match(failure.errors[0].message, /QR gerekli/)
  assert.equal(failed.updates[0].payload.status, 'basarisiz')

  const partial = setup({ recipients: [recipient], webResult: args => args.phone.endsWith('2') ? { ok: false, not: 'bağlantı yok' } : { ok: true, otomatik: true } })
  const partialResult = await partial.sendAnnouncementToRecipients('test', { whatsapp_channel: 'web' })
  assert.equal(partialResult.failed, 1)
  assert.match(partialResult.errors[0].message, /1\/2.*Tekrar göndermeden/)

  const desktop = setup({ recipients: [recipient], desktopResult: { ok: false, not: 'Uygulama yok' } })
  const desktopFailure = await desktop.sendAnnouncementToRecipients('test', { whatsapp_channel: 'masaustu' })
  assert.equal(desktopFailure.failed, 1)
  assert.equal(desktop.calls[0].action, 'whatsapp-desktop-gonder')

  const api = setup({ recipients: [recipient], apiResult: { ok: false, error: { message: 'API reddetti' } } })
  const apiFailure = await api.sendAnnouncementToRecipients('test', { whatsapp_channel: 'api' })
  assert.equal(apiFailure.failed, 1)
  assert.match(apiFailure.errors[0].message, /API reddetti/)
  const apiSuccess = setup({ recipients: [recipient] })
  assert.equal((await apiSuccess.sendAnnouncementToRecipients('test', { whatsapp_channel: 'api' })).sent, 1)
  const apiUnconfirmed = setup({ recipients: [recipient], apiResult: { ok: true } })
  assert.equal((await apiUnconfirmed.sendAnnouncementToRecipients('test', { whatsapp_channel: 'api' })).failed, 1)

  const email = setup({ recipients: [{ id: 2, channel: 'email', clients: { name: 'Örnek', email: 'test@example.test' } }], emailFails: true })
  const emailFailure = await email.sendAnnouncementToRecipients('test', { whatsapp_channel: 'web' })
  assert.equal(emailFailure.failed, 1)
  assert.match(emailFailure.errors[0].message, /SMTP hatası/)

  const empty = setup()
  await assert.rejects(empty.sendAnnouncementToRecipients('test', { whatsapp_channel: 'web' }), /Bekleyen alıcı bulunamadı/)
  const insert = setup({ insertError: true })
  await assert.rejects(insert.addRecipients('test', [1], 'whatsapp'), /Alıcılar eklenemedi/)

  const templates = setup()
  const original = templates.getAnnouncementTemplates()[0]
  const custom = templates.addCustomTemplate({ title: 'Özel', message: 'İlk mesaj' })
  templates.updateAnnouncementTemplate(original.id, { title: 'Yeni başlık', message: 'Merhaba {musteri_adi}' })
  templates.updateAnnouncementTemplate(custom.id, { title: 'Düzeltilmiş', message: 'Yeni mesaj' })
  assert.equal(templates.getAnnouncementTemplates().find(item => item.id === original.id).message, 'Merhaba {musteri_adi}')
  assert.equal(templates.getAnnouncementTemplates().find(item => item.id === custom.id).message, 'Yeni mesaj')
  assert.throws(() => templates.updateAnnouncementTemplate('yok', { title: 'x', message: 'y' }), /Şablon bulunamadı/)
  templates.deleteCustomTemplate(custom.id)
  assert.equal(templates.getAnnouncementTemplates().some(item => item.id === custom.id), false)

  const display = fs.readFileSync('src/utils/clientDisplay.js', 'utf8').replaceAll('export function', 'function')
  const { sortClients } = vm.runInNewContext(display + '\n({ sortClients })')
  assert.equal(sortClients([{ name: 'Şule' }, { name: 'İpek' }, { name: 'Ahmet' }]).map(item => item.name).join(','), 'Ahmet,İpek,Şule')
  assert.match(fs.readFileSync('src/pages/DuyuruMerkezi.jsx', 'utf8'), /sortClients\(clients\.filter/)
  console.log('Duyuru sıralaması, kanal seçimi ve gönderim sonuçları doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
