import 'server-only';
import { appUrl, type Email } from '@/lib/email';

type Message = Omit<Email, 'to'>;

const escape = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const paragraph = (text: string) =>
  `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#d4d4d4">${escape(text).replace(/\n/g, '<br>')}</p>`;

const button = (label: string, href: string) =>
  `<p style="margin:24px 0"><a href="${escape(href)}" style="display:inline-block;background:#22c55e;color:#000;font-weight:700;text-decoration:none;padding:12px 24px;border-radius:999px">${escape(label)}</a></p>`;

const details = (rows: [string, unknown][]) =>
  `<table role="presentation" style="width:100%;border-collapse:collapse;margin:8px 0 20px">${rows
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #262626;color:#a3a3a3;font-size:14px;width:40%;vertical-align:top">${escape(label)}</td><td style="padding:8px 0;border-bottom:1px solid #262626;color:#fff;font-size:14px;white-space:pre-wrap">${escape(value)}</td></tr>`
    )
    .join('')}</table>`;

const detailsText = (rows: [string, unknown][]) =>
  rows.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => `${label}: ${value}`).join('\n');

function layout(heading: string, body: string) {
  return `<!doctype html><html><body style="margin:0;background:#000;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" style="background:#000;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#0a0a0a;border:1px solid #1f1f1f;border-radius:24px;padding:32px">
<tr><td>
<p style="margin:0 0 24px;font-size:13px;font-weight:800;letter-spacing:.2em;color:#4ade80">TEENSRAVE</p>
<h1 style="margin:0 0 20px;font-size:26px;line-height:1.2;color:#fff">${escape(heading)}</h1>
${body}
</td></tr></table>
<p style="margin:20px 0 0;font-size:12px;color:#737373">TeensRave · <a href="${escape(appUrl())}" style="color:#737373">${escape(appUrl().replace(/^https?:\/\//, ''))}</a></p>
</td></tr></table></body></html>`;
}

const footerText = () => `\n\n— TeensRave\n${appUrl()}`;

export function contactReceived(name: string, subject: string): Message {
  return {
    subject: 'We got your message',
    text: `Hi ${name},\n\nThanks for reaching out about "${subject}". Our team will get back to you soon.${footerText()}`,
    html: layout('We got your message', paragraph(`Hi ${name},`) + paragraph(`Thanks for reaching out about “${subject}”. Our team will get back to you soon.`)),
  };
}

export function teamNotice(title: string, rows: [string, unknown][], adminPath: string): Message {
  const link = `${appUrl()}${adminPath}`;
  return {
    subject: `[TeensRave] ${title}`,
    text: `${title}\n\n${detailsText(rows)}\n\nOpen in the dashboard: ${link}`,
    html: layout(title, details(rows) + button('Open in dashboard', link)),
  };
}

export function newsletterWelcome(name?: string | null): Message {
  const hello = name ? `Hi ${name},` : 'Hi there,';
  return {
    subject: "You're on the TeensRave list",
    text: `${hello}\n\nYou're subscribed. We'll send you event announcements, ticket drops and line-up news.${footerText()}`,
    html: layout("You're on the list", paragraph(hello) + paragraph("You're subscribed. We'll send you event announcements, ticket drops and line-up news.") + button('See upcoming events', `${appUrl()}/events`)),
  };
}

export function artistApplicationReceived(stageName: string): Message {
  return {
    subject: 'Your TeensRave artist application is in',
    text: `Hi ${stageName},\n\nThanks for applying to perform at TeensRave. Our team reviews every application, and we'll email you once a decision has been made.${footerText()}`,
    html: layout('Application received', paragraph(`Hi ${stageName},`) + paragraph("Thanks for applying to perform at TeensRave. Our team reviews every application, and we'll email you once a decision has been made.")),
  };
}

export function mediaApplicationReceived(name: string, outlet: string): Message {
  return {
    subject: 'Your TeensRave media accreditation request is in',
    text: `Hi ${name},\n\nThanks for requesting media accreditation for ${outlet}. We'll review it and email you with a decision.${footerText()}`,
    html: layout('Request received', paragraph(`Hi ${name},`) + paragraph(`Thanks for requesting media accreditation for ${outlet}. We'll review it and email you with a decision.`)),
  };
}

export function applicationDecision(kind: 'artist' | 'media', name: string, approved: boolean, notes?: string | null): Message {
  const what = kind === 'artist' ? 'artist application' : 'media accreditation request';
  const heading = approved ? "You're in!" : 'An update on your application';
  const lines = approved
    ? [`Hi ${name},`, `Great news: your ${what} for TeensRave has been approved. Our team will be in touch with the next steps.`]
    : [`Hi ${name},`, `Thank you for your interest in TeensRave. After careful review, we're unable to approve your ${what} this time. We'd love for you to apply again for future events.`];
  if (notes?.trim()) lines.push(`Note from the team: ${notes.trim()}`);
  return {
    subject: approved ? `Your TeensRave ${what} was approved` : `Your TeensRave ${what}`,
    text: `${lines.join('\n\n')}${footerText()}`,
    html: layout(heading, lines.map(paragraph).join('')),
  };
}

export function staffLogin(email: string, temporaryPassword: string, reset: boolean): Message {
  const login = `${appUrl()}/login`;
  const intro = reset ? 'Your TeensRave password has been reset.' : 'A TeensRave staff login has been created for you.';
  return {
    subject: reset ? 'Your TeensRave password was reset' : 'Your TeensRave staff login',
    text: `${intro}\n\nSign in: ${login}\nEmail: ${email}\nTemporary password: ${temporaryPassword}\n\nYou'll be asked to choose a new password when you sign in. If you weren't expecting this, contact the TeensRave team.${footerText()}`,
    html: layout(
      reset ? 'Password reset' : 'Your staff login',
      paragraph(intro) +
        details([
          ['Email', email],
          ['Temporary password', temporaryPassword],
        ]) +
        button('Sign in', login) +
        paragraph("You'll be asked to choose a new password when you sign in. If you weren't expecting this, contact the TeensRave team.")
    ),
  };
}

export function orderConfirmation(order: { id: number; customerName: string; totalAmount: string | number; paymentMethod?: string | null }, lines: { name: string; quantity: number; price: number }[]): Message {
  const money = (value: number) => `₵${value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const rows: [string, unknown][] = lines.map((line) => [`${line.name} × ${line.quantity}`, money(line.price * line.quantity)]);
  rows.push(['Total', money(Number(order.totalAmount))]);
  if (order.paymentMethod) rows.push(['Payment', order.paymentMethod]);
  return {
    subject: `Your TeensRave order #${order.id}`,
    text: `Hi ${order.customerName},\n\nThanks for your order #${order.id}.\n\n${detailsText(rows)}\n\nWe'll let you know when it's ready.${footerText()}`,
    html: layout(`Order #${order.id} confirmed`, paragraph(`Hi ${order.customerName},`) + paragraph('Thanks for your order.') + details(rows) + paragraph("We'll let you know when it's ready.")),
  };
}
