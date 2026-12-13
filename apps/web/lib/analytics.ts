export const analyticsEvents = {
  listing: ['card_view', 'card_click', 'contact_click'],
  search: ['search_submit', 'filter_apply'],
  account: ['registration_start', 'registration_success'],
} as const;

type Category = keyof typeof analyticsEvents;
type Action = (typeof analyticsEvents)[Category][number];

export const analyticsEvent = 'raui-analytics';
const listingId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function trackEvent<C extends Category>(
  category: C,
  action: (typeof analyticsEvents)[C][number],
  label?: string,
) {
  publish({ category, action, label, ga: true });
}

export function reachGoal(goalName: Action, label?: string) {
  const category = (Object.keys(analyticsEvents) as Category[]).find((key) =>
    (analyticsEvents[key] as readonly Action[]).includes(goalName),
  );
  if (category) publish({ category, action: goalName, label, ga: false });
}

export function trackInteraction<C extends Category>(
  category: C,
  action: (typeof analyticsEvents)[C][number],
  label?: string,
) {
  trackEvent(category, action, label);
  reachGoal(action, label);
}

export function readAnalyticsInteraction(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const {
    category,
    action,
    ga,
    listingId: label,
  } = value as Record<string, unknown>;
  if (
    typeof category !== 'string' ||
    !Object.hasOwn(analyticsEvents, category) ||
    typeof action !== 'string' ||
    !(analyticsEvents[category as Category] as readonly string[]).includes(
      action,
    ) ||
    typeof ga !== 'boolean'
  )
    return null;
  return {
    category,
    action,
    ga,
    ...(category === 'listing' &&
    typeof label === 'string' &&
    listingId.test(label)
      ? { listingId: label }
      : {}),
  };
}

function publish({
  category,
  action,
  label,
  ga,
}: {
  category: Category;
  action: Action;
  label?: string | undefined;
  ga: boolean;
}) {
  if (typeof window === 'undefined') return;
  const detail = readAnalyticsInteraction({
    category,
    action,
    ga,
    listingId: label,
  });
  if (detail) window.dispatchEvent(new CustomEvent(analyticsEvent, { detail }));
}
