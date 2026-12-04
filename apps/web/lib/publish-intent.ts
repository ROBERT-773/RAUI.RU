const publishIntentKey = 'raui-publish-intent';

// Store only the requesting account. The editor destination is fixed in code.
export function rememberPublishIntent(userId: string) {
  if (!userId) return;
  try {
    localStorage.setItem(publishIntentKey, userId);
  } catch {
    // The explicit publish route still works when storage is disabled.
  }
}

export function hasPublishIntent(userId: string) {
  try {
    return Boolean(userId) && localStorage.getItem(publishIntentKey) === userId;
  } catch {
    return false;
  }
}

export function clearPublishIntent(userId: string) {
  try {
    if (hasPublishIntent(userId)) localStorage.removeItem(publishIntentKey);
  } catch {
    // Storage access can be revoked while the page is open.
  }
}
