'use client';
import fieldStyles from './partner-desk.module.css';
import { mediaHref } from '../lib/listing-external-media';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { api, ApiError } from '../lib/client';
import ProfileImageEditor, { readImage } from './profile-image-editor';
import AgencyPublicInventory from './agency-public-inventory';
import DeskHelp from './desk-help';
import deskStyles from './agent-desk.module.css';

import {
  serviceLabels,
  specializationLabels,
  validPublicInn,
  type ProfessionalFields,
} from '../lib/professional-directory';

type Profile = ProfessionalFields & {
  id: string;
  name: string;
  regionCodes: string[];
  published: boolean;
  imageId?: string | null;
};

export default function AgentPublicProfile({
  agencyId,
  expanded = false,
  initialName,
  privateSetup = false,
}: {
  agencyId?: string;
  expanded?: boolean;
  initialName?: string;
  privateSetup?: boolean;
}) {
  const path = agencyId
    ? 'v1/search/professional-profile/agency/' + encodeURIComponent(agencyId)
    : 'v1/search/professional-profile';
  return (
    <ProfileEditor
      key={path}
      path={path}
      agency={Boolean(agencyId)}
      expanded={expanded}
      privateSetup={privateSetup}
      {...(initialName !== undefined && { initialName })}
    />
  );
}

function EditorGroup({
  label,
  hint,
  compact,
  children,
}: {
  label: string;
  hint: string;
  compact: boolean;
  children: ReactNode;
}) {
  if (!compact) return <>{children}</>;
  return (
    <details className={deskStyles.editorGroup}>
      <summary>
        {label} <DeskHelp label={label} text={hint} />
      </summary>
      {children}
    </details>
  );
}

