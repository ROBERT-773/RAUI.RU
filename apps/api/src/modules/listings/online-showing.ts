type Terms = Record<string, unknown>;

export function validOnlineShowing(terms: Terms) {
  return (
    terms.onlineShowing === undefined ||
    typeof terms.onlineShowing === 'boolean'
  );
}

export function preserveOnlineShowing<T extends Terms>(
  terms: T,
  previous?: Terms,
): T {
  return terms.onlineShowing === undefined &&
    typeof previous?.onlineShowing === 'boolean'
    ? { ...terms, onlineShowing: previous.onlineShowing }
    : terms;
}

export function withoutOnlineShowing<T extends { terms?: Terms | undefined }>(
  value: T,
): T {
  if (!value.terms || !Object.hasOwn(value.terms, 'onlineShowing'))
    return value;
  const terms = { ...value.terms };
  delete terms.onlineShowing;
  return { ...value, terms };
}
