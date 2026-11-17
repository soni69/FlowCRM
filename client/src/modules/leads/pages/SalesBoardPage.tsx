import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LeadView } from '@crm/contracts';
import { useLeads, useStages, useSetLeadStatus, useStageByKey } from '../hooks';
import { StageColumn } from '../components/StageColumn';
import { LeadCard } from '../components/LeadCard';
import { LeadFormModal } from '../components/LeadFormModal';
import { StagesModal } from '../components/StagesModal';
import { LeadsTransferButtons } from '../components/LeadsTransferButtons';
import { PageSpinner, EmptyState, Button, Tabs, Input, Avatar, Select } from '../../../shared/ui';
import { useUsers } from '../../users';
import { formatDateTime } from '../../../shared/utils/format';
import { cn } from '../../../shared/utils/cn';

type View = 'board' | 'list';
const fmt = (n: number) => new Intl.NumberFormat('ru-RU').format(n);

export function SalesBoardPage() {
  const nav = useNavigate();
  const [view, setView] = useState<View>('board');
  const [colTab, setColTab] = useState<string>('');
  const [stagesOpen, setStagesOpen] = useState(false);
  const [leadForm, setLeadForm] = useState<{ open: boolean; lead: LeadView | null }>({ open: false, lead: null });
  const [q, setQ] = useState('');
  const [assignee, setAssignee] = useState('');

  const { data: leads = [], isLoading } = useLeads({
    q: q || undefined,
    assignee_id: assignee ? Number(assignee) : undefined,
  });
  const { data: stages = [] } = useStages();
  const stageByKey = useStageByKey();
  const setStatus = useSetLeadStatus();
  const { data: users = [] } = useUsers();
  const openLead = (id: number) => nav(`/leads/${id}`);

  const byStage = useMemo(() => {
    const m = new Map(stages.map((s) => [s.key, [] as LeadView[]]));
    const rest: LeadView[] = [];
    for (const l of leads) {
      const bucket = m.get(l.status);
      if (bucket) bucket.push(l); else rest.push(l);
    }
    if (rest.length) m.set('__other__', rest);
    return m;
  }, [leads, stages]);

  const tabKey = colTab || stages[0]?.key || '';
  const totals = useMemo(() => ({
    count: leads.length,
    amount: leads.filter((l) => stageByKey(l.status)?.outcome !== 'lost').reduce((s, l) => s + l.amount, 0),
  }), [leads, stageByKey]);

  if (isLoading) return <PageSpinner />;

  return (
    <div className="flex h-full flex-col">
      {/* Панель: поиск + фильтр + вид + действия */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-raised px-4 py-2.5">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: имя, компания, телефон…" className="h-8 w-64 text-xs" />
        <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="h-8 w-44 text-xs">
          <option value="">Все ответственные</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
        <span className="text-xs text-faint">{totals.count} лидов · {fmt(totals.amount)} ₽</span>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={() => setStagesOpen(true)} className="rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-hover" title="Настроить этапы воронки">
            Этапы
          </button>
          <div className="flex rounded-lg border border-border p-0.5">
            {([['board', 'Воронка'], ['list', 'Список']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setView(v)} className={cn('rounded-md px-2.5 py-1 text-xs font-medium', view === v ? 'bg-hover text-text' : 'text-muted')}>{l}</button>
            ))}
          </div>
          <LeadsTransferButtons />
          <Button size="sm" onClick={() => setLeadForm({ open: true, lead: null })}>+ Лид</Button>
        </div>
      </div>

      {/* Мобильные табы этапов */}
      {view === 'board' && (
        <div className="border-b border-border px-2 sm:hidden">
          <Tabs tabs={stages.map((s) => ({ id: s.key, label: s.name, count: byStage.get(s.key)?.length }))} value={tabKey} onChange={setColTab} />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {leads.length === 0 ? (
          <EmptyState title={q || assignee ? 'Ничего не найдено' : 'Лидов пока нет'} hint={q || assignee ? 'Попробуйте изменить фильтры' : 'Создайте первого лида или импортируйте из CSV'} action={!(q || assignee) && <Button size="sm" onClick={() => setLeadForm({ open: true, lead: null })}>+ Создать</Button>} />
        ) : view === 'board' ? (
          <>
            <div className="hidden h-full gap-3 overflow-x-auto p-4 sm:flex">
              {stages.map((s) => (
                <StageColumn key={s.key} stage={s} leads={byStage.get(s.key) ?? []} onOpen={openLead} onDropLead={(id) => setStatus.mutate({ id, status: s.key })} />
              ))}
            </div>
            <div className="flex flex-col gap-2 p-3 sm:hidden">
              {(byStage.get(tabKey) ?? []).map((l) => <LeadCard key={l.id} lead={l} onOpen={openLead} />)}
              {!(byStage.get(tabKey) ?? []).length && <p className="py-8 text-center text-xs text-faint">Пусто</p>}
            </div>
          </>
        ) : (
          <div className="mx-auto max-w-6xl p-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-faint">
                  <th className="py-2 pr-3 font-medium">Лид</th>
                  <th className="py-2 pr-3 font-medium">Телефон</th>
                  <th className="py-2 pr-3 font-medium">Этап</th>
                  <th className="py-2 pr-3 font-medium text-right">Сумма</th>
                  <th className="py-2 pr-3 font-medium">Ответственный</th>
                  <th className="py-2 font-medium">Обновлён</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => {
                  const st = stageByKey(l.status);
                  return (
                    <tr key={l.id} onClick={() => openLead(l.id)} className="cursor-pointer border-b border-border/60 transition-colors hover:bg-hover">
                      <td className="py-2 pr-3">
                        <p className="font-medium">{l.name}</p>
                        {l.company && <p className="text-xs text-muted">{l.company}</p>}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-muted">{l.phone || '—'}</td>
                      <td className="py-2 pr-3">
                        <span className="inline-flex items-center gap-1.5 text-xs">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st?.color ?? '#888' }} />
                          {st?.name ?? l.status}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-xs">{l.amount ? `${fmt(l.amount)} ₽` : '—'}</td>
                      <td className="py-2 pr-3">{l.assignee && <span className="inline-flex items-center gap-1.5 text-xs"><Avatar name={l.assignee.name} id={l.assignee.id} size={18} />{l.assignee.name}</span>}</td>
                      <td className="py-2 text-xs text-faint">{formatDateTime(l.updated_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <StagesModal open={stagesOpen} onClose={() => setStagesOpen(false)} />
      <LeadFormModal open={leadForm.open} lead={leadForm.lead} onClose={() => setLeadForm({ open: false, lead: null })} />
    </div>
  );
}
