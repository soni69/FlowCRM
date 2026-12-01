import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCalls, useOrphanCalls, useOrphanMutations, useCallMutations } from '../hooks';
import { callsApi } from '../api';
import { Avatar, Button, PageSpinner, EmptyState } from '../../../shared/ui';
import { formatDateTime } from '../../../shared/utils/format';

const fmtDur = (s: number) => {
  if (!s) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

const DirIcon = ({ dir }: { dir: string }) => (
  <span title={dir === 'in' ? 'Входящий' : 'Исходящий'} className={dir === 'in' ? 'text-accent' : 'text-muted'}>
    {dir === 'in' ? '↙' : '↗'}
  </span>
);

// Расшифровка записи: текст под плеером (сворачиваемый), либо кнопка запроса
function TranscriptHint({ call, onTranscribe, busy }: {
  call: { id: number; transcription?: string | null; transcription_status?: string | null; recording_name: string | null };
  onTranscribe: (id: number) => void; busy: boolean;
}) {
  if (call.transcription) {
    return (
      <details className="mt-1 w-44 text-left">
        <summary className="cursor-pointer text-[10px] text-faint hover:text-text">текст</summary>
        <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted">{call.transcription}</p>
      </details>
    );
  }
  if (call.transcription_status === 'pending') {
    return <p className="mt-0.5 text-[10px] text-faint">расшифровка…</p>;
  }
  return (
    <button
      onClick={() => onTranscribe(call.id)} disabled={busy}
      className="mt-0.5 rounded px-1.5 py-0.5 text-[10px] text-faint hover:bg-hover hover:text-text disabled:opacity-50"
    >расшифровать</button>
  );
}

// Общий журнал звонков: по лидам и неопознанные (без лида)
export function CallsPage() {
  const [tab, setTab] = useState<'leads' | 'orphan'>('leads');
  const { data: orphans = [] } = useOrphanCalls();

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-lg font-semibold">Журнал звонков</h1>
        <div className="flex rounded-lg border border-border text-xs">
          <button
            onClick={() => setTab('leads')}
            className={`rounded-l-lg px-3 py-1.5 ${tab === 'leads' ? 'bg-accent text-white' : 'text-muted hover:bg-hover'}`}
          >По лидам</button>
          <button
            onClick={() => setTab('orphan')}
            className={`rounded-r-lg px-3 py-1.5 ${tab === 'orphan' ? 'bg-accent text-white' : 'text-muted hover:bg-hover'}`}
          >Без лида{orphans.length ? ` (${orphans.length})` : ''}</button>
        </div>
      </div>
      {tab === 'leads' ? <LeadCallsTable /> : <OrphanCallsTable />}
    </div>
  );
}

function LeadCallsTable() {
  const nav = useNavigate();
  const { data: calls = [], isLoading } = useCalls();
  const mut = useCallMutations();

  if (isLoading) return <PageSpinner />;
  if (!calls.length) {
    return <EmptyState title="Звонков пока нет" hint="Звонки появятся из карточек лидов и из мобильного приложения" />;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-raised">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-surface text-left text-xs uppercase tracking-wide text-faint">
            <th className="px-3 py-2 font-medium"></th>
            <th className="px-3 py-2 font-medium">Лид</th>
            <th className="px-3 py-2 font-medium">Телефон</th>
            <th className="px-3 py-2 font-medium">Дата</th>
            <th className="px-3 py-2 font-medium text-right">Длит.</th>
            <th className="px-3 py-2 font-medium">Запись</th>
            <th className="px-3 py-2 font-medium">Менеджер</th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={c.id} onClick={() => nav(`/leads/${c.lead_id}`)} className="cursor-pointer border-b border-border/60 transition-colors last:border-0 hover:bg-hover">
              <td className="px-3 py-2 text-center"><DirIcon dir={c.direction} /></td>
              <td className="px-3 py-2">
                <p className="font-medium">{c.lead_name}</p>
                {c.lead_company && <p className="text-xs text-muted">{c.lead_company}</p>}
              </td>
              <td className="px-3 py-2 font-mono text-xs text-muted">{c.phone || '—'}</td>
              <td className="px-3 py-2 text-xs text-muted">{formatDateTime(c.started_at)}</td>
              <td className="px-3 py-2 text-right font-mono text-xs">{fmtDur(c.duration_sec)}</td>
              <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                {c.recording_name
                  ? <><audio controls preload="none" src={callsApi.recordingUrl(c.id)} className="h-7 w-40" /><TranscriptHint call={c} onTranscribe={(id) => mut.transcribe.mutate(id)} busy={mut.transcribe.isPending} /></>
                  : <span className="text-xs text-faint">—</span>}
              </td>
              <td className="px-3 py-2">{c.user && <Avatar name={c.user.name} id={c.user.id} size={20} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Звонки без лида: можно прослушать и создать лида по номеру
function OrphanCallsTable() {
  const nav = useNavigate();
  const { data: calls = [], isLoading } = useOrphanCalls();
  const mut = useOrphanMutations();

  if (isLoading) return <PageSpinner />;
  if (!calls.length) {
    return <EmptyState title="Нет неопознанных звонков" hint="Сюда попадают звонки с номеров, которых нет в лидах" />;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-raised">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-surface text-left text-xs uppercase tracking-wide text-faint">
            <th className="px-3 py-2 font-medium"></th>
            <th className="px-3 py-2 font-medium">Телефон</th>
            <th className="px-3 py-2 font-medium">Дата</th>
            <th className="px-3 py-2 font-medium text-right">Длит.</th>
            <th className="px-3 py-2 font-medium">Запись</th>
            <th className="px-3 py-2 font-medium">Менеджер</th>
            <th className="px-3 py-2 font-medium"></th>
          </tr>
        </thead>
        <tbody>
          {calls.map((c) => (
            <tr key={c.id} className="border-b border-border/60 last:border-0">
              <td className="px-3 py-2 text-center"><DirIcon dir={c.direction} /></td>
              <td className="px-3 py-2 font-mono text-xs">{c.phone || '—'}</td>
              <td className="px-3 py-2 text-xs text-muted">{formatDateTime(c.started_at)}</td>
              <td className="px-3 py-2 text-right font-mono text-xs">{fmtDur(c.duration_sec)}</td>
              <td className="px-3 py-2">
                {c.recording_name
                  ? <><audio controls preload="none" src={callsApi.orphanRecordingUrl(c.id)} className="h-7 w-40" /><TranscriptHint call={c} onTranscribe={(id) => mut.transcribe.mutate(id)} busy={mut.transcribe.isPending} /></>
                  : <span className="text-xs text-faint">—</span>}
              </td>
              <td className="px-3 py-2">{c.user && <Avatar name={c.user.name} id={c.user.id} size={20} />}</td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm" disabled={mut.promote.isPending}
                    onClick={() => mut.promote.mutate(c.id, { onSuccess: (d) => nav(`/leads/${d.lead.id}`) })}
                  >Создать лида</Button>
                  <Button variant="ghost" size="sm" className="text-danger" onClick={() => mut.remove.mutate(c.id)}>×</Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
