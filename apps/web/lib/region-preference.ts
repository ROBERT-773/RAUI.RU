export const regionPreferenceCookie = 'raui_search_region';
export const regionStorageKey = 'raui-search-region';
const localityStorageKey = 'raui-search-locality';

export function readLocalityPreference() {
  try {
    const region = readRegionPreference();
    const saved = localStorage.getItem(localityStorageKey);
    if (!region || !saved?.startsWith(region + ':')) return '';
    const name = saved.slice(region.length + 1);
    return name.length <= 150 && !/\p{Cc}/u.test(name) ? name.trim() : '';
  } catch {
    return '';
  }
}

export function subscribeRegion(update: () => void) {
  window.addEventListener('pageshow', update);
  window.addEventListener('storage', update);
  window.addEventListener('raui-region-changed', update);
  return () => {
    window.removeEventListener('pageshow', update);
    window.removeEventListener('storage', update);
    window.removeEventListener('raui-region-changed', update);
  };
}

export function readRegionPreference(): string | null {
  const value = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(regionPreferenceCookie + '='))
    ?.split('=')[1];
  if (value !== undefined) return value === 'all' ? '' : value;
  try {
    return localStorage.getItem(regionStorageKey);
  } catch {
    return null;
  }
}

export function saveRegionPreference(code: string, locality = '') {
  if (code && !/^[a-z][a-z0-9_]{0,49}$/.test(code)) return;
  document.cookie =
    regionPreferenceCookie +
    '=' +
    (code || 'all') +
    '; Path=/; Max-Age=31536000; SameSite=Lax' +
    (location.protocol === 'https:' ? '; Secure' : '');
  try {
    localStorage.setItem(regionStorageKey, code);
    if (code && locality.trim())
      localStorage.setItem(localityStorageKey, code + ':' + locality.trim());
    else localStorage.removeItem(localityStorageKey);
  } catch {
    /* The cookie also works without local storage. */
  }
  window.dispatchEvent(new Event('raui-region-changed'));
}
