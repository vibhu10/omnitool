import { useState } from 'react'
import { ArchiveRestore, Download, FolderOpen, Keyboard, Monitor, ShieldCheck } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop } from '../../shared/services/desktop'
import { AsyncCheckbox, ConfirmDialog, ToolHeader } from '../../shared/components/ToolUi'
import type { AppSettings } from '../../shared/types/desktop'
import { version } from '../../../package.json'
import { SubscriptionSettings } from './SubscriptionSettings'

const tools = ['screen-recorder', 'pdf-tools', 'color-picker', 'website-inspector', 'notes', 'clipboard', 'reminders', 'settings', 'file-studio', 'video-studio', 'resume-builder'] as const

export function SettingsPage() {
  const { data, run, flushNotes } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [notice, setNotice] = useState('')
  const update = (patch: Partial<AppSettings>) =>
    data ? run(() => desktop().workspace.updateSettings(patch)) : Promise.resolve(false)
  const backup = async () => {
    setBusy(true)
    setNotice('')
    if (await flushNotes()) {
      await run(async () => {
        const file = await desktop().workspace.exportBackup()
        if (file) setNotice(`Backup saved: ${file}`)
      })
    }
    setBusy(false)
  }
  const restore = async () => {
    setBusy(true)
    setNotice('')
    if (await flushNotes()) {
      await run(async () => {
        const restored = await desktop().workspace.importBackup()
        if (restored) {
          setRestoring(false)
          setNotice('Workspace restored successfully. Your recordings stay in their current folder.')
        }
      })
    }
    setBusy(false)
  }
  return (
    <section className="tool-page">
      <ToolHeader title="Settings" detail="Make this workspace yours" />
      {notice && <p className="success-notice" role="status">{notice}</p>}
      <SubscriptionSettings />
      <section className="settings-section">
        <h4>Appearance</h4>
        <div className="setting-row">
          <div><strong>Theme</strong><p>Choose a look or follow your device</p></div>
          <select aria-label="Theme" disabled={!data || busy} value={data?.settings.theme ?? 'system'} onChange={(event) => void update({ theme: event.target.value as AppSettings['theme'] })}>
            <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </div>
        <div className="setting-row">
          <div><strong>Start page</strong><p>The tool you see when OmniTool opens</p></div>
          <select aria-label="Start page" disabled={!data || busy} value={data?.settings.startPage ?? 'screen-recorder'} onChange={(event) => void update({ startPage: event.target.value as AppSettings['startPage'] })}>
            {tools.map((id) => <option key={id} value={id}>{id.replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())}</option>)}
          </select>
        </div>
      </section>
      <section className="settings-section">
        <h4>Privacy & notifications</h4>
        <div className="setting-row">
          <div><strong>Desktop notifications</strong><p>Recording completion and scheduled reminders</p></div>
          <AsyncCheckbox label="Desktop notifications" disabled={!data || busy} checked={data?.settings.notifications ?? true} onChange={(checked) => update({ notifications: checked })} />
        </div>
        <div className="setting-row">
          <div><strong>Clipboard history</strong><p>Opt in to save up to 100 text entries on this device. Copied passwords and other sensitive text may be included.</p></div>
          <AsyncCheckbox label="Clipboard history" disabled={!data || busy} checked={data?.settings.clipboardTracking ?? false} onChange={(checked) => update({ clipboardTracking: checked })} />
        </div>
      </section>
      <section className="settings-section">
        <h4>Backup & restore</h4>
        <div className="setting-row">
          <div><strong>Take your workspace with you</strong><p>Back up notes, palettes, reminders, preferences, and clipboard history to a JSON file. Recordings are stored separately.</p></div>
          <button className="utility-button" disabled={!data || busy} onClick={() => void backup()}><Download size={17} />{busy && !restoring ? 'Working...' : 'Export backup'}</button>
        </div>
        <div className="setting-row">
          <div><strong>Restore a backup</strong><p>Replace the current workspace with an OmniTool backup. Export a backup first if you want to keep this workspace.</p></div>
          <button className="utility-button" disabled={!data || busy} onClick={() => setRestoring(true)}><ArchiveRestore size={17} />Restore backup</button>
        </div>
      </section>
      <section className="settings-section">
        <h4>Storage</h4>
        <div className="setting-row">
          <div><strong>Recordings</strong><p>Documents/OmniTool/Recordings</p></div>
          <button className="utility-button" onClick={() => void run(() => desktop().screenRecorder.openFolder())}><FolderOpen size={17} />Open folder</button>
        </div>
        <div className="setting-row">
          <div><strong>Workspace data</strong><p>{data ? `${data.notes.length} notes · ${data.colors.length} colors · ${data.reminders.length} reminders · ${data.clipboard.length} clipboard entries` : 'Loading workspace...'}</p></div>
          <button className="utility-button" onClick={() => void run(() => desktop().workspace.openDataFolder())}><FolderOpen size={17} />Open folder</button>
        </div>
      </section>
      <section className="settings-section">
        <h4><Keyboard size={17} /> Keyboard shortcuts</h4>
        <div className="setting-row"><strong>Find a tool</strong><kbd>Ctrl / ⌘ + K</kbd></div>
        <div className="setting-row"><strong>Start or stop recording</strong><kbd>Ctrl / ⌘ + Shift + R</kbd></div>
        <div className="setting-row"><strong>Save current note</strong><kbd>Ctrl / ⌘ + S</kbd></div>
      </section>
      <section className="settings-section">
        <h4>About OmniTool</h4>
        <div className="setting-row"><div><strong><Monitor size={16} /> OmniTool {version}</strong><p>A focused toolkit for everyday work, on your device.</p></div><span className="muted"><ShieldCheck size={17} /> Local storage</span></div>
      </section>
      {restoring && <ConfirmDialog title="Restore your workspace?" busy={busy} confirmLabel="Choose backup" busyLabel="Restoring..." onCancel={() => setRestoring(false)} onConfirm={() => void restore()}>The selected backup will replace your notes, colors, reminders, clipboard history, and preferences. Recordings will be preserved.</ConfirmDialog>}
    </section>
  )
}
