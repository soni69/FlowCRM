import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { LeadComment, LeadCall, TaskView, CallDirection } from '@crm/contracts';
import { Avatar, Button, Input, Select, Textarea } from '../../../shared/ui';
import { formatDate, formatDateTime } from '../../../shared/utils/format';
import { cn } from '../../../shared/utils/cn';
import { useAuth } from '../../../modules/auth';
import { useColumns } from '../../columns';
import { tasksApi, useCreateTask, useUpdateStatus } from '../../tasks';
import { callsApi } from '../api';
import type { LeadPin } from '../api';
import {
  useLeadComments, useLeadCommentMutations, useLeadCalls, useCallMutations, useTogglePin,
} from '../hooks';

// ---------- Модель элемента ленты ----------
type FeedItem =
  | { kind: 'comment'; id: number; date: string; pinned: boolean; comment: LeadComment }
  | { kind: 'task'; id: number; date: string; pinned: boolean; task: TaskView }
  | { kind: 'call'; id: number; date: string; pinned: boolean; call: LeadCall };

const PinIcon = ({ active }: { active: boolean }) => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.5 2.5l4 4-1.5.5-1 3-3-3-3.5 3.5L8 6 5 2.5l1-1L9.5 2.5z" transform="rotate(45 8 8)" />
    <path d="M2 14l4-4" />
  </svg>
);

const fmtDur = (s: number) => {
  if (!s) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- Композер: выбираем, что добавить ----------
function Composer({ leadId, phone }: { leadId: number; phone: string }) {
  const [kind, setKind] = useState<'comment' | 'task' | 'call'>('comment');
  const commentMut = useLeadCommentMutations(leadId);
  const createTask = useCreateTask();
  const callMut = useCallMutations();

  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [call, setCall] = useState({ direction: 'out' as CallDirection, when: '', duration: '' });

  const submit = () => {
    if (kind === 'comment') {
      const b = body.trim();
      if (!b) return;
      commentMut.add.mutate(b, { onSuccess: () => setBody('') });
    } else if (kind === 'task') {
      const t = title.trim();
      if (!t) return;
      createTask.mutate(
        {
          title: t, description: '', priority: 'medium', due_date: due || null,
          lead_id: leadId, time_estimate: 0, participant_ids: [], observer_ids: [], tag_ids: [],
        },
        { onSuccess: () => { setTitle(''); setDue(''); } },
      );
    } else {
      callMut.ingest.mutate(
        {
          phone, direction: call.direction,
          duration_sec: Number.parseInt(call.duration, 10) * 60 || 0,
          started_at: call.when ? new Date(call.when).toISOString() : new Date().toISOString(),
        },
        { onSuccess: () => setCall({ direction: 'out', when: '', duration: '' }) },
      );
    }
  };

  const pending = commentMut.add.isPending || createTask.isPending || callMut.ingest.isPending;

  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <div className="mb-2.5 flex gap-1">
        {([['comment', 'Комментарий'], ['task', 'Задача'], ['call', 'Звонок']] as const).map(([k, l]) => (
          <button
            key={k} onClick={() => setKind(k)}
            className={cn(
              'rounded-md px-3 py-1 text-xs font-medium transition-colors',
              kind === k ? 'bg-accent-soft text-accent-hover' : 'text-muted hover:bg-hover hover:text-text',
            )}
          >{l}</button>
        ))}
      </div>

      {kind === 'comment' && (
        <div className="flex gap-2">
          <Textarea
            value={body} onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && submit()}
            placeholder="Комментарий по лиду… (Ctrl+Enter)"
            className="min-h-9 flex-1" rows={2}
          />
          <Button onClick={submit} disabled={!body.trim() || pending} className="self-end">Отправить</Button>
        </div>
      )}

      {kind === 'task' && (
        <div className="flex flex-wrap gap-2">
          <Input
            value={title} onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder="Что сделать? (перезвонить, отправить КП…)"
            className="h-9 min-w-0 flex-1 text-sm"
          />
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-9 w-36 text-xs" title="Срок" />
          <Button onClick={submit} disabled={!title.trim() || pending}>Поставить</Button>
        </div>
      )}

      {kind === 'call' && (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={call.direction} onChange={(e) => setCall({ ...call, direction: e.target.value as CallDirection })} className="h-9 w-32 text-xs">
            <option value="out">Исходящий</option>
            <option value="in">Входящий</option>
          </Select>
          <Input type="datetime-local" value={call.when} onChange={(e) => setCall({ ...call, when: e.target.value })} className="h-9 w-44 text-xs" />
          <Input value={call.duration} onChange={(e) => setCall({ ...call, duration: e.target.value })} placeholder="мин" inputMode="numeric" className="h-9 w-16 text-xs" title="Длительность, мин" />
          <Button onClick={submit} disabled={pending}>Записать</Button>
        </div>
      )}
    </div>
  );
}

