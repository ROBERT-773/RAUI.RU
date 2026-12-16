import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, test, expect } from 'vitest';
import ProfessionalProfileFocus from './professional-profile-focus';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

function openProfile(hash: string) {
  history.replaceState(
    { key: 'profile' },
    '',
    '/professionals/agent?deal=sale#' + hash,
  );
  return render(
    <>
      <h2 tabIndex={-1} id="professional-listings">
        Объявления
      </h2>
      <ProfessionalProfileFocus
        sectionId="professional-listings"
        anchorPrefix="professional-listing-"
        scope="agent"
      />
    </>,
  );
}

test.each([
  'professional-listings',
  'professional-reviews',
  'agency-team',
  'professional-review-form',
  'professional-listing-00000000-0000-4000-8000-000000000001',
  'agency-team-member-00000000-0000-4000-8000-000000000002',
])(
  'clearing filters after entering at %s keeps one destination and the routing state',
  async (start) => {
    const view = openProfile(start + '#professional-listings');
    await waitFor(() =>
      expect(document.activeElement).toBe(view.getByRole('heading')),
    );
    expect(location.hash).toBe('#professional-listings');
    expect(location.search).toBe('?deal=sale');
    expect(history.state).toEqual({ key: 'profile' });
  },
);

test.each([
  'unrelated#professional-listings',
  'professional-listing-wrong#professional-listings',
  'professional-listings#unknown',
  'professional-listings#agency-team',
  'professional-listings',
])(
  'does not rewrite %s without two recognized sections and an existing destination',
  (hash) => {
    openProfile(hash);
    expect(location.hash).toBe('#' + hash);
    expect(document.activeElement).toBe(document.body);
  },
);
