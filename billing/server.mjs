import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { BillingError as HttpError, createPayPalBilling, paypalRequest } from './paypal.mjs'
import { createOpenAIResumeReview, readResumeReview } from './resume-ai.mjs'

const idPattern = /^cus_[A-Za-z0-9]{8,80}$/
const pricePattern = /^price_[A-Za-z0-9]{8,80}$/
const retained = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused'])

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

export function createBillingServer({ stripe, paypal, signingKey, price, legacyPrices = [], publicOrigin, resumeReview }) {
  if (!stripe && !paypal) throw new Error('Configure at least one billing provider.')
  if (stripe && (!pricePattern.test(price) || legacyPrices.some((item) => !pricePattern.test(item))))
    throw new Error('Configure valid Stripe prices for OmniTool Pro.')
  const key = Buffer.from(signingKey, 'base64url')
  if (key.length < 32) throw new Error('Configure a private billing signing key of at least 32 random bytes.')
  const origin = new URL(publicOrigin)
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/')
    throw new Error('Configure the billing service public HTTPS origin.')
  const prices = new Set([price, ...legacyPrices])
  const activeCheckouts = new Map()
  const rate = new Map()
  const resumeRate = new Map()
  let rateWindow = 0
  let reviewWindow = 0
  const signature = (customer) => createHmac('sha256', key).update('omnitool:billing:v1:' + customer).digest()
  const token = (customer) => customer + '.' + signature(customer).toString('base64url')
  const identity = (header) => {
    const [customer, mac, extra] = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).split('.') : []
    const provided = Buffer.from(mac ?? '', 'base64url')
    const known = (stripe && idPattern.test(customer ?? '')) || paypal?.owns(customer ?? '')
    if (extra !== undefined || !known || !/^[\w-]{43}$/.test(mac ?? '') ||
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
  const subscriptionStatus = async (customer) => {
    if (paypal?.owns(customer)) return paypal.status(customer)
    const items = await subscriptions(customer)
    return { pro: items.some((item) => item.status === 'active' || item.status === 'trialing'), subscribed: !!items.length }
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
      if (request.method === 'GET' && request.url?.split('?')[0] === '/complete') {
        response.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' })
        response.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>OmniTool billing</title><h1>Return to OmniTool</h1><p>Open Settings and refresh your subscription status.</p></html>')
        return
      }
      if (request.method === 'POST' && request.url === '/v1/resume/review') {
        if (!resumeReview) throw new HttpError(404, 'AI review is unavailable.')
        const customer = identity(request.headers.authorization)
        if (!(await subscriptionStatus(customer)).pro) throw new HttpError(403, 'AI review requires OmniTool Pro.')
        const hour = Math.floor(Date.now() / 3_600_000)
        if (hour !== reviewWindow) { resumeRate.clear(); reviewWindow = hour }
        if ((resumeRate.get(customer) ?? 0) >= 8 || (resumeRate.size >= 5000 && !resumeRate.has(customer)))
          throw new HttpError(429, 'The AI review limit is reached. Try again later.')
        const payload = await readResumeReview(request)
        if ((resumeRate.get(customer) ?? 0) >= 8) throw new HttpError(429, 'The AI review limit is reached. Try again later.')
        resumeRate.set(customer, (resumeRate.get(customer) ?? 0) + 1)
        json(200, { suggestions: await resumeReview(payload) })
        return
      }
      if (request.method !== 'POST' ||
          !['/v1/options', '/v1/account', '/v1/account/paypal', '/v1/status', '/v1/checkout', '/v1/portal'].includes(request.url))
        throw new HttpError(404, 'Billing endpoint not found.')
      if ((request.headers['content-length'] ?? '0') !== '0' || request.headers['transfer-encoding'])
        throw new HttpError(400, 'Unexpected request body.')
      if (request.url === '/v1/options') {
        json(200, { stripe: !!stripe, paypal: paypal?.mode, ...(resumeReview ? { resumeAi: true } : {}) })
        return
      }
      if (request.url === '/v1/account' || request.url === '/v1/account/paypal') {
        const attempt = request.headers['x-omnitool-attempt']
        if (typeof attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(attempt)) throw new HttpError(400, 'Invalid account request.')
        if (request.url === '/v1/account/paypal') {
          if (!paypal) throw new HttpError(404, 'PayPal checkout is unavailable.')
          json(200, { key: token(paypal.newAccount()) })
          return
        }
        if (!stripe) throw new HttpError(404, 'Card checkout is unavailable.')
        const account = await stripe('customers', {
          form: { 'metadata[service]': 'omnitool-pro' }, idempotency: 'omnitool-customer-' + attempt,
        })
        if (!idPattern.test(account.id)) throw new HttpError(502, 'Billing account could not be created.')
        json(200, { key: token(account.id) })
        return
      }
      const customer = identity(request.headers.authorization)
      const paypalAccount = paypal?.owns(customer)
      if (request.url === '/v1/status') {
        json(200, await subscriptionStatus(customer))
        return
      }
      if (request.url === '/v1/portal') {
        if (paypalAccount) {
          json(200, await paypal.portal(customer))
          return
        }
        if (!(await subscriptions(customer)).length) throw new HttpError(409, 'There is no subscription to manage.')
        const portal = await stripe('billing_portal/sessions', { form: { customer, return_url: origin.origin + '/complete' } })
        json(200, { url: portal.url })
        return
      }
      let pending = activeCheckouts.get(customer)
      if (!pending) {
        pending = (paypalAccount ? paypal.checkout(customer) : checkout(customer)).finally(() => activeCheckouts.delete(customer))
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
  const {
    STRIPE_SECRET_KEY, BILLING_SIGNING_KEY, BILLING_PUBLIC_ORIGIN, STRIPE_PRO_PRICE_ID, STRIPE_LEGACY_PRO_PRICES, PORT,
    PAYPAL_MODE, PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_PLAN_ID, BILLING_PAYPAL_STATE_DIR,
    OPENAI_API_KEY, OPENAI_RESUME_MODEL,
  } = process.env
  if (!BILLING_SIGNING_KEY || !BILLING_PUBLIC_ORIGIN) throw new Error('Configure billing before starting the service.')
  if (PAYPAL_MODE === 'sandbox' && /^(sk|rk)_live_/.test(STRIPE_SECRET_KEY ?? ''))
    throw new Error('Use PayPal sandbox with a separate test billing deployment.')
  const paypal = PAYPAL_MODE && createPayPalBilling({
    mode: PAYPAL_MODE, planId: PAYPAL_PLAN_ID, stateDirectory: BILLING_PAYPAL_STATE_DIR, publicOrigin: BILLING_PUBLIC_ORIGIN,
    request: paypalRequest({ mode: PAYPAL_MODE, clientId: PAYPAL_CLIENT_ID, clientSecret: PAYPAL_CLIENT_SECRET }),
  })
  const server = createBillingServer({
    stripe: STRIPE_SECRET_KEY ? stripeRequest(STRIPE_SECRET_KEY) : undefined, paypal,
    signingKey: BILLING_SIGNING_KEY, price: STRIPE_PRO_PRICE_ID,
    legacyPrices: (STRIPE_LEGACY_PRO_PRICES ?? '').split(',').map((item) => item.trim()).filter(Boolean),
    publicOrigin: BILLING_PUBLIC_ORIGIN,
    resumeReview: OPENAI_API_KEY && OPENAI_RESUME_MODEL
      ? createOpenAIResumeReview({ apiKey: OPENAI_API_KEY, model: OPENAI_RESUME_MODEL }) : undefined,
  })
  server.listen(Number(PORT ?? '8080'), process.env.BILLING_BIND ?? '127.0.0.1')
}
