import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from 'node:crypto';
import { checks, complaints, office, owner } from './fixtures';
import { threads, macros, answer, type Thread } from './inbox';
import {
  rights,
  grants,
  sections,
  offerLabel,
  allowedReasons,
  type Command,
  type Complaint,
  type Grant,
  type Profile,
  type Snapshot,
  type Staff,
} from './model';
const token = () => randomBytes(32).toString('hex');
const digest = (s: string) => createHash('sha256').update(s).digest();
export class Denied extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
function requireThat(
  value: unknown,
  message = 'Недостаточно прав',
  status = 403,
): asserts value {
  if (!value) throw new Denied(message, status);
}
function string(value: unknown, max = 120) {
  requireThat(
    typeof value === 'string' &&
      value.trim() &&
      value.length <= max &&
      !value.includes('\0'),
    'Проверьте заполнение полей.',
    400,
  );
  return value.trim();
}
function selected(input: unknown): Grant[] {
  requireThat(
    Array.isArray(input) &&
      input.length > 0 &&
      input.every((v) => rights.includes(v)),
    'Выберите хотя бы одно доступное право.',
    400,
  );
  return [...new Set(input)] as Grant[];
}
function find<T extends { id: string }>(rows: T[], id: string) {
  const row = rows.find((v) => v.id === id);
  requireThat(row, 'Запись не найдена.', 404);
  return row;
}
const deniedLogin = 'Неверная почта или пароль.';
const grantNames = (values: Grant[]) =>
  values.map((value) => grants[value]).join(', ');
