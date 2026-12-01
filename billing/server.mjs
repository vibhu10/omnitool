import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const idPattern = /^cus_[A-Za-z0-9]{8,80}$/
const pricePattern = /^price_[A-Za-z0-9]{8,80}$/
const retained = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused'])

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

export function stripeRequest(secret) {
  return async (endpoint, { query, form, idempotency } = {}) => {
    const url = new URL('/v1/' + endpoint, 'https://api.stripe.com/')
    if (query) url.search = new URLSearchParams(query)
    const response = await fetch(url, {
      method: form ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: 'Bearer ' + secret, 'Stripe-Version': '2024-06-20',
        ...(idempotency ? { 'Idempotency-Key': idempotency } : {}),
      },
      body: form && new URLSearchParams(form),
    })
    if (!response.ok) throw new HttpError(502, 'Billing is temporarily unavailable.')
    return response.json()
  }
}

export function createBillingServer({ stripe, signingKey, price, legacyPrices = [], publicOrigin }) {
  if (!pricePattern.test(price) || legacyPrices.some((item) => !pricePattern.test(item)))
    throw new Error('Configure valid Stripe prices for OmniTool Pro.')
  const key = Buffer.from(signingKey, 'base64url')
  if (key.length < 32) throw new Error('Configure a private billing signing key of at least 32 random bytes.')
  const origin = new URL(publicOrigin)
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/')
    throw new Error('Configure the billing service public HTTPS origin.')
  const prices = new Set([price, ...legacyPrices])
  const activeCheckouts = new Map()
  const rate = new Map()
  let rateWindow = 0
  const signature = (customer) => createHmac('sha256', key).update('omnitool:billing:v1:' + customer).digest()
  const token = (customer) => customer + '.' + signature(customer).toString('base64url')
  const identity = (header) => {
    const [customer, mac, extra] = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).split('.') : []
    const provided = Buffer.from(mac ?? '', 'base64url')
    if (extra !== undefined || !idPattern.test(customer ?? '') || !/^[\w-]{43}$/.test(mac ?? '') ||
        provided.length !== 32 || !timingSafeEqual(provided, signature(customer)))
      throw new HttpError(401, 'The recovery key is invalid.')
    return customer
  }
  const subscriptions = async (customer) => {
    const result = await stripe('subscriptions', { query: { customer, status: 'all', limit: '100' } })
    if (!Array.isArray(result.data) || result.has_more) throw new HttpError(502, 'Billing account requires support.')
    return result.data.filter((item) => retained.has(item.status) &&
      item.items?.data?.some((line) => prices.has(line.price?.id)))
  }
  const checkout = async (customer) => {
    if ((await subscriptions(customer)).length) throw new HttpError(409, 'Manage your existing subscription in the billing portal.')
    const open = await stripe('checkout/sessions', { query: { customer, status: 'open', limit: '10' } })
    const pending = open.data.find((entry) => entry.mode === 'subscription' && entry.metadata?.service === 'omnitool-pro')
    if (pending?.url) return { url: pending.url }
    const session = await stripe('checkout/sessions', { form: {
      mode: 'subscription', customer,
      'line_items[0][price]': price, 'line_items[0][quantity]': '1',
      'metadata[service]': 'omnitool-pro',
      billing_address_collection: 'required', 'customer_update[address]': 'auto',
      success_url: origin.origin + '/complete', cancel_url: origin.origin + '/complete',
    }, idempotency: 'omnitool-checkout-' + customer + '-' + Math.floor(Date.now() / 1_800_000) })
    return { url: session.url }
  }

  return createServer({ requestTimeout: 15_000, headersTimeout: 5_000, maxHeaderSize: 8192 }, async (request, response) => {
    const headers = {
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      'referrer-policy': 'no-referrer',
    }
    const json = (status, value) => {
      response.writeHead(status, { ...headers, 'content-type': 'application/json' })
      response.end(JSON.stringify(value))
    }
    try {
      const window = Math.floor(Date.now() / 60_000)
      if (window !== rateWindow) { rate.clear(); rateWindow = window }
      const address = request.socket.remoteAddress ?? ''
      const hits = rate.get(address) ?? 0
      if (hits >= 120 || (rate.size >= 10_000 && !rate.has(address))) throw new HttpError(429, 'Try billing again in a minute.')
      rate.set(address, hits + 1)
      if (request.method === 'GET' && request.url === '/complete') {
        response.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' })
        response.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>OmniTool billing</title><h1>Return to OmniTool</h1><p>Open Settings and refresh your subscription status.</p></html>')
        return
      }
      if (request.method !== 'POST' || !['/v1/account', '/v1/status', '/v1/checkout', '/v1/portal'].includes(request.url))
        throw new HttpError(404, 'Billing endpoint not found.')
      if ((request.headers['content-length'] ?? '0') !== '0' || request.headers['transfer-encoding'])
        throw new HttpError(400, 'Unexpected request body.')
      if (request.url === '/v1/account') {
        const attempt = request.headers['x-omnitool-attempt']
        if (typeof attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(attempt)) throw new HttpError(400, 'Invalid account request.')
        const account = await stripe('customers', {
          form: { 'metadata[service]': 'omnitool-pro' }, idempotency: 'omnitool-customer-' + attempt,
        })
        if (!idPattern.test(account.id)) throw new HttpError(502, 'Billing account could not be created.')
        json(200, { key: token(account.id) })
        return
      }
      const customer = identity(request.headers.authorization)
      if (request.url === '/v1/status') {
        const items = await subscriptions(customer)
        json(200, { pro: items.some((item) => item.status === 'active' || item.status === 'trialing'), subscribed: !!items.length })
        return
      }
      if (request.url === '/v1/portal') {
        if (!(await subscriptions(customer)).length) throw new HttpError(409, 'There is no subscription to manage.')
        const portal = await stripe('billing_portal/sessions', { form: { customer, return_url: origin.origin + '/complete' } })
        json(200, { url: portal.url })
        return
      }
      let pending = activeCheckouts.get(customer)
      if (!pending) {
        pending = checkout(customer).finally(() => activeCheckouts.delete(customer))
        activeCheckouts.set(customer, pending)
      }
      json(200, await pending)
    } catch (error) {
      if (!response.headersSent) json(error instanceof HttpError ? error.status : 502,
        { error: error instanceof HttpError ? error.message : 'Billing is temporarily unavailable.' })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { STRIPE_SECRET_KEY, BILLING_SIGNING_KEY, BILLING_PUBLIC_ORIGIN, STRIPE_PRO_PRICE_ID, STRIPE_LEGACY_PRO_PRICES, PORT } = process.env
  if (!STRIPE_SECRET_KEY || !BILLING_SIGNING_KEY || !BILLING_PUBLIC_ORIGIN || !STRIPE_PRO_PRICE_ID) throw new Error('Configure billing before starting the service.')
  const server = createBillingServer({
    stripe: stripeRequest(STRIPE_SECRET_KEY), signingKey: BILLING_SIGNING_KEY, price: STRIPE_PRO_PRICE_ID,
    legacyPrices: (STRIPE_LEGACY_PRO_PRICES ?? '').split(',').map((item) => item.trim()).filter(Boolean),
    publicOrigin: BILLING_PUBLIC_ORIGIN,
  })
  server.listen(Number(PORT ?? '8080'), process.env.BILLING_BIND ?? '127.0.0.1')
}
