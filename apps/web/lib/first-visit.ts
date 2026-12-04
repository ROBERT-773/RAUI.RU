const storageKey = 'raui_first_visit_v1';
const uuid =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

// The browser retains only a completion marker after the request is acknowledged.
// A pending receipt makes network retries idempotent without re-identifying later page views.
export async function recordFirstVisit(consented: () => boolean) {
  async function record() {
    if (!consented()) return;
    let receipt = localStorage.getItem(storageKey);
    if (receipt === 'done') return;
    if (!receipt || !uuid.test(receipt)) {
      receipt = crypto.randomUUID();
      localStorage.setItem(storageKey, receipt);
    }
    const response = await fetch('/api/v1/analytics/first-visit', {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt }),
      keepalive: true,
    });
    if (response.ok && localStorage.getItem(storageKey) === receipt)
      localStorage.setItem(storageKey, 'done');
  }
  try {
    if (navigator.locks) await navigator.locks.request(storageKey, record);
    else await record();
  } catch {
    /* Storage or network unavailable. A later page visit can retry. */
  }
}
