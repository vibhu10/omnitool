import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { billingKeyPattern, type BillingProvider, type BillingStatus } from '../../../src/shared/types/billing'
import { hideContactDetails } from '../../../src/shared/resume/review'
import type { RegisterIpc } from '../../shared/ipc'
import { electron } from '../../shared/runtime'
import { recordValue, stringValue } from '../../shared/validation'

const refreshInterval = 60_000
const providerFor = (credential: string): BillingProvider => credential.startsWith('ppl_') ? 'paypal' : 'stripe'
const paypalModeFor = (credential: string): 'sandbox' | 'live' | undefined =>
  credential.startsWith('ppl_sandbox_') ? 'sandbox' : credential.startsWith('ppl_live_') ? 'live' : undefined

export function registerBilling(register: RegisterIpc, directory: string, configuredOrigin: string | undefined) {
  const origin = configuredOrigin ? new URL(configuredOrigin) : undefined
  if (origin && (origin.protocol !== 'https:' || origin.href !== origin.origin + '/'))
    throw new Error('The billing service must use a dedicated HTTPS origin.')
  const filename = path.join(directory, 'billing-key.bin')
  let key: string | null | undefined
  let cached: { key: string; checked: number; status: BillingStatus } | undefined
  let changing = false

  const encryptedStorage = () => electron.safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || electron.safeStorage.getSelectedStorageBackend() !== 'basic_text')
  const readKey = async () => {
    if (key !== undefined) return key
    if (!encryptedStorage()) return null
    try {
      const details = await fs.stat(filename)
      if (details.size > 2048) throw new Error('Invalid billing credential.')
      const decrypted = electron.safeStorage.decryptString(await fs.readFile(filename))
      key = billingKeyPattern.test(decrypted) ? decrypted : null
    } catch { key = null }
    return key
  }
  const saveKey = async (value: string) => {
    const encrypted = electron.safeStorage.encryptString(value)
    const temporary = filename + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temporary, encrypted, { flag: 'wx', mode: 0o600 })
      await fs.rename(temporary, filename)
    } finally { await fs.unlink(temporary).catch(() => undefined) }
    key = value
    cached = undefined
  }
  const service = async (endpoint: string, credential?: string, body?: Record<string, string>) => {
    if (!origin || !encryptedStorage()) throw new Error('Secure billing is unavailable in this installation.')
    const response = await fetch(new URL('/v1/' + endpoint, origin), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(body ? 38_000 : 20_000),
      headers: {
        ...(credential ? { Authorization: 'Bearer ' + credential } : { 'X-OmniTool-Attempt': randomUUID() }),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => { throw new Error('Could not reach the billing service. Try again when online.') })
    if (response.status === 404 && endpoint === 'options') return { stripe: true }
    if (response.status === 401) throw new Error('The recovery key is invalid.')
    if (response.status === 403 && body) throw new Error('AI review requires OmniTool Pro.')
    if (response.status === 429 && body) throw new Error('The AI review limit is reached. Try again later.')
    if (response.status === 409) throw new Error('Use Manage subscription to view your existing plan.')
    if (!response.ok) throw new Error('Billing is temporarily unavailable.')
    return await response.json() as Record<string, unknown>
  }
  const statusFor = async (credential: string) => {
    const updated = await service('status', credential)
    if (typeof updated.pro !== 'boolean' || typeof updated.subscribed !== 'boolean' || (updated.pro && !updated.subscribed))
      throw new Error('Could not verify the subscription.')
    return { available: true, linked: true, subscribed: updated.subscribed, pro: updated.pro,
      providers: [providerFor(credential)], paypalMode: paypalModeFor(credential) }
  }
  const status = async (refresh: boolean): Promise<BillingStatus> => {
    const available = !!origin && encryptedStorage()
    const credential = available ? await readKey() : null
    if (!credential) {
      const options = available && refresh ? await service('options') : {}
      const paypalMode = options.paypal === 'sandbox' || options.paypal === 'live' ? options.paypal : undefined
      const providers: BillingProvider[] = []
      if (options.stripe === true) providers.push('stripe')
      if (paypalMode) providers.push('paypal')
      return { available, linked: false, subscribed: false, pro: false, providers, paypalMode }
    }
    if (!refresh && cached?.key === credential && Date.now() - cached.checked < refreshInterval) return cached.status
    const result = await statusFor(credential)
    cached = { key: credential, checked: Date.now(), status: result }
    return result
  }
  const openBillingPage = async (page: 'checkout' | 'portal', credential: string) => {
    const result = await service(page, credential)
    if (typeof result.url !== 'string') throw new Error('The billing session could not be opened.')
    const url = new URL(result.url)
    const paypalMode = paypalModeFor(credential)
    const trusted = paypalMode
      ? url.origin === (paypalMode === 'sandbox' ? 'https://www.sandbox.paypal.com' : 'https://www.paypal.com') &&
        (page === 'checkout'
          ? url.pathname === '/webapps/billing/subscriptions' && !!url.searchParams.get('ba_token')
          : url.pathname === '/myaccount/autopay/')
      : url.origin === (page === 'checkout' ? 'https://checkout.stripe.com' : 'https://billing.stripe.com')
    if (!trusted || url.username || url.password)
      throw new Error('The billing service returned an invalid page.')
    await electron.shell.openExternal(url.href)
  }
  const update = async <T,>(action: () => Promise<T>) => {
    if (changing) throw new Error('Finish the current billing action first.')
    changing = true
    try { return await action() }
    finally { changing = false }
  }
  register('billing:status', () => status(true))
  register('billing:checkout', (requested) => update(async () => {
    if (requested !== undefined && requested !== 'stripe' && requested !== 'paypal') throw new Error('Choose a valid payment method.')
    let credential = await readKey()
    const provider = requested ?? (credential ? providerFor(credential) : 'stripe')
    if (credential && providerFor(credential) !== provider) throw new Error('This device is linked to a different billing account.')
    if (!credential) {
      const created = await service(provider === 'paypal' ? 'account/paypal' : 'account')
      if (typeof created.key !== 'string' || !billingKeyPattern.test(created.key) || providerFor(created.key) !== provider)
        throw new Error('Could not create a billing account.')
      credential = created.key
      await saveKey(credential)
    }
    await openBillingPage('checkout', credential)
  }))
  register('billing:portal', () => update(async () => {
    const credential = await readKey()
    if (!credential) throw new Error('Restore your subscription first.')
    await openBillingPage('portal', credential)
  }))
  register('billing:restore', (value) => update(async () => {
    if (typeof value !== 'string' || value.length > 160 || !billingKeyPattern.test(value.trim())) throw new Error('Enter a valid recovery key.')
    const credential = value.trim()
    const result = await statusFor(credential)
    await saveKey(credential)
    cached = { key: credential, checked: Date.now(), status: result }
    return result
  }))
  register('billing:recoveryKey', async () => {
    const credential = await readKey()
    if (!credential) throw new Error('There is no billing account on this device.')
    return credential
  })
  register('resume:aiAvailable', async () => !!origin && encryptedStorage() && (await service('options')).resumeAi === true)
  register('resume:review', (value) => update(async () => {
    const input = recordValue(value)
    const resume = hideContactDetails(stringValue(input.resume, 'resume text', 20_000)).slice(0, 20_000)
    const target = hideContactDetails(stringValue(input.target, 'job description', 3500)).slice(0, 3500)
    if (resume.trim().length < 40) throw new Error('Enter resume text before requesting AI review.')
    const credential = await readKey()
    if (!credential) throw new Error('AI review requires OmniTool Pro.')
    const result = await service('resume/review', credential, { resume, target })
    if (!Array.isArray(result.suggestions) || result.suggestions.length > 6) throw new Error('Invalid AI review response.')
    return result.suggestions.map((value) => {
      const tip = recordValue(value)
      return { area: stringValue(tip.area, 'suggestion label', 80), recommendation: stringValue(tip.recommendation, 'suggestion', 700) }
    })
  }))
  return async () => {
    if (!(await status(false)).pro)
      throw new Error('This edit uses OmniTool Pro. Activate Pro in Settings, or remove the Pro effects to export for free.')
  }
}
