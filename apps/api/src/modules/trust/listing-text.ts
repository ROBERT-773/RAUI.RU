import { UnprocessableEntityException } from '@nestjs/common';
import { descriptionError } from '@raui/config/listing-text';

type ListingText = {
  title?: string | undefined;
  description?: string | undefined;
};

export function listingTextError({ title, description }: ListingText) {
  return descriptionError(title ?? '') ?? descriptionError(description ?? '');
}

// This path is also used by autosave. Only publication decisions record strikes.
export function requireListingText(input: ListingText) {
  const message = listingTextError(input);
  if (message)
    throw new UnprocessableEntityException({
      code: 'LISTING_TEXT_INVALID',
      message,
      accountBlocked: false,
    });
}
