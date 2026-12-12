import type { Logger } from '@orbitry/connector-sdk';

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain text body. The HTML version is built from it. */
  text: string;
  /** Optional call to action rendered as a button. */
  action?: { label: string; url: string };
}

export interface Mailer {
  /** False when emails are only written to the log (no provider configured). */
  readonly delivers: boolean;
  send(msg: EmailMessage): Promise<void>;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A small, plain branded email that renders the same in every client. */
export function renderEmail(msg: EmailMessage) {
  const paragraphs = msg.text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2330">${escape(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const button = msg.action
    ? `<p style="margin:22px 0"><a href="${escape(msg.action.url)}" style="background:#6d5cf0;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:9px;font-weight:600;font-size:14px;display:inline-block">${escape(msg.action.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f3fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px"><table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:32px"><tr><td><p style="margin:0 0 22px;font-size:17px;font-weight:700;color:#6d5cf0;letter-spacing:-0.01em">Orbitry</p>${paragraphs}${button}<p style="margin:26px 0 0;font-size:12px;color:#8a8fa3">You get this email because of your Orbitry account.</p></td></tr></table></td></tr></table></body></html>`;
  const text = msg.action ? `${msg.text}\n\n${msg.action.label}: ${msg.action.url}` : msg.text;
  return { html, text };
}

/** Sends through Resend (resend.com). */
export function resendMailer(opts: { apiKey: string; from: string; fetch?: typeof fetch; logger: Logger }): Mailer {
  const f = opts.fetch ?? globalThis.fetch;
  return {
    delivers: true,
    async send(msg) {
      const { html, text } = renderEmail(msg);
      const res = await f('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${opts.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: opts.from, to: [msg.to], subject: msg.subject, html, text }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        opts.logger.error('email failed', { status: res.status, subject: msg.subject, body: body.slice(0, 300) });
        throw new Error(`Email provider answered ${res.status}`);
      }
    },
  };
}

/** Development: write emails to the log instead of sending them. */
export function logMailer(logger: Logger): Mailer {
  return {
    delivers: false,
    async send(msg) {
      logger.info('email (not sent: set RESEND_API_KEY)', { to: msg.to, subject: msg.subject, link: msg.action?.url });
    },
  };
}

/** A mailer that keeps what it sends, for tests. */
export function memoryMailer(): Mailer & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    delivers: true,
    sent,
    async send(msg) {
      sent.push(msg);
    },
  };
}
