export interface ResumeEntry {
  title: string
  organization: string
  dates: string
  details: string
}

export interface ResumeDraft {
  name: string
  headline: string
  contact: string
  summary: string
  experience: ResumeEntry[]
  education: ResumeEntry[]
  projects: ResumeEntry[]
  skills: string
  additional: string
  template: string
  palette: string
}

export interface ResumeSuggestion {
  area: string
  recommendation: string
}

export interface ResumeReviewRequest {
  resume: string
  target: string
}

export interface ResumeApi {
  exportPdf(draft: ResumeDraft): Promise<boolean>
  aiAvailable(): Promise<boolean>
  review(request: ResumeReviewRequest): Promise<ResumeSuggestion[]>
}
