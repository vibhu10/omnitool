import type { ComponentType } from 'react'
import { ClipboardPage } from '../features/clipboard/ClipboardPage'
import { ColorPickerPage } from '../features/color-picker/ColorPickerPage'
import { NotesPage } from '../features/notes/NotesPage'
import { PdfToolsPage } from '../features/pdf-tools/PdfToolsPage'
import { RemindersPage } from '../features/reminders/RemindersPage'
import { ScreenRecorderPage } from '../features/screen-recorder/ScreenRecorderPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { WebsiteInspectorPage } from '../features/website-inspector/WebsiteInspectorPage'

export type RouteConfig = {
  id: string
  label: string
  description: string
  icon: string
  category: string
  shortcut: string
  accent: string
  component: ComponentType
}

export const routes: RouteConfig[] = [
  {
    id: 'screen-recorder',
    label: 'Screen Recorder',
    description: 'Capture, annotate, and export desktop recordings.',
    icon: 'SR',
    category: 'Capture',
    shortcut: 'R',
    accent: '#38bdf8',
    component: ScreenRecorderPage,
  },
  {
    id: 'pdf-tools',
    label: 'PDF Tools',
    description: 'Merge, compress, convert, and sign PDF files.',
    icon: 'PDF',
    category: 'Documents',
    shortcut: 'P',
    accent: '#f97316',
    component: PdfToolsPage,
  },
  {
    id: 'color-picker',
    label: 'Color Picker',
    description: 'Sample screen colors and manage palettes.',
    icon: 'CP',
    category: 'Design',
    shortcut: 'C',
    accent: '#a78bfa',
    component: ColorPickerPage,
  },
  {
    id: 'website-inspector',
    label: 'Website Inspector',
    description: 'Audit URLs for metadata, links, assets, and quality signals.',
    icon: 'WI',
    category: 'Web',
    shortcut: 'W',
    accent: '#2dd4bf',
    component: WebsiteInspectorPage,
  },
  {
    id: 'notes',
    label: 'Notes',
    description: 'Draft quick notes and pin reusable snippets.',
    icon: 'NT',
    category: 'Writing',
    shortcut: 'N',
    accent: '#facc15',
    component: NotesPage,
  },
  {
    id: 'clipboard',
    label: 'Clipboard',
    description: 'Track clipboard history and reusable entries.',
    icon: 'CB',
    category: 'System',
    shortcut: 'B',
    accent: '#60a5fa',
    component: ClipboardPage,
  },
  {
    id: 'reminders',
    label: 'Reminders',
    description: 'Schedule lightweight task prompts and recurring nudges.',
    icon: 'RM',
    category: 'Planning',
    shortcut: 'M',
    accent: '#fb7185',
    component: RemindersPage,
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Manage app preferences, storage, and integrations.',
    icon: 'ST',
    category: 'Control',
    shortcut: 'S',
    accent: '#94a3b8',
    component: SettingsPage,
  },
]
