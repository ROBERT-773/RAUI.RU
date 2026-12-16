'use client';
import { recordStatisticsGoal } from '../lib/metrika';
import { Button } from '@raui/ui';
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import type {
  AccountNotification,
  ListingCard,
  SearchDefinition,
} from '@raui/types/product';

import { api, setCsrf, track } from '../lib/client';
import type { AccountUser } from './account';
import type { RegistrationDelivery } from '../lib/registration-delivery';
import {
  SocialProfileLink,
  type SocialProfile,
} from './social-sign-in-options';
import { attributeLabels } from '../lib/labels';
import {
  accountTabs,
  parseAccountTab,
  type AccountTab as Tab,
} from '../lib/account-tabs';
import {
  hasListingContacts,
  mayPublishForAgency,
  mayPublishListing,
} from '../lib/listing-permissions';
import { savedSearchSummary } from '../lib/saved-search-summary';
import SavedSearchSubscription from './saved-search-subscription';
import { clearPublishIntent, hasPublishIntent } from '../lib/publish-intent';
import PublishContinuation from './publish-continuation';
import { encodeSearchDefinition } from '../lib/search-url-definition';
import ListingNote from './listing-note';
import { publishFavorite } from './use-listing-mark';
import { Card } from './card';
import AgencyPublicProfiles from './agency-public-profiles';
import type { DeskPage } from './partner-desk';

import {
  canReadAccountTab,
  isWorkspaceRole,
  sessionExpired,
  workspaceTitles,
} from '../lib/account-workspace';
import RoleWorkspace from './role-workspace';
import PartnerClients from './partner-clients';
import { AccountDashboard } from './cabinet-dashboard';
import { InvitationCode } from './organization-invitations';
import AgentDesk, { type AgentSection } from './agent-desk';
import AccountWallet from './account-wallet';
import AccountProfile from './account-profile';
import AccountSubscriptions from './account-subscriptions';
import { MessageReport } from './message-report';
import { useMobileCabinetViewport } from './ui/drawer';
import { Search } from 'lucide-react';
import savedStyles from './account-saved.module.css';
import messageStyles from './account-messages.module.css';
import ListingSummary from './listing-summary';
import StaffNavigation from './staff-navigation';
import AdminSupportIndicator from './admin-support-indicator';
import InquiryNotificationSettings from './inquiry-notification-settings';
import NewsletterConsentSettings from './newsletter-consent-settings';
import RegistrationConsentSettings from './registration-consent-settings';
import {
  announceFeedbackIdentityChange,
  clearFeedbackDraft,
} from '../lib/feedback-draft';
import { formatMinorRubles as inboxPrice } from '../lib/cabinet-format';
const approved = (user: AccountUser) =>
  !user.registration_approval_state ||
  user.registration_approval_state === 'approved';
type CollectionLoad =
  'loading' | 'ready' | { error: string; after: string | undefined };
interface Saved {
  id: string;
  name: string;
  definition: SearchDefinition;
}
interface Thread {
  id: string;
  listing_id: string;
  listing_title?: string | null;
  counterpart_name?: string | null;
  counterpart_role?: 'buyer' | 'seller';
  last_message_at?: string;
  last_message_preview?: string | null;
}
interface Message {
  id: string;
  body: string;
  created_at: string;
  sender_id?: string;
  hidden?: boolean;
  reported?: boolean;
}
interface ReplyAttempt {
  body: string;
  key: string;
  pending: boolean;
}
const emptyCollectionCopy = {
  favorite: 'Сохраняйте объявления, чтобы вернуться к ним позже.',
  compare:
    'Добавьте объявления к сравнению, чтобы посмотреть их характеристики рядом.',
  recent: 'Здесь появятся объявления, которые вы откроете.',
};

