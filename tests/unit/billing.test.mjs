import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createBillingServer } from '../../billing/server.mjs'

test('billing creates and reuses hosted checkout, verifies the paid plan, and handles cancellation', async (context) => {
  const customer = 'cus_test123456'
  const price = 'price_test123456'
  let purchases = []
  let openSessions = []
  let checkoutCalls = 0
  const portalUrl = 'https://billing.stripe.com/p/session-example'
  const checkoutUrl = 'https://checkout.stripe.com/c/pay/session-example'
  const stripe = async (operation, options) => {
    if (operation === 'customers') return { id: customer }
    assert.equal(options.form?.customer ?? options.query?.customer, customer)
    if (operation === 'subscriptions') return { data: purchases, has_more: false }
    if (operation === 'billing_portal/sessions') return { url: portalUrl }
    if (operation === 'checkout/sessions' && options.query) return { data: openSessions }
    assert.equal(operation, 'checkout/sessions')
    assert.equal(options.form['line_items[0][price]'], price)
    assert.equal(options.form.currency, undefined)
    assert.equal(options.form.success_url, 'https://billing.example.test/complete')
    assert.ok(options.idempotency.startsWith('omnitool-checkout-'))
    checkoutCalls++
    openSessions = [{ mode: 'subscription', metadata: { service: 'omnitool-pro' }, url: checkoutUrl }]
    return { url: checkoutUrl }
  }
  const server = createBillingServer({
    stripe, signingKey: randomBytes(32).toString('base64url'), price, publicOrigin: 'https://billing.example.test',
  })
  context.after(() => { server.closeAllConnections(); server.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = 'http://127.0.0.1:' + server.address().port
  const post = (action, headers) => fetch(host + '/v1/' + action, { method: 'POST', headers })
  const account = await post('account', { 'X-OmniTool-Attempt': randomUUID() })
  assert.equal(account.headers.get('cache-control'), 'no-store')
  const { key } = await account.json()
  const auth = { Authorization: 'Bearer ' + key }
  const status = async () => (await post('status', auth)).json()
  assert.equal((await post('status', { Authorization: 'Bearer ' + customer + '.' + 'A'.repeat(43) })).status, 401)
  assert.deepEqual(await status(), { pro: false, subscribed: false })
  const results = await Promise.all(Array.from({ length: 3 }, async () => (await post('checkout', auth)).json()))
  assert.deepEqual(results, Array.from({ length: 3 }, () => ({ url: checkoutUrl })))
  assert.equal(checkoutCalls, 1)
  assert.deepEqual(await (await post('checkout', auth)).json(), { url: checkoutUrl })
  assert.equal(checkoutCalls, 1)
  assert.deepEqual(await (await post('portal', auth)).status, 409)
  purchases = [{ status: 'active', items: { data: [{ price: { id: 'price_other1234' } }] } }]
  assert.deepEqual(await status(), { pro: false, subscribed: false })
  purchases[0].items.data[0].price.id = price
  assert.deepEqual(await status(), { pro: true, subscribed: true })
  assert.equal((await post('checkout', auth)).status, 409)
  assert.deepEqual(await (await post('portal', auth)).json(), { url: portalUrl })
  purchases[0].status = 'past_due'
  assert.deepEqual(await status(), { pro: false, subscribed: true })
  purchases[0].status = 'canceled'
  assert.deepEqual(await status(), { pro: false, subscribed: false })
})
