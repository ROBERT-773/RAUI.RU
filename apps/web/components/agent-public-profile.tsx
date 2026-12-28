'use client';
import fieldStyles from './partner-desk.module.css';
import { mediaHref } from '../lib/listing-external-media';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { api, ApiError } from '../lib/client';
import ProfileImageEditor, {
  readFileBase64,
  type PortraitHandle,
  type PortraitSelection,
} from './profile-image-editor';
import { useSyncPersonalPortrait } from './personal-portrait';
import ProfessionalCertificates from './professional-certificates';
import AgencyPublicInventory from './agency-public-inventory';
import ProfessionalOwnerReviews from './professional-owner-reviews';
import DeskHelp from './desk-help';
import deskStyles from './agent-desk.module.css';
import profileStyles from './professional-profile-editor.module.css';

import {
  maxProfessionalExperienceYears,
  serviceLabels,
  specializationLabels,
  validProfessionalExperience,
  validPublicInn,
  professionalCertificates,
  type ProfessionalCertificate,
  type ProfessionalFields,
} from '../lib/professional-directory';

type Profile = ProfessionalFields & {
  id: string;
  name: string;
  regionCodes: string[];
  published: boolean;
  visible?: boolean;
  profileVersion?: string;
  imageId?: string | null;
  experienceYears?: number | null;
  nameParts?: {
    lastName: string | null;
    firstName: string;
    middleName: string | null;
  } | null;
};

function formSignature(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()]);
}

function profileIdentity(
  data: FormData,
  agency: boolean,
  existingName?: string,
) {
  if (agency) return { name: String(data.get('name') ?? '').trim() };
  const lastName = String(data.get('lastName') ?? '').trim();
  const firstName = String(data.get('firstName') ?? '').trim();
  const middleName = String(data.get('middleName') ?? '').trim();
  if (existingName && !lastName && !firstName && !middleName)
    return { name: existingName };
  if ((firstName.match(/\p{L}/gu)?.length ?? 0) < 2)
    throw new Error('Введите имя, в котором есть хотя бы две буквы.');
  const publicStyle =
    data.get('publicNameStyle') === 'initial' ? 'initial' : 'first';
  if (publicStyle === 'initial' && !/\p{L}/u.test(lastName))
    throw new Error('Укажите фамилию или выберите «Только имя».');
  return {
    nameParts: {
      lastName: lastName || null,
      firstName,
      middleName: middleName || null,
      publicStyle,
    },
  };
}

export default function AgentPublicProfile({
  agencyId,
  expanded = false,
  initialName,
  initialFamilyName,
  initialPatronymic,
  suggestedPhoto = false,
  privateSetup = false,
}: {
  agencyId?: string;
  expanded?: boolean;
  initialName?: string;
  initialFamilyName?: string | null | undefined;
  initialPatronymic?: string | null | undefined;
  suggestedPhoto?: boolean | undefined;
  privateSetup?: boolean;
}) {
  const [reload, setReload] = useState(0);
  const path = agencyId
    ? 'v1/search/professional-profile/agency/' + encodeURIComponent(agencyId)
    : 'v1/search/professional-profile';
  return (
    <ProfileEditor
      key={path + '-' + reload}
      onReload={() => setReload((value) => value + 1)}
      path={path}
      agency={Boolean(agencyId)}
      expanded={expanded}
      reopened={reload > 0}
      privateSetup={privateSetup}
      {...(initialName !== undefined && { initialName })}
      initialFamilyName={initialFamilyName}
      initialPatronymic={initialPatronymic}
      suggestedPhoto={suggestedPhoto}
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
  hint?: string;
  compact: boolean;
  children: ReactNode;
}) {
  if (!compact) return <>{children}</>;
  return (
    <details
      className={deskStyles.editorGroup + ' ' + profileStyles.profileAccordion}
    >
      <summary>{label}</summary>
      {hint && <p className={profileStyles.hint}>{hint}</p>}
      {children}
    </details>
  );
}

// A read after a lost response may include another session's edits. Never
// pair that revision with the old, uncontrolled form still on screen.
function editableContent(p: Profile) {
  return JSON.stringify([
    p.name,
    p.nameParts,
    p.experienceYears,
    p.regionCodes,
    p.districts,
    p.services,
    p.specializations,
    p.showRating,
    p.allowChat,
    p.about,
    p.publicInn,
    p.websiteUrl,
    p.imageId ?? null,
  ]);
}

