export function freelanceBrief(prompt: string) {
  const query = prompt.trim().replace(/[.!?]$/, '')
  const prefix = /^(?:find|show)(?: me)?(?: (?<count>\d{1,2}))? (?:(?<age>recent|open) )?/i
  const start = query.match(prefix)
  if (!start) return
  const brief = query.slice(start[0].length)
  const criteria =
    brief.match(
      /^(?<remote>remote )?freelance (?:(?<web>web |website )?(?<service>design|development) )?(?:projects|gigs)(?: with (?:a |an )?(?:public |published )?(?<email>email))?$/i,
    ) ||
    brief.match(
      /^(?:clients|businesses|companies|people) (?:looking (?:for|to hire)|seeking|hiring) (?:a |an )?(?<remote>remote )?freelance (?<web>web |website )?(?<service>designer|developer)s?(?: with (?:a |an )?(?:public |published )?(?<email>email))?$/i,
    )
  const parts = criteria?.groups
  if (!parts) return
  return {
    limit: Math.max(1, Math.min(20, Number(start.groups?.count || 5))),
    open: start.groups?.age?.toLowerCase() === 'open',
    remote: !!parts.remote,
    web: !!parts.web,
    service: parts.service
      ? parts.service.toLowerCase().startsWith('design')
        ? 'design'
        : 'development'
      : undefined,
    email: !!parts.email,
  }
}
export type FreelanceBrief = NonNullable<ReturnType<typeof freelanceBrief>>

export function fitsFreelance(
  brief: FreelanceBrief,
  title: string,
  body: string,
  location: string,
  isProject: boolean,
) {
  const full = title + ' ' + body
  if (
    !isProject &&
    !/\b(?:freelance|fixed[- ](?:price|rate)|flat[- ]rate|paid (?:engagements?|projects?)|contract (?:work|role)|one[- ]time)\b/i.test(
      full,
    )
  )
    return false
  if (brief.remote) {
    const terms = title + ' ' + location + ' ' + body
    if (
      !/\bremote(?:ly)?\b/i.test(terms) ||
      /\b(?:hybrid|on[- ]?site|in[- ]office|(?:not|no) (?:fully )?remote|remote (?:is )?not (?:available|possible|allowed))\b/i.test(
        terms,
      )
    )
      return false
  }
  if (brief.web && !/\b(?:web|website|websites|webflow|wordpress|front[- ]end)\b/i.test(full))
    return false
  if (!brief.service) return true
  const role =
    brief.service === 'design'
      ? /\bdesign(?:er|ers)?\b/i
      : /\b(?:develop(?:er|ers|ment)|programmer|software engineer)\b/i
  // Supplied artwork and technical background in a posting are not requests for that service.
  if (role.test(title)) return true
  return body.split(/[.!?\n]/).some((sentence) => {
    const requested = sentence.match(
      /\b(?:seeking|looking for|need|hire|hiring)\s+(?:a |an |some |the )?([^,;:.!?]{1,85})/i,
    )?.[1]
    return (
      !!requested &&
      role.test(requested.split(/\b(?:with|who|using|from|based on|to implement)\b/i)[0])
    )
  })
}
