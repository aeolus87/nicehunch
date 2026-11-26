import { clinicOutcome, type ClinicRunReport as Report } from '@briefavane/core'

export function ClinicRunReport({ title, report }: { title: string; report: Report }) {
  const groups = new Map<string, Report['reviews']>()
  for (const r of report.reviews) {
    const reason = clinicOutcome(r.presence)
    const group = groups.get(reason) ?? []
    group.push(r)
    groups.set(reason, group)
  }
  const incomplete =
    (groups.get('Website lookup unavailable')?.length ?? 0) +
    (groups.get('Insufficient independent evidence')?.length ?? 0)
  return (
    <section className="clinic-report">
      <h3>{title}</h3>
      <p>
        {report.scope} · {new Date(report.checked).toLocaleDateString()}
      </p>
      {incomplete > 0 && (
        <p>
          <strong>Verification incomplete</strong> · {incomplete} of {report.reviews.length}{' '}
          {report.reviews.length === 1 ? 'clinic needs' : 'clinics need'} more evidence.
        </p>
      )}
      {groups.size > 0 && (
        <details>
          <summary>
            See outcomes for {report.reviews.length}{' '}
            {report.reviews.length === 1 ? 'clinic' : 'clinics'}
          </summary>

          {[...groups]
            .sort((a, b) => b[1].length - a[1].length)
            .map(([reason, rows]) => (
              <details key={reason}>
                <summary>
                  {reason} <strong>{rows.length}</strong>
                </summary>
                <ul>
                  {rows.map((r, i) => (
                    <li key={i}>
                      <a href={r.source} target="_blank" rel="noreferrer">
                        {r.name}
                      </a>{' '}
                      · {r.suburb}
                      {reason !== r.presence && <small>{r.presence}</small>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
        </details>
      )}
      {groups.size === 0 && <p>No new clinic records to check in this area.</p>}
    </section>
  )
}
