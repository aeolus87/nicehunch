import { expect, it, vi } from 'vitest'
import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto'
import type { Element } from '../discovery/directory.js'
it.each(['Postmark', 'Resend'])(
  'queues once, sends only on approval, and matches a human reply with %s',
  async (provider) => {
    vi.stubEnv('BRIEFAVANE_DB', ':memory:')
    vi.stubEnv('BRIEFAVANE_SESSION_KEY', 'fixture')
    try {
      const {
        workspaceDatabase: db,
        saveWorkspace,
        getWorkspace,
        storeEmailConnection,
      } = await import('../users/user.repository.js')
      const { runDirectory } = await import('../watchlists/directory.js')
      const { sendApproved, syncReply, reconcile } = await import('./outreach.js')
      const workspace = provider,
        pm = provider === 'Postmark',
        lead = 'live-osm-node-42',
        email = 'shop@example.org'
      saveWorkspace(workspace, {
        templates: [
          { id: 't', name: 'Intro', subject: 'For {{business}}', body: 'Hello {{market}}' },
        ],
        leads: [],
        searches: [],
        watchlists: [],
      })
      db.prepare(
        "INSERT INTO directory_watch(id,workspace,brief,due,result) VALUES(?,?,?,'2000-01-01','')",
      ).run(
        workspace,
        workspace,
        JSON.stringify({
          market: 'Melbourne',
          target: 'Plumbers',
          contact: 'Email and phone',
          weekly: true,
          noSite: true,
          templateId: 't',
        }),
      )
      const rows: Element[] = [
        { type: 'node', id: 42, tags: { name: 'Example Plumbing', email, phone: '03 1234 1234' } },
        {
          type: 'node',
          id: 43,
          tags: { name: 'Has Site', email: 'other@example.org', phone: '03 9876 0000' },
        },
        {
          type: 'node',
          id: 44,
          tags: { name: 'Unresolved', email: 'waiting@example.org', phone: '03 9876 1111' },
        },
      ]
      const read = async () => rows,
        verify = async (name: string) => ({
          reason:
            name === 'Has Site'
              ? 'Listed website'
              : name === 'Unresolved'
                ? 'Insufficient independent evidence'
                : 'No standalone site found',
          source: 'https://example.org/listing',
        })
      await runDirectory(workspace, workspace, false, read, verify)
      await runDirectory(workspace, workspace, true, read, verify)
      expect(getWorkspace(workspace).leads).toHaveLength(1)
      expect(
        db.prepare('SELECT count(*) n FROM review_drafts WHERE workspace=?').get(workspace)?.n,
      ).toBe(1)
      expect(
        db.prepare('SELECT count(*) n FROM directory_retry WHERE watch=?').get(workspace)?.n,
      ).toBe(1)
      const iv = randomBytes(12),
        cipher = createCipheriv(
          'aes-256-gcm',
          Buffer.from(hkdfSync('sha256', 'fixture', workspace, 'briefavane/email/v1', 32)),
          iv,
        )
      cipher.setAAD(Buffer.from(provider))
      const ciphertext = Buffer.concat([cipher.update('fake-key'), cipher.final()])
      storeEmailConnection(
        workspace,
        provider,
        Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
      )
      db.prepare('INSERT INTO outreach_settings VALUES(?,?,?)').run(
        workspace,
        'me@example.org',
        'in@example.org',
      )
      let alias = ''
      const send = vi.fn(async (_url: unknown, opts?: RequestInit) => {
        const body = JSON.parse(String(opts?.body))
        alias = body.ReplyTo ?? body.reply_to
        expect(body.Subject ?? body.subject).toBe('For Example Plumbing')
        return Response.json(pm ? { MessageID: 'msg' } : { id: 'msg' })
      })
      await expect(
        sendApproved(workspace, lead, async (url, opts) => {
          await send(url, opts)
          throw Error('connection interrupted')
        }),
      ).rejects.toThrow('interrupted')
      await expect(sendApproved(workspace, lead, send)).rejects.toThrow('reconciliation')
      const receipt = (address: string) =>
        Response.json(
          pm
            ? { MessageID: 'msg', Recipients: [email], Metadata: { briefavane: address } }
            : { id: 'msg', to: [email], reply_to: [address] },
        )
      await expect(
        reconcile(workspace, lead, 'msg', async () => receipt('another-draft@example.org')),
      ).rejects.toThrow('does not match')
      await reconcile(workspace, lead, 'msg', async () => receipt(alias))

      await sendApproved(workspace, lead, send)
      expect(send).toHaveBeenCalledTimes(1)
      expect(getWorkspace(workspace).leads[0].status).toBe('Contacted')
      const reply = async (url: unknown) => {
        const route = String(url)
        if (route.includes('?'))
          return Response.json(
            pm
              ? { InboundMessages: [{ MessageID: 'r' }, { MessageID: 'ooo' }] }
              : { data: [{ id: 'r' }, { id: 'ooo' }] },
          )
        const auto = route.includes('ooo')
        return Response.json(
          pm
            ? {
                FromFull: { Email: email },
                OriginalRecipient: alias,
                Subject: auto ? 'Automatic reply' : 'Re: Intro',
                TextBody: 'Can you send pricing?',
              }
            : {
                from: email,
                to: [alias],
                subject: auto ? 'Automatic reply' : 'Re: Intro',
                text: 'Can you send pricing?',
              },
        )
      }
      await syncReply(reply)
      expect(getWorkspace(workspace).leads[0].status).toBe('Replied')
      expect(
        db.prepare('SELECT quote,interest FROM outreach_reply WHERE workspace=?').all(workspace),
      ).toEqual([{ quote: 'Can you send pricing?', interest: 1 }])
      db.prepare('UPDATE outreach_mail SET poll=0 WHERE workspace=?').run(workspace)
      if (pm) {
        await syncReply(async (url) =>
          String(url).includes('/outbound/')
            ? Response.json({ MessageEvents: [{ Type: 'Bounced' }] })
            : reply(url),
        )
        expect(
          db.prepare('SELECT reason FROM suppressed_contacts WHERE workspace=?').get(workspace)
            ?.reason,
        ).toBe('Delivery blocked')
      } else {
        await syncReply(async (url) =>
          String(url).includes('?')
            ? Response.json({ data: [{ id: 'stop' }] })
            : Response.json({
                from: email,
                to: [alias],
                subject: 'Re: Intro',
                text: 'Please unsubscribe me.',
              }),
        )
        expect(
          db.prepare('SELECT reason FROM suppressed_contacts WHERE workspace=?').get(workspace)
            ?.reason,
        ).toBe('Opted out')
      }
    } finally {
      vi.unstubAllEnvs()
    }
  },
)
