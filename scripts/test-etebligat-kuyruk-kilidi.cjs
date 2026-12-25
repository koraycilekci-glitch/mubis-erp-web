const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8').replace(/\r\n/g, '\n')
const start = source.indexOf('function kuyruktaCalistir(')
const end = source.indexOf('\n// 2.8.31:', start)
assert.ok(start >= 0 && end > start)
const context = vm.createContext({
  isKuyrugu: Promise.resolve(),
  kuyruktaBekleyen: 0,
  elleBekleyen: 0,
  TUM_ISLER_DURDUR: false,
  SUNUCU_MODU: false,
  elleIsAktif: 0,
  kuyrukGerekli: () => true,
  console: { log: () => {} },
  setTimeout, clearTimeout, setInterval, clearInterval
})
vm.runInContext(source.slice(start, end), context)
const run = context.kuyruktaCalistir
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

;(async () => {
  let finish
  let secondStarted = false
  const first = run('protected', () => new Promise(resolve => { finish = resolve }), 20, { sureAsimindaKilidiKoru: true })
  const second = run('next', async () => { secondStarted = true; return 'completed' }, 100)
  await assert.rejects(first, /tamamlanmasi bekleniyor/)
  await delay(30)
  assert.equal(secondStarted, false)
  assert.equal(context.kuyruktaBekleyen, 2)
  finish('late')
  assert.equal(await second, 'completed')
  assert.equal(secondStarted, true)
  assert.equal(context.kuyruktaBekleyen, 0)

  let rejectFirst
  let thirdStarted = false
  const rejecting = run('protected-reject', () => new Promise((_, reject) => { rejectFirst = reject }), 20, { sureAsimindaKilidiKoru: true })
  const third = run('next-reject', async () => { thirdStarted = true }, 100)
  await assert.rejects(rejecting, /tamamlanmasi bekleniyor/)
  assert.equal(thirdStarted, false)
  rejectFirst(new Error('late failure'))
  await third
  assert.equal(thirdStarted, true)
  assert.equal(context.kuyruktaBekleyen, 0)

  const ordinary = run('ordinary', () => new Promise(() => {}), 20)
  await assert.rejects(ordinary, /Kuyruk serbest birakildi/)
  assert.equal(await run('after-ordinary', async () => 'ok', 100), 'ok')
  assert.equal(context.kuyruktaBekleyen, 0)
  console.log('Korunan e-Tebligat kuyruk kilidi testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
