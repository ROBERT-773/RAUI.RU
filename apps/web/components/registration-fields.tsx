import { useId, useState, type FormEvent } from 'react';
import { Button } from '@raui/ui';
import RegistrationDocuments from './registration-documents';

type Field = 'role' | 'name' | 'email' | 'password' | 'registrationDocuments';
type Control = HTMLInputElement | HTMLSelectElement;
const messages: Record<Field, string> = {
  role: 'Выберите роль для кабинета.',
  name: 'Введите имя, от 1 до 100 символов.',
  email: 'Введите адрес почты, например anna@example.ru.',
  password: 'Введите пароль длиной от 8 до 128 символов.',
  registrationDocuments: 'Чтобы создать аккаунт, примите условия регистрации.',
};

function isValid(field: Field, input: Control) {
  const value = input.value;
  switch (field) {
    case 'name':
      return Boolean(value.trim()) && value.length <= 100;
    case 'password':
      return value.length >= 8 && value.length <= 128;
    case 'email':
      return (
        !input.validity.typeMismatch &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) &&
        value.length <= 254
      );
    case 'registrationDocuments':
      return (input as HTMLInputElement).checked;
    case 'role':
      return Boolean(value);
  }
}

export default function RegistrationFields({
  busy,
  email = '',
  registerAgency = false,
}: {
  busy: boolean;
  email?: string;
  registerAgency?: boolean;
}) {
  const id = useId();
  const [invalid, setInvalid] = useState<Partial<Record<Field, boolean>>>({});
  const [visible, setVisible] = useState(false);

  function bind(field: Field, hint?: string) {
    const errorId = id + '-error-' + field;
    function check(event: FormEvent<Control>, show: boolean) {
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
      'aria-invalid': invalid[field] || undefined,
      'aria-describedby':
        [hint, invalid[field] && errorId].filter(Boolean).join(' ') ||
        undefined,
      onInvalid: (event: FormEvent<Control>) => check(event, true),
      onChange: (event: FormEvent<Control>) => check(event, false),
      onBlur: (event: FormEvent<Control>) =>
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
      <label>
        Кто вы?
        <select
          {...bind('role', id + '-role-help')}
          autoFocus
          required
          defaultValue={registerAgency ? 'agency' : ''}
          disabled={busy}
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
      {error('role')}
      <p id={id + '-role-help'}>
        Покупаете или арендуете — «Ищу недвижимость». Размещаете свой объект —
        «Собственник». Работаете риелтором — «Агент». Представляете агентство —
        «Агентство», строительную компанию — «Застройщик».
      </p>
      <label>
        Имя
        <input
          {...bind('name')}
          autoComplete="name"
          pattern={String.raw`.*\S.*`}
          required
          maxLength={100}
          readOnly={busy}
        />
      </label>
      {error('name')}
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
      <RegistrationDocuments
        signup
        disabled={busy}
        inputProps={bind('registrationDocuments')}
      />
      {error('registrationDocuments')}
    </>
  );
}
