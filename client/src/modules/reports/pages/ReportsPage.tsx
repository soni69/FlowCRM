import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { reportsApi } from '../api';
import { PageSpinner, Field, Badge, Button, DatePicker, Select, Input, Modal, ModalHeader, EmptyState, useToast } from '../../../shared/ui';
import { formatDate, formatMinutes } from '../../../shared/utils/format';
import { useCan } from '../../roles';
import { useUsers } from '../../users';
import { useStages } from '../../leads';
import { useColumns } from '../../columns';
import { useTags } from '../../tags';
import { cn } from '../../../shared/utils/cn';
import { ApiError } from '../../../shared/api/client';
import type {
  ReportConfig, ReportGroup, ReportWidget,
  SalesPeriodRow, SalesStageRow, SalesUserRow,
} from '@crm/contracts';

const PERIODS = [
  { id: '7d', label: '7 дней', days: 7 },
  { id: '30d', label: '30 дней', days: 30 },
  { id: '90d', label: '90 дней', days: 90 },
  { id: 'year', label: 'Год', days: 365 },
  { id: 'all', label: 'Всё время', days: 0 },
] as const;

const WIDGETS: { id: ReportWidget; label: string }[] = [
  { id: 'sales', label: 'Продажи' },
  { id: 'tasks', label: 'Задачи' },
  { id: 'calls', label: 'Звонки' },
  { id: 'time', label: 'Время' },
  { id: 'overdue', label: 'Просрочки' },
];

const GROUPS: { id: ReportGroup; label: string }[] = [
  { id: 'stage', label: 'По этапам воронки' },
  { id: 'user', label: 'По сотрудникам' },
  { id: 'period', label: 'По неделям/месяцам' },
];

type Filters = {
  period: string; from: string; to: string;
  users: number[]; stage: string; status: string; source: string;
  tag_id: number | null; group: ReportGroup; widgets: ReportWidget[];
};

const dstr = (d: Date) => d.toISOString().slice(0, 10);
const money = (n: number) => `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n)} ₽`;

const defaultFilters = (): Filters => ({
  period: '30d',
  from: dstr(new Date(Date.now() - 29 * 864e5)),
  to: dstr(new Date()),
  users: [], stage: '', status: '', source: '', tag_id: null,
  group: 'stage', widgets: ['sales', 'tasks', 'calls', 'time', 'overdue'],
});

const chip = (on: boolean) =>
  cn(
    'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
    on ? 'border-accent bg-accent-soft text-accent' : 'border-border text-dim hover:text-ink',
  );

