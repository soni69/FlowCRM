import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { LeadView } from '@crm/contracts';
import { useLeads, useStageByKey } from '../hooks';
import { LeadFormModal } from '../components/LeadFormModal';
import { PageSpinner, EmptyState, Button, Input, Avatar, Select } from '../../../shared/ui';
import { useUsers } from '../../users';

// Справочник контактов лидов: телефоны и почта быстрым списком,
// без переключения в воронку. Клик по строке → карточка лида.
export function LeadContactsPage() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [assignee, setAssignee] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  const { data: leads = [], isLoading } = useLeads({
    q: q || undefined,
    assignee_id: assignee ? Number(assignee) : undefined,
  });
  const { data: users = [] } = useUsers();
  const stageByKey = useStageByKey();

  if (isLoading) return <PageSpinner />;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-raised px-4 py-2.5">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: имя, компания, телефон, email…" className="h-8 w-72 text-xs" />
        <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="h-8 w-44 text-xs">
          <option value="">Все ответственные</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
        <span className="text-xs text-faint">{leads.length} контактов</span>
        <Button size="sm" className="ml-auto" onClick={() => setFormOpen(true)}>+ Лид</Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {!leads.length ? (
          <EmptyState
            title={q || assignee ? 'Ничего не найдено' : 'Контактов пока нет'}
            hint={q || assignee ? 'Попробуйте изменить фильтры' : 'Создайте лида или импортируйте из CSV на странице «Воронка»'}
            action={!(q || assignee) && <Button size="sm" onClick={() => setFormOpen(true)}>+ Создать</Button>}
          />
        ) : (
          <div className="mx-auto max-w-6xl p-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-faint">
                  <th className="py-2 pr-3 font-medium">Контакт</th>
                  <th className="py-2 pr-3 font-medium">Телефон</th>
                  <th className="py-2 pr-3 font-medium">Email</th>
                  <th className="py-2 pr-3 font-medium">Источник</th>
                  <th className="py-2 pr-3 font-medium">Этап</th>
                  <th className="py-2 font-medium">Ответственный</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l: LeadView) => {
                  const st = stageByKey(l.status);
                  return (
                    <tr key={l.id} onClick={() => nav(`/leads/${l.id}`)} className="cursor-pointer border-b border-border/60 transition-colors hover:bg-hover">
                      <td className="py-2.5 pr-3">
                        <p className="font-medium">{l.name}</p>
                        {l.company && <p className="text-xs text-muted">{l.company}</p>}
                      </td>
                      <td className="py-2.5 pr-3" onClick={(e) => e.stopPropagation()}>
                        {l.phone ? (
                          <a href={`tel:${l.phone}`} className="inline-flex items-center gap-1.5 font-mono text-xs text-accent hover:underline">
                            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 2h3l1.5 4-2 1.5a9 9 0 0 0 3.5 3.5L11 9.5l4 1.5v3a1 1 0 0 1-1.1 1A12.5 12.5 0 0 1 2.5 3.1 1 1 0 0 1 3.5 2z"/></svg>
                            {l.phone}
                          </a>
                        ) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-muted" onClick={(e) => e.stopPropagation()}>
                        {l.email ? <a href={`mailto:${l.email}`} className="hover:text-accent hover:underline">{l.email}</a> : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-muted">{l.source || '—'}</td>
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center gap-1.5 text-xs">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st?.color ?? '#888' }} />
                          {st?.name ?? l.status}
                        </span>
                      </td>
                      <td className="py-2.5">
                        {l.assignee && <span className="inline-flex items-center gap-1.5 text-xs"><Avatar name={l.assignee.name} id={l.assignee.id} size={18} />{l.assignee.name}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <LeadFormModal open={formOpen} lead={null} onClose={() => setFormOpen(false)} />
    </div>
  );
}
