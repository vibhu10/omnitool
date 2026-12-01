import { useEffect, useState } from 'react'
import { ExternalLink, Sparkles } from 'lucide-react'
import { desktop, messageOf } from '../../shared/services/desktop'
import type { BillingStatus } from '../../shared/types/billing'

export function SubscriptionSettings() {
  const [status, setStatus] = useState<BillingStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [input, setInput] = useState('')
  const [key, setKey] = useState('')
  useEffect(() => {
    if (!window.omniTool?.billing) return
    let mounted = true
    void desktop().billing.status().then((next) => {
      if (mounted) setStatus(next)
    }).catch((failure: unknown) => { if (mounted) setError(messageOf(failure)) })
    return () => { mounted = false }
  }, [])
  const perform = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setNotice('')
    try { await action() }
    catch (failure) { setError(messageOf(failure)) }
    finally { setBusy(false) }
  }
  const refresh = () => perform(async () => { setStatus(await desktop().billing.status()) })
  return <section className="settings-section" aria-label="Subscription">
    <h4><Sparkles size={17} /> Subscription</h4>
    <div className="setting-row"><div>
      <strong>{status?.pro ? 'OmniTool Pro is active' : 'OmniTool Free'}</strong>
      <p>Core tools, standard transitions, and local export.</p>
    </div></div>
    <div className="setting-row"><div><strong>OmniTool Pro</strong>
      <p>Unlock exports with advanced transitions, clip motion, and color looks. See the price for your region at checkout.</p>
    </div>{status?.available && <button className="utility-button primary" type="button" disabled={busy} onClick={() => void perform(async () => {
      if (status.subscribed) await desktop().billing.portal()
      else {
        await desktop().billing.checkout()
        setStatus(await desktop().billing.status())
        setNotice('Checkout opened in your browser. Come back and refresh when you finish.')
      }
    })}><ExternalLink size={15} />{status.subscribed ? 'Manage subscription' : 'Subscribe to Pro'}</button>}</div>
    {status && !status.available && <p className="muted">Purchase and subscription restore are unavailable in this build.</p>}
    {(status?.available || error) && <div className="tool-actions">
      <button className="utility-button" disabled={busy} onClick={() => void refresh()}>Refresh subscription</button>
      <button className="utility-button" disabled={busy} onClick={() => { setRestoring(!restoring); setKey('') }}>
        {restoring ? 'Cancel restore' : 'Restore with recovery key'}
      </button>
      {status?.linked && <button className="utility-button" disabled={busy} onClick={() => {
        if (key) setKey('')
        else void perform(async () => { setKey(await desktop().billing.recoveryKey()) })
      }}>{key ? 'Hide recovery key' : 'Show recovery key'}</button>}
    </div>}
    {restoring && <form className="setting-row" onSubmit={(event) => {
      event.preventDefault()
      void perform(async () => {
        setStatus(await desktop().billing.restore(input))
        setInput('')
        setRestoring(false)
        setNotice('Billing account restored.')
      })
    }}>
      <label className="field-label">Recovery key<input aria-label="Subscription recovery key" autoComplete="off"
        type="password" spellCheck={false} value={input} maxLength={160} onChange={(event) => setInput(event.target.value)} /></label>
      <button className="utility-button" type="submit" disabled={busy || !input.trim()}>Restore account</button>
    </form>}
    {key && <div className="setting-row"><label className="field-label">Keep this recovery key private
      <input aria-label="Your subscription recovery key" autoComplete="off" readOnly value={key} onFocus={(event) => event.currentTarget.select()} />
    </label></div>}
    {notice && <p className="success-notice" role="status">{notice}</p>}
    {error && <p className="error-notice" role="alert">{error}</p>}
  </section>
}