function Card({ label, value, sub, accent }: { label: string; value: string | number; sub?: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-border bg-raised p-4">
      <div className="text-xs text-dim">{label}</div>
      <div className={cn('mt-1 text-2xl font-bold', accent)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-dim">{sub}</div>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/50 py-1.5 text-sm last:border-0">
      {children}
    </div>
  );
}

export function ReportsPage() {
  const can = useCan();
  const teamWide = can('report.team');
  const toast = useToast();
  const qc = useQueryClient();

  const [f, setF] = useState<Filters>(defaultFilters);
  const [presetId, setPresetId] = useState<number | ''>('');
  const [saveOpen, setSaveOpen] = useState(false);
  const [presetName, setPresetName] = useState('');

  const { data: users = [] } = useUsers();
  const { data: stages = [] } = useStages();
  const { data: columns = [] } = useColumns();
  const { data: tags = [] } = useTags();

  const queryParams = {
    from: f.from, to: f.to,
    users: teamWide && f.users.length ? f.users.join(',') : undefined,
    stage: f.stage || undefined, status: f.status || undefined,
    source: f.source || undefined, tag_id: f.tag_id ?? undefined,
    group: f.group,
  };
  const { data, isLoading } = useQuery({
    queryKey: ['report', queryParams],
    queryFn: () => reportsApi.overview(queryParams),
  });
  const { data: presets = [] } = useQuery({
    queryKey: ['report-presets'],
    queryFn: () => reportsApi.presets().then((r) => r.presets),
  });

  const savePreset = useMutation({
    mutationFn: ({ name, config }: { name: string; config: ReportConfig }) => reportsApi.savePreset(name, config),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['report-presets'] });
      setPresetId(r.preset.id);
      setSaveOpen(false);
      toast('Пресет сохранён');
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err'),
  });
  const deletePreset = useMutation({
    mutationFn: (id: number) => reportsApi.deletePreset(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['report-presets'] });
      setPresetId('');
      toast('Пресет удалён');
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err'),
  });

  const set = (patch: Partial<Filters>) => { setF((v) => ({ ...v, ...patch })); setPresetId(''); };

  const setPeriod = (id: string) => {
    if (id === 'custom') { set({ period: 'custom' }); return; }
    const p = PERIODS.find((x) => x.id === id);
    if (!p) return;
    set(id === 'all'
      ? { period: 'all', from: '', to: '' }
      : { period: id, from: dstr(new Date(Date.now() - (p.days - 1) * 864e5)), to: dstr(new Date()) });
  };

  const applyPreset = (id: number | '') => {
    const p = presets.find((x) => x.id === id);
    if (!p) { setPresetId(id); return; }
    const c = p.config;
    const days = PERIODS.find((x) => x.id === c.period)?.days;
    const range = c.period === 'all' ? { from: '', to: '' }
      : c.period === 'custom' ? { from: c.from ?? f.from, to: c.to ?? f.to }
      : days ? { from: dstr(new Date(Date.now() - (days - 1) * 864e5)), to: dstr(new Date()) }
      : {};
    setF((v) => ({
      ...v,
      period: c.period ?? 'custom',
      ...range,
      users: c.users ?? [], stage: c.stage ?? '', status: c.status ?? '',
      source: c.source ?? '', tag_id: c.tag_id ?? null,
      group: c.group ?? 'stage', widgets: c.widgets ?? v.widgets,
    }));
    setPresetId(id);
  };

  const toggleUser = (id: number) =>
    set({ users: f.users.includes(id) ? f.users.filter((x) => x !== id) : [...f.users, id] });
  const toggleWidget = (id: ReportWidget) =>
    set({ widgets: f.widgets.includes(id) ? f.widgets.filter((x) => x !== id) : [...f.widgets, id] });
  const has = (w: ReportWidget) => f.widgets.includes(w);

  const isStageRow = (r: unknown): r is SalesStageRow => f.group === 'stage';
  const isUserRow = (r: unknown): r is SalesUserRow => f.group === 'user';
  const isPeriodRow = (r: unknown): r is SalesPeriodRow => f.group === 'period';

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">Отчёты</h1>
        {!teamWide && <Badge tone="amber">только ваши данные</Badge>}
        <div className="ml-auto flex flex-wrap gap-1">
          {WIDGETS.map((w) => (
            <button key={w.id} type="button" className={chip(has(w.id))} onClick={() => toggleWidget(w.id)}>
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {/* Фильтры */}
      <div className="mb-5 rounded-xl border border-border bg-raised p-3">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <Field label="Период">
            <div className="flex flex-wrap gap-1">
              {PERIODS.map((p) => (
                <button key={p.id} type="button" className={chip(f.period === p.id)} onClick={() => setPeriod(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="С">
            <DatePicker value={f.from} onChange={(v) => set({ period: 'custom', from: v ?? '' })} />
          </Field>
          <Field label="По">
            <DatePicker value={f.to} onChange={(v) => set({ period: 'custom', to: v ?? '' })} />
          </Field>
          <Field label="Этап воронки">
            <Select value={f.stage} onChange={(e) => set({ stage: e.target.value })} className="w-40">
              <option value="">Все этапы</option>
              {stages.map((s) => <option key={s.id} value={s.key}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Статус задачи">
            <Select value={f.status} onChange={(e) => set({ status: e.target.value })} className="w-40">
              <option value="">Все статусы</option>
              {columns.map((c) => <option key={c.id} value={c.key}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Источник лида">
            <Select value={f.source} onChange={(e) => set({ source: e.target.value })} className="w-40">
              <option value="">Все источники</option>
              {(data?.sources ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="Тег задачи">
            <Select value={f.tag_id ?? ''} onChange={(e) => set({ tag_id: e.target.value ? Number(e.target.value) : null })} className="w-36">
              <option value="">Все теги</option>
              {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Группировка продаж">
            <Select value={f.group} onChange={(e) => set({ group: e.target.value as ReportGroup })} className="w-44">
              {GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </Select>
          </Field>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/50 pt-2.5">
          {teamWide && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-xs text-dim">Сотрудники:</span>
              {users.map((u) => (
                <button key={u.id} type="button" className={chip(f.users.includes(u.id))} onClick={() => toggleUser(u.id)}>
                  {u.name}
                </button>
              ))}
            </div>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <Select
              value={presetId}
              onChange={(e) => applyPreset(e.target.value ? Number(e.target.value) : '')}
              className="w-44"
            >
              <option value="">Пресет не выбран</option>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Button size="sm" variant="ghost" onClick={() => { setPresetName(''); setSaveOpen(true); }}>
              Сохранить
            </Button>
            {presetId !== '' && (
              <Button size="sm" variant="ghost" onClick={() => deletePreset.mutate(presetId)}>
                Удалить
              </Button>
            )}
          </div>
        </div>
      </div>

      {isLoading || !data ? <PageSpinner /> : (
        <>
          {has('sales') && (
            <Section title="Продажи">
              <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card label="Лидов" value={data.sales.totals.leads} sub={`на ${money(data.sales.totals.amount)}`} />
                <Card label="Успешных" value={data.sales.totals.won} sub={money(data.sales.totals.won_amount)} accent="text-green-500" />
                <Card label="Отказов" value={data.sales.totals.lost} sub={money(data.sales.totals.lost_amount)} accent="text-red-400" />
                <Card
                  label="Конверсия"
                  value={data.sales.totals.conversion == null ? '—' : `${data.sales.totals.conversion}%`}
                  sub="успех из закрытых"
                />
              </div>
              <div className="rounded-xl border border-border bg-raised p-4">
                {data.sales.rows.length === 0 && <EmptyState title="Нет данных" />}
                {data.sales.rows.map((r, i) => {
                  if (isStageRow(r)) {
                    const st = r as SalesStageRow;
                    return (
                      <Row key={st.key}>
                        <span className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: st.color }} />
                          {st.name}
                          {st.outcome && <Badge tone={st.outcome === 'won' ? 'green' : 'red'}>{st.outcome === 'won' ? 'успех' : 'отказ'}</Badge>}
                        </span>
                        <span className="text-dim">{st.count} · {money(st.amount)}</span>
                      </Row>
                    );
                  }
                  if (isUserRow(r)) {
                    const u = r as SalesUserRow;
                    return (
                      <Row key={u.user_id ?? `u${i}`}>
                        <span>{u.name}</span>
                        <span className="text-dim">
                          {u.count} · {money(u.amount)}
                          {u.won > 0 && <span className="text-green-500"> · {u.won} ✓ {money(u.won_amount)}</span>}
                        </span>
                      </Row>
                    );
                  }
                  const pr = r as SalesPeriodRow;
                  return (
                    <Row key={pr.period}>
                      <span>{pr.period}</span>
                      <span className="text-dim">{pr.count} · {money(pr.amount)}</span>
                    </Row>
                  );
                })}
              </div>
            </Section>
          )}

          {has('tasks') && (
            <Section title="Задачи">
              <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card label="Всего задач" value={data.tasks.totals.total} />
                <Card label="В работе" value={data.tasks.totals.in_progress} accent="text-accent" />
                <Card label="Выполнено" value={data.tasks.totals.done} accent="text-green-500" />
                <Card label="Просрочено" value={data.tasks.totals.overdue} accent="text-red-400" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-raised p-4">
                  <div className="mb-2 text-xs font-medium text-dim">По статусам</div>
                  {data.tasks.by_status.map((s) => (
                    <Row key={s.key}>
                      <span className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                        {s.name}
                      </span>
                      <span className="text-dim">{s.count}</span>
                    </Row>
                  ))}
                </div>
                <div className="rounded-xl border border-border bg-raised p-4">
                  <div className="mb-2 text-xs font-medium text-dim">Выполнено за период — по людям</div>
                  {data.tasks.by_user.length === 0 && <EmptyState title="Нет данных" />}
                  {data.tasks.by_user.map((u) => (
                    <Row key={u.user_id}>
                      <span>{u.name}</span>
                      <span className="text-dim">{u.done_count}</span>
                    </Row>
                  ))}
                </div>
              </div>
            </Section>
          )}

          {has('calls') && (
            <Section title="Звонки">
              <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card label="Звонков" value={data.calls.totals.count} />
                <Card label="Длительность" value={formatMinutes(Math.round(data.calls.totals.seconds / 60))} />
              </div>
              <div className="rounded-xl border border-border bg-raised p-4">
                {data.calls.by_user.length === 0 && <EmptyState title="Нет данных" />}
                {data.calls.by_user.map((u, i) => (
                  <Row key={u.user_id ?? `c${i}`}>
                    <span>{u.name}</span>
                    <span className="text-dim">
                      {u.count} шт · {formatMinutes(Math.round(u.seconds / 60))}
                      <span className="text-dim/70"> (вх. {u.in_count} / исх. {u.out_count})</span>
                    </span>
                  </Row>
                ))}
              </div>
            </Section>
          )}

          {has('time') && (
            <Section title="Время по людям">
              <div className="rounded-xl border border-border bg-raised p-4">
                {data.time.by_user.length === 0 && <EmptyState title="Нет данных" />}
                {data.time.by_user.map((u) => (
                  <Row key={u.user_id}>
                    <span>{u.name}</span>
                    <span className="text-dim">{formatMinutes(u.minutes)}</span>
                  </Row>
                ))}
              </div>
            </Section>
          )}

          {has('overdue') && (
            <Section title="Просроченные задачи">
              <div className="rounded-xl border border-border bg-raised p-4">
                {data.tasks.overdue.length === 0 && <EmptyState title="Просрочек нет" />}
                {data.tasks.overdue.map((t) => (
                  <Row key={t.task_id}>
                    <Link to={`/tasks/${t.task_id}`} className="hover:text-accent">{t.title}</Link>
                    <span className="text-dim">
                      {formatDate(t.due_date)}{t.assignee_name ? ` · ${t.assignee_name}` : ''}
                    </span>
                  </Row>
                ))}
              </div>
            </Section>
          )}
        </>
      )}

      <Modal open={saveOpen} onClose={() => setSaveOpen(false)}>
        <ModalHeader title="Сохранить пресет" onClose={() => setSaveOpen(false)} />
        <form
          className="flex flex-col gap-3 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!presetName.trim()) return;
            savePreset.mutate({ name: presetName.trim(), config: { ...f, users: f.users, tag_id: f.tag_id } });
          }}
        >
          <Field label="Название">
            <Input autoFocus value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Например: Продажи за месяц" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setSaveOpen(false)}>Отмена</Button>
            <Button type="submit" disabled={savePreset.isPending}>Сохранить</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
