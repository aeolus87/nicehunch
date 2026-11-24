import { useState } from 'react'
import type { Lead } from './api'
const stages = ['Shortlisted', 'Contacted', 'Replied', 'Opportunity', 'Dismissed']
export function LeadTable({
  rows,
  active,
  onOpen,
  selected,
  onSelect,
}: {
  rows: Lead[]
  active?: string
  onOpen: (lead: Lead) => void
  selected?: Set<string>
  onSelect?: (id: string) => void
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {onSelect && <th aria-label="Select lead" />}
            <th>Business</th>
            <th>Location</th>
            <th>Contact</th>
            <th>{onSelect ? 'Evidence' : 'Status'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((lead) => (
            <tr key={lead.id} className={active === lead.id ? 'active-row' : ''}>
              {onSelect && (
                <td>
                  <input
                    type="checkbox"
                    aria-label={'Select ' + lead.name}
                    checked={selected?.has(lead.id) ?? false}
                    onChange={() => onSelect(lead.id)}
                  />
                </td>
              )}
              <td>
                <button className="text-link" onClick={() => onOpen(lead)}>
                  {lead.name}
                </button>
                <small>{lead.kind}</small>
              </td>
              <td>
                {lead.market}
                <small>{lead.address}</small>
              </td>
              <td>
                {[lead.email && 'Email', lead.phone && 'Phone'].filter(Boolean).join(' · ') ||
                  'Source page'}
              </td>
              <td>
                {onSelect ? (
                  <button className="quiet" onClick={() => onOpen(lead)}>
                    View source
                  </button>
                ) : (
                  <span className="tag">{lead.status}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="empty">No businesses to display.</p>}
    </div>
  )
}
export function Evidence({
  lead,
  onClose,
  onUpdate,
}: {
  lead: Lead
  onClose: () => void
  onUpdate?: (fields: { notes?: string; status?: string }) => void
}) {
  const [note, setNote] = useState(lead.notes ?? '')
  const [draft, setDraft] = useState(false)
  return (
    <aside className="evidence">
      <header>
        <span className="eyebrow">SOURCE EVIDENCE</span>
        <button className="quiet" onClick={onClose} aria-label="Close evidence">
          ×
        </button>
      </header>
      <h2>{lead.name}</h2>
      <p>
        {lead.address} · {lead.market}
      </p>
      <blockquote>{lead.signal}</blockquote>
      <p className="muted">
        {lead.id.startsWith('osm-') ? 'Map record last edited' : 'Source reviewed'} ·{' '}
        {lead.checked || 'Date unavailable'}
      </p>
      <a href={lead.source} target="_blank" rel="noreferrer">
        Open source
      </a>
      {lead.directory && (
        <p>
          <a href={lead.directory} target="_blank" rel="noreferrer">
            Directory listing
          </a>
        </p>
      )}
      <hr />
      <h3>Public contact</h3>
      {lead.phone && /^[+\d ().-]+$/.test(lead.phone) && (
        <p>
          <a href={'tel:' + lead.phone.replace(/[^+\d]/g, '')}>{lead.phone}</a>
        </p>
      )}
      {lead.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email) && (
        <p>
          <a href={'mailto:' + encodeURIComponent(lead.email)}>{lead.email}</a>
        </p>
      )}
      {!lead.phone && !lead.email && <p>Use the published source page.</p>}
      {onUpdate && (
        <>
          <hr />
          <label>
            Status
            <select value={lead.status} onChange={(e) => onUpdate({ status: e.target.value })}>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Notes
            <textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="secondary" onClick={() => onUpdate({ notes: note })}>
            Save note
          </button>
          {lead.email && (
            <button className="primary" onClick={() => setDraft(!draft)}>
              Prepare email
            </button>
          )}
        </>
      )}
      {draft && (
        <label>
          Editable draft
          <textarea
            defaultValue={
              'Hi ' +
              lead.name +
              ' team,\n\nI came across your business while researching ' +
              lead.kind.toLowerCase() +
              's in ' +
              lead.market +
              '. Would you be open to a short introduction?\n\nBest,\n[Your name]'
            }
          />
          <small>Review and copy this into your email app.</small>
        </label>
      )}
    </aside>
  )
}
