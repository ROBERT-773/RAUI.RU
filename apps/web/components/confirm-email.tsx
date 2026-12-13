'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/client';

const verificationToken = /^[A-Za-z0-9_-]{43}$/;
function tokenFromMail(value: string) {
  const input = value.trim();
  if (verificationToken.test(input)) return input;
  try {
    const url = new URL(input);
    if (
      url.origin !== window.location.origin ||
      url.pathname !== '/account/verify-email'
    )
      return '';
    const secret = new URLSearchParams(url.hash.slice(1)).get('token') ?? '';
    return verificationToken.test(secret) ? secret : '';
  } catch {
    return '';
  }
}

export default function ConfirmEmail() {
  const [token, setToken] = useState('');
  const [state, setState] = useState<
    'loading' | 'ready' | 'missing' | 'busy' | 'done' | 'expired'
  >('loading');
  const [error, setError] = useState('');
  const [loginNeeded, setLoginNeeded] = useState(false),
    [changed, setChanged] = useState(false);
  const captured = useRef(false);
  const version = useRef(0);
  const busy = useRef(false);
  useEffect(() => {
    const activeVersion = version;
    const capture = () => {
      const fragment = window.location.hash;
      if (!fragment && captured.current) return;
      captured.current = true;
      const previous = !fragment && window.history.state?.rauiEmailConfirmation;
      setChanged(previous === 'changed');
      setLoginNeeded(false);
      activeVersion.current++;
      busy.current = false;
      const value = new URLSearchParams(fragment.slice(1)).get('token') ?? '';
      if (fragment)
        window.history.replaceState(
          { ...window.history.state, rauiEmailConfirmation: undefined },
          '',
          window.location.pathname + window.location.search,
        );
      setError('');
      setToken(verificationToken.test(value) ? value : '');
      setState(
        !fragment
          ? previous === 'confirmed' || previous === 'changed'
            ? 'done'
            : 'missing'
          : verificationToken.test(value)
            ? 'ready'
            : 'expired',
      );
    };
    capture();
    window.addEventListener('hashchange', capture);
    return () => {
      activeVersion.current++;
      window.removeEventListener('hashchange', capture);
    };
  }, []);
  async function submit(secret = token) {
    if (busy.current || !verificationToken.test(secret)) return;
    const current = version.current;
    busy.current = true;
    setState('busy');
    setError('');
    let change = false;
    try {
      const result = await api<{
        ok?: boolean;
        requiresEmailChangeConfirmation?: boolean;
      }>('v1/auth/verification/email/confirm', 'POST', { token: secret });
      if (current !== version.current) return;
      if (result?.requiresEmailChangeConfirmation === true) {
        change = true;
        const changeResult = await api<{ ok?: boolean }>(
          'v1/auth/email-change/confirm',
          'POST',
          { token: secret },
        );
        if (changeResult?.ok !== true) throw new Error();
      } else if (result?.ok !== true) throw new Error();

      if (current !== version.current) return;
      setChanged(change);
      setLoginNeeded(false);
      setToken('');
      setState('done');
      try {
        window.history.replaceState(
          {
            ...window.history.state,
            rauiEmailConfirmation: change ? 'changed' : 'confirmed',
          },
          '',
        );
      } catch {
        // The confirmation is already committed if this browser disables history updates.
      }
      if ('BroadcastChannel' in window) {
        try {
          const updates = new BroadcastChannel('raui-contact-verification');
          updates.postMessage('email');
          updates.close();
        } catch {
          /* An independent tab can refresh the profile. */
        }
      }
    } catch (e) {
      if (current !== version.current) return;
      if (
        change &&
        e instanceof ApiError &&
        [400, 401, 403].includes(e.status)
      ) {
        setState('ready');
        setLoginNeeded(true);
        setError(
          'Войдите в кабинет, где вы запросили смену почты. Затем вернитесь на эту вкладку и подтвердите адрес.',
        );
      } else if (change && e instanceof ApiError && e.status === 409) {
        setState('ready');
        setError(
          'Этот адрес уже используется. Запросите смену на другой адрес в кабинете.',
        );
      } else if (e instanceof ApiError && e.status === 400) {
        setState('expired');
        setToken('');
      } else {
        setState('ready');
        setError('Не удалось подтвердить email. Попробуйте ещё раз.');
      }
    } finally {
      if (current === version.current) busy.current = false;
    }
  }
  return (
    <section className="panel email-confirmation">
      <h1>Подтверждение почты</h1>
      {state === 'loading' && <p role="status">Проверяем ссылку…</p>}
      {state === 'done' && (
        <>
          <p role="status">
            {changed ? 'Регистрационная почта изменена.' : 'Email подтверждён.'}
          </p>
          <p>
            Откройте кабинет, чтобы продолжить с ближайшего незавершённого шага.
          </p>
          <Link className="primary" href="/account">
            Продолжить в кабинете
          </Link>
        </>
      )}
      {state === 'expired' && (
        <p role="alert">
          Ссылка истекла, уже использована или недействительна. Откройте
          последнее письмо РАУИ или запросите новую ссылку на странице
          контактов.
        </p>
      )}
      {state === 'missing' && (
        <>
          <p role="status">
            Откройте последнее письмо РАУИ и нажмите «Подтвердить почту». СМС
            для этого не требуется.
          </p>
          <details>
            <summary>Ссылка из письма снова открыла эту страницу?</summary>
            <form
              className="contact-action-row"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const secret = tokenFromMail(
                  String(new FormData(form).get('link') ?? ''),
                );
                if (!secret) {
                  setError(
                    'Ссылка неполная. Скопируйте её целиком из письма или запросите новое письмо в кабинете.',
                  );
                  return;
                }
                form.reset();
                setToken(secret);
                void submit(secret);
              }}
            >
              <label>
                Ссылка целиком из письма
                <input
                  name="link"
                  autoComplete="off"
                  spellCheck={false}
                  required
                />
              </label>
              <button type="submit">Подтвердить почту по ссылке</button>
            </form>
          </details>
        </>
      )}
      {['ready', 'busy'].includes(state) && (
        <form
          className="contact-action-row"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <button
            className="primary"
            type="submit"
            disabled={state === 'busy' || token.length !== 43}
          >
            {state === 'busy' ? 'Подтверждаем…' : 'Подтвердить email'}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {loginNeeded && (
        <Link href="/account" target="_blank" rel="noopener noreferrer">
          Войти в кабинет
        </Link>
      )}
      {(state === 'expired' || state === 'missing') && (
        <Link className="primary" href="/account?section=contacts#verify-email">
          Запросить новую ссылку в кабинете
        </Link>
      )}
      {state === 'ready' && !loginNeeded && (
        <Link href="/account?section=contacts#verify-email">В кабинет</Link>
      )}
    </section>
  );
}
