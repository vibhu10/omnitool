import { useState } from 'react'
import { Clipboard, Copy, Search, Trash2 } from 'lucide-react'
import { useWorkspace } from '../../app/workspace-context'
import { desktop } from '../../shared/services/desktop'
import {
  AsyncCheckbox,
  ConfirmDialog,
  IconButton,
  ToolHeader,
} from '../../shared/components/ToolUi'

export function ClipboardPage() {
  const { data, run } = useWorkspace()
  const [query, setQuery] = useState('')
  const [clear, setClear] = useState(false)
  const [copied, setCopied] = useState<string>()
  const [clearing, setClearing] = useState(false)
  const entries = (data?.clipboard ?? []).filter((entry) =>
    entry.text.toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <section className="tool-page">
      <ToolHeader title="Clipboard" detail={`${data?.clipboard.length ?? 0} / 100 entries`}>
        <label className="toggle-row">
          <AsyncCheckbox
            disabled={!data}
            checked={data?.settings.clipboardTracking ?? false}
            onChange={(checked) =>
              data
                ? run(() =>
                    desktop().workspace.updateSettings({ clipboardTracking: checked }),
                  )
                : Promise.resolve(false)
            }
          />
          History enabled
        </label>
        <IconButton
          icon={Trash2}
          label="Clear clipboard history"
          disabled={!data?.clipboard.length}
          onClick={() => setClear(true)}
        />
      </ToolHeader>
      <label className="filter-input">
        <Search size={17} />
        <input
          aria-label="Search clipboard"
          placeholder="Search clipboard"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {!data?.settings.clipboardTracking && (
        <p className="warning-notice">
          History is off. Enabling it stores copied text locally, which may include sensitive
          information.
        </p>
      )}
      <div className="clipboard-grid">
        {entries.map((entry) => (
          <article className="clipboard-entry" key={entry.id}>
            <pre>{entry.text}</pre>
            <footer>
              <time>{new Date(entry.createdAt).toLocaleString()}</time>
              <div className="tool-actions">
                <IconButton
                  icon={Copy}
                  label={copied === entry.id ? 'Copied' : 'Copy entry'}
                  onClick={() =>
                    void run(() => desktop().workspace.copyText(entry.text)).then((ok) => {
                      if (ok) setCopied(entry.id)
                    })
                  }
                />
                <IconButton
                  icon={Trash2}
                  label="Delete clipboard entry"
                  onClick={() => void run(() => desktop().workspace.deleteClipboard(entry.id))}
                />
              </div>
            </footer>
          </article>
        ))}
      </div>
      {!entries.length && (
        <div className="tool-empty">
          <Clipboard size={36} />
          <span>{query ? 'No matching entries' : 'Clipboard history is empty'}</span>
        </div>
      )}
      {clear && (
        <ConfirmDialog
          title="Clear clipboard history?"
          busy={clearing}
          onCancel={() => setClear(false)}
          onConfirm={() => {
            setClearing(true)
            void run(() => desktop().workspace.clearClipboard()).then((ok) => {
              if (ok) setClear(false)
              setClearing(false)
            })
          }}
        >
          All saved clipboard entries will be deleted. Your current system clipboard will remain
          available.
        </ConfirmDialog>
      )}
    </section>
  )
}
