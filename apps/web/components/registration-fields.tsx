import { useId, useState, type FormEvent } from 'react';
import { Button } from '@raui/ui';
import RegistrationDocuments from './registration-documents';

type Field = 'name' | 'email' | 'password';
const messages: Record<Field, string> = {
  name: 'Введите имя, в котором есть хотя бы две буквы.',
  email: 'Введите адрес почты, например anna@example.ru.',
  password: 'Введите пароль длиной от 8 до 128 символов.',
};

function isValid(field: Field, input: HTMLInputElement) {
  const value = input.value;
  switch (field) {
    case 'name':
      return (value.match(/\p{L}/gu)?.length ?? 0) >= 2 && value.length <= 100;
    case 'password':
      return value.length >= 8 && value.length <= 128;
    case 'email':
      return (
        !input.validity.typeMismatch &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) &&
        value.length <= 254
      );
  }
}

export function RegistrationRoleField({ busy }: { busy: boolean }) {
  const id = useId();
  const [invalid, setInvalid] = useState(false);
  return (
    <>
      <label>
        Кто вы?
        <select
          name="role"
          autoFocus
          required
          defaultValue=""
          disabled={busy}
          aria-invalid={invalid || undefined}
          aria-describedby={id + '-help' + (invalid ? ` ${id}-error` : '')}
          onInvalid={() => setInvalid(true)}
          onChange={() => setInvalid(false)}
        >
          <option value="" disabled>
            Выберите роль
          </option>
          <option value="buyer">Ищу недвижимость</option>
          <option value="owner">Собственник</option>
          <option value="agent">Агент</option>
          <option value="agency">Агентство</option>
          <option value="developer">Застройщик</option>
        </select>
      </label>
      {invalid && (
        <p id={id + '-error'} role="alert">
          Выберите роль для кабинета.
        </p>
      )}
      <p id={id + '-help'}>Роль определяет возможности личного кабинета.</p>
    </>
  );
}

export default function RegistrationFields({
  busy,
  email = '',
  initialName,
  initialFamilyName,
  passwordRequired = true,
  onDocumentsReady,
}: {
  busy: boolean;
  email?: string;
  initialName?: string | undefined;
  initialFamilyName?: string | undefined;
  passwordRequired?: boolean;
  onDocumentsReady: (ready: boolean) => void;
}) {
  const id = useId();
  const [invalid, setInvalid] = useState<Partial<Record<Field, boolean>>>({});
  const [visible, setVisible] = useState(false);

  function bind(field: Field, hint?: string) {
    const errorId = id + '-error-' + field;
    function check(event: FormEvent<HTMLInputElement>, show: boolean) {
      const input = event.currentTarget;
      const valid = isValid(field, input);
      input.setCustomValidity(valid ? '' : messages[field]);
      setInvalid((previous) => ({
        ...previous,
        [field]: !valid && (show || previous[field]),
      }));
    }
    return {
      name: field,
      className: 'ym-hide-content ym-disable-keys',
      'aria-invalid': invalid[field] || undefined,
      'aria-describedby':
        [hint, invalid[field] && errorId].filter(Boolean).join(' ') ||
        undefined,
      onInvalid: (event: FormEvent<HTMLInputElement>) => check(event, true),
      onChange: (event: FormEvent<HTMLInputElement>) => check(event, false),
      onBlur: (event: FormEvent<HTMLInputElement>) =>
        check(event, Boolean(event.currentTarget.value)),
    };
  }
  function error(field: Field) {
    return (
      invalid[field] && (
        <p id={id + '-error-' + field} role="alert">
          {messages[field]}
        </p>
      )
    );
  }

  return (
    <>
      <RegistrationRoleField busy={busy} />
      <label>
        Имя
        <input
          {...bind('name')}
          autoComplete="given-name"
          pattern={String.raw`.*\p{L}.*\p{L}.*`}
          required
          maxLength={100}
          defaultValue={initialName}
          readOnly={busy}
        />
      </label>
      {error('name')}
      <details open={initialFamilyName ? true : undefined}>
        <summary>Фамилия и отчество · необязательно</summary>
        <label>
          Фамилия
          <input
            name="familyName"
            className="ym-hide-content ym-disable-keys"
            autoComplete="family-name"
            maxLength={60}
            defaultValue={initialFamilyName}
            readOnly={busy}
          />
        </label>
        <label>
          Отчество
          <input
            name="patronymic"
            className="ym-hide-content ym-disable-keys"
            autoComplete="additional-name"
            maxLength={60}
            readOnly={busy}
          />
        </label>
      </details>
      <label>
        Email
        <input
          {...bind('email')}
          type="email"
          pattern={String.raw`[^\s@]+@[^\s@]+\.[^\s@]+`}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={254}
          defaultValue={email}
          readOnly={busy}
        />
      </label>
      {error('email')}
      {passwordRequired && (
        <div className="auth-password-group">
          <label htmlFor={id + '-password'}>Пароль</label>
          <div className="auth-password-control">
            <input
              {...bind('password', id + '-password-help')}
              id={id + '-password'}
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              minLength={8}
              maxLength={128}
              required
              readOnly={busy}
            />
            <Button
              type="button"
              aria-controls={id + '-password'}
              aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
              disabled={busy}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => setVisible(!visible)}
            >
              {visible ? 'Скрыть' : 'Показать'}
            </Button>
          </div>
          <p id={id + '-password-help'}>От 8 до 128 символов.</p>
          {error('password')}
        </div>
      )}
      <RegistrationDocuments
        signup
        disabled={busy}
        onRequiredChange={onDocumentsReady}
      />
    </>
  );
}
