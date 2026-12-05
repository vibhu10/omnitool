export type BillingProvider = 'stripe' | 'paypal'

export interface BillingStatus {
  available: boolean
  linked: boolean
  subscribed: boolean
  pro: boolean
  providers?: BillingProvider[]
  paypalMode?: 'sandbox' | 'live'
}

export const billingKeyPattern = /^(?:cus_[A-Za-z0-9]{8,80}|ppl_(?:sandbox|live)_[a-f0-9]{32})\.[\w-]{43}$/

export interface BillingApi {
  status(): Promise<BillingStatus>
  checkout(provider?: BillingProvider): Promise<void>
  portal(): Promise<void>
  restore(key: string): Promise<BillingStatus>
  recoveryKey(): Promise<string>
}
