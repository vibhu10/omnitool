export interface BillingStatus {
  available: boolean
  linked: boolean
  subscribed: boolean
  pro: boolean
}

export const billingKeyPattern = /^cus_[A-Za-z0-9]{8,80}\.[\w-]{43}$/

export interface BillingApi {
  status(): Promise<BillingStatus>
  checkout(): Promise<void>
  portal(): Promise<void>
  restore(key: string): Promise<BillingStatus>
  recoveryKey(): Promise<string>
}
