import { lazy, type ComponentType } from 'react'
import { ClipboardPage } from '../features/clipboard/ClipboardPage'
import { ColorPickerPage } from '../features/color-picker/ColorPickerPage'
import { NotesPage } from '../features/notes/NotesPage'
import { RemindersPage } from '../features/reminders/RemindersPage'
import { ScreenRecorderPage } from '../features/screen-recorder/ScreenRecorderPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { WebsiteInspectorPage } from '../features/website-inspector/WebsiteInspectorPage'

const PdfToolsPage = lazy(() => import('../features/pdf-tools/PdfToolsPage').then((module) => ({ default: module.PdfToolsPage })))
const FileStudioPage = lazy(() => import('../features/file-studio/FileStudioPage').then((module) => ({ default: module.FileStudioPage })))
const VideoStudioPage = lazy(() => import('../features/video-editor/VideoStudioPage').then((module) => ({ default: module.VideoStudioPage })))
const ResumeBuilderPage = lazy(() => import('../features/resume-builder/ResumeBuilderPage').then((module) => ({ default: module.ResumeBuilderPage })))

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
    description: 'Capture, trim, and create polished videos.',
    icon: 'SR',
    category: 'Capture',
    shortcut: 'R',
    accent: '#38bdf8',
    component: ScreenRecorderPage,
  },
  {
    id: 'pdf-tools',
    label: 'PDF Tools',
    description: 'Read, annotate, sign, and organize PDF documents.',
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
    description: 'Explore website technologies, security, and performance.',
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
    description: 'Manage preferences and local storage.',
    icon: 'ST',
    category: 'Control',
    shortcut: 'S',
    accent: '#94a3b8',
    component: SettingsPage,
  },
  {
    id: 'file-studio',
    label: 'File Studio',
    description: 'Edit images, convert PDFs and pictures, and compress files into ZIP archives.',
    icon: 'FS',
    category: 'Files',
    shortcut: 'F',
    accent: '#8b8cff',
    component: FileStudioPage,
  },
  {
    id: 'video-studio',
    label: 'Video Studio',
    description: 'Cut, arrange, and export video projects with a timeline.',
    icon: 'VS',
    category: 'Video',
    shortcut: 'V',
    accent: '#e58edf',
    component: VideoStudioPage,
  },
  {
    id: 'resume-builder',
    label: 'Resume Builder',
    description: 'Create a resume, import previous work, and get editing feedback.',
    icon: 'CV',
    category: 'Writing',
    shortcut: '',
    accent: '#34a989',
    component: ResumeBuilderPage,
  },
]
