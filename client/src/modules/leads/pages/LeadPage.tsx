import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Tabs, Button, Field, Input, Textarea, Select,
  ConfirmDialog, Dropdown, DropdownItem, useToast, PageSpinner,
} from '../../../shared/ui';
import { LEAD_SOURCES } from '@crm/contracts';
import { useLead, useUpdateLead, useDeleteLead, useStages } from '../hooks';
import { AssigneeSelect } from '../../../modules/users';
import { useAuth } from '../../../modules/auth';
import { LeadComments } from '../components/LeadComments';
import { LeadTasks } from '../components/LeadTasks';
import { LeadCalls } from '../components/LeadCalls';
import { LeadFormModal } from '../components/LeadFormModal';
import { formatDateTime } from '../../../shared/utils/format';
import { ApiError } from '../../../shared/api/client';
import type { LeadEvent } from '../api';

type Tab = 'comments' | 'tasks' | 'calls' | 'history';
const TABS: { id: Tab; label: string }[] = [
  { id: 'comments', label: 'Комментарии' },
  { id: 'tasks', label: 'Задачи' },
  { id: 'calls', label: 'Звонки' },
  { id: 'history', label: 'История' },
];

function BackLink() {
  const nav = useNavigate();
  return (
    <button onClick={() => nav(-1)} className="flex items-center gap-1 text-sm text-muted hover:text-text">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M9 3L5 7l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
      Назад
    </button>
  );
}

const EVENT_LABELS: Record<string, (p: Record<string, unknown>) => string> = {
  created: () => 'Лид создан',
  field: (p) => `Изменены поля: ${(p.fields as string[])?.join(', ') ?? ''}`,
  status: (p) => `Этап: ${p.from} → ${p.to}`,
  comment: () => 'Комментарий',
  call: (p) => `Звонок ${p.direction === 'in' ? 'входящий' : 'исходящий'}, ${Math.round(Number(p.duration_sec) / 60)} мин`,
  recording: () => 'Загружена запись разговора',
};

function LeadHistory({ events }: { events: LeadEvent[] }) {
  return (
    <div className="flex flex-col gap-2.5">
      {events.map((e) => (
        <div key={e.id} className="flex items-baseline gap-2 text-sm">
          <span className="text-[11px] text-faint">{formatDateTime(e.created_at)}</span>
          <span className="font-medium">{e.actor?.name}</span>
          <span className="text-muted">{EVENT_LABELS[e.type]?.(e.payload) ?? e.type}</span>
        </div>
      ))}
      {!events.length && <p className="py-4 text-center text-xs text-faint">Событий пока нет</p>}
    </div>
  );
}

