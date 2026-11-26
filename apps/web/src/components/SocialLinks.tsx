import { socialAccount, type SocialProfile } from '@briefavane/core'

const paths = {
  Bluesky:
    'M12 10c-1.6-3-5.9-7-8.3-7C2 3 2.2 5.5 2.6 8c.4 2.6 1.5 3.8 5.3 4-4 .6-4.7 2.3-3 4.4 2.8 3.4 5.5 1 7.1-2.4 1.6 3.4 4.3 5.8 7.1 2.4 1.7-2.1 1-3.8-3-4.4 3.8-.2 4.9-1.4 5.3-4 .4-2.5.6-5-1.1-5-2.4 0-6.7 4-8.3 7Z',
  Facebook:
    'M14 22v-9h3l.5-3H14V8c0-.9.3-1.6 1.7-1.6H18V3.3c-.5-.1-1.7-.3-2.9-.3-3 0-4.7 1.8-4.7 4.9V10H7v3h3.4v9z',
  Instagram:
    'M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0z M17.5 6.5h.1',
  LinkedIn:
    'M3 9h4v12H3z M5 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z M10 9h3.7v1.6C15.5 7.6 21 8 21 13.7V21h-4v-6.3c0-3.5-3.1-3.1-3.1 0V21H10z',
}
export function SocialLinks({
  profiles,
  personProfile,
  emptyLabel,
  business,
  detailed = false,
}: {
  personProfile?: { url: string; source: string; checked: string }
  emptyLabel?: string
  profiles?: SocialProfile[]
  business: string
  detailed?: boolean
}) {
  const items = (profiles ?? []).filter(
    (p) =>
      socialAccount(p.url)?.platform === p.platform &&
      /^https?:\/\//i.test(p.source) &&
      Number.isFinite(Date.parse(p.checked)),
  )
  if (personProfile) items.unshift({ ...personProfile, platform: 'LinkedIn' })
  if (!items.length) return emptyLabel ? <small>{emptyLabel}</small> : null
  return (
    <div className={detailed ? 'profile-socials' : 'table-socials'}>
      {detailed && <h3>Social profiles</h3>}
      {items.map((p) => (
        <div key={p.url}>
          <a
            href={p.url}
            target="_blank"
            rel="noreferrer"
            aria-label={business + ' on ' + p.platform}
            title={business + ' on ' + p.platform}
          >
            {detailed ? (
              business + ' on ' + p.platform + ' ↗'
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d={paths[p.platform]}
                  fill={p.platform === 'Instagram' ? 'none' : 'currentColor'}
                  stroke={p.platform === 'Instagram' ? 'currentColor' : 'none'}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </a>
          {detailed && (
            <small>
              <a href={p.source} target="_blank" rel="noreferrer">
                Profile source
              </a>{' '}
              {p.checked && '· Checked ' + p.checked.slice(0, 10)}
            </small>
          )}
        </div>
      ))}
    </div>
  )
}
