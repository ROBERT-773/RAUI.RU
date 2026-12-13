export type ListingEmailEvent =
  | { kind: 'subscribed' }
  | { kind: 'price_drop'; previousPriceMinor: number; priceMinor: number }
  | { kind: 'availability'; available: boolean };

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[char]!;
  });
}

function rubles(minor: number) {
  if (!Number.isSafeInteger(minor) || minor <= 0)
    throw new Error('Invalid email price');
  const value = BigInt(minor);
  return `${(value / 100n).toLocaleString('ru-RU')},${(value % 100n).toString().padStart(2, '0')} ₽`;
}

type EmailLink = { label: string; path: string };
type EmailItem = EmailLink & { imagePath?: string; actionLabel?: string };
const listingEntityId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function renderRauiEmail(input: {
  siteOrigin: string;
  heading: string;
  title?: string;
  paragraphs: string[];
  action?: EmailLink;
  secondary?: EmailLink;
  items?: EmailItem[];
}) {
  const origin = new URL(input.siteOrigin);
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  )
    throw new Error('Invalid email site origin');
  if (!input.heading.trim() || /[\r\n]/.test(input.heading))
    throw new Error('Invalid email heading');

  function resolveLink(link: EmailLink) {
    const url = new URL(link.path, origin);
    if (
      url.origin !== origin.origin ||
      !link.path.startsWith('/') ||
      link.path.startsWith('//') ||
      /[\\\r\n]/.test(link.path)
    )
      throw new Error('Invalid email link');
    return { label: link.label, url: url.href };
  }

  const action = input.action && resolveLink(input.action);
  const secondary = input.secondary && resolveLink(input.secondary);
  const items = (input.items ?? []).map((item) => {
    let photo: string | undefined;
    if (item.imagePath !== undefined) {
      const photoId = /^\/api\/v1\/media\/([^/]+)\/small$/.exec(
        item.imagePath,
      )?.[1];
      if (!photoId || !listingEntityId.test(photoId))
        throw new Error('Invalid email photo path');
      photo = new URL(item.imagePath, origin).href;
    }
    return { ...resolveLink(item), photo, actionLabel: item.actionLabel };
  });
  const textBlocks = [
    input.heading,
    input.title,
    ...input.paragraphs,
    ...items.map(({ label, url, actionLabel }) =>
      actionLabel ? `${label}\n${actionLabel}: ${url}` : `${label}: ${url}`,
    ),
    action && `${action.label}: ${action.url}`,
    secondary && `${secondary.label}: ${secondary.url}`,
    'RAUI.RU',
  ];
  const text = textBlocks.filter(Boolean).join('\n\n');
  const title = input.title
    ? `<h2 style="margin:0 0 16px;font-size:19px;line-height:1.45;color:#152b3a">${escapeHtml(input.title)}</h2>`
    : '';
  const paragraphs = input.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px;color:#425965;font-size:16px;line-height:1.55">${escapeHtml(paragraph)}</p>`,
    )
    .join('');
  const results = items
    .map(({ label, url, photo, actionLabel }) => {
      const title = escapeHtml(label);
      const href = escapeHtml(url);
      if (!photo && !actionLabel)
        return `<p style="margin:0 0 12px;line-height:1.5"><a href="${href}" style="color:#145c55">${title}</a></p>`;
      const picture = photo
        ? `<td width="96" valign="top" style="padding:12px 0 12px 12px"><img src="${escapeHtml(photo)}" alt="Фото объявления" width="96" style="display:block;width:96px;max-width:100%;height:auto;border-radius:6px"></td>`
        : '';
      return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 12px;border:1px solid #d7e1e7;border-radius:8px"><tr>${picture}<td valign="middle" style="padding:12px"><p style="margin:0 0 6px;font-size:16px;font-weight:bold;line-height:1.4;color:#152b3a">${title}</p><a href="${href}" style="display:inline-block;padding:8px 10px;background:#eaf5f2;color:#145c55;border-radius:6px;text-decoration:none;font-size:14px;font-weight:bold;line-height:1.4">${escapeHtml(actionLabel ?? label)}</a></td></tr></table>`;
    })
    .join('');
  const footer = secondary
    ? `<a href="${escapeHtml(secondary.url)}" style="color:#425965">${escapeHtml(secondary.label)}</a>`
    : '';
  const button = action
    ? `<table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#145c55" style="border-radius:8px"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:14px 18px;color:#fff;text-decoration:none;font-size:16px;font-weight:bold;line-height:1.3">${escapeHtml(action.label)}</a></td></tr></table>`
    : '';
  const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(input.heading)}</title></head>
<body style="margin:0;background:#f5f7f9;font-family:Arial,sans-serif;color:#152b3a">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:592px;background:#ffffff;border:1px solid #d7e1e7;border-radius:16px">
<tr><td style="padding:24px 24px 14px"><p style="margin:0;font-size:22px;font-weight:bold;letter-spacing:1px;color:#145c55">RAUI<span style="font-size:13px;font-weight:normal">.RU</span></p></td></tr>
<tr><td style="padding:4px 24px 24px;overflow-wrap:anywhere">
<h1 style="margin:0 0 18px;font-size:27px;line-height:1.2;color:#152b3a">${escapeHtml(input.heading)}</h1>
${title}${paragraphs}${results}${button}
</td></tr>
<tr><td style="padding:18px 24px;border-top:1px solid #d7e1e7;color:#526874;font-size:14px;line-height:1.5">${footer || 'RAUI.RU'}</td></tr>
</table></td></tr></table></body></html>`;
  return {
    subject: `RAUI.RU — ${input.heading}`,
    text,
    html,
    templateVersion: 2,
  };
}

/** Pure renderer; delivery and current subscription consent are checked by the worker. */
export function renderListingEmail(input: {
  siteOrigin: string;
  listingId: string;
  title: string;
  event: ListingEmailEvent;
}) {
  if (!listingEntityId.test(input.listingId))
    throw new Error('Invalid email listing id');
  const title = input.title.trim();
  if (
    !title ||
    title.length > 200 ||
    Array.from(input.title).some(
      (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
    )
  )
    throw new Error('Invalid email listing title');
  let heading: string;
  let description: string;
  switch (input.event.kind) {
    case 'subscribed':
      heading = 'Подписка на объявление включена';
      description = 'Вы подписались на изменения этого объявления.';
      break;
    case 'price_drop': {
      const previous = rubles(input.event.previousPriceMinor);
      const current = rubles(input.event.priceMinor);
      if (input.event.priceMinor >= input.event.previousPriceMinor)
        throw new Error('Price decrease required');
      heading = 'Цена объявления снизилась';
      description = `Предыдущая цена: ${previous}. Новая цена: ${current}.`;
      break;
    }
    case 'availability':
      heading = input.event.available
        ? 'Объявление снова доступно'
        : 'Объявление больше не доступно';
      description = input.event.available
        ? 'Проверьте актуальные условия на странице объявления.'
        : 'Объявление сейчас недоступно. Причины и личные сведения продавца не раскрываются.';
      break;
  }
  const available =
    input.event.kind !== 'availability' || input.event.available;
  return renderRauiEmail({
    siteOrigin: input.siteOrigin,
    heading,
    title,
    paragraphs: [description],
    action: available
      ? { label: 'Открыть объявление', path: `/listings/${input.listingId}` }
      : { label: 'Открыть аккаунт', path: '/account' },
    secondary: {
      label: 'Настройки уведомлений',
      path: '/account?tab=notifications',
    },
  });
}