// ---------- Элементы ленты ----------
function PinButton({ leadId, kind, itemId, pinned }: { leadId: number; kind: 'comment' | 'task' | 'call'; itemId: number; pinned: boolean }) {
  const pin = useTogglePin(leadId);
  return (
    <button
      onClick={(e) => { e.stopPropagation(); pin.mutate({ kind, item_id: itemId }); }}
      title={pinned ? 'Открепить' : 'Закрепить'}
      className={cn(
        'rounded p-1 transition-colors',
        pinned ? 'text-accent' : 'text-faint opacity-0 hover:bg-hover hover:text-text group-hover:opacity-100',
      )}
    >
      <PinIcon active={pinned} />
    </button>
  );
}

function CommentItem({ leadId, item }: { leadId: number; item: Extract<FeedItem, { kind: 'comment' }> }) {
  const { user } = useAuth();
  const mut = useLeadCommentMutations(leadId);
  const c = item.comment;
  return (
    <div className={cn('group flex gap-2.5 rounded-lg border p-3', item.pinned ? 'border-accent/40 bg-accent-soft/20' : 'border-border bg-raised')}>
      <Avatar name={c.author?.name ?? '?'} id={c.author_id} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-medium">{c.author?.name}</span>
          <span className="text-[11px] text-faint">{formatDateTime(c.created_at)}</span>
          <span className="ml-auto flex items-center gap-0.5">
            <PinButton leadId={leadId} kind="comment" itemId={c.id} pinned={item.pinned} />
            {(c.author_id === user?.id || user?.role !== 'manager') && (
              <button onClick={() => mut.remove.mutate(c.id)} className="rounded p-1 text-[11px] text-faint opacity-0 hover:text-danger group-hover:opacity-100">удалить</button>
            )}
          </span>
        </div>
        <p className="mt-0.5 whitespace-pre-wrap text-sm text-text">{c.body}</p>
      </div>
    </div>
  );
}

function TaskItem({ leadId, item }: { leadId: number; item: Extract<FeedItem, { kind: 'task' }> }) {
  const nav = useNavigate();
  const { data: columns = [] } = useColumns();
  const setStatus = useUpdateStatus();
  const t = item.task;
  const col = columns.find((c) => c.key === t.status);
  const doneKey = columns.find((c) => c.is_done)?.key;
  const openKey = columns[0]?.key;
  const done = !!col?.is_done;

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const target = done ? openKey : doneKey;
    if (target && target !== t.status) setStatus.mutate({ id: t.id, status: target });
  };

  return (
    <div
      onClick={() => nav(`/tasks/${t.id}`)}
      className={cn('group flex cursor-pointer items-center gap-2.5 rounded-lg border p-3 transition-colors hover:bg-hover', item.pinned ? 'border-accent/40 bg-accent-soft/20' : 'border-border bg-raised')}
    >
      <button
        onClick={toggle}
        title={done ? 'Вернуть в работу' : 'Отметить выполненной'}
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          done ? 'border-accent bg-accent text-white' : 'border-border-strong hover:border-accent',
        )}
      >
        {done && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6.5l2.5 2.5L10 3.5" /></svg>}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-medium', done && 'text-muted line-through')}>
          <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-wide text-faint">Задача</span>
          {t.title}
        </p>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-faint">
          <span style={{ color: col?.color }}>{col?.name ?? t.status}</span>
          {t.due_date && <span className="font-mono">до {formatDate(t.due_date)}</span>}
        </div>
      </div>
      {t.assignee && <Avatar name={t.assignee.name} id={t.assignee.id} size={22} />}
      <PinButton leadId={leadId} kind="task" itemId={t.id} pinned={item.pinned} />
    </div>
  );
}

