import { isWatchBrief } from './DirectoryWatches'
import { Select } from '../components/Controls'
import { useState } from 'react'
import { blankGoal, goalTypes, goalSearch, type Goal } from '@briefavane/core'
import { api } from './api'
import './workspace-setup.css'

type Props = {
  onWatch: (brief: string) => void
  saved?: Goal
  initial: string
  onClose: () => void
  onSaved: (g?: Goal) => void
  onSearch: (query: string, mode: 'live' | 'catalog') => void
  busy: boolean
}
export function WorkspaceSetup({
  saved,
  initial,
  onClose,
  onSaved,
  onSearch,
  busy,
  onWatch,
}: Props) {
  const [goal, setGoal] = useState<Goal>(
    initial ? { ...blankGoal, brief: initial } : (saved ?? { ...blankGoal }),
  )
  const [review, setReview] = useState(Boolean(saved && !initial))
  const [working, setWorking] = useState(false),
    [message, setMessage] = useState('')
  const search = goalSearch(goal)
  const disabled = working || busy
  function change<K extends keyof Goal>(k: K, v: Goal[K]) {
    setGoal((previous) => ({ ...previous, [k]: v }))
    setMessage('')
  }
  async function action(fn: () => Promise<void>) {
    setMessage('')
    setWorking(true)
    try {
      await fn()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Please retry.')
    } finally {
      setWorking(false)
    }
  }
  function parse() {
    if (isWatchBrief(goal.brief)) {
      onWatch(goal.brief)
      return
    }
    void action(async () => {
      const result = await api<{ goal: Goal; parser: string }>('onboarding/interpret', 'POST', {
        brief: goal.brief,
      })
      setGoal(result.goal)
      setReview(true)
    })
  }
  return (
    <div className="setup-page">
      <section className="setup-card" aria-label="Workspace setup">
        <header>
          <span>Workspace setup</span>
          <button className="quiet" onClick={onClose}>
            Back to search
          </button>
        </header>
        <h1>{review ? 'Review your search goal' : 'What are you looking for?'}</h1>
        <fieldset disabled={disabled}>
          {!review ? (
            <>
              <label>
                Your brief
                <textarea
                  maxLength={600}
                  value={goal.brief}
                  onChange={(e) => change('brief', e.target.value)}
                  placeholder="Find sponsors for our youth basketball tournament in Cebu"
                />
              </label>
              <div className="setup-actions">
                <button className="primary" disabled={!goal.brief.trim()} onClick={parse}>
                  {working ? 'Reading brief…' : 'Review brief'}
                </button>
              </div>
              <div className="goal-types">
                {goalTypes.map((kind) => (
                  <button
                    key={kind}
                    className="secondary"
                    onClick={() => {
                      setGoal({ ...blankGoal, kind, brief: goal.brief })
                      setReview(true)
                      setMessage('')
                    }}
                  >
                    {kind}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {goal.brief && <blockquote>{goal.brief}</blockquote>}
              {(!goal.kind || (goal.kind === 'Sponsors' && !goal.preferences)) && (
                <p className="setup-question">
                  {!goal.kind
                    ? 'Which kind of opportunity are you looking for?'
                    : 'Do you want cash sponsors, in-kind support, or both?'}
                </p>
              )}
              <div className="goal-types">
                {goalTypes.map((kind) => (
                  <button
                    key={kind}
                    aria-pressed={goal.kind === kind}
                    className="secondary"
                    onClick={() => change('kind', kind)}
                  >
                    {kind}
                  </button>
                ))}
              </div>
              {goal.kind === 'Sponsors' && !goal.preferences && (
                <div className="goal-types">
                  {['Cash', 'In-kind', 'Both'].map((v) => (
                    <button className="quiet" key={v} onClick={() => change('preferences', v)}>
                      {v}
                    </button>
                  ))}
                </div>
              )}
              {Boolean(goal.target || goal.market) && (
                <p>{[goal.target, goal.market].filter(Boolean).join(' · ')}</p>
              )}
              <details className="goal-details">
                <summary>Edit search details</summary>
                <div className="setup-fields">
                  {(
                    [
                      ['target', 'Organizations to find'],
                      ['market', 'Target market'],
                      ['offer', 'Your service or project'],
                      ['preferences', 'Preferences and requirements'],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k}>
                      {label}
                      <input
                        maxLength={200}
                        value={goal[k]}
                        onChange={(e) => change(k, e.target.value)}
                      />
                    </label>
                  ))}
                  <label>
                    Contact needed
                    <Select
                      aria-label="Contact needed"
                      value={goal.contact}
                      onValueChange={(value) => change('contact', value as Goal['contact'])}
                    >
                      {['Any', 'Email', 'Phone'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </Select>
                  </label>
                </div>
              </details>
              <p className="setup-coverage">
                {search
                  ? (search.mode === 'live' ? 'Live search' : 'Saved catalog') +
                    ' · ' +
                    search.query
                  : goal.kind
                    ? 'Save this brief as your workspace goal.'
                    : ''}
              </p>
              <div className="setup-actions">
                <button
                  className="primary"
                  disabled={!goal.kind}
                  onClick={() =>
                    void action(async () => {
                      const next = await api<Goal>('workspace/goal', 'PUT', goal)
                      onSaved(next)
                      setMessage('Workspace goal saved.')
                    })
                  }
                >
                  Save workspace goal
                </button>
                {search && (
                  <button className="secondary" onClick={() => onSearch(search.query, search.mode)}>
                    Search once
                  </button>
                )}
                <button
                  className="quiet"
                  onClick={() => {
                    setReview(false)
                    setMessage('')
                  }}
                >
                  Edit brief
                </button>
              </div>
              {saved && (
                <button
                  className="quiet"
                  onClick={() =>
                    void action(async () => {
                      await api('workspace/goal', 'DELETE')
                      onSaved(undefined)
                      setGoal({ ...blankGoal })
                      setReview(false)
                      setMessage('Saved goal removed.')
                    })
                  }
                >
                  Remove saved goal
                </button>
              )}
            </>
          )}
        </fieldset>
        {message && <p role="status">{message}</p>}
      </section>
    </div>
  )
}