function ProfileEditor({
  path,
  agency,
  expanded,
  initialName,
  privateSetup,
}: {
  path: string;
  agency: boolean;
  expanded: boolean;
  initialName?: string;
  privateSetup: boolean;
}) {
  const compact = !agency && initialName !== undefined;
  const formId = useId();
  const photoRequested = useRef(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [regions, setRegions] = useState<{ code: string; name: string }[]>([]);
  const [status, setStatus] = useState('Загружаем профиль…');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [districtText, setDistrictText] = useState<Record<string, string>>({});
  const mounted = useRef(false);
  useEffect(() => {
    if (!ready) return;
    function focusField() {
      const target = window.location.hash.slice(1);
      if (
        ![
          'profile-about',
          'profile-regions',
          'profile-services',
          'profile-specializations',
          'agent-photo',
        ].includes(target)
      )
        return;
      const field = document.getElementById(target);
      for (
        let group = field?.closest('details');
        group;
        group = group.parentElement?.closest('details')
      )
        group.open = true;
      field?.focus();
    }
    focusField();
    window.addEventListener('hashchange', focusField);
    if (!agency)
      return () => window.removeEventListener('hashchange', focusField);
    if (window.location.hash === '#company-logo')
      document.getElementById('company-logo')?.focus();
    if (window.location.hash === '#agency-profile-editor')
      document
        .querySelector<HTMLInputElement>(
          '#agency-profile-editor input[name="name"]',
        )
        ?.focus();
    return () => window.removeEventListener('hashchange', focusField);
  }, [ready, agency]);
  useEffect(() => {
    if (profile && photoRequested.current) {
      photoRequested.current = false;
      document
        .querySelector<HTMLInputElement>('#agent-photo input[type="file"]')
        ?.focus();
    }
  }, [profile]);
  function denyAccess() {
    setProfile(null);
    setReady(false);
    setSaving(false);
    setStatus(
      'Доступ к изменению этого профиля закрыт. Проверьте аккаунт и права в кабинете.',
    );
  }
  useEffect(() => {
    let active = true;
    mounted.current = true;
    Promise.all([
      api<{ profile: Profile | null }>(path),
      api<{ items: { code: string; name: string }[] }>('v1/regions'),
    ])
      .then(([data, catalogue]) => {
        if (!active) return;
        setProfile(data.profile);
        setSelectedRegions(data.profile?.regionCodes ?? []);
        const districts: Record<string, string[]> = {};
        for (const area of data.profile?.districts ?? []) {
          (districts[area.regionCode] ??= []).push(area.name);
        }
        setDistrictText(
          Object.fromEntries(
            Object.entries(districts).map(([code, names]) => [
              code,
              names.join('\n'),
            ]),
          ),
        );
        setRegions(catalogue.items);
        setReady(true);
        setStatus('');
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && [401, 403].includes(error.status))
          denyAccess();
        else setStatus('Не удалось загрузить настройки профиля.');
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [path]);
  const imageEditor =
    ready &&
    (profile ? (
      <div id={agency ? 'company-logo' : 'agent-photo'} tabIndex={-1}>
        <ProfileImageEditor
          key={profile.id}
          path={path}
          agency={agency}
          imageId={profile.imageId ?? null}
          disabled={saving}
          onBusy={setSaving}
          onImage={(imageId) => {
            window.dispatchEvent(new Event('raui-profile-saved'));
            setProfile((current) =>
              current ? { ...current, imageId } : current,
            );
          }}
          onDenied={denyAccess}
          onNoProfile={() => {
            setProfile(null);
            setSaving(false);
            setStatus('Профиль больше не доступен. Сохраните его заново.');
          }}
        />
      </div>
    ) : compact ? (
      <div id="agent-photo" tabIndex={-1} className={deskStyles.editorTop}>
        <h3>
          Фото агента{' '}
          <DeskHelp
            label="Фото агента"
            text="Для первого фото сохраните публичное имя, затем выберите портрет с телефона или компьютера."
          />
        </h3>
        <p>
          Имя из регистрации уже подставлено. Сохраните его, чтобы выбрать
          фотографию.
        </p>
        <button
          type="submit"
          form={formId}
          disabled={saving}
          onClick={() => {
            photoRequested.current = true;
          }}
        >
          Сохранить имя и добавить фото
        </button>
      </div>
    ) : (
      <p>
        {agency
          ? 'Сохраните профиль, чтобы добавить логотип агентства.'
          : 'Сохраните профиль, чтобы добавить фото агента.'}
      </p>
    ));
  return (
    <details
      id={agency ? undefined : 'personal-editor'}
      open={expanded || undefined}
    >
      <summary>
        {agency ? 'Публичный профиль агентства' : 'Публичный профиль агента'}
      </summary>
      {compact && imageEditor}
      {profile && !privateSetup && (
        <EditorGroup
          compact={compact}
          label="Сертификаты"
          hint="Добавьте документы, подтверждающие квалификацию."
        >
          <section aria-label="Сертификаты">
            <h3>Сертификаты</h3>
            <p id={formId + '-certificate-hint'}>
              JPG, PNG или WebP, до 10 МБ каждый.
            </p>
            <p aria-live="polite">
              Добавлено {profile.certificates?.length ?? 0} из 10
            </p>
            {(profile.certificates ?? []).map((id, index) => (
              <p key={id}>
                Сертификат {index + 1}{' '}
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await api(path + '/certificates/' + id, 'DELETE');
                      setProfile(
                        (current) =>
                          current && {
                            ...current,
                            certificates: (current.certificates ?? []).filter(
                              (item) => item !== id,
                            ),
                          },
                      );
                    } catch {
                      setStatus('Не удалось удалить сертификат.');
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  Удалить
                </button>
              </p>
            ))}
            <label>
              Добавить сертификат
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-describedby={formId + '-certificate-hint'}
                disabled={saving || (profile.certificates?.length ?? 0) >= 10}
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!file) return;
                  if (file.size > 10 * 1024 * 1024) {
                    setStatus('Выберите изображение до 10 МБ.');
                    return;
                  }
                  setSaving(true);
                  try {
                    const result = await api<{ id: string }>(
                      path + '/certificates',
                      'POST',
                      {
                        filename: file.name,
                        mime: file.type,
                        base64: await readImage(file),
                      },
                    );
                    setProfile(
                      (current) =>
                        current && {
                          ...current,
                          certificates: [
                            ...(current.certificates ?? []),
                            result.id,
                          ],
                        },
                    );
                    setStatus('Сертификат сохранён.');
                  } catch {
                    setStatus('Не удалось сохранить сертификат.');
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            </label>
          </section>
        </EditorGroup>
      )}
      {ready && (
        <form
          id={formId}
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            const data = new FormData(event.currentTarget);
            const districts = selectedRegions.flatMap((regionCode) =>
              Array.from(
                new Set(
                  (districtText[regionCode] ?? '')
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .filter(Boolean),
                ),
              ).map((name) => ({ regionCode, name })),
            );
            if (
              districts.length > 50 ||
              districts.some((area) => area.name.length > 100)
            ) {
              setStatus(
                'Укажите до 50 районов. В названии района может быть до 100 символов.',
              );
              return;
            }
            const publicInn = String(data.get('publicInn') ?? '').trim();
            const websiteUrl = String(data.get('websiteUrl') ?? '').trim();
            if (agency && websiteUrl && !mediaHref(websiteUrl)) {
              setStatus(
                'Укажите полный адрес сайта агентства, начиная с https://.',
              );
              return;
            }
            if (agency && publicInn && !validPublicInn(publicInn)) {
              setStatus(
                'Проверьте ИНН агентства. Нужны 10 цифр с верной контрольной цифрой.',
              );
              return;
            }
            setSaving(true);
            setStatus('');
            try {
              const saved = await api<Profile>(path, 'PATCH', {
                name: String(data.get('name') ?? ''),
                regionCodes: data.getAll('regions').map(String),
                showRating: data.has('showRating'),
                allowChat: data.has('allowChat'),
                about: String(data.get('about') ?? '').trim(),
                published: !privateSetup && data.has('published'),
                services: data.getAll('services').map(String),
                specializations: data.getAll('specializations').map(String),
                districts,
                ...(agency && {
                  publicInn: publicInn || null,
                  websiteUrl: websiteUrl || null,
                }),
              });
              if (!mounted.current) return;
              setProfile(saved);
              window.dispatchEvent(new Event('raui-profile-saved'));
              setStatus('Профиль сохранён.');
            } catch (error) {
              if (!mounted.current) return;
              if (
                error instanceof ApiError &&
                [401, 403].includes(error.status)
              )
                denyAccess();
              else setStatus((error as Error).message);
            } finally {
              if (mounted.current) setSaving(false);
            }
          }}
        >
          <EditorGroup
            compact={compact}
            label="Видимость и сообщения"
            hint="Выберите, показывать ли ваш рейтинг и принимать ли сообщения клиентов."
          >
            <label className="check-row">
              <input
                type="checkbox"
                name="showRating"
                defaultChecked={profile?.showRating ?? true}
              />
              <span>Показывать меня в рейтинге</span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                name="allowChat"
                defaultChecked={profile?.allowChat ?? true}
              />
              <span>Разрешить клиентам писать мне в чат</span>
            </label>
          </EditorGroup>
          {Boolean(profile?.officeAddresses?.length) && (
            <section aria-label="Место работы">
              <h3>Место работы</h3>
              {profile!.officeAddresses!.map((address) => (
                <p key={address}>{address}</p>
              ))}
            </section>
          )}
          <label className={fieldStyles.nameLabel}>
            Публичное имя
            <input
              className={fieldStyles.companyNameField}
              name="name"
              required
              maxLength={120}
              defaultValue={profile?.name ?? initialName}
            />
          </label>
          <EditorGroup
            compact={compact}
            label="О себе"
            hint="Коротко опишите свой опыт и с какими задачами к вам стоит обратиться."
          >
            <label>
              {agency ? 'О компании' : 'О себе'}
              <textarea
                id="profile-about"
                name="about"
                rows={4}
                maxLength={3000}
                defaultValue={profile?.about}
              />
            </label>
          </EditorGroup>
          <EditorGroup
            compact={compact}
            label="Регионы работы"
            hint="Выберите один или несколько регионов. Для выбранного региона можно уточнить районы."
          >
            <fieldset tabIndex={-1} id="profile-regions">
              <legend>Регионы работы</legend>
              <div className={fieldStyles.regionChoices}>
                {regions.map(({ code, name }) => (
                  <label key={code} className="check-row">
                    <input
                      type="checkbox"
                      name="regions"
                      value={code}
                      checked={selectedRegions.includes(code)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelectedRegions((current) =>
                          checked
                            ? [...current, code]
                            : current.filter((item) => item !== code),
                        );
                      }}
                    />
                    <span>{name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {regions
              .filter((region) => selectedRegions.includes(region.code))
              .map((region) => (
                <label key={region.code}>
                  Районы работы — {region.name} (по одному в строке)
                  <textarea
                    rows={2}
                    value={districtText[region.code] ?? ''}
                    onChange={(event) =>
                      setDistrictText({
                        ...districtText,
                        [region.code]: event.currentTarget.value,
                      })
                    }
                  />
                </label>
              ))}
          </EditorGroup>
          <EditorGroup
            compact={compact}
            label="Услуги"
            hint="Отметьте услуги, которые оказываете. Можно выбрать несколько."
          >
            <fieldset tabIndex={-1} id="profile-services">
              <legend>Услуги</legend>
              {Object.entries(serviceLabels).map(([value, label]) => (
                <label key={value} className="check-row">
                  <input
                    type="checkbox"
                    name="services"
                    value={value}
                    defaultChecked={
                      profile?.services?.some((service) => service === value) ??
                      false
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </EditorGroup>
          <EditorGroup
            compact={compact}
            label="Специализации"
            hint="Отметьте типы объектов и направления, с которыми работаете."
          >
            <fieldset tabIndex={-1} id="profile-specializations">
              <legend>Специализация</legend>
              {Object.entries(specializationLabels).map(([value, label]) => (
                <label key={value} className="check-row">
                  <input
                    type="checkbox"
                    name="specializations"
                    value={value}
                    defaultChecked={
                      profile?.specializations?.some(
                        (item) => item === value,
                      ) ?? false
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </EditorGroup>
          {agency && (
            <label>
              Сайт агентства (необязательно)
              <input
                name="websiteUrl"
                type="url"
                inputMode="url"
                autoComplete="url"
                maxLength={2000}
                placeholder="https://"
                defaultValue={profile?.websiteUrl ?? ''}
              />
            </label>
          )}
          {agency && (
            <label className={fieldStyles.nameLabel}>
              Публичный ИНН агентства (необязательно)
              <input
                className={fieldStyles.innField}
                name="publicInn"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                defaultValue={profile?.publicInn ?? ''}
              />
            </label>
          )}
          {privateSetup ? (
            <p>
              Сейчас карточка видна только вам. После одобрения регистрации вы
              сможете показать её в каталоге.
            </p>
          ) : (
            <label className="check-row">
              <input
                type="checkbox"
                name="published"
                defaultChecked={profile?.published ?? false}
              />
              <span>Показывать в каталоге</span>
            </label>
          )}
          <button type="submit" disabled={saving}>
            {privateSetup && !profile
              ? 'Сохранить карточку'
              : 'Сохранить профиль'}
          </button>
          {privateSetup && profile && (
            <Link href="/account">Вернуться к обзору</Link>
          )}
          {profile?.published && (
            <Link href={'/professionals/' + profile.id}>
              Открыть публичный профиль
            </Link>
          )}
        </form>
      )}
      {ready && agency && profile?.published && (
        <AgencyPublicInventory
          key={'inventory-' + profile.id}
          profileId={profile.id}
        />
      )}
      {!compact && imageEditor}
      <p role="status">{status}</p>
    </details>
  );
}
