import { ServiceUnavailableException } from '@nestjs/common';
import { connect, type ConnectionOptions, type TLSSocket } from 'node:tls';
import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { z } from 'zod';
import { renderRauiEmail } from '../professional/email-templates';

const unavailable = () =>
  new ServiceUnavailableException('Verification delivery unavailable');
/** The failure occurred before any recipient-specific exchange could take place. */
export class SmtpServiceUnavailable extends ServiceUnavailableException {
  constructor() {
    super('Verification delivery unavailable');
  }
}
const sender = 'noreply@raui.ru';
export const SMTP_DEADLINE_MS = 5000;
const recipient = z
  .email()
  .max(254)
  .refine(
    (value) => !/[\r\n]/.test(value) && !value.includes(String.fromCharCode(0)),
  );
export interface ResetSmtpConfig {
  WEB_ORIGIN: string;
  RESET_SMTP_PASSWORD: string;
}
// A connector can supply an alternate network route; security options remain fixed here.
export type TlsConnector = (options: ConnectionOptions) => TLSSocket;
export async function sendResetSmtp(
  message: { destination: string; token: string; purpose?: string },
  config: ResetSmtpConfig,
  connector: TlsConnector = connect,
): Promise<void> {
  let origin: URL;
  try {
    origin = new URL(config.WEB_ORIGIN);
  } catch {
    throw unavailable();
  }
  if (
    !recipient.safeParse(message.destination).success ||
    !/^[A-Za-z0-9_-]{43}$/.test(message.token) ||
    origin.protocol !== 'https:' ||
    origin.origin !== config.WEB_ORIGIN ||
    origin.username ||
    origin.password
  )
    throw unavailable();
  const change = message.purpose === 'email_change';
  const path = change
    ? `/account/verify-email#token=${message.token}`
    : `/account/reset-password#token=${message.token}`;
  const instruction = change
    ? 'Чтобы изменить регистрационную почту, подтвердите новый адрес в своём кабинете.'
    : 'Для восстановления пароля откройте ссылку.';
  const expires = change
    ? 'Ссылка действует 24 часа. Если вы не запрашивали смену почты, проигнорируйте письмо.'
    : 'Ссылка действует 15 минут. Если вы не запрашивали восстановление, проигнорируйте письмо.';
  const { html } = renderRauiEmail({
    siteOrigin: origin.origin,
    heading: change ? 'Подтвердите новый email' : 'Восстановление пароля',
    paragraphs: [instruction, expires],
    action: {
      label: change ? 'Подтвердить адрес' : 'Задать новый пароль',
      path,
    },
  });
  await sendSmtpEmail(
    message.destination,
    config.RESET_SMTP_PASSWORD,
    change
      ? 'Подтверждение новой почты RAUI.RU'
      : 'Восстановление пароля RAUI.RU',
    `${instruction}\n${origin.origin}${path}\n\n${expires}`,
    html,
    connector,
  );
}

export async function sendEmailSignInSmtp(
  destination: string,
  code: string,
  password: string,
  connector: TlsConnector = connect,
) {
  if (!recipient.safeParse(destination).success || !/^[0-9]{6}$/.test(code))
    throw unavailable();
  const instructions =
    'Код действует один час. Введите его в том браузере, где запросили. Если вы не запрашивали код, проигнорируйте это письмо.';
  const { html } = renderRauiEmail({
    siteOrigin: 'https://raui.ru',
    heading: 'Код входа в РАУИ',
    title: code,
    paragraphs: [instructions],
  });
  await sendSmtpEmail(
    destination,
    password,
    'Код входа в RAUI.RU',
    `Ваш код входа: ${code}. ${instructions}`,
    html,
    connector,
  );
}

export async function sendEmailVerificationSmtp(
  destination: string,
  code: string,
  password: string,
  connector: TlsConnector = connect,
) {
  if (!recipient.safeParse(destination).success || !/^[0-9]{6}$/.test(code))
    throw unavailable();
  const instructions =
    'Введите код в настройках того же аккаунта и браузера, где его запросили. Код действует 10 минут. Если вы его не запрашивали, проигнорируйте письмо.';
  const heading = 'Подтверждение почты РАУИ';
  const { html } = renderRauiEmail({
    siteOrigin: 'https://raui.ru',
    heading,
    title: code,
    paragraphs: [instructions],
  });
  await sendSmtpEmail(
    destination,
    password,
    heading,
    `Ваш код подтверждения почты: ${code}. ${instructions}`,
    html,
    connector,
  );
}

