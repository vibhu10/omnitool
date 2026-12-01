import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { billingKeyPattern, type BillingStatus } from '../../../src/shared/types/billing'
import type { RegisterIpc } from '../../shared/ipc'
import { electron } from '../../shared/runtime'

const refreshInterval = 60_000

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
  const service = async (endpoint: string, credential?: string) => {
    if (!origin || !encryptedStorage()) throw new Error('Secure billing is unavailable in this installation.')
    const response = await fetch(new URL('/v1/' + endpoint, origin), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: credential ? { Authorization: 'Bearer ' + credential } : { 'X-OmniTool-Attempt': randomUUID() },
    }).catch(() => { throw new Error('Could not reach the billing service. Try again when online.') })
    if (response.status === 401) throw new Error('The recovery key is invalid.')
    if (response.status === 409) throw new Error('Use Manage subscription to view your existing plan.')
    if (!response.ok) throw new Error('Billing is temporarily unavailable.')
    return await response.json() as Record<string, unknown>
  }
  const statusFor = async (credential: string) => {
    const updated = await service('status', credential)
    if (typeof updated.pro !== 'boolean' || typeof updated.subscribed !== 'boolean' || (updated.pro && !updated.subscribed))
      throw new Error('Could not verify the subscription.')
    return { available: true, linked: true, subscribed: updated.subscribed, pro: updated.pro }
  }
  const status = async (refresh: boolean): Promise<BillingStatus> => {
    const available = !!origin && encryptedStorage()
    const credential = available ? await readKey() : null
    if (!credential) return { available, linked: false, subscribed: false, pro: false }
    if (!refresh && cached?.key === credential && Date.now() - cached.checked < refreshInterval) return cached.status
    const result = await statusFor(credential)
    cached = { key: credential, checked: Date.now(), status: result }
    return result
  }
  const openBillingPage = async (page: 'checkout' | 'portal', credential: string) => {
    const result = await service(page, credential)
    if (typeof result.url !== 'string') throw new Error('The billing session could not be opened.')
    const url = new URL(result.url)
    const host = page === 'checkout' ? 'checkout.stripe.com' : 'billing.stripe.com'
    if (url.origin !== 'https://' + host || url.username || url.password)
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
  register('billing:checkout', () => update(async () => {
    let credential = await readKey()
    if (!credential) {
      const created = await service('account')
      if (typeof created.key !== 'string' || !billingKeyPattern.test(created.key)) throw new Error('Could not create a billing account.')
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
  return async () => {
    if (!(await status(false)).pro)
      throw new Error('This edit uses OmniTool Pro. Activate Pro in Settings, or remove the Pro effects to export for free.')
  }
}