const abbreviated = (name: string) => name.replace(/ (\S)\S*$/u, ' $1.');
const reportPhoto = (id: string) => 'report-' + id;
export class PreviewStore {
  private office = structuredClone(office);
  private threads = structuredClone(threads);
  private macros = structuredClone(macros);
  private reports = structuredClone(complaints);
  private checks = structuredClone(checks);
  private letters = new Map<string, { key: string; expires: number }>();
  private passwords = new Map<string, { salt: string; hash: Buffer }>();
  private sessions = new Map<string, { id: string; expires: number }>();
  private failures = new Map<string, { until: number; attempts: number }>();
  private replies = new Map<string, string>();
  constructor(
    private secret: string,
    private origin: string,
    album = false,
  ) {
    if (album)
      this.checks[0]!.photos.push(
        ...Array.from(
          { length: 18 },
          (_, i) => 'extra' + String(i + 1).padStart(2, '0'),
        ),
      );
  }
  private now() {
    return new Date().toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Moscow',
    });
  }
  private moveToTop(thread: Thread) {
    if (this.threads[0] === thread) return;
    this.threads = [thread, ...this.threads.filter((t) => t.id !== thread.id)];
  }
  private audit(actor: Profile, action: string) {
    const time = new Date().toLocaleString('ru-RU', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Europe/Moscow',
    });
    this.office.audit.unshift({
      time,
      actor: actor.name + ' · ' + actor.email,
      action,
    });
  }
  private expireInvitations() {
    const now = Date.now();
    for (const member of this.office.staff) {
      if (
        member.status === 'pending' &&
        (this.letters.get(member.id)?.expires ?? 0) <= now
      ) {
        member.status = 'expired';
        this.letters.delete(member.id);
      }
    }
  }
  private invalidate(id: string) {
    for (const [key, session] of this.sessions)
      if (session.id === id) this.sessions.delete(key);
  }
  logout(key: string) {
    this.sessions.delete(key);
  }
  private create(id: string) {
    const key = token();
    this.sessions.set(key, { id, expires: Date.now() + 8 * 3600000 });
    return key;
  }
  login(input: Extract<Command, { op: 'login' }>) {
    const email = string(input.email, 254).toLowerCase();
    const pass = string(input.password, 256);
    const attempts = this.failures.get(email);
    if (attempts && attempts.until > Date.now() && attempts.attempts >= 8)
      throw new Denied('Слишком много попыток. Повторите через минуту.', 429);
    const employee = this.office.staff.find(
      (m) => m.email === email && m.status === 'active',
    );
    const record = employee && this.passwords.get(employee.id);
    if (
      email === owner.email &&
      this.secret.length >= 32 &&
      timingSafeEqual(digest(pass), digest(this.secret))
    ) {
      this.failures.delete(email);
      return this.create(owner.id);
    }
    if (
      employee &&
      record &&
      timingSafeEqual(record.hash, scryptSync(pass, record.salt, 32))
    ) {
      this.failures.delete(email);
      return this.create(employee.id);
    }
    this.failures.set(
      email,
      attempts && attempts.until > Date.now()
        ? { ...attempts, attempts: attempts.attempts + 1 }
        : { attempts: 1, until: Date.now() + 60000 },
    );
    throw new Denied(deniedLogin, 401);
  }
  accept(input: Extract<Command, { op: 'accept' }>) {
    this.expireInvitations();
    const key = string(input.token);
    const staff = this.office.staff.find(
      (s) => s.status === 'pending' && this.letters.get(s.id)?.key === key,
    );
    requireThat(
      staff && this.letters.get(staff.id)!.expires > Date.now(),
      'Ссылка недействительна или срок приглашения истёк.',
      410,
    );
    const name = string(input.name, 60),
      pass = string(input.password, 256),
      salt = token();
    requireThat(
      pass.length >= 12,
      'Пароль должен содержать не менее 12 символов.',
      400,
    );
    this.passwords.set(staff.id, { salt, hash: scryptSync(pass, salt, 32) });
    staff.name = name;
    staff.status = 'active';
    this.letters.delete(staff.id);
    this.audit(staff, 'Приглашение принято');
    return this.create(staff.id);
  }
  private who(key: string): Profile {
    const session = this.sessions.get(key);
    requireThat(
      session && session.expires > Date.now(),
      'Войдите в локальный кабинет.',
      401,
    );
    if (session.id === owner.id) return owner;
    const person = this.office.staff.find(
      (s) => s.id === session.id && s.status === 'active',
    );
    requireThat(person, 'Доступ отозван.', 401);
    return {
      id: person.id,
      name: person.name,
      role: 'moderator',
      email: person.email,
      rights: person.rights,
    };
  }
  private pending(me: Profile) {
    return this.checks.filter(
      (row) =>
        row.ai &&
        row.state === 'review' &&
        me.rights.includes(row.kind) &&
        !find(this.office.accounts, row.owner).banned,
    );
  }
  private complaint(me: Profile, record: Complaint): Complaint {
    const account = find(this.office.accounts, record.owner);
    const { photo, ...fields } = record;
    return {
      ...fields,
      ...(me.role === 'admin'
        ? {}
        : {
            owner: '',
            author: account.company
              ? record.author
              : abbreviated(record.author),
            reporter: abbreviated(record.reporter),
          }),
      ...(photo && me.rights.includes('photo')
        ? { photo: reportPhoto(record.id) }
        : {}),
      banned: account.banned,
      removed: !account.offers.includes(
        offerLabel(record.title, record.listingId),
      ),
    };
  }
  view(key: string): Snapshot {
    const me = this.who(key),
      tabs = sections(me);
    const queue = this.pending(me).map((row) => ({
      ...row,
      photos: me.rights.includes('photo') ? row.photos : [],
      description: me.rights.includes('text') ? row.description : '',
    }));
    const chat = tabs.includes('chat');
    if (me.role === 'admin') this.expireInvitations();
    return structuredClone({
      me,
      ...(me.role === 'admin' ? { owner: this.office } : {}),
      queue,
      complaints: tabs.includes('reports')
        ? this.reports.map((report) => this.complaint(me, report))
        : [],
      threads: chat ? this.threads : [],
      macros: chat ? this.macros : [],
    });
  }
  photo(key: string, name: string) {
    const me = this.who(key);
    requireThat(me.rights.includes('photo'));
    if (name.startsWith('report-')) {
      requireThat(me.rights.includes('reports'));
      const report = this.reports.find((r) => reportPhoto(r.id) === name);
      requireThat(report?.photo);
      return report.photo;
    }
    requireThat(this.pending(me).some((row) => row.photos.includes(name)));
    return name;
  }
  run(key: string, cmd: Command) {
    const me = this.who(key);
    let mail: { to: string; link: string } | undefined;
    if (cmd.op === 'decision') {
      const listing = find(this.pending(me), cmd.id);
      requireThat(
        cmd.reason === '' || allowedReasons(listing.kind).includes(cmd.reason),
        'Выберите причину отклонения для этой проверки.',
        400,
      );
      listing.state = cmd.reason ? 'rejected' : 'published';
      listing.decision = cmd.reason;
      if (!cmd.reason)
        find(this.office.accounts, listing.owner).offers.push(
          offerLabel(listing.title, listing.id),
        );
      this.audit(
        me,
        '№ ' +
          cmd.id +
          (cmd.reason ? ' отклонено · ' + cmd.reason : ' одобрено'),
      );
    } else if (cmd.op === 'report') {
      requireThat(me.rights.includes('reports'));
      if (cmd.status === 'withdraw' || cmd.status === 'ban')
        requireThat(me.role === 'admin');
      const record = find(this.reports, cmd.id);
      requireThat(
        record.status === 'open' &&
          ['resolved', 'dismissed', 'withdraw', 'ban'].includes(cmd.status),
        'Жалоба уже рассмотрена или статус неизвестен.',
        409,
      );
      let action: string;
      if (cmd.status === 'withdraw' || cmd.status === 'ban') {
        const account = find(this.office.accounts, record.owner);
        const index = account.offers.indexOf(
          offerLabel(record.title, record.listingId),
        );
        requireThat(index >= 0, 'Объявление уже снято.', 409);
        if (cmd.status === 'withdraw') {
          account.offers.splice(index, 1);
          action = '· снято объявление № ' + record.listingId;
        } else {
          requireThat(!account.banned, 'Пользователь уже заблокирован.', 409);
          account.banned = true;
          action =
            '· блокировка · ' +
            account.name +
            ' · объявление № ' +
            record.listingId;
        }
        record.resolution = cmd.status;
        record.status = 'resolved';
      } else {
        record.status = cmd.status;
        action = cmd.status === 'resolved' ? 'рассмотрена' : 'отклонена';
      }
      this.audit(me, 'Жалоба № ' + record.id + ' ' + action);
    } else if (
      cmd.op === 'read' ||
      cmd.op === 'reply' ||
      cmd.op === 'close' ||
      cmd.op === 'reopen'
    ) {
      requireThat(me.rights.includes('chat'));
      const thread = find(this.threads, cmd.id);
      if (cmd.op === 'reply') {
        const text = string(cmd.text, 3000);
        // Re-check access before acknowledging a replay. Do not mark new messages read.
        const receipt =
          cmd.requestId === undefined
            ? undefined
            : me.id + ':' + string(cmd.requestId);
        const payload = digest(JSON.stringify([thread.id, text])).toString(
          'hex',
        );
        if (receipt && this.replies.has(receipt)) {
          requireThat(
            this.replies.get(receipt) === payload,
            'Номер запроса уже использован для другого сообщения.',
            409,
          );
          return { view: this.view(key) };
        }
        requireThat(!thread.closed, 'Обращение закрыто.', 409);
        Object.assign(thread, answer(thread, text, this.now()));
        this.moveToTop(thread);
        if (receipt) this.replies.set(receipt, payload);
        this.audit(me, 'Ответ на обращение № ' + thread.id);
      }
      if (cmd.op === 'close' || cmd.op === 'reopen') {
        if (thread.closed === (cmd.op === 'close'))
          return { view: this.view(key) };
        thread.closed = cmd.op === 'close';
        this.audit(
          me,
          'Обращение № ' +
            thread.id +
            (thread.closed ? ' закрыто' : ' открыто'),
        );
      }
      thread.unread = false;
    } else {
      requireThat(me.role === 'admin');
      this.expireInvitations();
      switch (cmd.op) {
        case 'incoming': {
          // The local owner can simulate a customer event for the demo inbox.
          const thread = find(this.threads, string(cmd.id));
          const text = string(cmd.text, 3000);
          thread.messages.push({ from: 'user', text, time: this.now() });
          thread.closed = false;
          thread.unread = true;
          this.moveToTop(thread);
          this.audit(
            me,
            'Тестовое сообщение клиента · обращение № ' + thread.id,
          );
          break;
        }
        case 'invite': {
          const email = string(cmd.email, 254).toLowerCase();
          requireThat(
            /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email),
            'Проверьте адрес почты.',
            400,
          );
          requireThat(
            email !== owner.email &&
              !this.office.staff.some(
                (x) =>
                  x.email === email && ['pending', 'active'].includes(x.status),
              ),
            'Сотрудник уже добавлен или приглашён.',
            409,
          );
          const member: Staff = {
            id: token().slice(0, 16),
            name: email.split('@')[0]!,
            email,
            rights: selected(cmd.rights),
            role: 'moderator',
            status: 'pending',
          };
          this.office.staff.unshift(member);
          const letter = { key: token(), expires: Date.now() + 86400000 };
          this.letters.set(member.id, letter);
          this.audit(
            me,
            'Приглашение · ' + email + ' · ' + grantNames(member.rights),
          );
          break;
        }
        case 'mail': {
          const member = find(this.office.staff, cmd.id);
          const letter = this.letters.get(cmd.id);
          requireThat(
            letter &&
              letter.expires > Date.now() &&
              member.status === 'pending',
            'Приглашение недействительно.',
            410,
          );
          mail = {
            to: member.email,
            link: this.origin + '/admin/preview#invite=' + letter.key,
          };
          break;
        }
        case 'rights':
        case 'revoke': {
          const member = find(this.office.staff, cmd.id);
          requireThat(
            member.status !== 'expired',
            'Срок приглашения истёк. Пригласите сотрудника заново.',
            410,
          );
          requireThat(
            ['pending', 'active'].includes(member.status),
            'Доступ уже отозван.',
            409,
          );
          if (cmd.op === 'rights') {
            const before = grantNames(member.rights);
            member.rights = selected(cmd.rights);
            this.audit(
              me,
              'Изменены права · ' +
                member.email +
                ' · ' +
                before +
                ' → ' +
                grantNames(member.rights),
            );
          } else {
            member.status = 'revoked';
            this.invalidate(member.id);
            this.passwords.delete(member.id);
            this.letters.delete(member.id);
            this.audit(me, 'Доступ отозван · ' + member.email);
          }
          break;
        }
        case 'account': {
          const a = find(this.office.accounts, cmd.id);
          requireThat(
            (cmd.key === 'pro' || cmd.key === 'banned') &&
              typeof cmd.enabled === 'boolean',
            'Параметры недоступны.',
            400,
          );
          if (a[cmd.key] === cmd.enabled) break;
          a[cmd.key] = cmd.enabled;
          this.audit(
            me,
            a.name +
              ' · ' +
              (cmd.key === 'banned'
                ? a.banned
                  ? 'блокировка'
                  : 'разблокировка'
                : a.pro
                  ? 'выдан PRO'
                  : 'снят PRO'),
          );
          break;
        }
        case 'macro': {
          const entry = {
            title: string(cmd.title, 65),
            text: string(cmd.text, 1200),
            id: cmd.id || token().slice(0, 10),
          };
          if (cmd.id) Object.assign(find(this.macros, cmd.id), entry);
          else this.macros.push(entry);
          this.audit(me, 'Шаблон сохранён · ' + entry.title);
          break;
        }
        case 'settings': {
          this.office.settings = {
            support: string(cmd.support),
            review: string(cmd.review, 160),
          };
          this.audit(me, 'Обновлены настройки поддержки');
          break;
        }
        case 'export':
          this.audit(me, 'Выгрузка ипотечных заявок в Excel');
          break;
        default:
          throw new Denied('Неизвестное действие');
      }
    }
    return { view: this.view(key), ...(mail ? { mail } : {}) };
  }
}
