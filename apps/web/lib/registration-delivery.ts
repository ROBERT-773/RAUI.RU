export type RegistrationDelivery = 'accepted' | 'unavailable';
const deliveryKey = 'raui-registration-delivery';

export function rememberRegistrationDelivery(
  userId: string,
  delivery: RegistrationDelivery,
) {
  try {
    sessionStorage.setItem(deliveryKey, JSON.stringify({ userId, delivery }));
  } catch {
    // The account can still show the general email confirmation instructions.
  }
}

export function takeRegistrationDelivery(
  userId: string,
): RegistrationDelivery | undefined {
  try {
    const stored = sessionStorage.getItem(deliveryKey);
    if (!stored) return;
    sessionStorage.removeItem(deliveryKey);
    const value: unknown = JSON.parse(stored);
    if (
      value &&
      typeof value === 'object' &&
      'userId' in value &&
      value.userId === userId &&
      'delivery' in value &&
      (value.delivery === 'accepted' || value.delivery === 'unavailable')
    ) {
      return value.delivery;
    }
  } catch {
    // A previous or unreadable value is never used to report delivery.
  }
}
