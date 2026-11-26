export const clinicTargetBrief = 'Find Sydney dental clinics with a public email or phone.'
export function clinicCriteria(prompt: string) {
  const words = prompt
    .toLowerCase()
    .replace(/\s*\/\s*/g, ' or ')
    .replace(/&/g, ' and ')
    .replace(/-/g, ' ')
    .replace(/[.,!?]/g, '')
    .trim()
  if (!/\bsydney\b/.test(words) || !/\b(?:dental|dentists?)\b/.test(words)) return
  const noSite =
    /\b(?:no|without) (?:a |an |their )?(?:(?:own|standalone|practice) )?(?:website|site)\b/.test(
      words,
    )
  const rest = words.replace(
    /\b(?:no|without) (?:a |an |their )?(?:(?:own|standalone|practice) )?(?:website|site)(?: found)?\b/g,
    '',
  )
  if (
    rest
      .split(/\s+/)
      .some(
        (w) =>
          !/^(?:\d+|find|show|me|up|to|fresh|new|greater|sydney|dental|clinics?|dentists?|practices?|in|with|a|an|public|published|business|emails?|phones?|numbers?|addresses|and|or|both|either|required|please|)$/.test(
            w,
          ),
      )
  )
    return
  const email = /\bemails?\b/.test(words),
    phone = /\bphones?\b/.test(words)
  if (!email && !phone) return
  const contact =
    email && phone ? (/\bor\b/.test(words) ? 'either' : 'both') : email ? 'email' : 'phone'
  return { noSite, contact } as const
}
export type ClinicCriteria = NonNullable<ReturnType<typeof clinicCriteria>>
export function meetsContact(
  row: { email?: string; phone?: string },
  rule: ClinicCriteria['contact'],
) {
  if (rule === 'both') return Boolean(row.email && row.phone)
  if (rule === 'either') return Boolean(row.email || row.phone)
  return Boolean(row[rule])
}

export function normalizeContactWords(text: string) {
  return text
    .toLowerCase()
    .replace(
      /\b(?:(?:a|an|publicly listed|publicly available|public|published|business|work)\s+)*(?:e-?mails?(?:\s+address(?:es)?)?|(?:tele)?phones?(?:\s+numbers?)?)\b/g,
      (value) => (/e-?mail/.test(value) ? 'email' : 'phone'),
    )
}
export function requestedContact(prompt: string) {
  const normalized = normalizeContactWords(prompt).replace(
    /\b(email|phone)\s*\/\s*(email|phone)\b/g,
    '$1 or $2',
  )
  const email = /\bemail\b/.test(normalized)
  const phone = /\bphone\b/.test(normalized)
  return email && phone
    ? /\b(?:email or phone|phone or email)\b/.test(normalized)
      ? 'either'
      : 'both'
    : email
      ? 'email'
      : phone
        ? 'phone'
        : undefined
}