function CallItem({ leadId, item }: { leadId: number; item: Extract<FeedItem, { kind: 'call' }> }) {
  const mut = useCallMutations();
  const fileRef = useRef<HTMLInputElement>(null);
  const c = item.call;
  return (
    <div className={cn('group rounded-lg border p-3', item.pinned ? 'border-accent/40 bg-accent-soft/20' : 'border-border bg-raised')}>
      <div className="flex items-center gap-2.5">
        <span
          title={c.direction === 'in' ? 'Входящий звонок' : 'Исходящий звонок'}
          className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm', c.direction === 'in' ? 'bg-accent-soft text-accent' : 'bg-hover text-muted')}
        >
          {c.direction === 'in' ? '↙' : '↗'}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-medium">{c.direction === 'in' ? 'Входящий звонок' : 'Исходящий звонок'}</span>
            <span className="font-mono text-[11px] text-faint">{fmtDur(c.duration_sec)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-faint">
            <span>{formatDateTime(c.started_at)}</span>
            {c.phone && <span className="font-mono">{c.phone}</span>}
            {c.user && <span>· {c.user.name}</span>}
          </div>
        </div>
        <span className="flex items-center gap-0.5">
          <PinButton leadId={leadId} kind="call" itemId={c.id} pinned={item.pinned} />
          <button
            title={c.recording_name ? 'Заменить запись' : 'Загрузить запись разговора'}
            onClick={() => fileRef.current?.click()}
            className="rounded p-1 text-faint opacity-0 hover:bg-hover hover:text-text group-hover:opacity-100"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M8 10V2M8 2L5 5M8 2l3 3M2.5 11v1.5a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V11" /></svg>
          </button>
          <button onClick={() => mut.remove.mutate(c.id)} className="rounded p-1 text-[11px] text-faint opacity-0 hover:text-danger group-hover:opacity-100" title="Удалить">✕</button>
        </span>
      </div>
      {c.recording_name && (
        <audio controls preload="none" src={callsApi.recordingUrl(c.id)} className="mt-2 h-8 w-full" />
      )}
      {c.transcription
        ? <p className="mt-1 whitespace-pre-wrap rounded-md bg-surface/60 px-2 py-1.5 text-xs text-muted">{c.transcription}</p>
        : c.recording_name && (
          c.transcription_status === 'pending'
            ? <p className="mt-1 text-xs text-faint">Расшифровывается…</p>
            : <button
                onClick={() => mut.transcribe.mutate(c.id)}
                disabled={mut.transcribe.isPending}
                className="mt-1 rounded px-2 py-0.5 text-xs text-faint hover:bg-hover hover:text-text disabled:opacity-50"
              >Расшифровать</button>
        )}
      <input
        ref={fileRef} type="file" accept="audio/*,.3gp,.amr,.m4a" hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) mut.uploadRecording.mutate({ callId: c.id, file: f });
          e.target.value = '';
        }}
      />
    </div>
  );
}

// ---------- Лента ----------
export function LeadFeed({ leadId, phone, pins }: { leadId: number; phone: string; pins: LeadPin[] }) {
  const { data: comments = [] } = useLeadComments(leadId);
  const { data: calls = [] } = useLeadCalls(leadId);
  const { data: tasks = [] } = useQuery({
    queryKey: ['tasks', { lead_id: leadId }],
    queryFn: () => tasksApi.list({ lead_id: leadId }).then((r) => r.tasks),
  });

  const pinSet = useMemo(() => new Set(pins.map((p) => `${p.kind}:${p.item_id}`)), [pins]);

  const items = useMemo<FeedItem[]>(() => {
    const all: FeedItem[] = [
      ...comments.map((c) => ({ kind: 'comment' as const, id: c.id, date: c.created_at, pinned: pinSet.has(`comment:${c.id}`), comment: c })),
      ...tasks.map((t) => ({ kind: 'task' as const, id: t.id, date: t.created_at, pinned: pinSet.has(`task:${t.id}`), task: t })),
      ...calls.map((c) => ({ kind: 'call' as const, id: c.id, date: c.started_at, pinned: pinSet.has(`call:${c.id}`), call: c })),
    ];
    // закреплённые сверху, затем по убыванию даты
    return all.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));
  }, [comments, tasks, calls, pinSet]);

  return (
    <div className="flex flex-col gap-3">
      <Composer leadId={leadId} phone={phone} />
      <div className="flex flex-col gap-2">
        {items.map((it) =>
          it.kind === 'comment' ? <CommentItem key={`c${it.id}`} leadId={leadId} item={it} />
            : it.kind === 'task' ? <TaskItem key={`t${it.id}`} leadId={leadId} item={it} />
            : <CallItem key={`k${it.id}`} leadId={leadId} item={it} />,
        )}
        {!items.length && <p className="py-8 text-center text-xs text-faint">Лента пуста — начните с комментария, задачи или звонка</p>}
      </div>
    </div>
  );
}
