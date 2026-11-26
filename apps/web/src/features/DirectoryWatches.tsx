import { briefUrl } from './shared-brief'
import { useEffect, useState } from 'react'
import {
  type EmailTemplate,
  watchMarkets,
  watchTargets,
  watchContacts,
  type DirectoryBrief,
  type DirectoryWatch,
} from '@briefavane/core'
import { Modal, Select } from '../components/Controls'
import { api } from './api'

export const isWatchBrief = (brief: string) =>
  /\b(watchlist|monitor|track|watch|every monday|weekly)\b/i.test(brief)

export function WatchEditor({
  prompt,
  close,
  saved,
}: {
  prompt: string
  close: () => void
  saved: () => void
}) {
  const targets = [
    /dent(al|ist)/i,
    /plumb/i,
    /caf[eé]|coffee/i,
    /restaurant/i,
    /hairdress|salon/i,
    /hotel/i,
    /\bpub/i,
  ]
  const [market, setMarket] = useState(
    watchMarkets.find((m) => prompt.toLowerCase().includes(m.toLowerCase())) ?? '',
  )
  const [target, setTarget] = useState(
    watchTargets[targets.findIndex((rx) => rx.test(prompt))] ?? '',
  )
  const [contact, setContact] = useState<DirectoryBrief['contact']>(
    /email/i.test(prompt)
      ? /phone/i.test(prompt)
        ? 'Email and phone'
        : 'Email'
      : /phone/i.test(prompt)
        ? 'Phone'
        : 'Any',
  )
  const [weekly, setWeekly] = useState(/weekly|monday/i.test(prompt))
  const [editing, setEditing] = useState(!target || !market)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [noSite, setNoSite] = useState(
    /no (?:standalone |own )?(?:web)?site|without .*site|social.only/i.test(prompt),
  )
  const [draft, setDraft] = useState(/draft|template|outreach/i.test(prompt))
  const [templates, setTemplates] = useState<EmailTemplate[]>([]),
    [templateId, setTemplateId] = useState('')
  useEffect(() => {
    let active = true
    api<{ templates?: EmailTemplate[] }>('workspace')
      .then((w) => {
        if (!active) return
        const options = w.templates ?? []
        setTemplates(options)
        const named = options.filter((t) => prompt.toLowerCase().includes(t.name.toLowerCase()))
        if (named.length === 1) setTemplateId(named[0].id)
        else if (options.length === 1) setTemplateId(options[0].id)
      })
      .catch(() => {
        if (active) setError('Could not load workspace templates.')
      })
    return () => {
      active = false
    }
  }, [prompt])
  return (
    <Modal
      title={editing ? 'Create watchlist' : target + ' in ' + market}
      closeLabel="Close watchlist editor"
      onClose={close}
    >
      {prompt && editing && <p className="brief-quote">{prompt}</p>}
      <form
        className="watch-editor"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          setBusy(true)
          setError('')
          try {
            await api('directory-watches', 'POST', {
              market,
              target,
              contact,
              weekly,
              noSite,
              templateId: draft ? templateId : undefined,
            })
            saved()
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Unable to save.')
            setBusy(false)
          }
        }}
      >
        {!editing && (
          <dl className="watch-summary">
            <div>
              <dt>Contact</dt>
              <dd>{contact === 'Any' ? 'Any contact status' : contact + ' required'}</dd>
            </div>
            <div>
              <dt>Schedule</dt>
              <dd>{weekly ? 'Mondays at 9 am Sydney time' : 'On demand'}</dd>
            </div>
            {noSite && (
              <div>
                <dt>Website</dt>
                <dd>No standalone site found</dd>
              </div>
            )}
            <div>
              <dt>Action</dt>
              <dd>{draft ? 'Save and queue a draft for review' : 'Save fresh matches to Leads'}</dd>
            </div>
          </dl>
        )}
        {editing && (
          <>
            <label>
              Business type
              <Select
                aria-label="Business type"
                value={target}
                onValueChange={(v) => setTarget(v as DirectoryBrief['target'])}
              >
                <option value="">Choose type</option>
                {watchTargets.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Select>
            </label>
            <label>
              Market
              <Select aria-label="Watch market" value={market} onValueChange={setMarket}>
                <option value="">Choose market</option>
                {watchMarkets.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Select>
            </label>
            <label>
              Public contact required
              <Select
                aria-label="Contact rule"
                value={contact}
                onValueChange={(v) => setContact(v as DirectoryBrief['contact'])}
              >
                {watchContacts.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Select>
            </label>
            <label>
              Schedule
              <Select
                aria-label="Watch schedule"
                value={weekly ? 'weekly' : 'manual'}
                onValueChange={(v) => setWeekly(v === 'weekly')}
              >
                <option value="manual">On demand</option>
                <option value="weekly">Mondays · 9 am Sydney</option>
              </Select>
            </label>
            <label>
              Website
              <Select
                aria-label="Website rule"
                value={noSite ? 'none' : 'any'}
                onValueChange={(v) => setNoSite(v === 'none')}
              >
                <option value="any">Any website status</option>
                <option value="none">No standalone site found</option>
              </Select>
            </label>
            <label>
              Action
              <Select
                aria-label="Watch action"
                value={draft ? 'draft' : 'save'}
                onValueChange={(v) => setDraft(v === 'draft')}
              >
                <option value="save">Save matches</option>
                <option value="draft">Save and queue draft</option>
              </Select>
            </label>
          </>
        )}
        {draft && (
          <label>
            Draft template
            <Select aria-label="Draft template" value={templateId} onValueChange={setTemplateId}>
              <option value="">Choose a template</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            {!templates.length && (
              <a href="#templates" onClick={close}>
                Create a template
              </a>
            )}
          </label>
        )}
        <details className="watch-scope">
          <summary>Search coverage</summary>
          <p>Up to 250 OpenStreetMap records within 15 km of the city centre per run.</p>
        </details>
        {error && <p role="alert">{error}</p>}
        <footer className="watch-footer">
          {!editing && (
            <button type="button" className="secondary" onClick={() => setEditing(true)}>
              Edit rules
            </button>
          )}
          <button
            className="primary"
            disabled={busy || !market || !target || (draft && !templateId)}
          >
            {busy ? 'Saving…' : 'Save watchlist'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function DirectoryWatches({ onRun }: { onRun: () => Promise<void> }) {
  const [rows, setRows] = useState<DirectoryWatch[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [editor, setEditor] = useState(false)
  const [shared, setShared] = useState('')
  async function load() {
    try {
      setRows(await api<DirectoryWatch[]>('directory-watches'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load watchlists.')
    }
  }
  useEffect(() => {
    void load()
  }, [])
  async function act(id: string, remove: boolean) {
    setBusy(id)
    setError('')
    try {
      setRows(
        await api<DirectoryWatch[]>(
          'directory-watches/' + id + (remove ? '' : '/run'),
          remove ? 'DELETE' : 'POST',
        ),
      )
      if (!remove) await onRun()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Run failed.')
      await load()
    } finally {
      setBusy('')
    }
  }
  return (
    <section className="panel chart">
      <div className="page-heading">
        <h2>Directory watchlists</h2>
        <button className="secondary" onClick={() => setEditor(true)}>
          New watchlist
        </button>
      </div>
      {rows.map((r) => (
        <div className="watch-row" key={r.id}>
          <div>
            <strong>
              {r.target} in {r.market}
            </strong>
            <small>
              {r.contact === 'Any' ? 'Any public contact status' : r.contact + ' required'} ·{' '}
              {r.weekly ? 'Mondays · 9 am Sydney' : 'On demand'}
            </small>
            <small>{r.result}</small>
            {!!r.outcomes?.length && (
              <details>
                <summary>Candidate outcomes</summary>
                {r.outcomes.map((o, i) => (
                  <p key={i}>
                    <a href={o.source} target="_blank" rel="noreferrer">
                      {o.name}
                    </a>{' '}
                    · {o.reason}
                  </p>
                ))}
              </details>
            )}
          </div>
          <div className="toolbar">
            <button
              className="quiet"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(briefUrl(r))
                  setShared(r.id)
                } catch {
                  setError('Copy this brief link: ' + briefUrl(r))
                }
              }}
            >
              {shared === r.id ? 'Link copied' : 'Share search rules'}
            </button>
            <button className="secondary" disabled={!!busy} onClick={() => void act(r.id, false)}>
              {busy === r.id ? 'Working…' : 'Run now'}
            </button>
            <button
              className="quiet"
              disabled={!!busy}
              onClick={() => {
                if (window.confirm('Remove this watchlist and stop future runs?'))
                  void act(r.id, true)
              }}
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
      {editor && (
        <WatchEditor
          prompt=""
          close={() => setEditor(false)}
          saved={() => {
            setEditor(false)
            void load()
          }}
        />
      )}
    </section>
  )
}