export async function sendOrganizationInvitationSmtp(
  message: { destination: string; organizationName: string; token: string },
  config: ResetSmtpConfig,
  connector: TlsConnector = connect,
) {
  if (
    !recipient.safeParse(message.destination).success ||
    !/^[A-Za-z0-9_-]{43}$/.test(message.token)
  )
    throw unavailable();
  const path = `/account/accept-invitation#token=${message.token}`;
  const instruction = `Агентство «${message.organizationName}» приглашает вас в команду РАУИ.`;
  const next =
    'Войдите с этой почтой и подтвердите телефон по SMS. Ссылка действует 48 часов.';
  const { html } = renderRauiEmail({
    siteOrigin: config.WEB_ORIGIN,
    heading: 'Приглашение в команду',
    paragraphs: [instruction, next],
    action: { label: 'Открыть приглашение', path },
  });
  await sendSmtpEmail(
    message.destination,
    config.RESET_SMTP_PASSWORD,
    'Приглашение в агентство на РАУИ',
    `${instruction}\n${next}\n${new URL(path, config.WEB_ORIGIN).href}`,
    html,
    connector,
  );
}

export async function sendPasswordRecoveryCodeSmtp(
  destination: string,
  code: string,
  password: string,
  connector: TlsConnector = connect,
) {
  if (!recipient.safeParse(destination).success || !/^[0-9]{6}$/.test(code))
    throw unavailable();
  const instructions =
    'Код действует 15 минут. Введите его на странице восстановления пароля в том же браузере. Если вы не запрашивали код, проигнорируйте письмо.';
  const { html } = renderRauiEmail({
    siteOrigin: 'https://raui.ru',
    heading: 'Восстановление пароля',
    title: code,
    paragraphs: [instructions],
  });
  await sendSmtpEmail(
    destination,
    password,
    'Код восстановления пароля РАУИ',
    `Ваш код: ${code}. ${instructions}`,
    html,
    connector,
  );
}

async function sendSmtpEmail(
  destination: string,
  password: string,
  subject: string,
  text: string,
  html: string,
  connector: TlsConnector,
) {
  let socket: TLSSocket | undefined;
  let tlsEstablished = false;
  let settled = false;
  let timer: NodeJS.Timeout | undefined;
  const options: SMTPTransport.Options = {
    host: 'mail.nic.ru',
    port: 465,
    secure: true,
    pool: false,
    auth: { user: sender, pass: password },
    authMethod: 'LOGIN',
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: SMTP_DEADLINE_MS,
    greetingTimeout: SMTP_DEADLINE_MS,
    socketTimeout: SMTP_DEADLINE_MS,
    tls: {
      servername: 'mail.nic.ru',
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
    getSocket(_options, callback) {
      if (settled) {
        callback(unavailable(), {});
        return;
      }
      let called = false;
      const finish = (error: Error | null) => {
        if (called) return;
        called = true;
        if (settled || error) {
          socket?.destroy();
          callback(unavailable(), {});
        } else {
          tlsEstablished = true;
          callback(null, { connection: socket, secured: true });
        }
      };
      try {
        socket = connector({
          host: 'mail.nic.ru',
          port: 465,
          servername: 'mail.nic.ru',
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
        });
        socket.once('error', () => finish(unavailable()));
        socket.once('secureConnect', () => finish(null));
      } catch {
        finish(unavailable());
      }
    },
  };
  const transport = nodemailer.createTransport(options);
  try {
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket?.destroy();
        transport.close();
        if (error) {
          const rejectedAuth =
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'EAUTH' &&
            'command' in error &&
            typeof error.command === 'string' &&
            /^AUTH(?: |$)/i.test(error.command);
          reject(
            !tlsEstablished || rejectedAuth
              ? new SmtpServiceUnavailable()
              : unavailable(),
          );
        } else resolve();
      };
      timer = setTimeout(() => finish(unavailable()), SMTP_DEADLINE_MS);
      transport.sendMail(
        {
          from: sender,
          to: destination,
          envelope: { from: sender, to: [destination] },
          subject,
          text,
          html,
          textEncoding: 'base64',
        },
        (error) => finish(error),
      );
    });
  } catch (error) {
    throw error instanceof SmtpServiceUnavailable ? error : unavailable();
  } finally {
    settled = true;
    clearTimeout(timer);
    socket?.destroy();
    transport.close();
  }
}
