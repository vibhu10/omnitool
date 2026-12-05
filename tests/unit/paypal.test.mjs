import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPayPalBilling, paypalRequest } from '../../billing/paypal.mjs'
import { createBillingServer } from '../../billing/server.mjs'

test('PayPal client authenticates once and uses sandbox REST without forwarding credentials to redirects', async () => {
  const calls = []
  const request = paypalRequest({ mode: 'sandbox', clientId: 'test-id', clientSecret: 'test-secret', fetcher: async (url, options) => {
    calls.push({ url, options })
    assert.equal(options.redirect, 'error')
    return Response.json(url.endsWith('/token') ? { access_token: 'fake-token', expires_in: 3600 } : {})
  } })
  await Promise.all([request('/v1/billing/plans/P-EXAMPLE'), request('/v1/billing/subscriptions/I-EXAMPLE')])
  assert.equal(calls.length, 3)
  assert.equal(calls[0].url, 'https://api-m.sandbox.paypal.com/v1/oauth2/token')
  assert.equal(calls[0].options.body, 'grant_type=client_credentials')
  assert.equal(calls[1].options.headers.Authorization, 'Bearer fake-token')
  assert.equal(calls[2].options.headers.Authorization, 'Bearer fake-token')
})

test('PayPal checkout is reusable, restores after a restart, and requires a verified paid subscription', async (context) => {
  const temp = path.resolve(os.tmpdir())
  const directory = await fs.mkdtemp(path.join(temp, 'omnitool-paypal-'))
  assert.equal(path.dirname(directory), temp)
  context.after(() => fs.rm(directory, { recursive: true, force: true }))
  const planId = 'P-EXAMPLEPAYPALPLAN'
  const approval = 'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-test'
  let count = 0
  let subscription
  const requestKeys = []
  const request = async (endpoint, options) => {
    if (endpoint === '/v1/billing/plans/' + planId) return {
      id: planId, status: 'ACTIVE', billing_cycles: [{
        tenure_type: 'REGULAR', frequency: { interval_unit: 'MONTH', interval_count: 1 },
        total_cycles: 0, pricing_scheme: { fixed_price: { currency_code: 'USD', value: '7.99' } },
      }],
    }
    if (endpoint === '/v1/billing/subscriptions') {
      assert.equal(options.body.plan_id, planId)
      assert.equal(options.body.application_context.return_url, 'https://billing.example.test/complete')
      assert.equal(options.body.application_context.shipping_preference, 'NO_SHIPPING')
      requestKeys.push(options.idempotency)
      subscription = { id: 'I-EXAMPLEPAYPAL' + ++count, plan_id: planId, custom_id: options.body.custom_id, status: 'APPROVAL_PENDING' }
      return { ...subscription, links: [{ href: approval, rel: 'approve', method: 'GET' }] }
    }
    assert.equal(endpoint, '/v1/billing/subscriptions/' + subscription.id)
    return subscription
  }
  const signingKey = randomBytes(32).toString('base64url')
  const publicOrigin = 'https://billing.example.test'
  const start = async (mode = 'sandbox') => {
    const paypal = createPayPalBilling({ request, mode, planId, stateDirectory: directory, publicOrigin })
    const server = createBillingServer({ paypal, signingKey, publicOrigin })
    context.after(() => { server.closeAllConnections(); server.close() })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return 'http://127.0.0.1:' + server.address().port
  }
  let host = await start()
  const post = (endpoint, headers) => fetch(host + '/v1/' + endpoint, { method: 'POST', headers })
  assert.deepEqual(await (await post('options')).json(), { stripe: false, paypal: 'sandbox' })
  const account = await post('account/paypal', { 'X-OmniTool-Attempt': randomUUID() })
  const { key } = await account.json()
  const auth = { Authorization: 'Bearer ' + key }
  const status = async () => (await post('status', auth)).json()
  assert.deepEqual(await status(), { subscribed: false, pro: false })
  assert.equal((await post('status', { Authorization: 'Bearer ' + key.split('.')[0] + '.' + 'A'.repeat(43) })).status, 401)
  assert.deepEqual(await Promise.all(Array.from({ length: 3 }, async () => (await post('checkout', auth)).json())), Array(3).fill({ url: approval }))
  assert.equal(count, 1)
  assert.equal((await fetch(host + '/complete?subscription_id=' + subscription.id)).status, 200)
  assert.deepEqual(await status(), { subscribed: false, pro: false })
  host = await start()
  assert.deepEqual(await (await post('checkout', auth)).json(), { url: approval })
  assert.equal(count, 1)
  subscription.status = 'ACTIVE'
  assert.deepEqual(await status(), { subscribed: true, pro: false })
  subscription.billing_info = {
    failed_payments_count: 0, outstanding_balance: { currency_code: 'USD', value: '0.00' },
    last_payment: { amount: { currency_code: 'USD', value: '7.99' }, time: '2026-11-01T10:00:00Z' },
  }
  assert.deepEqual(await status(), { subscribed: true, pro: true })
  assert.equal((await post('checkout', auth)).status, 409)
  assert.deepEqual(await (await post('portal', auth)).json(), { url: 'https://www.sandbox.paypal.com/myaccount/autopay/' })
  subscription.billing_info.failed_payments_count = 1
  assert.deepEqual(await status(), { subscribed: true, pro: false })
  subscription.status = 'CANCELLED'
  assert.deepEqual(await status(), { subscribed: false, pro: false })
  assert.deepEqual(await (await post('checkout', auth)).json(), { url: approval })
  assert.equal(count, 2)
  assert.notEqual(requestKeys[0], requestKeys[1])
  host = await start('live')
  assert.equal((await post('status', auth)).status, 401)
})
