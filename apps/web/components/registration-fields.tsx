import { useId, useState, type FormEvent } from 'react';
import { Button } from '@raui/ui';
import {
  Eye,
  EyeOff,
  CircleHelp,
  ChevronDown,
  UserRound,
  Search,
  House,
  BriefcaseBusiness,
  Building2,
  Building,
} from 'lucide-react';
import styles from './auth-dialog.module.css';
import RegistrationDocuments from './registration-documents';

type Field = 'name' | 'email' | 'password';
type RegistrationMode = 'password' | 'social' | 'email-code';
const roles = [
  ['buyer', 'Ищу недвижимость'],
  ['owner', 'Собственник'],
  ['agent', 'Агент'],
  ['agency', 'Агентство'],
  ['developer', 'Застройщик'],
] as const;
const roleDetails = {
  buyer: [
    Search,
    'Сохраняйте понравившиеся объекты и подписывайтесь на новые объявления.',
  ],
  owner: [
    House,
    'Размещайте свои объекты после одобрения регистрации и подтверждения почты и телефона.',
  ],
  agent: [
    BriefcaseBusiness,
    'Ведите объекты и клиентов. Для публикации нужны одобрение регистрации, подтверждённая почта и телефон.',
  ],
  agency: [
    Building2,
    'Управляйте командой и объявлениями агентства. Публикация доступна после проверки аккаунта и контактов.',
  ],
  developer: [
    Building,
    'Работайте с проектами и предложениями застройщика. Публикация доступна после проверки аккаунта и контактов.',
  ],
} as const;
const messages: Record<Field, string> = {
  name: 'Введите имя, в котором есть хотя бы две буквы.',
  email: 'Введите адрес почты, например anna@example.ru.',
  password: 'Введите пароль длиной от 8 до 128 символов.',
};

// Match the API email format and the domain label rules of input[type=email].
const registrationEmail =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

export function validRegistrationName(value: string) {
  return (
    value.trim().length <= 100 && (value.match(/\p{L}/gu)?.length ?? 0) >= 2
  );
}

function isValid(field: Field, value: FormDataEntryValue | null) {
  if (typeof value !== 'string') return false;
  switch (field) {
    case 'name':
      return validRegistrationName(value);
    case 'password':
      return value.length >= 8 && value.length <= 128;
    case 'email':
      return value.length <= 254 && registrationEmail.test(value);
  }
}

export function signupFieldsValid(form: FormData, mode: RegistrationMode) {
  const role = form.get('role');
  return (
    roles.some(([value]) => role === value) &&
    isValid('name', form.get('name')) &&
    (mode === 'email-code' || isValid('email', form.get('email'))) &&
    (mode !== 'password' || isValid('password', form.get('password')))
  );
}

function RegistrationRoleField({ busy }: { busy: boolean }) {
  const id = useId();
  const [invalid, setInvalid] = useState(false);
  const [selected, setSelected] = useState<keyof typeof roleDetails | ''>('');
  const [Icon, help] = selected
    ? roleDetails[selected]
    : ([UserRound, 'Роль определяет возможности личного кабинета.'] as const);
  return (
    <div className={styles.roleField}>
      <label>
        Кто вы?
        <span className={styles.roleControl}>
          <Icon size={19} aria-hidden />
          <select
            name="role"
            autoFocus
            required
            defaultValue=""
            disabled={busy}
            aria-invalid={invalid || undefined}
            aria-describedby={id + '-help' + (invalid ? ` ${id}-error` : '')}
            onInvalid={() => setInvalid(true)}
            onChange={(event) => {
              setInvalid(false);
              setSelected(
                roles.find(([value]) => value === event.target.value)?.[0] ??
                  '',
              );
            }}
          >
            <option value="" disabled>
              Выберите роль
            </option>
            {roles.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <ChevronDown size={18} aria-hidden />
        </span>
      </label>
      {invalid && (
        <p className="registration-field-error" id={id + '-error'} role="alert">
          Выберите роль для кабинета.
        </p>
      )}
      <p id={id + '-help'} aria-live="polite">
        {help}
      </p>
    </div>
  );
}

export default function RegistrationFields({
  busy,
  fieldsReady,
  documentsReady,
  pendingSession = false,
  email = '',
  initialName,
  initialFamilyName,
  mode,
  onDocumentsReady,
}: {
  busy: boolean;
  fieldsReady: boolean;
  documentsReady: boolean;
  pendingSession?: boolean;
  email?: string;
  initialName?: string | undefined;
  initialFamilyName?: string | undefined;
  mode: RegistrationMode;
  onDocumentsReady: (ready: boolean) => void;
}) {
  const id = useId();
  const [invalid, setInvalid] = useState<Partial<Record<Field, boolean>>>({});
  const [visible, setVisible] = useState(false);

  function bind(field: Field, hint?: string) {
    const errorId = id + '-error-' + field;
    function check(event: FormEvent<HTMLInputElement>, show: boolean) {
      const input = event.currentTarget;
      const valid = !input.validity.typeMismatch && isValid(field, input.value);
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
      onInvalid: (event: FormEvent<HTMLInputElement>) => check(event, true),
      onChange: (event: FormEvent<HTMLInputElement>) => check(event, false),
      onBlur: (event: FormEvent<HTMLInputElement>) =>
        check(event, Boolean(event.currentTarget.value)),
    };
  }
  function error(field: Field) {
    return (
      invalid[field] && (
        <p
          className="registration-field-error"
          id={id + '-error-' + field}
          role="alert"
        >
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
      {mode !== 'email-code' && (
        <>
          <details open={initialFamilyName ? true : undefined}>
            <summary>Фамилия и отчество · необязательно</summary>
            <label>
              Фамилия
              <input
                name="familyName"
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
        </>
      )}
      {mode === 'password' && (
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
              disabled={busy || pendingSession}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => setVisible(!visible)}
            >
              {visible ? (
                <EyeOff size={19} aria-hidden />
              ) : (
                <Eye size={19} aria-hidden />
              )}
            </Button>
          </div>
          {error('password')}
          <p id={id + '-password-help'}>От 8 до 128 символов.</p>
        </div>
      )}
      <RegistrationDocuments
        signup
        disabled={busy}
        onRequiredChange={onDocumentsReady}
      />
      {!busy && (!fieldsReady || !documentsReady) && (
        <p className={styles.signupHint} aria-live="polite">
          <CircleHelp size={17} aria-hidden />
          {!fieldsReady
            ? 'Заполните обязательные поля, чтобы продолжить.'
            : 'Ознакомьтесь с тремя обязательными документами и отметьте согласия.'}
        </p>
      )}
    </>
  );
}
