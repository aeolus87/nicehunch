import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Evidence, LeadTable } from './LeadTable'
import type { Lead } from './api'

it('offers the public post as a contact channel in the shortlist and detail dialog', () => {
  const lead: Lead = {
    id: 'reddit-buyer-test',
    name: 'samplebuyer',
    kind: 'Public buying request',
    market: '',
    address: '',
    source: 'https://www.reddit.com/r/example/comments/test/',
    signal: 'Which desk should I buy?',
    checked: '2026-11-26',
    forumRequest: {
      forum: 'Reddit',
      author: 'samplebuyer',
      title: 'Which desk should I buy?',
      postedAt: '2026-11-25',
    },
  }
  const open = vi.fn()
  const view = render(<LeadTable rows={[lead]} onOpen={open} />)
  const label = 'Open samplebuyer’s post on Reddit'
  const post = screen.getByRole('link', { name: label })
  expect(post.getAttribute('href')).toBe(lead.source)
  expect(screen.queryByText('No listed contact')).toBeNull()
  fireEvent.click(post)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: lead.name }))
  expect(open).toHaveBeenCalledWith(lead)
  // jsdom does not implement the native dialog lifecycle.
  const dialog = HTMLDialogElement.prototype
  dialog.showModal = function () {
    this.open = true
  }
  dialog.close = function () {
    this.open = false
  }
  view.rerender(<Evidence lead={lead} onClose={vi.fn()} />)
  expect(screen.getByRole('link', { name: label }).textContent).toBe('Open post on Reddit')
  expect(screen.queryByText('No listed email or phone')).toBeNull()
  view.unmount()
  Reflect.deleteProperty(dialog, 'showModal')
  Reflect.deleteProperty(dialog, 'close')
})