function ProfileEditor({
  onReload,
  reopened,
  path,
  agency,
  expanded,
  initialName,
  initialFamilyName,
  initialPatronymic,
  suggestedPhoto,
  privateSetup,
}: {
  onReload: () => void;
  reopened: boolean;
  path: string;
  agency: boolean;
  expanded: boolean;
  initialName?: string;
  initialFamilyName?: string | null | undefined;
  initialPatronymic?: string | null | undefined;
  suggestedPhoto: boolean;
  privateSetup: boolean;
}) {
  const compact = !agency && initialName !== undefined;
  const formId = useId();
  const photoRequested = useRef(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const portrait = useRef<PortraitHandle>(null);
  const [selection, setSelection] = useState<PortraitSelection>('empty');
  const pendingPhoto = selection !== 'empty';
  const photoBlocked = selection === 'preparing' || selection === 'blocked';
  const [regions, setRegions] = useState<{ code: string; name: string }[]>([]);
  const [status, setStatus] = useState('Загружаем профиль…');
  const onSelection = useCallback((next: PortraitSelection) => {
    setSelection(next);
    if (next !== 'empty')
      setStatus((current) => (current === 'Профиль сохранён.' ? '' : current));
  }, []);

  const [certificateStatus, setCertificateStatus] = useState('');
  const [recovery, setRecovery] = useState<'load' | 'conflict' | null>(null);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const imageUnavailable = Boolean(
    profile?.imageId && profile.imageId === failedImage,
  );
  useSyncPersonalPortrait(
    agency ? undefined : imageUnavailable ? null : (profile?.imageId ?? null),
  );
  const onImageError = () => setFailedImage(profile?.imageId ?? null);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [selectedRegions, setSelectedRegions] = useState<string[]>([]);
  const [districtText, setDistrictText] = useState<Record<string, string>>({});
  const mounted = useRef(false);
  const profileAction = useRef(false);
  const savedForm = useRef('');
  const savedExperience = useRef<FormDataEntryValue | null>(null);

  const attachForm = useCallback((element: HTMLFormElement | null) => {
    if (element) {
      savedForm.current = formSignature(element);
      savedExperience.current = new FormData(element).get('experienceYears');
    }
  }, []);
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
  useEffect(() => {
    if (!ready || (!unsaved && !pendingPhoto)) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [ready, unsaved, pendingPhoto]);
  function denyAccess() {
    setRecovery(null);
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
        else {
          setRecovery('load');
          setStatus('Не удалось загрузить настройки профиля.');
        }
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [path]);

  async function changeVisibility(published: boolean) {
    if (!profile || saving || profileAction.current) return;
    if (
      published &&
      (unsaved ||
        pendingPhoto ||
        imageUnavailable ||
        !profile.regionCodes.length)
    )
      return;
    profileAction.current = true;
    setSaving(true);
    setStatus('');
    try {
      let updated: Profile;
      try {
        updated = await api<Profile>(
          path + '/publication',
          'PATCH',
          {
            published,
            ...(published &&
              profile.profileVersion && {
                expectedImageId: profile.imageId ?? null,
              }),
            ...(profile.profileVersion && {
              expectedProfileVersion: profile.profileVersion,
            }),
          },
          { requireSession: true },
        );
      } catch (failure) {
        if (!(
          failure instanceof TypeError ||
          (failure instanceof ApiError && failure.status >= 500)
        ))
          throw failure;
        const latest = await api<{ profile: Profile | null }>(path).catch(
          () => undefined,
        );
        if (
          latest?.profile?.id !== profile.id ||
          latest.profile.published !== published
        )
          throw failure;
        if (editableContent(latest.profile) !== editableContent(profile)) {
          if (mounted.current) {
            setProfile({ ...profile, published });
            setRecovery('conflict');
            setStatus(
              published
                ? latest.profile.visible === false
                  ? 'Настройка сохранена. Проверьте условия показа профиля.'
                  : 'Профиль уже опубликован.'
                : 'Публикация снята.',
            );
          }
          return;
        }
        updated = latest.profile;
      }
      if (!mounted.current) return;
      setRecovery(null);
      setProfile(updated);
      window.dispatchEvent(new Event('raui-profile-saved'));
      setStatus(
        published
          ? updated.visible === false
            ? 'Настройка сохранена. Проверьте условия показа профиля.'
            : 'Профиль опубликован.'
          : 'Публикация снята.',
      );
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof ApiError && failure.status === 401) denyAccess();
      else if (failure instanceof ApiError && failure.status === 409)
        setRecovery('conflict');
      else if (failure instanceof ApiError && failure.status === 403)
        setStatus('Проверьте права на профиль и подтвердите почту и телефон.');
      else
        setStatus(
          'Не удалось подтвердить изменение видимости. Попробуйте ещё раз.',
        );
    } finally {
      profileAction.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  function setCertificates(
    update: (records: ProfessionalCertificate[]) => ProfessionalCertificate[],
  ) {
    setProfile((current) => {
      if (!current) return current;
      const certificateDocuments = update(professionalCertificates(current));
      return {
        ...current,
        certificateDocuments,
        certificates: certificateDocuments.map(({ id }) => id),
      };
    });
  }
  async function changeCertificate(
    action: () => Promise<
      { document: ProfessionalCertificate } | { removed: string } | null
    >,
    success: string,
    failure: string,
  ) {
    if (!profile || saving || profileAction.current) return false;
    profileAction.current = true;
    setSaving(true);
    setCertificateStatus('');
    try {
      const result = await action();
      if (!result || !mounted.current) return false;
      if ('document' in result) {
        const document = result.document;
        setCertificates((records) =>
          records.some(({ id }) => id === document.id)
            ? records.map((entry) =>
                entry.id === document.id ? document : entry,
              )
            : [...records, document],
        );
      } else {
        setCertificates((records) =>
          records.filter(({ id }) => id !== result.removed),
        );
      }
      setCertificateStatus(success);
      return true;
    } catch (error) {
      if (!mounted.current) return false;
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        denyAccess();
        return false;
      }
      if (
        error instanceof TypeError ||
        (error instanceof ApiError && error.status >= 500)
      ) {
        const fresh = await api<{ profile: Profile | null }>(path).catch(
          () => undefined,
        );
        if (!mounted.current) return false;
        if (fresh?.profile?.id === profile.id) {
          const records = professionalCertificates(fresh.profile);
          setCertificates(() => records);
        }
      }
      setCertificateStatus(
        error instanceof ApiError && error.status < 500
          ? error.message
          : failure,
      );
      return false;
    } finally {
      profileAction.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  const needsName = compact && !initialName && !profile;
  const imageEditor =
    ready &&
    (profile ? (
      <div id={agency ? 'company-logo' : 'agent-photo'} tabIndex={-1}>
        <ProfileImageEditor
          key={profile.id}
          ref={portrait}
          onSelection={onSelection}
          path={path}
          agency={agency}
          name={profile.name}
          suggestedPhoto={!agency && suggestedPhoto}
          imageId={profile.imageId ?? null}
          imageUnavailable={imageUnavailable}
          onImageError={onImageError}
          disabled={saving}
          onBusy={setSaving}
          onImage={(imageId) => {
            setFailedImage(null);
            if (!agency) setStatus('');
            window.dispatchEvent(new Event('raui-profile-saved'));
            setProfile((current) =>
              current ? { ...current, imageId } : current,
            );
          }}
          onDenied={denyAccess}
          onNoProfile={() => {
            setSelection('empty');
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
          {needsName
            ? 'Укажите имя и сохраните карточку. Затем можно добавить портрет. Логотип агентства останется на месте.'
            : 'Имя из регистрации уже подставлено. Сохраните его, чтобы выбрать фотографию.'}
        </p>
        {!needsName && (
          <button
            type="submit"
            form={formId}
            disabled={saving}
            data-focus-photo
          >
            Сохранить имя и добавить фото
          </button>
        )}
      </div>
    ) : (
      <p>
        {agency
          ? 'Сохраните профиль, чтобы добавить логотип агентства.'
          : 'Сохраните профиль, чтобы добавить фото агента.'}
      </p>
    ));
  const editor = (
    <details
      id={agency ? undefined : 'personal-editor'}
      open={expanded || reopened || undefined}
    >
      <summary className={profileStyles.editorToggle}>
        {agency ? 'Публичный профиль агентства' : 'Публичный профиль агента'}
      </summary>
      {compact && imageEditor}
      {profile && !privateSetup && (
        <EditorGroup compact={compact} label="Сертификаты">
          <ProfessionalCertificates
            records={professionalCertificates(profile)}
            profilePublished={profile.published && profile.visible !== false}
            path={path}
            busy={saving}
            status={certificateStatus}
            onUpload={(file, mime, title) =>
              changeCertificate(
                async () => {
                  const base64 = await readFileBase64(file);
                  if (!mounted.current) return null;
                  const document = await api<ProfessionalCertificate>(
                    path + '/certificates',
                    'POST',
                    {
                      filename: file.name,
                      mime,
                      base64,
                      title,
                    },
                    { requireSession: true },
                  );
                  return { document };
                },
                'Документ сохранён в кабинете.',
                'Не удалось подтвердить загрузку. Проверьте список документов.',
              )
            }
            onVisibility={(id, published) =>
              void changeCertificate(
                async () => ({
                  document: await api<ProfessionalCertificate>(
                    path + '/certificates/' + encodeURIComponent(id),
                    'PATCH',
                    { published },
                    { requireSession: true },
                  ),
                }),
                published
                  ? 'Показ документа включён.'
                  : 'Документ скрыт из публичного профиля.',
                'Не удалось подтвердить изменение видимости.',
              )
            }
            onDelete={(id) =>
              void changeCertificate(
                async () => {
                  await api(
                    path + '/certificates/' + encodeURIComponent(id),
                    'DELETE',
                    undefined,
                    { requireSession: true },
                  );
                  return { removed: id };
                },
                'Документ удалён.',
                'Не удалось подтвердить удаление документа.',
              )
            }
          />
        </EditorGroup>
      )}
      {ready && (
        <form
          ref={attachForm}
          id={formId}
          className={profileStyles.editor}
          onChange={(event) => {
            if (status === 'Профиль сохранён.') setStatus('');
            const form = event.currentTarget;
            setUnsaved(formSignature(form) !== savedForm.current);
            if (
              event.target instanceof HTMLInputElement &&
              event.target.name === 'regions'
            ) {
              requestAnimationFrame(() => {
                if (mounted.current && form.isConnected)
                  setUnsaved(formSignature(form) !== savedForm.current);
              });
            }
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving || photoBlocked || profileAction.current) return;
            const form = event.currentTarget;
            const photoAfterSave =
              (event.nativeEvent as SubmitEvent).submitter?.hasAttribute(
                'data-focus-photo',
              ) ?? false;
            const data = new FormData(form);
            const submittedForm = formSignature(form);
            const experience = data.get('experienceYears');
            const experienceYears =
              typeof experience !== 'string' ||
              experience === savedExperience.current
                ? undefined
                : experience === ''
                  ? null
                  : Number(experience);
            if (
              typeof experienceYears === 'number' &&
              !validProfessionalExperience(experienceYears)
            ) {
              setStatus('Укажите стаж целым числом от 0 до 80 лет.');
              form
                .querySelector<HTMLInputElement>('[name="experienceYears"]')
                ?.focus();
              return;
            }
            let identity: ReturnType<typeof profileIdentity>;
            try {
              identity = profileIdentity(
                data,
                agency,
                profile?.nameParts ? undefined : profile?.name,
              );
            } catch (error) {
              setStatus((error as Error).message);
              return;
            }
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
            profileAction.current = true;
            setSaving(true);
            setStatus('');
            try {
              const saved = await api<Profile>(path, 'PATCH', {
                ...identity,
                ...(profile === null
                  ? { expectedProfileVersion: null }
                  : profile.profileVersion
                    ? { expectedProfileVersion: profile.profileVersion }
                    : {}),
                ...(experienceYears !== undefined && { experienceYears }),
                regionCodes: data.getAll('regions').map(String),
                showRating: data.has('showRating'),
                allowChat: data.has('allowChat'),
                about: String(data.get('about') ?? '').trim(),
                services: data.getAll('services').map(String),
                specializations: data.getAll('specializations').map(String),
                districts,
                ...(agency && {
                  publicInn: publicInn || null,
                  websiteUrl: websiteUrl || null,
                }),
              });
              if (!mounted.current) return;
              savedForm.current = submittedForm;
              savedExperience.current = experience;
              photoRequested.current = photoAfterSave;
              setUnsaved(formSignature(form) !== submittedForm);
              setRecovery(null);
              setProfile(saved);
              if (pendingPhoto) {
                // PATCH saves the text. Reuse the same version-checked photo PUT
                // as the crop controls, only after the text has been accepted.
                const uploaded =
                  saved.id === profile?.id &&
                  (saved.imageId ?? null) === (profile.imageId ?? null) &&
                  (await portrait.current?.upload());
                if (!mounted.current) return;
                if (!uploaded) {
                  setStatus(
                    (current) =>
                      current ||
                      'Текст сохранён. Проверьте фото в разделе «Фото агента».',
                  );
                  document.getElementById('agent-photo')?.focus();
                  return;
                }
              } else {
                window.dispatchEvent(new Event('raui-profile-saved'));
              }
              setStatus('Профиль сохранён.');
            } catch (error) {
              if (!mounted.current) return;
              if (
                error instanceof ApiError &&
                [401, 403].includes(error.status)
              )
                denyAccess();
              else if (error instanceof ApiError && error.status === 409)
                setRecovery('conflict');
              else setStatus((error as Error).message);
            } finally {
              profileAction.current = false;
              if (mounted.current) setSaving(false);
            }
          }}
        >
          <EditorGroup compact={compact} label="Видимость и сообщения">
            <label className="check-row">
              <input
                type="checkbox"
                name="showRating"
                aria-describedby={formId + '-rating-hint'}
                defaultChecked={profile?.showRating ?? true}
              />
              <span>Показывать общий рейтинг</span>
            </label>
            <p className={profileStyles.hint} id={formId + '-rating-hint'}>
              Настройка действует на средний балл и число оценок. Текстовые
              отзывы и оценки в них остаются видны.
            </p>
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
          {agency ? (
            <label className={fieldStyles.nameLabel}>
              Название агентства
              <input
                className={fieldStyles.companyNameField}
                name="name"
                required
                maxLength={120}
                defaultValue={profile?.name ?? initialName}
              />
            </label>
          ) : (
            <>
              {profile && !profile.nameParts && (
                <p className={profileStyles.hint}>
                  Сейчас в карточке — {profile.name}
                </p>
              )}
              <div className={profileStyles.names}>
                <label>
                  Фамилия <span>(необязательно)</span>
                  <input
                    name="lastName"
                    autoComplete="family-name"
                    maxLength={60}
                    defaultValue={
                      profile
                        ? (profile.nameParts?.lastName ?? '')
                        : (initialFamilyName ?? '')
                    }
                  />
                </label>
                <label>
                  Имя
                  <input
                    name="firstName"
                    autoComplete="given-name"
                    required={!profile || Boolean(profile.nameParts)}
                    pattern={String.raw`.*\p{L}.*\p{L}.*`}
                    maxLength={60}
                    defaultValue={
                      profile?.nameParts?.firstName ??
                      (!profile
                        ? initialName?.trim().split(/\s+/u)[0]?.slice(0, 60)
                        : undefined)
                    }
                  />
                </label>
                <label>
                  Отчество <span>(при наличии)</span>
                  <input
                    name="middleName"
                    autoComplete="additional-name"
                    maxLength={60}
                    defaultValue={
                      profile
                        ? (profile.nameParts?.middleName ?? '')
                        : (initialPatronymic ?? '')
                    }
                  />
                </label>
              </div>
              <label className={profileStyles.nameDisplay}>
                Имя в профиле и объявлениях
                <select
                  name="publicNameStyle"
                  defaultValue={
                    profile?.nameParts &&
                    profile.name.startsWith(
                      profile.nameParts.firstName + ' ',
                    ) &&
                    profile.name.endsWith('.')
                      ? 'initial'
                      : 'first'
                  }
                >
                  <option value="first">Только имя</option>
                  <option value="initial">Имя и первая буква фамилии</option>
                </select>
                <span className={profileStyles.hint}>
                  Полная фамилия и отчество остаются в настройках профиля.
                </span>
              </label>
              {!privateSetup && (
                <div className={profileStyles.experience}>
                  <label htmlFor={formId + '-experience'}>
                    Стаж в недвижимости, лет
                  </label>
                  <input
                    id={formId + '-experience'}
                    name="experienceYears"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={maxProfessionalExperienceYears}
                    step={1}
                    defaultValue={profile?.experienceYears ?? ''}
                    aria-describedby={formId + '-experience-hint'}
                  />
                  <span
                    className={profileStyles.hint}
                    id={formId + '-experience-hint'}
                  >
                    Если стаж меньше года, укажите 0. Поле необязательное.
                  </span>
                </div>
              )}
            </>
          )}
          <EditorGroup
            compact={compact}
            label="О себе"
            hint="Коротко опишите свой опыт и с какими задачами к вам стоит обратиться."
          >
            <label className={profileStyles.aboutField}>
              {agency ? 'О компании' : 'О себе'}
              <textarea
                id="profile-about"
                name="about"
                rows={4}
                maxLength={3000}
                defaultValue={profile?.about}
                placeholder={
                  agency
                    ? 'Какие задачи решает ваше агентство?'
                    : 'Например, помогу подобрать квартиру и проверю документы перед сделкой'
                }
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
                    name={'district-' + region.code}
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
              <div className={profileStyles.serviceTags}>
                {Object.entries(serviceLabels).map(([value, label]) => (
                  <label key={value} className={profileStyles.serviceTag}>
                    <input
                      type="checkbox"
                      name="services"
                      value={value}
                      defaultChecked={
                        profile?.services?.some(
                          (service) => service === value,
                        ) ?? false
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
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
            <div className={profileStyles.publication}>
              <p>
                {profile?.published
                  ? profile.visible === false
                    ? 'Публикация включена, но профиль пока не виден. Проверьте регионы работы и подтверждение контактов.'
                    : 'Профиль виден в каталоге'
                  : 'Профиль скрыт в каталоге'}
              </p>
              {!profile?.published && imageUnavailable && !pendingPhoto && (
                <p className={profileStyles.hint}>
                  {agency
                    ? 'Перед публикацией проверьте логотип.'
                    : 'Перед публикацией проверьте фото.'}
                </p>
              )}
              {!profile?.published && (unsaved || pendingPhoto || !profile) && (
                <p className={profileStyles.hint}>
                  Сохраните профиль, чтобы опубликовать его.
                </p>
              )}
              {profile &&
                !profile.published &&
                !unsaved &&
                !pendingPhoto &&
                !profile.regionCodes.length && (
                  <p className={profileStyles.hint}>
                    Выберите и сохраните хотя бы один регион работы.
                  </p>
                )}
            </div>
          )}
          <div className={profileStyles.actions}>
            <button
              type="submit"
              className={profileStyles.save}
              data-focus-photo={needsName ? true : undefined}
              disabled={saving || photoBlocked}
            >
              {needsName
                ? 'Сохранить имя и добавить фото'
                : privateSetup && !profile
                  ? 'Сохранить карточку'
                  : 'Сохранить профиль'}
            </button>
            {!privateSetup && (
              <button
                type="button"
                className={
                  profile?.published
                    ? profileStyles.hide
                    : profileStyles.publish
                }
                disabled={
                  saving ||
                  (!profile?.published &&
                    (!profile ||
                      unsaved ||
                      pendingPhoto ||
                      imageUnavailable ||
                      !profile.regionCodes.length))
                }
                onClick={() => void changeVisibility(!profile?.published)}
              >
                {profile?.published ? 'Снять с публикации' : 'Опубликовать'}
              </button>
            )}
          </div>
          {privateSetup && profile && (
            <Link href="/account">Вернуться к обзору</Link>
          )}
          {profile?.published && profile.visible !== false && (
            <Link href={'/professionals/' + profile.id}>
              Открыть публичный профиль
            </Link>
          )}
        </form>
      )}
      {ready && agency && profile?.published && profile.visible !== false && (
        <AgencyPublicInventory
          key={'inventory-' + profile.id}
          profileId={profile.id}
        />
      )}
      {!compact && imageEditor}
      <p
        role="status"
        className={
          status === 'Профиль сохранён.' ? profileStyles.saved : undefined
        }
      >
        {status === 'Профиль сохранён.' && (
          <CheckCircle2 size={20} aria-hidden="true" />
        )}
        {status}
      </p>
      {recovery && (
        <div className={profileStyles.recovery}>
          {recovery === 'conflict' && (
            <p role="alert">
              Изменения не применены. Возможно, карточку уже обновили.
              Скопируйте нужный текст перед загрузкой сохранённой версии.
              Несохранённые правки и выбранное фото будут сброшены.
            </p>
          )}
          <button type="button" disabled={saving} onClick={onReload}>
            {recovery === 'load'
              ? 'Повторить загрузку'
              : 'Загрузить сохранённую версию'}
          </button>
        </div>
      )}
    </details>
  );
  return expanded && !privateSetup ? (
    <ProfessionalOwnerReviews
      profile={profile}
      agency={agency}
      imageUnavailable={imageUnavailable}
      onImageError={onImageError}
    >
      {editor}
    </ProfessionalOwnerReviews>
  ) : (
    editor
  );
}
