import { personalize, type EmailTemplate } from '@briefavane/core'
import { SocialLinks } from '../components/SocialLinks'
import { Select, Modal, PublicContact, SelectionBox } from '../components/Controls'
import { useState } from 'react'
import { api, personProfileUrl, type Lead } from './api'
const stages = ['Shortlisted', 'Contacted', 'Replied', 'Opportunity', 'Dismissed']
function LeadContact({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  const post = lead.forumRequest
  return (
    <PublicContact
      email={lead.email}
      phone={lead.phone}
      compact={compact}
      forumPost={post && { url: lead.source, author: post.author, forum: post.forum }}
    />
  )
}
function LeadProfiles({ lead, detailed = false }: { lead: Lead; detailed?: boolean }) {
  const url = personProfileUrl(lead)
  return (
    <SocialLinks
      profiles={lead.socials}
      personProfile={
        url
          ? {
              url,
              source: lead.professionalProfile?.source || lead.source,
              checked: lead.professionalProfile?.checked || lead.checked,
            }
          : undefined
      }
      business={lead.name}
      detailed={detailed}
      emptyLabel={
        !detailed && !lead.email && !lead.phone && !lead.forumRequest
          ? 'No listed contact'
          : undefined
      }
    />
  )
}
export function LeadTable({
  rows,
  active,
  onOpen,
  selected,
  onSelectAll,
  onSelect,
}: {
  rows: Lead[]
  active?: string
  onOpen: (lead: Lead) => void
  onSelectAll?: () => void
  selected?: Set<string>
  onSelect?: (id: string) => void
}) {
  const mixedMarkets = new Set(rows.map((row) => row.market)).size > 1
  return (
    <div className="table-scroll lead-ledger">
      <table>
        <thead>
          <tr>
            {onSelect && onSelectAll && (
              <th>
                <SelectionBox
                  label="Select all results"
                  checked={!!rows.length && selected?.size === rows.length}
                  mixed={!!selected?.size && selected.size < rows.length}
                  disabled={!rows.length}
                  onChange={onSelectAll}
                />
              </th>
            )}
            <th>Lead</th>
            <th>Contact channels</th>
            <th>{onSelect ? 'Evidence' : 'Status'}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((lead) => (
            <tr
              key={lead.id}
              className={'lead-row ' + (active === lead.id ? 'active-row' : '')}
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest('input,button,a,label,td.select-cell')) {
                  e.currentTarget.querySelector<HTMLButtonElement>('.text-link')?.focus()
                  onOpen(lead)
                }
              }}
            >
              {onSelect && (
                <td className="select-cell">
                  <SelectionBox
                    label={'Select ' + lead.name}
                    checked={selected?.has(lead.id) ?? false}
                    onChange={() => onSelect(lead.id)}
                  />
                </td>
              )}
              <td>
                <button className="text-link" onClick={() => onOpen(lead)}>
                  {lead.name}
                </button>
                {(lead.tender || lead.forumRequest || lead.vacancy) && (
                  <small>
                    {lead.tender?.title || lead.forumRequest?.title || lead.vacancy?.title}
                  </small>
                )}
                {/^(?:staff|chart|research-chart|profile|role|wikidata|yc-founder)-/.test(
                  lead.id,
                ) && <small>{lead.kind}</small>}
                {mixedMarkets && <small>{lead.market}</small>}
              </td>
              <td>
                <div className="lead-channels">
                  {lead.officer && (
                    <p>
                      {lead.officer.name} · {lead.officer.role}
                    </p>
                  )}
                  {(lead.email || lead.phone || lead.forumRequest) && (
                    <LeadContact lead={lead} compact />
                  )}
                  <LeadProfiles lead={lead} />
                </div>
              </td>
              <td>
                {onSelect ? (
                  <button className="quiet" onClick={() => onOpen(lead)}>
                    View source
                  </button>
                ) : (
                  <span className="lead-stage" data-stage={lead.status}>
                    {lead.status || 'Unassigned'}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="empty">No leads to display.</p>}
    </div>
  )
}
export function Evidence({
  templates = [],
  lead,
  onClose,
  onUpdate,
  onEnriched,
  notice,
}: {
  templates?: EmailTemplate[]
  lead: Lead
  onClose: () => void
  notice?: string
  onEnriched?: (lead: Lead) => void
  onUpdate?: (fields: { notes?: string; status?: string }) => void
}) {
  const [note, setNote] = useState(lead.notes ?? '')
  const [draft, setDraft] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [lookupMessage, setLookupMessage] = useState('')
  async function findWorkEmail() {
    setLookingUp(true)
    setLookupMessage('')
    try {
      const result = await api<{ status: string; lead?: Lead }>('research/work-email', 'POST', {
        leadId: lead.id,
        maxLookups: 1,
      })
      if (result.lead) onEnriched?.(result.lead)
      else
        setLookupMessage(
          result.status === 'accept_all'
            ? 'Hunter could not confirm this mailbox on a catch-all domain.'
            : result.status === 'not_found'
              ? 'Hunter found no matching work email.'
              : result.status === 'stale'
                ? 'This lead changed during lookup. Reopen it to see the latest result.'
                : 'Hunter could not verify a matching work email.',
        )
    } catch (error) {
      setLookupMessage(error instanceof Error ? error.message : 'Could not complete the lookup.')
    } finally {
      setLookingUp(false)
    }
  }
  const [templateId, setTemplateId] = useState('')
  const template = templates.find((t) => t.id === templateId)
  return (
    <Modal
      subtitle={[lead.kind, lead.address, lead.market].filter(Boolean).join(' · ')}
      title={lead.name}
      closeLabel="Close evidence"
      onClose={onClose}
    >
      <div className="lead-profile">
        {lead.forumRequest && (
          <section className="profile-evidence">
            <strong>{lead.forumRequest.title}</strong>
            <p>
              {lead.forumRequest.forum} · @{lead.forumRequest.author} ·{' '}
              {lead.forumRequest.postedAt.slice(0, 10)}
            </p>
          </section>
        )}
        {lead.tender && (
          <section>
            <strong>{lead.tender.title}</strong>
            <p>
              Bids due {lead.tender.deadlineLocal.replace('T', ' ')} ({lead.tender.timeZone})
            </p>
          </section>
        )}
        {notice && <p role="status">{notice}</p>}
        <div className="profile-summary">
          <section>
            <h3>{lead.workEmail ? 'Contact' : 'Public contact'}</h3>
            {lead.officer && (
              <p>
                {lead.officer.name} · {lead.officer.role}
              </p>
            )}
            <LeadContact lead={lead} />
            {lead.workEmail && (
              <small>Verified by Hunter · {lead.workEmail.checked.slice(0, 10)}</small>
            )}
            {onEnriched && lead.employerDomain && !lead.email && (
              <div className="work-email-lookup">
                <button
                  className="secondary"
                  type="button"
                  disabled={lookingUp}
                  onClick={() => void findWorkEmail()}
                >
                  {lookingUp ? 'Finding work email…' : 'Find work email'}
                </button>
                <small>
                  Set up Hunter in <a href="#connections">Connections</a>. A lookup may use credits.
                </small>
                {lookupMessage && <p role="status">{lookupMessage}</p>}
              </div>
            )}
          </section>
          {onUpdate && (
            <label>
              Status
              <Select
                aria-label="Status"
                value={lead.status}
                onValueChange={(value) => onUpdate({ status: value })}
              >
                {stages.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </label>
          )}
        </div>
        <LeadProfiles lead={lead} detailed />
        <section className="profile-evidence">
          <details className="evidence-disclosure">
            <summary>Source evidence</summary>
            <p>{lead.signal}</p>
          </details>
          <small>
            {lead.id.startsWith('osm-') ? 'Map record last edited' : 'Source reviewed'} ·{' '}
            {lead.checked || 'Date unavailable'}
          </small>
          <div className="source-links">
            {!lead.forumRequest && (
              <a href={lead.source} target="_blank" rel="noreferrer">
                Open source
              </a>
            )}
            {lead.vacancy && (
              <a href={lead.vacancy.url} target="_blank" rel="noreferrer">
                {lead.vacancy.title}
                {lead.vacancy.location ? ' · ' + lead.vacancy.location : ''}
              </a>
            )}
            {lead.officer?.source && (
              <a href={lead.officer.source} target="_blank" rel="noreferrer">
                Leadership listing
              </a>
            )}
            {lead.phoneSource && (
              <a href={lead.phoneSource} target="_blank" rel="noreferrer">
                Phone listing
              </a>
            )}
            {lead.implantSource && (
              <a href={lead.implantSource} target="_blank" rel="noreferrer">
                Clinic page listing dental implants
              </a>
            )}
            {lead.organizationSource && (
              <a href={lead.organizationSource} target="_blank" rel="noreferrer">
                Organization evidence
              </a>
            )}
            {lead.directory && (
              <a href={lead.directory} target="_blank" rel="noreferrer">
                Directory listing
              </a>
            )}
          </div>
        </section>
        {onUpdate && (
          <>
            <label>
              Notes
              <textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="profile-actions">
              <button
                className="secondary"
                disabled={note === (lead.notes ?? '')}
                onClick={() => onUpdate({ notes: note })}
              >
                Save note
              </button>
              {lead.email && (
                <button className="primary" aria-expanded={draft} onClick={() => setDraft(!draft)}>
                  {draft ? 'Hide draft' : 'Prepare email'}
                </button>
              )}
            </div>
          </>
        )}
        {draft && (
          <section className="email-editor">
            {templates.length > 0 && (
              <label>
                Template
                <Select
                  aria-label="Draft template"
                  value={templateId}
                  onValueChange={setTemplateId}
                >
                  <option value="">Introduction</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <label>
              Subject
              <input
                key={'subject' + templateId}
                defaultValue={
                  template ? personalize(template.subject, lead) : 'Introduction to ' + lead.name
                }
              />
            </label>
            <label>
              Editable draft
              <textarea
                key={templateId}
                defaultValue={
                  template
                    ? personalize(template.body, lead)
                    : 'Hi ' +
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
          </section>
        )}
      </div>
    </Modal>
  )
}
