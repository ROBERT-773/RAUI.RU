import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { termsIssues } from '../lib/listing-form-validation';
import ListingOfferFields from './listing-offer-fields';
import type { ListingTerms } from './listing-terms';

afterEach(cleanup);

function RentalPrice() {
  const [terms, setTerms] = useState<ListingTerms>({});
  return (
    <ListingOfferFields
      sapphire
      section="price"
      category="apartment"
      deal="long_rent"
      sellerRole="agent"
      price="50000"
      title=""
      description=""
      terms={terms}
      issues={termsIssues('long_rent', terms, {}, true, 'apartment')}
      dirty
      disabled={false}
      onTitleChange={vi.fn()}
      onPriceChange={vi.fn()}
      onDescriptionChange={vi.fn()}
      onTermsChange={setTerms}
    />
  );
}

const message = 'Укажите, как оплачиваются коммунальные платежи.';

test('blurring utilities during a press keeps the first commission click', async () => {
  render(<RentalPrice />);
  fireEvent.click(screen.getByText('Комиссия и бонус'));
  const utilities = screen.getByRole('button', {
    name: 'Включены в стоимость',
  });
  const payer = screen.getByRole('button', { name: 'Платит арендатор' });
  fireEvent.focus(utilities);
  fireEvent.mouseDown(payer, { button: 0 });
  fireEvent.blur(utilities, { relatedTarget: payer });
  expect(screen.queryByText(message)).toBeNull();
  expect(utilities.hasAttribute('aria-invalid')).toBe(false);
  fireEvent.mouseUp(payer, { button: 0 });
  fireEvent.click(payer);
  expect(payer.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByLabelText('Комиссия, %')).toBeTruthy();
  const hint = await screen.findByText(message);
  expect(utilities.getAttribute('aria-invalid')).toBe('true');
  expect(utilities.getAttribute('aria-describedby')).toBe(hint.id);
});

test('ordinary utilities blur still shows the validation hint immediately', () => {
  render(<RentalPrice />);
  const utilities = screen.getByRole('button', {
    name: 'Включены в стоимость',
  });
  fireEvent.focus(utilities);
  expect(screen.queryByText(message)).toBeNull();
  fireEvent.blur(utilities);
  expect(utilities.getAttribute('aria-describedby')).toBe(
    screen.getByText(message).id,
  );
});
