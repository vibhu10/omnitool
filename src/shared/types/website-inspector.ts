export interface InspectionRedirect {
  url: string
  status: number
  location: string
}

export interface InspectionTls {
  available: boolean
  protocol?: string
  issuer?: string
  subject?: string
  validFrom?: string
  validTo?: string
  daysRemaining?: number
  note?: string
}

export interface WebsiteInspectionDetails {
  requestedUrl: string
  checkedAt: string
  redirects: InspectionRedirect[]
  tls?: InspectionTls
}

export interface InspectedWebsite {
  url: string
  status: number
  elapsedMs: number
  bytes: number
  headers: Record<string, string>
  html: string
  inspection?: WebsiteInspectionDetails
}

export interface DetectedTechnology {
  name: string
  category: string
  confidence: 'high' | 'medium'
  evidence: string[]
  version?: string
}

export interface WebsiteFinding {
  id: string
  title: string
  severity: 'high' | 'medium' | 'low' | 'info' | 'pass'
  detail: string
  recommendation?: string
}
