import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { loadConfig } from '../../config';
import { sendEmailSignInSmtp, sendEmailVerificationSmtp } from './reset-smtp';

export function emailVerificationOtpAvailable(cfg = loadConfig()) {
  return (
    cfg.RESET_SMTP_ENABLED === 'true' &&
    Boolean(cfg.EMAIL_SIGN_IN_PEPPER && cfg.RESET_SMTP_PASSWORD)
  );
}
export function emailSignInAvailable(cfg = loadConfig()) {
  return (
    cfg.EMAIL_SIGN_IN_ENABLED === 'true' && emailVerificationOtpAvailable(cfg)
  );
}
type EmailCodePurpose = 'sign-in' | 'verify-current-email';
export abstract class EmailSignInDelivery {
  abstract send(
    destination: string,
    code: string,
    purpose?: EmailCodePurpose,
  ): Promise<void>;
}
@Injectable()
export class ConfiguredEmailSignInDelivery extends EmailSignInDelivery {
  async send(
    destination: string,
    code: string,
    purpose: EmailCodePurpose = 'sign-in',
  ) {
    const cfg = loadConfig();
    if (purpose === 'verify-current-email') {
      if (!emailVerificationOtpAvailable(cfg))
        throw new ServiceUnavailableException();
      return sendEmailVerificationSmtp(
        destination,
        code,
        cfg.RESET_SMTP_PASSWORD!,
      );
    }
    if (!emailSignInAvailable(cfg)) throw new ServiceUnavailableException();
    await sendEmailSignInSmtp(destination, code, cfg.RESET_SMTP_PASSWORD!);
  }
}
