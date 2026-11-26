export type EmailTemplate = { id: string; name: string; subject: string; body: string }
export const emailProviders = ['Postmark', 'Resend'] as const
export type EmailProvider = (typeof emailProviders)[number]
export function personalize(text: string, lead: { name: string; market: string }) {
  return text.replace(/{{(business|market)}}/g, (_, field) =>
    field === 'business' ? lead.name : lead.market,
  )
}