export function LeadPage() {
  const { id } = useParams();
  const leadId = Number(id);
  const nav = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const { data, isLoading } = useLead(leadId);
  const lead = data?.lead;
  const events = data?.events ?? [];
  const update = useUpdateLead(leadId);
  const del = useDeleteLead();
  const { data: stages = [] } = useStages();
  const [tab, setTab] = useState<Tab>('comments');
  const [confirmDel, setConfirmDel] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');

  useEffect(() => {
    if (lead) { setName(lead.name); setComment(lead.comment); }
  }, [lead?.id]); // eslint-disable-line

  if (isLoading) return <PageSpinner />;
  if (!lead) {
    return (
      <div className="mx-auto max-w-2xl p-4 sm:p-6">
        <div className="mb-4"><BackLink /></div>
        <p className="py-16 text-center text-muted">Лид не найден или нет доступа</p>
      </div>
    );
  }

  const editable = user?.role !== 'manager' || lead.assignee_id === user?.id || lead.creator_id === user?.id;
  const stage = stages.find((s) => s.key === lead.status);
  const patch = (d: Parameters<typeof update.mutate>[0]) =>
    update.mutate(d, { onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err') });

  const saveName = () => { const t = name.trim(); if (t && t !== lead.name) patch({ name: t }); };
  const saveComment = () => { if (comment !== lead.comment) patch({ comment }); };

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <BackLink />
        <Select
          value={lead.status}
          disabled={!editable}
          onChange={(e) => patch({ status: e.target.value })}
          className="h-8 w-44 text-xs font-medium"
          style={{ borderColor: stage?.color }}
        >
          {stages.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </Select>
        {stage?.outcome && (
          <span className="rounded px-2 py-1 text-[11px] font-semibold" style={{ background: stage.color + '22', color: stage.color }}>
            {stage.outcome === 'won' ? 'Сделка выиграна' : 'Сделка проиграна'}
          </span>
        )}
        <span className="ml-auto text-xs text-faint">#{lead.id}</span>
        <Dropdown trigger={<button className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-text"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="3" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="8" cy="13" r="1.4"/></svg></button>}>
          {editable && <DropdownItem onClick={() => setEditOpen(true)}>Редактировать</DropdownItem>}
          {user?.role !== 'manager' && <DropdownItem danger onClick={() => setConfirmDel(true)}>Удалить лида</DropdownItem>}
        </Dropdown>
      </div>

      <div className="flex flex-col gap-4 lg:flex-row">
        {/* Основной контент */}
        <div className="min-w-0 flex-1 rounded-xl border border-border bg-raised p-5">
          <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).blur()} disabled={!editable} className="mb-1 border-transparent text-base font-semibold hover:border-border focus:border-accent" />
          {lead.company && <p className="mb-2 text-sm text-muted">{lead.company}</p>}

          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} onBlur={saveComment} disabled={!editable} placeholder="Заметки по лиду: что продаём, нюансы, договорённости…" className="mb-4" />

          <Tabs tabs={TABS.map((t) => ({
            ...t,
            count: t.id === 'comments' ? lead.counts?.comments : t.id === 'tasks' ? lead.counts?.tasks : t.id === 'calls' ? lead.counts?.calls : undefined,
          }))} value={tab} onChange={setTab} />
          <div className="pt-4">
            {tab === 'comments' && <LeadComments leadId={lead.id} />}
            {tab === 'tasks' && <LeadTasks leadId={lead.id} />}
            {tab === 'calls' && <LeadCalls leadId={lead.id} phone={lead.phone} />}
            {tab === 'history' && <LeadHistory events={events} />}
          </div>
        </div>

        {/* Свойства */}
        <aside className="flex w-full shrink-0 flex-col gap-3 self-start rounded-xl border border-border bg-raised p-5 lg:w-72 xl:w-80">
          <Field label="Ответственный"><AssigneeSelect value={lead.assignee_id} onChange={(v) => editable && patch({ assignee_id: v })} /></Field>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <Field label="Компания"><Input disabled={!editable} defaultValue={lead.company} key={'c' + lead.id} onBlur={(e) => e.target.value !== lead.company && patch({ company: e.target.value })} /></Field>
            <Field label="Телефон">
              <div className="flex gap-1.5">
                <Input disabled={!editable} defaultValue={lead.phone} key={'p' + lead.id} onBlur={(e) => e.target.value !== lead.phone && patch({ phone: e.target.value })} className="font-mono" />
                {lead.phone && (
                  <a href={`tel:${lead.phone}`} title="Позвонить" className="flex shrink-0 items-center rounded-lg border border-border px-2 text-muted hover:bg-hover hover:text-accent">
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 2h3l1.5 4-2 1.5a9 9 0 0 0 3.5 3.5L11 9.5l4 1.5v3a1 1 0 0 1-1.1 1A12.5 12.5 0 0 1 2.5 3.1 1 1 0 0 1 3.5 2z" /></svg>
                  </a>
                )}
              </div>
            </Field>
            <Field label="Email"><Input disabled={!editable} defaultValue={lead.email} key={'e' + lead.id} onBlur={(e) => e.target.value !== lead.email && patch({ email: e.target.value })} /></Field>
            <Field label="Источник">
              <Input list="lead-sources" disabled={!editable} defaultValue={lead.source} key={'s' + lead.id} onBlur={(e) => e.target.value !== lead.source && patch({ source: e.target.value })} />
              <datalist id="lead-sources">{LEAD_SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
            </Field>
            <Field label="Сумма сделки, ₽"><Input inputMode="numeric" disabled={!editable} defaultValue={lead.amount || ''} key={'a' + lead.id} onBlur={(e) => Number(e.target.value) !== lead.amount && patch({ amount: Number.parseInt(e.target.value, 10) || 0 })} className="font-mono" /></Field>
          </div>
          <div className="border-t border-border pt-3 text-[11px] text-faint">
            <p>Создан: {formatDateTime(lead.created_at)}</p>
            {lead.creator && <p>Кем: {lead.creator.name}</p>}
          </div>
        </aside>
      </div>

      <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} title="Удалить лида?" body="Лид, его комментарии и журнал звонков будут удалены безвозвратно."
        onConfirm={() => { del.mutate(lead.id, { onSuccess: () => nav('/sales') }); }} />
      <LeadFormModal open={editOpen} lead={lead} onClose={() => setEditOpen(false)} />
    </div>
  );
}
