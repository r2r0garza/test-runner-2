import { test } from 'node:test'
import assert from 'node:assert/strict'
import { offlinePair } from './offline.mjs'

const image = process.env.PILOT_PLAYWRIGHT
test('requires a pinned runtime', async () => {
  await assert.rejects(offlinePair('latest', image, () => {}), /image digest/)
})
test('isolates target and Chromium, transfers output and stops a hung worker', { skip: !image }, async () => {
  process.env.PILOT_FAKE_CREDENTIAL = 'canary'
  const check = `
    const assert = require('node:assert/strict'), fs = require('node:fs')
    assert.deepEqual(Object.keys(require('node:os').networkInterfaces()), ['lo'])
    assert.equal(process.env.PILOT_FAKE_CREDENTIAL, undefined)
    assert.equal(process.getuid(), 1001)
    for (const file of ['/var/run/docker.sock','/tmp/other', ...JSON.parse(process.argv[2])])
      assert.ok(!fs.existsSync(file))
    assert.throws(() => fs.writeFileSync('/opt/check/write', 'x'))
    fs.writeFileSync('/tmp/other','x')
    require('node:net').connect(80, '192.0.2.1')
      .on('connect', () => assert.fail('Unexpected route'))
      .on('error', e => assert.equal(e.code,'ENETUNREACH'))
  `
  const paths = JSON.stringify([process.cwd(), new URL(import.meta.url).pathname])
  let reachedTimeoutProbe = false
  await assert.rejects(offlinePair(image, image, async (target, worker) => {
    await target(['node', '-', paths], check)
    await target(['node', '-'], `
      const server = 'require("http").createServer((q,r)=>r.end("ok")).listen(9000,"127.0.0.1")'
      require('node:child_process').spawn(process.execPath, ['-e', server], {
        detached: true, stdio: 'ignore'
      }).unref()
    `)
    const evidence = await worker(['node', '-', paths], check + `
      ;(async () => {
        const browser = await require('playwright').chromium.launch()
        const page = await browser.newPage()
        await page.goto('http://127.0.0.1:9000/')
        console.log(await page.innerText('body'))
        await browser.close()
      })()
    `)
    assert.equal(evidence.trim(), 'ok')
    reachedTimeoutProbe = true
    await worker(['sleep', '30'], '', 500)
  }), /Container timeout/)
  assert.ok(reachedTimeoutProbe)
})
