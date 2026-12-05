import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'

const planPattern = /^P-[A-Z0-9]{12,40}$/
const subscriptionPattern = /^I-[A-Z0-9]{8,40}$/
export const paypalAccountPattern = /^ppl_(sandbox|live)_[a-f0-9]{32}$/

export class BillingError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const unavailable = () => new BillingError(502, 'PayPal is temporarily unavailable.')

export function paypalRequest({ mode, clientId, clientSecret, fetcher = fetch }) {
  if (!['sandbox', 'live'].includes(mode) || !clientId || !clientSecret || clientId.includes(':'))
    throw new Error('Configure PayPal mode and REST app credentials.')
  const root = mode === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com'
  const client = Buffer.from(clientId + ':' + clientSecret).toString('base64')
  let accessToken
  let expiresAt = 0
  let authenticating
  const authenticate = async () => {
    const response = await fetcher(root + '/v1/oauth2/token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { Authorization: 'Basic ' + client, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    })
    if (!response.ok) throw unavailable()
    const data = await response.json()
    if (!data.access_token || typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) throw unavailable()
    expiresAt = Date.now() + Math.max(0, data.expires_in - 60) * 1000
    accessToken = data.access_token
    return accessToken
  }
  return async (endpoint, { body, idempotency } = {}) => {
    if (!accessToken || Date.now() >= expiresAt) {
      authenticating ??= authenticate().finally(() => { authenticating = undefined })
      await authenticating
    }
    const response = await fetcher(root + endpoint, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: 'Bearer ' + accessToken, Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(idempotency ? { 'PayPal-Request-Id': idempotency } : {}),
      },
      body: body && JSON.stringify(body),
    })
    if (response.status === 401) expiresAt = 0
    if (!response.ok) throw unavailable()
    return response.json()
  }
}

function recordStore(location) {
  const folder = path.resolve(location)
  const filename = (account) => {
    if (!paypalAccountPattern.test(account)) throw new BillingError(401, 'The recovery key is invalid.')
    return path.join(folder, account + '.json')
  }
  return {
    async read(account) {
      try {
        const record = JSON.parse(await readFile(filename(account), 'utf8'))
        if (!subscriptionPattern.test(record.id) || typeof record.approval !== 'string') throw unavailable()
        return record
      } catch (error) {
        if (error.code === 'ENOENT') return null
        throw error
      }
    },
    async write(account, record) {
      const target = filename(account)
      const temporary = target + '.' + randomUUID() + '.tmp'
      await mkdir(folder, { recursive: true, mode: 0o700 })
      const handle = await open(temporary, 'wx', 0o600)
      try {
        try {
          await handle.writeFile(JSON.stringify(record), 'utf8')
          await handle.sync()
        } finally { await handle.close() }
        await rename(temporary, target)
      } finally { await unlink(temporary).catch(() => undefined) }
    },
  }
}

export function createPayPalBilling({ request, mode, planId, stateDirectory, publicOrigin }) {
  if (!['sandbox', 'live'].includes(mode) || !planPattern.test(planId ?? '') || !stateDirectory)
    throw new Error('Configure the PayPal subscription plan and private state directory.')
  const origin = new URL(publicOrigin)
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/')
    throw new Error('Configure the billing service public HTTPS origin.')
  const store = recordStore(stateDirectory)
  const browser = mode === 'sandbox' ? 'https://www.sandbox.paypal.com' : 'https://www.paypal.com'
  const prefix = 'ppl_' + mode + '_'
  let planCheck
  let planExpires = 0
  const verifyPlan = async () => {
    const plan = await request('/v1/billing/plans/' + planId)
    const cycle = plan.billing_cycles?.[0]
    const price = cycle?.pricing_scheme?.fixed_price
    if (plan.id !== planId || plan.status !== 'ACTIVE' || plan.billing_cycles?.length !== 1 ||
        cycle.tenure_type !== 'REGULAR' || cycle.frequency?.interval_unit !== 'MONTH' ||
        cycle.frequency.interval_count !== 1 || cycle.total_cycles !== 0 ||
        price?.currency_code !== 'USD' || !/^7\.99$/.test(String(price.value)) ||
        (plan.payment_preferences?.setup_fee && Number(plan.payment_preferences.setup_fee.value) !== 0)) {
      throw new BillingError(503, 'The PayPal plan must be an active, ongoing $7.99 USD monthly plan.')
    }
    planExpires = Date.now() + 5 * 60_000
  }
  const checkPlan = async () => {
    if (Date.now() < planExpires) return
    planCheck ??= verifyPlan().finally(() => { planCheck = undefined })
    await planCheck
  }
  const approval = (value) => {
    const url = typeof value === 'string' && new URL(value)
    if (!url || url.origin !== browser || url.username || url.password ||
        url.pathname !== '/webapps/billing/subscriptions' || !url.searchParams.get('ba_token'))
      throw unavailable()
    return url.href
  }
  const lookup = async (account, record) => {
    if (!record) return null
    const subscription = await request('/v1/billing/subscriptions/' + record.id)
    if (subscription.id !== record.id || subscription.plan_id !== planId || subscription.custom_id !== account)
      throw unavailable()
    return subscription
  }
  const isSubscribed = (subscription) => ['APPROVED', 'ACTIVE', 'SUSPENDED'].includes(subscription?.status)
  const isPaid = (subscription) => {
    const billing = subscription?.billing_info
    const latest = billing?.last_payment
    return subscription?.status === 'ACTIVE' && latest?.amount?.currency_code === 'USD' &&
      Number(latest.amount.value) >= 7.99 && Number.isFinite(Date.parse(latest.time)) &&
      billing.failed_payments_count === 0 &&
      Number(billing.outstanding_balance?.value ?? 0) === 0
  }
  return {
    mode,
    owns: (account) => paypalAccountPattern.test(account) && account.startsWith(prefix),
    newAccount: () => prefix + randomUUID().replaceAll('-', ''),
    async status(account) {
      const current = await lookup(account, await store.read(account))
      return { pro: !!isPaid(current), subscribed: isSubscribed(current) }
    },
    async checkout(account) {
      const stored = await store.read(account)
      const current = await lookup(account, stored)
      if (current?.status === 'APPROVAL_PENDING') return { url: approval(stored.approval) }
      if (current && !['CANCELLED', 'EXPIRED'].includes(current.status))
        throw new BillingError(409, 'Manage your existing subscription in PayPal.')
      await checkPlan()
      const idempotency = createHash('sha256').update(account + '|' + (stored?.id ?? '')).digest('hex').slice(0, 38)
      const created = await request('/v1/billing/subscriptions', { idempotency, body: {
        plan_id: planId, custom_id: account,
        application_context: {
          brand_name: 'OmniTool Pro', shipping_preference: 'NO_SHIPPING', user_action: 'SUBSCRIBE_NOW',
          return_url: origin.origin + '/complete', cancel_url: origin.origin + '/complete',
        },
      } })
      if (!subscriptionPattern.test(created.id)) throw unavailable()
      const url = approval(created.links?.find((link) => link.rel === 'approve' && link.method === 'GET')?.href)
      await store.write(account, { id: created.id, approval: url })
      return { url }
    },
    async portal(account) {
      const current = await lookup(account, await store.read(account))
      if (!isSubscribed(current)) throw new BillingError(409, 'There is no PayPal subscription to manage.')
      return { url: browser + '/myaccount/autopay/' }
    },
  }
}
