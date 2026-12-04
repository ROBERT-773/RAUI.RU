export function pendingContactStep(profile: {
  email_verified_at: string | null;
  phone_verified_at: string | null;
  registrationPhoneRequired?: boolean;
}): string | null {
  if (profile.registrationPhoneRequired === false)
    return profile.email_verified_at ? null : 'Подтвердите email.';
  if (!profile.email_verified_at && !profile.phone_verified_at)
    return 'Подтвердите email и телефон.';
  if (!profile.email_verified_at) return 'Подтвердите email.';
  if (!profile.phone_verified_at) return 'Подтвердите телефон.';
  return null;
}