export default function AccountCabinet({
  user,
  onProfileChange,
  onSessionEnd,
  newWorkspace,
  initialNotice,
  emailDelivery,
  focusOnOpen,
  socialProfile,
  initialTab,
  initialIncoming,
  initialThread,
  initialContacts,
  continueListing,
  recoverAccess,
  messagesOnly,
  deskPage,
  agentSection,
  smsAvailable,
  emailAvailable,
  resetLinkAvailable,
}: {
  user: AccountUser;
  onProfileChange: (user: AccountUser) => void;
  onSessionEnd: (message?: string) => void;
  newWorkspace: boolean;
  initialNotice: string;
  emailDelivery: RegistrationDelivery | undefined;
  focusOnOpen: boolean;
  socialProfile: SocialProfile | null;
  initialTab: Tab;
  initialIncoming: boolean;
  initialThread: string;
  initialContacts: boolean;
  continueListing: boolean;
  recoverAccess: boolean;
  messagesOnly: boolean;
  deskPage: DeskPage;
  agentSection: AgentSection | undefined;
  smsAvailable: boolean;
  emailAvailable: boolean;
  resetLinkAvailable: boolean;
}) {
  const [profileOpen, setProfileOpen] = useState(
      !newWorkspace && (initialContacts || recoverAccess),
    ),
    [workspaceView, setWorkspaceView] = useState<DeskPage | null>(
      newWorkspace ? 'home' : null,
    ),
    [tab, setTab] = useState<Tab>(newWorkspace ? 'favorite' : initialTab),
    [notice, setNotice] = useState(initialNotice),
    [profileEpoch, setProfileEpoch] = useState(0),
    [collectionLoad, setCollectionLoad] = useState<CollectionLoad>('loading'),
    [items, setItems] = useState<(ListingCard & { privateNote?: string })[]>(
      [],
    ),
    [saved, setSaved] = useState<Saved[]>([]),
    [threads, setThreads] = useState<Thread[]>([]),
    [incomingOnly, setIncomingOnly] = useState(false),
    [notifications, setNotifications] = useState<AccountNotification[]>([]),
    [activeThread, setActiveThread] = useState(''),
    [messages, setMessages] = useState<Message[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [messageCursor, setMessageCursor] = useState<string | null>(null),
    [sendingReplies, setSendingReplies] = useState<string[]>([]),
    [notificationEnabled, setNotificationEnabled] = useState(true),
    [savingNotification, setSavingNotification] = useState(false),
    [notificationError, setNotificationError] = useState('');
  const notificationSaveLock = useRef(false);
  const notificationRevision = useRef(0);
  const composer = useRef<HTMLFormElement>(null);
  const mobileViewport = useMobileCabinetViewport();
  const latestMessage = messages[0]?.id;
  useEffect(() => {
    if (!mobileViewport || tab !== 'messages' || !activeThread) return;
    const form = composer.current;
    if (!form) return;
    const reveal = () =>
      form.scrollIntoView?.({ block: 'end', behavior: 'instant' });
    const frame = requestAnimationFrame(reveal);
    const onResize = () => {
      if (form.contains(document.activeElement)) reveal();
    };
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', onResize);
    };
  }, [activeThread, latestMessage, mobileViewport, tab, threads.length]);

  const focusAfterCode = useRef(focusOnOpen);
  const identityEpoch = useRef(0);
  const collectionRequest = useRef(0);
  const navigationEpoch = useRef(0);
  const threadRequest = useRef(0);
  const replyAttempts = useRef(new Map<string, ReplyAttempt>());
  const profileRequest = useRef(0);
  function selectTab(next: Tab, incoming = false) {
    const navigation = ++navigationEpoch.current;
    threadRequest.current++;
    setTab(next);
    setIncomingOnly(incoming);
    const url = new URL(window.location.href);
    if (url.pathname === '/account') {
      url.searchParams.set('tab', next);
      if (incoming) url.searchParams.set('direction', 'incoming');
      else url.searchParams.delete('direction');
      url.searchParams.delete('section');
      url.hash = '';
      window.history.replaceState(null, '', url);
    }
    setItems([]);
    setSaved([]);
    setThreads([]);
    setNotifications([]);
    setCursor(null);
    setActiveThread('');
    setMessages([]);
    setMessageCursor(null);
    return navigation;
  }
  function clearPrivateState() {
    const epoch = ++identityEpoch.current;
    replyAttempts.current.clear();
    setSendingReplies([]);
    setProfileEpoch(epoch);
    setTab(initialTab);
    setIncomingOnly(false);
    setCollectionLoad('loading');
    setProfileOpen(initialContacts);
    setWorkspaceView(null);
    setNotice('');
    setItems([]);
    setSaved([]);
    setThreads([]);
    setNotifications([]);
    setActiveThread('');
    setMessages([]);
    setCursor(null);
    setMessageCursor(null);
    setNotificationEnabled(true);
    notificationSaveLock.current = false;
    setSavingNotification(false);
    setNotificationError('');
    return epoch;
  }
  async function load(t: Tab, after?: string, incoming = false) {
    const epoch = identityEpoch.current;
    const request = ++collectionRequest.current;
    if (t === 'subscriptions') {
      setCollectionLoad('ready');
      return;
    }
    setCollectionLoad('loading');
    try {
      if (['favorite', 'compare', 'recent'].includes(t)) {
        const r = await api<{ items: ListingCard[]; cursor: string | null }>(
          'v1/account/collections/' + t + (after ? '?after=' + after : ''),
        );
        if (
          epoch !== identityEpoch.current ||
          request !== collectionRequest.current
        )
          return;
        setItems((previous) => (after ? [...previous, ...r.items] : r.items));
        setCursor(r.cursor);
      } else if (t === 'saved') {
        const r = await api<{ items: Saved[]; cursor: string | null }>(
          'v1/account/saved-searches' + (after ? '?after=' + after : ''),
        );
        if (
          epoch !== identityEpoch.current ||
          request !== collectionRequest.current
        )
          return;
        setSaved((previous) => (after ? [...previous, ...r.items] : r.items));
        setCursor(r.cursor);
      } else if (t === 'messages') {
        const params = new URLSearchParams();
        if (incoming) params.set('direction', 'incoming');
        if (after) params.set('after', after);
        const r = await api<{ items: Thread[]; cursor: string | null }>(
          'v1/account/threads' + (params.size ? '?' + params.toString() : ''),
        );
        if (
          epoch !== identityEpoch.current ||
          request !== collectionRequest.current
        )
          return;
        if (
          incoming &&
          r.items.some((thread) => thread.listing_title === undefined)
        )
          throw new Error('Список входящих обращений временно недоступен.');
        setThreads((previous) => (after ? [...previous, ...r.items] : r.items));
        setCursor(r.cursor);
      } else {
        const r = await api<{
          items: AccountNotification[];
          cursor: string | null;
        }>('v1/account/notifications' + (after ? '?cursor=' + after : ''));
        if (
          epoch !== identityEpoch.current ||
          request !== collectionRequest.current
        )
          return;
        const revision = notificationRevision.current;
        const prefs = await api<{ in_app: boolean }>('v1/account/preferences');
        if (
          epoch !== identityEpoch.current ||
          request !== collectionRequest.current
        )
          return;
        if (
          !notificationSaveLock.current &&
          revision === notificationRevision.current
        )
          setNotificationEnabled(prefs.in_app);
        setNotifications((previous) =>
          after ? [...previous, ...r.items] : r.items,
        );
        setCursor(r.cursor);
      }
      setCollectionLoad('ready');
    } catch (e) {
      if (
        epoch !== identityEpoch.current ||
        request !== collectionRequest.current
      )
        return;
      if (sessionExpired(e)) {
        expireIdentity(epoch);
        return;
      }
      setCollectionLoad({
        after,
        error:
          e instanceof TypeError
            ? 'Не удалось загрузить раздел. Проверьте подключение к интернету.'
            : e instanceof Error && e.message
              ? e.message
              : 'Не удалось загрузить раздел. Попробуйте ещё раз.',
      });
    }
  }
  async function openThread(id: string, after?: string, refresh = false) {
    const epoch = identityEpoch.current;
    const navigation = navigationEpoch.current;
    const request = ++threadRequest.current;
    if (!after && !refresh) {
      setActiveThread(id);
      setMessages([]);
      setMessageCursor(null);
    }
    try {
      const r = await api<{ items: Message[]; cursor: string | null }>(
        'v1/account/threads/' +
          id +
          '/messages' +
          (after ? '?cursor=' + after : ''),
      );
      if (
        epoch !== identityEpoch.current ||
        navigation !== navigationEpoch.current ||
        request !== threadRequest.current
      )
        return false;
      setActiveThread(id);
      setMessages((previous) => (after ? [...previous, ...r.items] : r.items));
      setMessageCursor(r.cursor);
      return true;
    } catch (e) {
      if (
        epoch !== identityEpoch.current ||
        navigation !== navigationEpoch.current ||
        request !== threadRequest.current
      )
        return false;
      if (!refresh)
        setNotice(
          e instanceof TypeError
            ? 'Не удалось загрузить переписку. Проверьте подключение и откройте её ещё раз.'
            : (e as Error).message,
        );
      return false;
    }
  }
  function expireIdentity(epoch: number) {
    if (epoch !== identityEpoch.current) return;
    clearFeedbackDraft();
    announceFeedbackIdentityChange();
    window.dispatchEvent(new Event('raui-session-changed'));
    clearPrivateState();
    setCsrf('');
    onSessionEnd('Войдите в аккаунт, чтобы продолжить.');
  }
  async function refreshProfile() {
    const epoch = identityEpoch.current;
    const request = ++profileRequest.current;
    try {
      const current = await api<AccountUser>('v1/auth/me');
      if (epoch !== identityEpoch.current || request !== profileRequest.current)
        return;
      if (current.id !== user?.id) {
        expireIdentity(epoch);
        return;
      }
      collectionRequest.current++;
      navigationEpoch.current++;
      threadRequest.current++;
      onProfileChange(current);
      setItems([]);
      setSaved([]);
      setThreads([]);
      setNotifications([]);
      setActiveThread('');
      setMessages([]);
      setCursor(null);
      setMessageCursor(null);
      if (
        canReadAccountTab(
          current.role,
          current.registration_approval_state,
          tab,
        ) &&
        (!isWorkspaceRole(current.role) ||
          current.role === 'buyer' ||
          (workspaceView ?? deskPage) === 'activity' ||
          messagesOnly)
      )
        void load(tab, undefined, incomingOnly);
    } catch (error) {
      if (epoch !== identityEpoch.current || request !== profileRequest.current)
        return;
      if (sessionExpired(error)) expireIdentity(epoch);
      else setNotice((error as Error).message);
    }
  }
  function openInitialTab(account: AccountUser) {
    const url = new URL(window.location.href);
    const restoredTab =
      !messagesOnly &&
      url.pathname === '/account' &&
      !url.searchParams.has('section') &&
      url.searchParams.has('tab');
    const selectedTab = restoredTab
      ? parseAccountTab(url.searchParams.get('tab'))
      : initialTab;
    const page = restoredTab ? 'activity' : deskPage;
    if (restoredTab) {
      setTab(selectedTab);
      setWorkspaceView('activity');
    }
    if (
      !canReadAccountTab(
        account.role,
        account.registration_approval_state,
        selectedTab,
      ) ||
      (isWorkspaceRole(account.role) &&
        !messagesOnly &&
        page !== 'activity' &&
        !(account.role === 'buyer' && page === 'home'))
    )
      return;
    const incoming =
      selectedTab === 'messages' &&
      (restoredTab
        ? url.searchParams.get('direction') === 'incoming'
        : initialIncoming) &&
      mayPublishListing(account.role);
    setIncomingOnly(incoming);
    void load(selectedTab, undefined, incoming);
    if (selectedTab === 'messages' && initialThread)
      void openThread(initialThread);
  }

  const openWorkspace = useEffectEvent(() => {
    setProfileEpoch(identityEpoch.current);
    if (!newWorkspace) {
      openInitialTab(user);
      return;
    }
    if (
      user.role === 'buyer' &&
      canReadAccountTab('buyer', user.registration_approval_state, 'favorite')
    ) {
      void load('favorite');
    }
  });
  useEffect(() => {
    const epoch = identityEpoch;
    // A tab selected before the mount effect already started its own read.
    if (navigationEpoch.current === 0) openWorkspace();
    return () => {
      // Discard pending reads and writes when a different session replaces this one.
      epoch.current++;
    };
  }, []);
  const refreshPendingApproval = useEffectEvent(refreshProfile);
  const awaitingDecision =
    !messagesOnly &&
    user?.registration_approval_state === 'pending' &&
    Boolean(user.email_verified_at && user.phone_verified_at);
  useEffect(() => {
    if (!awaitingDecision) return;
    const refresh = () => {
      if (document.visibilityState !== 'hidden') void refreshPendingApproval();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [awaitingDecision]);
  const logoutButton = (
    <Button
      onClick={async () => {
        const epoch = clearPrivateState();
        try {
          await api('v1/auth/logout', 'POST');
          if (epoch !== identityEpoch.current) return;
          clearPublishIntent(user.id);
          clearFeedbackDraft();
          announceFeedbackIdentityChange();
          window.dispatchEvent(new Event('raui-session-changed'));
          clearPrivateState();
          setCsrf('');
          onSessionEnd();
        } catch (e) {
          if (epoch !== identityEpoch.current) return;
          if (sessionExpired(e)) expireIdentity(epoch);
          else setNotice((e as Error).message);
        }
      }}
    >
      Выйти
    </Button>
  );
  const sessionMenu = (
    <details className="account-session-menu">
      <summary>Управление аккаунтом</summary>
      <div className="actions">
        <Link href="/support?write=1">Служба поддержки</Link>
        {logoutButton}
      </div>
    </details>
  );
  const focusCabinetHeading = (element: HTMLHeadingElement | null) => {
    if (element && focusAfterCode.current) {
      focusAfterCode.current = false;
      element.focus();
    }
  };
  const heading = (
    <h1 tabIndex={-1} ref={focusCabinetHeading}>
      {isWorkspaceRole(user.role) ? workspaceTitles[user.role] : 'Мой аккаунт'}
    </h1>
  );
  const canList = mayPublishListing(user.role);
  const verifiedContacts = Boolean(
    user.email_verified_at && user.phone_verified_at,
  );
  const canContinueListing = hasListingContacts(user);
  const returningToListing = continueListing || hasPublishIntent(user.id);
  if (
    !messagesOnly &&
    !recoverAccess &&
    returningToListing &&
    canList &&
    user.id &&
    approved(user) &&
    canContinueListing &&
    user.documentsAccepted !== false &&
    (initialContacts || deskPage === 'home') &&
    !agentSection
  ) {
    return <PublishContinuation key={user.id} />;
  }
  const onboarding =
    !verifiedContacts && user.registration_approval_state !== 'rejected' ? (
      <AccountProfile
        key={'contact-steps-' + profileEpoch}
        contactsOnly
        expectedContacts={user}
        emailDelivery={emailDelivery}
        onRefresh={refreshProfile}
        onSessionExpired={() => expireIdentity(profileEpoch)}
      />
    ) : null;
  const socialLink = socialProfile && (
    <SocialProfileLink
      key={user.id}
      profile={socialProfile}
      userId={user.id}
      agent={user.role === 'agent'}
    />
  );
  const welcome = socialLink ? (
    <>
      {socialLink}
      {onboarding}
    </>
  ) : (
    onboarding
  );
  const visibleNotifications = notifications.filter(
    (n) => n.kind !== 'support.ticket' || user.role === 'admin',
  );
  const collection = (
    <>
      {collectionLoad === 'loading' && <p role="status">Загружаем раздел…</p>}
      {typeof collectionLoad === 'object' && (
        <>
          <p role="alert">{collectionLoad.error}</p>
          <Button
            onClick={() => void load(tab, collectionLoad.after, incomingOnly)}
          >
            Повторить загрузку раздела
          </Button>
        </>
      )}
      {(tab === 'favorite' || tab === 'compare' || tab === 'recent') && (
        <>
          {collectionLoad === 'ready' && items.length === 0 && (
            <>
              <p>{emptyCollectionCopy[tab]}</p>
              <Link href="/search">Перейти к поиску объявлений</Link>
            </>
          )}
          {items.length > 0 && (
            <div className="cards">
              {items.map((item) => (
                <Card
                  key={item.id}
                  listing={item}
                  onFavoriteChange={(saved) => {
                    if (tab === 'favorite' && !saved)
                      setItems((previous) =>
                        previous.filter((row) => row.id !== item.id),
                      );
                  }}
                  actions={
                    approved(user) && (
                      <>
                        {tab === 'favorite' && (
                          <ListingNote
                            key={user?.id}
                            listingId={item.id}
                            initialNote={item.privateNote ?? ''}
                          />
                        )}
                        <Button
                          onClick={async () => {
                            const epoch = identityEpoch.current;
                            const request = collectionRequest.current;
                            try {
                              await api(
                                'v1/account/collections/' + tab + '/' + item.id,
                                'DELETE',
                              );
                              if (
                                epoch !== identityEpoch.current ||
                                request !== collectionRequest.current
                              )
                                return;
                              setItems((previous) =>
                                previous.filter((v) => v.id !== item.id),
                              );
                              if (tab === 'favorite') {
                                publishFavorite(item.id, false);
                                track({
                                  type: 'favorite_removed',
                                  listingId: item.id,
                                });
                              }
                            } catch (e) {
                              if (
                                epoch !== identityEpoch.current ||
                                request !== collectionRequest.current
                              )
                                return;
                              setNotice((e as Error).message);
                            }
                          }}
                        >
                          Удалить
                        </Button>
                      </>
                    )
                  }
                />
              ))}
            </div>
          )}
          {tab === 'compare' && items.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table>
                <caption>Сравнение объектов</caption>
                <thead>
                  <tr>
                    <th scope="col">Параметр</th>
                    {items.map((i) => (
                      <th scope="col" key={i.id}>
                        {i.title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {['area', 'rooms', 'floor', 'floors'].map((key) => (
                    <tr key={key}>
                      <th scope="row">{attributeLabels[key] ?? key}</th>
                      {items.map((i) => (
                        <td key={i.id}>
                          {String(i.attributes[key] ?? '').trim() ||
                            'Не указано'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {tab === 'saved' && (
        <>
          {collectionLoad === 'ready' && saved.length === 0 && (
            <div className={savedStyles.empty}>
              <h2>Пока нет сохранённых поисков</h2>
              {approved(user) && (
                <p>
                  Задайте условия, нажмите «Найти», затем «Сохранить поиск».
                </p>
              )}
              <Link
                className={savedStyles.action}
                href="/search"
                aria-label="Перейти к поиску объявлений"
              >
                <Search size={18} aria-hidden="true" />
                Перейти к поиску
              </Link>
            </div>
          )}
          {saved.map((s) => (
            <article className={`panel ${savedStyles.card}`} key={s.id}>
              <h2>{s.name}</h2>
              <p style={{ overflowWrap: 'anywhere' }}>
                {savedSearchSummary(s.definition)}
              </p>
              <Link
                href={
                  '/search?definition=' +
                  encodeURIComponent(encodeSearchDefinition(s.definition))
                }
              >
                Открыть поиск
              </Link>
              {approved(user) && (
                <>
                  <SavedSearchSubscription id={s.id} />
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const epoch = identityEpoch.current;
                      const request = collectionRequest.current;
                      try {
                        await api(
                          'v1/account/saved-searches/' + s.id,
                          'PATCH',
                          {
                            name: new FormData(e.currentTarget).get('name'),
                            definition: s.definition,
                          },
                        );
                        if (
                          epoch !== identityEpoch.current ||
                          request !== collectionRequest.current
                        )
                          return;
                        await load('saved');
                      } catch (error) {
                        if (
                          epoch !== identityEpoch.current ||
                          request !== collectionRequest.current
                        )
                          return;
                        setNotice((error as Error).message);
                      }
                    }}
                  >
                    <label>
                      Название
                      <input
                        name="name"
                        defaultValue={s.name}
                        maxLength={100}
                        required
                      />
                    </label>
                    <Button type="submit">Переименовать</Button>
                  </form>
                  <Button
                    onClick={async () => {
                      const epoch = identityEpoch.current;
                      const request = collectionRequest.current;
                      try {
                        await api(
                          'v1/account/saved-searches/' + s.id,
                          'DELETE',
                        );
                        if (
                          epoch !== identityEpoch.current ||
                          request !== collectionRequest.current
                        )
                          return;
                        await load('saved');
                      } catch (e) {
                        if (
                          epoch !== identityEpoch.current ||
                          request !== collectionRequest.current
                        )
                          return;
                        setNotice((e as Error).message);
                      }
                    }}
                  >
                    Удалить поиск
                  </Button>
                </>
              )}
            </article>
          ))}
        </>
      )}
      {tab === 'messages' && (
        <div className={messageStyles.inbox}>
          {canList && (
            <div
              className={messageStyles.filters}
              role="group"
              aria-label="Фильтр переписок"
            >
              {(
                [
                  [false, 'Все переписки'],
                  [true, 'По моим объявлениям'],
                ] as const
              ).map(([incoming, label]) => {
                return (
                  <Button
                    key={label}
                    aria-pressed={incomingOnly === incoming}
                    onClick={() => {
                      if (incomingOnly === incoming) return;
                      selectTab('messages', incoming);
                      void load('messages', undefined, incoming);
                    }}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          )}
          {collectionLoad === 'ready' && threads.length === 0 && (
            <p className={messageStyles.empty}>
              {incomingOnly
                ? 'По вашим объявлениям пока никто не написал.'
                : 'Напишите продавцу на странице объявления.'}
            </p>
          )}
          <div
            className={messageStyles.workspace}
            data-split={Boolean(activeThread && threads.length)}
          >
            {threads.length > 0 && (
              <div className={messageStyles.threadList}>
                {threads.map((thread) => (
                  <article
                    className={messageStyles.thread}
                    key={thread.id}
                    data-current={activeThread === thread.id}
                  >
                    <div
                      className={messageStyles.threadIdentity}
                      id={'thread-context-' + thread.id}
                    >
                      {thread.listing_title === null ? (
                        <span>Объявление недоступно</span>
                      ) : (
                        <Link href={'/listings/' + thread.listing_id}>
                          {thread.listing_title || 'Объявление'}
                        </Link>
                      )}
                      {thread.counterpart_role && (
                        <p>
                          {thread.counterpart_name ||
                            (thread.counterpart_role === 'buyer'
                              ? 'Покупатель'
                              : 'Продавец')}
                          {thread.last_message_at && (
                            <>
                              {' · '}
                              <time dateTime={thread.last_message_at}>
                                {new Date(
                                  thread.last_message_at,
                                ).toLocaleString('ru-RU')}
                              </time>
                            </>
                          )}
                        </p>
                      )}
                    </div>
                    {thread.last_message_preview && (
                      <p className={messageStyles.threadPreview}>
                        {thread.last_message_preview}
                      </p>
                    )}
                    <Button
                      className={messageStyles.threadOpen}
                      aria-describedby={'thread-context-' + thread.id}
                      onClick={() => openThread(thread.id)}
                    >
                      Открыть переписку
                    </Button>
                  </article>
                ))}
              </div>
            )}
            {activeThread && (
              <section
                key={activeThread}
                className={messageStyles.conversation}
                aria-label="Переписка"
              >
                <div className={messageStyles.history}>
                  {[...messages].reverse().map((m) => (
                    <article
                      className={messageStyles.message}
                      key={m.id}
                      data-own={m.sender_id === user.id}
                    >
                      <p className={messageStyles.bubble}>
                        {m.hidden ? 'Сообщение скрыто после проверки.' : m.body}{' '}
                        <time dateTime={m.created_at}>
                          {new Date(m.created_at).toLocaleString('ru-RU')}
                        </time>
                      </p>
                      {m.reported && !m.hidden && <p>Жалоба отправлена.</p>}
                      {!m.hidden &&
                        !m.reported &&
                        m.sender_id &&
                        m.sender_id !== user.id && (
                          <MessageReport thread={activeThread} message={m.id} />
                        )}
                    </article>
                  ))}
                </div>
                {messageCursor && (
                  <Button
                    className={messageStyles.historyButton}
                    disabled={sendingReplies.includes(activeThread)}
                    onClick={() => openThread(activeThread, messageCursor)}
                  >
                    Предыдущие сообщения
                  </Button>
                )}
                <form
                  ref={composer}
                  className={messageStyles.composer}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const epoch = identityEpoch.current;
                    const form = e.currentTarget;
                    const navigation = navigationEpoch.current;
                    const request = threadRequest.current;
                    const submittedThread = activeThread;
                    const body = String(
                      new FormData(form).get('body') ?? '',
                    ).trim();
                    const previous = replyAttempts.current.get(submittedThread);
                    if (previous?.pending || !body) return;
                    const attempt = {
                      body,
                      key:
                        previous?.body === body
                          ? previous.key
                          : crypto.randomUUID(),
                      pending: true,
                    };
                    replyAttempts.current.set(submittedThread, attempt);
                    setSendingReplies((threads) => [
                      ...threads,
                      submittedThread,
                    ]);
                    setNotice('');
                    let accepted = false;
                    try {
                      const sent = await api<Message & { thread_id: string }>(
                        'v1/account/threads/' + submittedThread + '/messages',
                        'POST',
                        { body },
                        { idempotencyKey: attempt.key },
                      );
                      if (epoch !== identityEpoch.current) return;
                      accepted = true;
                      recordStatisticsGoal('message_sent');
                      if (
                        navigation !== navigationEpoch.current ||
                        request !== threadRequest.current
                      )
                        return;
                      form.reset();
                      if (
                        sent?.thread_id === submittedThread &&
                        sent.sender_id === user.id
                      )
                        setMessages((items) => [
                          sent,
                          ...items.filter((item) => item.id !== sent.id),
                        ]);
                      await openThread(submittedThread, undefined, true);
                    } catch (error) {
                      if (
                        epoch !== identityEpoch.current ||
                        navigation !== navigationEpoch.current ||
                        request !== threadRequest.current
                      )
                        return;
                      setNotice(
                        error instanceof TypeError
                          ? 'Не удалось подтвердить отправку. Проверьте подключение и повторите попытку.'
                          : (error as Error).message,
                      );
                    } finally {
                      if (epoch === identityEpoch.current) {
                        if (accepted)
                          replyAttempts.current.delete(submittedThread);
                        attempt.pending = false;
                        setSendingReplies((threads) =>
                          threads.filter((id) => id !== submittedThread),
                        );
                      }
                    }
                  }}
                >
                  <label>
                    Ответ
                    <textarea
                      name="body"
                      required
                      maxLength={4000}
                      readOnly={sendingReplies.includes(activeThread)}
                    />
                  </label>
                  <Button
                    className={messageStyles.send}
                    type="submit"
                    disabled={sendingReplies.includes(activeThread)}
                  >
                    {sendingReplies.includes(activeThread)
                      ? 'Отправляем…'
                      : 'Отправить'}
                  </Button>
                </form>
              </section>
            )}
          </div>
        </div>
      )}
      {tab === 'subscriptions' && (
        <AccountSubscriptions key={'subscriptions-' + user.id} />
      )}
      {tab === 'notifications' && (
        <>
          <Button
            disabled={collectionLoad === 'loading' || savingNotification}
            onClick={() => void load('notifications')}
          >
            Обновить уведомления
          </Button>
          <label className="check-row">
            <input
              type="checkbox"
              checked={notificationEnabled}
              disabled={collectionLoad !== 'ready'}
              aria-disabled={savingNotification || undefined}
              onChange={async (event) => {
                if (notificationSaveLock.current) return;
                const epoch = identityEpoch.current;
                const previous = notificationEnabled;
                const value = event.currentTarget.checked;
                notificationSaveLock.current = true;
                setSavingNotification(true);
                setNotificationError('');
                setNotificationEnabled(value);
                try {
                  await api('v1/account/preferences', 'PATCH', {
                    in_app: value,
                  });
                } catch (error) {
                  if (epoch !== identityEpoch.current) return;
                  setNotificationEnabled(previous);
                  setNotificationError(
                    error instanceof TypeError || !(error instanceof Error)
                      ? 'Не удалось сохранить настройку. Проверьте соединение и попробуйте ещё раз.'
                      : error.message,
                  );
                } finally {
                  if (epoch === identityEpoch.current) {
                    notificationRevision.current++;
                    notificationSaveLock.current = false;
                    setSavingNotification(false);
                  }
                }
              }}
            />
            <span>Получать уведомления в аккаунте</span>
          </label>
          {collectionLoad === 'ready' && (
            <InquiryNotificationSettings key={user.id} role={user.role} />
          )}
          <NewsletterConsentSettings
            key={`newsletter-${user.id}`}
            emailVerified={Boolean(user.email_verified_at)}
          />
          <RegistrationConsentSettings
            key={`registration-consent-${user.id}`}
          />
          {savingNotification && <p role="status">Сохраняем настройку…</p>}
          {notificationError && <p role="alert">{notificationError}</p>}
          {collectionLoad === 'ready' &&
            visibleNotifications.length === 0 &&
            !cursor && <p>Новых уведомлений нет.</p>}
          {visibleNotifications.map((n) => (
            <article className="panel" key={n.id}>
              {n.kind === 'message' ? (
                <>
                  <p>
                    Новое сообщение · {n.read_at ? 'прочитано' : 'не прочитано'}
                  </p>
                  <Button
                    onClick={async () => {
                      const epoch = identityEpoch.current;
                      const selectedNavigation = selectTab('messages');
                      let selectedThread = threadRequest.current;
                      try {
                        await load('messages');
                        if (
                          epoch !== identityEpoch.current ||
                          selectedNavigation !== navigationEpoch.current ||
                          selectedThread !== threadRequest.current
                        )
                          return;
                        const opening = openThread(n.thread_id);
                        selectedThread = threadRequest.current;
                        if (!(await opening) || n.read_at) return;
                        await api(
                          'v1/account/notifications/' + n.id + '/read',
                          'POST',
                        );
                        if (
                          epoch !== identityEpoch.current ||
                          selectedNavigation !== navigationEpoch.current ||
                          selectedThread !== threadRequest.current
                        )
                          return;
                        window.dispatchEvent(new Event('raui-inbox-read'));
                      } catch (e) {
                        if (
                          epoch !== identityEpoch.current ||
                          selectedNavigation !== navigationEpoch.current ||
                          selectedThread !== threadRequest.current
                        )
                          return;
                        setNotice((e as Error).message);
                      }
                    }}
                  >
                    Прочитать
                  </Button>
                </>
              ) : (
                <>
                  {n.kind === 'support.ticket' ? (
                    <>
                      <p>Новое обращение в поддержку</p>
                      <time dateTime={n.created_at}>
                        {new Date(n.created_at).toLocaleString('ru-RU')}
                      </time>
                      <p>
                        <Link
                          href={
                            '/admin/support?ticket=' +
                            encodeURIComponent(n.ticket_id)
                          }
                        >
                          Открыть обращение
                        </Link>
                      </p>
                    </>
                  ) : (
                    <>
                      <p>
                        {n.event.kind === 'price_drop'
                          ? `Цена снизилась до ${inboxPrice(n.event.priceMinor)}`
                          : n.event.available
                            ? 'Объявление снова доступно'
                            : 'Объявление больше недоступно'}
                      </p>
                      {(n.event.kind === 'price_drop' || n.event.available) && (
                        <Link href={'/listings/' + n.listing_id}>
                          Открыть объявление
                        </Link>
                      )}
                    </>
                  )}
                  <p>{n.read_at ? 'прочитано' : 'не прочитано'}</p>
                  <Button
                    disabled={Boolean(n.read_at)}
                    onClick={async () => {
                      const epoch = identityEpoch.current;
                      const navigation = navigationEpoch.current;
                      const request = collectionRequest.current;
                      try {
                        await api(
                          'v1/account/notifications/' + n.id + '/read',
                          'POST',
                        );
                        if (
                          epoch !== identityEpoch.current ||
                          navigation !== navigationEpoch.current ||
                          request !== collectionRequest.current
                        )
                          return;
                        window.dispatchEvent(new Event('raui-inbox-read'));
                        setNotifications((previous) =>
                          previous.map((item) =>
                            item.id === n.id
                              ? { ...item, read_at: new Date().toISOString() }
                              : item,
                          ),
                        );
                      } catch (error) {
                        if (
                          epoch !== identityEpoch.current ||
                          navigation !== navigationEpoch.current ||
                          request !== collectionRequest.current
                        )
                          return;
                        setNotice((error as Error).message);
                      }
                    }}
                  >
                    Отметить прочитанным
                  </Button>
                </>
              )}
            </article>
          ))}
        </>
      )}
      {cursor && typeof collectionLoad !== 'object' && (
        <Button
          disabled={collectionLoad === 'loading'}
          onClick={() => void load(tab, cursor, incomingOnly)}
        >
          Показать ещё
        </Button>
      )}
    </>
  );
  const contactSteps = [
    {
      done: Boolean(user.email_verified_at),
      label: 'Подтвердить почту',
      name: 'Почта',
      target: 'verify-email',
    },
    {
      done: Boolean(user.phone_verified_at),
      label: 'Подтвердить телефон',
      name: 'Телефон',
      target: 'verify-primary-phone',
    },
  ];
  const nextStep = contactSteps.find((step) => !step.done);
  const starter = nextStep ? (
    <section className="panel" aria-label="Первые шаги в кабинете">
      <h2>С чего начать в кабинете</h2>
      <p>
        Подтверждение контактов ·{' '}
        {contactSteps.filter((step) => step.done).length} из 2
      </p>
      <ul>
        {contactSteps.map((step) => (
          <li key={step.target}>
            {step.done ? '✓' : '○'} {step.name} —{' '}
            {step.done ? 'подтверждение пройдено' : 'ждёт подтверждения'}
          </li>
        ))}
      </ul>
      <a href={'/account?section=contacts#' + nextStep.target}>
        Следующий шаг — {nextStep.label}
      </a>
    </section>
  ) : approved(user) && user.role === 'agency' ? (
    <p className="panel">
      <a href="/account?section=company#agency-profile-editor">
        Заполнить карточку агентства
      </a>
    </p>
  ) : null;
  if (messagesOnly && approved(user))
    return (
      <>
        {notice && <p role="status">{notice}</p>}
        {collection}
      </>
    );
  const agencyPage =
    user.role === 'agency' && approved(user) && agentSection === 'card'
      ? 'card'
      : deskPage;
  let approvedAgencyContent: ReactNode;
  if (user.role === 'agency' && approved(user)) {
    const page = profileOpen
      ? 'contact'
      : (workspaceView ?? (agencyPage === 'contact' ? 'home' : agencyPage));
    approvedAgencyContent = (
      <>
        {continueListing && !(page === 'home' && onboarding) && (
          <section>
            {canContinueListing ? (
              <Link href="/account/listings/new">
                Продолжить подачу объявления
              </Link>
            ) : (
              <Link href="/account?section=contacts">
                Подтвердить контакты для подачи
              </Link>
            )}
          </section>
        )}
        {(page === 'home' ||
          page === 'company' ||
          page === 'team' ||
          page === 'card' ||
          page === 'organizations' ||
          page === 'analytics') && (
          <AgencyPublicProfiles
            key={user.id + '-' + page}
            view={page === 'organizations' ? 'team' : page}
            progressContacts={user}
            canList={mayPublishForAgency(user.role)}
            canCreateDeveloperProject={false}
            userId={user.id}
            canCreate
            kind="agency"
            {...(page === 'home' && {
              renderOverview: (organization) => (
                <AccountDashboard
                  role="agency"
                  userId={user.id}
                  canPost={canContinueListing}
                  organization={organization}
                />
              ),
            })}
            onVerifyContacts={
              verifiedContacts ? undefined : () => setProfileOpen(true)
            }
          />
        )}
        {page === 'clients' && <PartnerClients key={user.id} />}
        {page === 'wallet' && <AccountWallet key={user.id} />}
        {page === 'activity' && <section>{collection}</section>}
        {page === 'contact' && (
          <section>
            <AccountProfile
              key={'account-profile-' + profileEpoch}
              focusContacts={initialContacts}
              smsAvailable={smsAvailable}
              emailAvailable={emailAvailable}
              resetLinkAvailable={resetLinkAvailable}
              onRefresh={refreshProfile}
              onSessionExpired={() => expireIdentity(profileEpoch)}
            />
            {starter}
            <AgencyPublicProfiles
              key={'profile-company-' + user.id}
              view="company"
              canList={mayPublishForAgency(user.role)}
              canCreateDeveloperProject={false}
              userId={user.id}
              canCreate
              kind="agency"
              onVerifyContacts={
                verifiedContacts ? undefined : () => setProfileOpen(true)
              }
            />
          </section>
        )}
      </>
    );
  }
  if (user.role === 'agent') {
    const page = profileOpen
      ? 'contact'
      : (workspaceView ?? agentSection ?? deskPage);
    return (
      <AgentDesk
        key={user.id}
        user={user}
        page={page}
        tab={tab}
        verified={verifiedContacts}
        listingReady={canContinueListing}
        headingRef={focusCabinetHeading}
        notice={notice}
        continueListing={returningToListing}
        onboarding={welcome}
        suggestedPhoto={Boolean(
          socialProfile?.linked && socialProfile.avatarPath,
        )}
        logout={logoutButton}
        collection={collection}
        onVerify={() => {
          window.location.assign('/account?section=contacts');
        }}
        staff={
          <StaffNavigation
            role={user.role}
            staffReadPermissions={user.staffReadPermissions}
          />
        }
        contactForm={
          <AccountProfile
            key={'account-profile-' + profileEpoch}
            focusContacts={initialContacts}
            smsAvailable={smsAvailable}
            emailAvailable={emailAvailable}
            resetLinkAvailable={resetLinkAvailable}
            onRefresh={refreshProfile}
            onSessionExpired={() => expireIdentity(profileEpoch)}
          />
        }
      />
    );
  }
  if (isWorkspaceRole(user.role) && user.role !== 'agent') {
    const page = profileOpen ? 'contact' : (workspaceView ?? agencyPage);
    return (
      <RoleWorkspace
        key={user.id}
        role={user.role}
        user={user}
        page={page}
        tab={tab}
        headingRef={focusCabinetHeading}
        canPublish={canContinueListing}
        verified={verifiedContacts}
        continueListing={returningToListing}
        notice={notice}
        collection={collection}
        logout={logoutButton}
        onboarding={welcome}
        staff={
          <StaffNavigation
            role={user.role}
            staffReadPermissions={user.staffReadPermissions}
          />
        }
        profile={
          <AccountProfile
            key={'account-profile-' + profileEpoch}
            focusContacts={initialContacts}
            smsAvailable={smsAvailable}
            emailAvailable={emailAvailable}
            resetLinkAvailable={resetLinkAvailable}
            onRefresh={refreshProfile}
            onSessionExpired={() => expireIdentity(profileEpoch)}
          />
        }
        onContacts={() => setProfileOpen(true)}
        onTab={(next) => {
          if (
            !canReadAccountTab(
              user.role,
              user.registration_approval_state,
              next,
            )
          )
            return;
          setProfileOpen(false);
          setWorkspaceView('activity');
          selectTab(next);
          void load(next);
        }}
      >
        {approvedAgencyContent}
      </RoleWorkspace>
    );
  }
  if (!approved(user) || profileOpen)
    return (
      <>
        {heading}
        {starter}
        {socialLink}
        <p>{user.display_name}</p>
        <p>ID: {user.public_id}</p>
        {user.id && <InvitationCode userId={user.id} />}

        {approved(user) &&
          (initialContacts ? (
            <Link href="/account">Вернуться к разделам аккаунта</Link>
          ) : (
            <Button onClick={() => setProfileOpen(false)}>
              Вернуться к разделам аккаунта
            </Button>
          ))}
        {notice && <p role="status">{notice}</p>}
        <AccountProfile
          focusContacts={initialContacts}
          key={'account-profile-' + profileEpoch}
          smsAvailable={smsAvailable}
          emailAvailable={emailAvailable}
          resetLinkAvailable={resetLinkAvailable}
          onRefresh={refreshProfile}
          onSessionExpired={() => expireIdentity(profileEpoch)}
        />
        {sessionMenu}
      </>
    );
  return (
    <>
      {heading}
      {starter}
      {socialLink}
      <p>{user.display_name}</p>
      <p>ID: {user.public_id}</p>
      {continueListing &&
        canList &&
        (canContinueListing ? (
          <Link href="/account/listings/new">Продолжить подачу объявления</Link>
        ) : (
          <Button onClick={() => setProfileOpen(true)}>
            Подтвердить контакты для подачи
          </Button>
        ))}
      {canList &&
        (canContinueListing ? (
          <ListingSummary key={'listings-' + user.id} />
        ) : (
          <Link href="/account/listings">Мои объявления</Link>
        ))}
      <StaffNavigation
        role={user.role}
        staffReadPermissions={user.staffReadPermissions}
      />
      {user.role === 'admin' && (
        <AdminSupportIndicator
          key={user.id}
          onOpen={() => {
            selectTab('notifications');
            void load('notifications');
          }}
        />
      )}

      {(!continueListing || !canList || canContinueListing) && (
        <Button onClick={() => setProfileOpen(true)}>
          Профиль и подтверждение контактов
        </Button>
      )}
      <nav className="toolbar" aria-label="Разделы аккаунта">
        {accountTabs.map(([key, label]) => (
          <Button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              selectTab(key);
              void load(key);
            }}
          >
            {label}
          </Button>
        ))}
        <a href="#agencies">Мои организации</a>
      </nav>
      {notice && <p role="status">{notice}</p>}
      {collection}
      <AgencyPublicProfiles
        key={'organizations-' + user.id}
        canList={mayPublishForAgency(user.role)}
        canCreateDeveloperProject={canList && verifiedContacts}
        userId={user.id}
        canCreate={user.role === 'agency' || user.role === 'developer'}
        kind={user.role === 'developer' ? 'developer' : 'agency'}
        onVerifyContacts={
          verifiedContacts ? undefined : () => setProfileOpen(true)
        }
      />
      {sessionMenu}
    </>
  );
}
