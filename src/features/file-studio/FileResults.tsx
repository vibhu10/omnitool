import { Archive, Download, FileCheck } from 'lucide-react'
import type { FileOutput } from './conversion'
import { fileSize } from './file-output'

export function FileResults({ results, saving, onSave }: {
  results: FileOutput[]; saving: boolean; onSave(item?: FileOutput): void
}) {
  if (!results.length) return null
  return <div className="file-studio-outputs">
    <div className="file-output-header">
      <h4>Ready to save</h4>
      {results.length > 1 && <button type="button" className="utility-button" disabled={saving} onClick={() => onSave()}>
        <Archive size={16} /> Save all as ZIP
      </button>}
    </div>
    {results.map((result, index) => <article className="file-output" key={result.name + '.' + index}>
      <FileCheck size={18} />
      <span><strong title={result.name}>{result.name}</strong><small>{fileSize(result.blob.size)}</small></span>
      <button className="utility-button" type="button" disabled={saving} aria-label={'Save ' + result.name} onClick={() => onSave(result)}>
        <Download size={15} /> Save
      </button>
    </article>)}
  </div>
}
