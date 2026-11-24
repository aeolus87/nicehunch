export const goalTypes = ['Clients', 'Projects', 'Grants & donations', 'Sponsors'] as const
export type Goal = {
  kind: (typeof goalTypes)[number] | ''
  target: string
  market: string
  offer: string
  preferences: string
  contact: 'Any' | 'Email' | 'Phone'
  brief: string
}
export const blankGoal: Goal = {
  kind: '',
  target: '',
  market: '',
  offer: '',
  preferences: '',
  contact: 'Any',
  brief: '',
}
export function goalSearch(goal: Goal) {
  if (goal.kind !== 'Clients' || goal.preferences.trim()) return null
  const market = ['Sydney', 'Manila', 'Manchester'].find(
    (m) => m.toLowerCase() === goal.market.trim().toLowerCase(),
  )
  const kinds: [RegExp, string][] = [
    [/^(?:dental clinics?|dentists?)$/i, 'Dental clinics'],
    [/^(?:caf[eé]s?|coffee shops?)$/i, 'Cafés'],
    [/^restaurants?$/i, 'Restaurants'],
    [/^hotels?$/i, 'Hotels'],
    [/^(?:hairdressers?|salons?)$/i, 'Hairdressers'],
    [/^pubs?$/i, 'Pubs'],
  ]
  const target = kinds.find(([rx]) => rx.test(goal.target.trim()))?.[1]
  if (!market || !target) return null
  const mode =
    market === 'Sydney' && target === 'Dental clinics' && goal.contact === 'Email'
      ? ('live' as const)
      : ('catalog' as const)
  return {
    mode,
    query:
      target +
      ' in ' +
      market +
      (goal.contact === 'Any' ? '' : ' with public ' + goal.contact.toLowerCase()),
  }
}
