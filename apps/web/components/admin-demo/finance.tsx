import { useState } from 'react';
import { Download, ChevronRight } from 'lucide-react';
import { type Desk, currency } from './model';
import { mortgageWorkbook } from './workbook';
import { SearchBox, Avatar, Empty } from './common';
export function Finance({ tab, view, open, busy, run }: Desk) {
  const [query, search] = useState(''),
    [group, filter] = useState('Все');
  const leads = tab === 'leads',
    o = view.owner!;
  const matches = (a: { name: string; id: string }) =>
    (a.name + ' ' + a.id).toLowerCase().includes(query.trim().toLowerCase());
  const loans = o.loans.filter(
    (a) => matches(a) && (group === 'Все' || a.status === group),
  );
  const rows = leads
    ? loans
    : o.payments.filter(
        (a) => matches(a) && (group === 'Все' || a.type === group),
      );
  const options = leads
    ? ['Все', 'Новая', 'В работе', 'Обработана']
    : ['Все', 'Подписка PRO', 'Поднятие объявления'];
  const download = async () => {
    if (!loans.length || !(await run({ op: 'export', id: 'mortgages' })))
      return;
    const file = URL.createObjectURL(
      new Blob([mortgageWorkbook(loans)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    const link = document.createElement('a');
    link.href = file;
    link.download = 'raui-mortgages.xlsx';
    link.click();
    setTimeout(() => URL.revokeObjectURL(file), 10000);
  };
  return (
    <>
      <div className="rd-heading">
        <h1>{leads ? 'Ипотечные заявки' : 'Платежи и подписки'}</h1>
        {leads && (
          <button
            className="rd-primary"
            disabled={busy || !loans.length}
            onClick={download}
          >
            <Download size={17} />
            Выгрузить в Excel
          </button>
        )}
      </div>
      <div className="rd-tabs">
        {options.map((t) => (
          <button key={t} aria-pressed={t === group} onClick={() => filter(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="rd-card">
        <SearchBox
          value={query}
          onChange={search}
          label="Поиск по имени или номеру"
        />
        {rows.map((a) => (
          <button
            key={a.id}
            onClick={() => open(leads ? 'loan' : 'payment', a.id)}
            className="rd-item"
          >
            <Avatar name={a.name} />
            <span className="rd-column">
              <b>{a.name}</b>
              <small>
                {'city' in a ? a.city : a.type} · № {a.id} · {a.date}
              </small>
            </span>
            <span className="rd-spacer" />
            <b>{currency(a.amount)}</b>
            <span
              className={
                'rd-badge ' +
                (['Оплачен', 'Обработана'].includes(a.status)
                  ? 'rd-green'
                  : 'rd-blue')
              }
            >
              {a.status}
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {!rows.length && <Empty>Нет записей по заданному фильтру</Empty>}
      </div>
    </>
  );
}
export function FinanceDetails({
  view,
  id,
  panel,
}: Desk & { panel: 'payment' | 'loan'; id: string }) {
  const row = (
    panel === 'payment' ? view.owner?.payments : view.owner?.loans
  )?.find((r) => r.id === id);
  if (!row) return null;
  return (
    <div className="rd-stack">
      <h2>{row.name}</h2>
      <p>
        № {row.id} · {row.date} · {row.status}
      </p>
      <h2>{currency(row.amount)}</h2>
      {'city' in row ? (
        <>
          <p>
            {row.city} · {row.phone}
          </p>
          <p>
            Ставка {row.rate}% · Срок {row.term} лет
          </p>
        </>
      ) : (
        <p>{row.type}</p>
      )}
      <small>Тестовая запись · Данные остаются на стенде</small>
    </div>
  );
}
