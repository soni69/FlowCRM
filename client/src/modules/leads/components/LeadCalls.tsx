import { useRef, useState } from 'react';
import { callsApi } from '../api';
import { useLeadCalls, useCallMutations } from '../hooks';
import { Avatar, Button, Input, Select } from '../../../shared/ui';
import { formatDateTime } from '../../../shared/utils/format';
import type { CallDirection } from '@crm/contracts';

const fmtDur = (s: number) => {
  if (!s) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

const DirIcon = ({ dir }: { dir: CallDirection }) => (
  <span title={dir === 'in' ? 'Входящий' : 'Исходящий'} className={dir === 'in' ? 'text-accent' : 'text-muted'}>
    {dir === 'in' ? '↙' : '↗'}
  </span>
);

// Журнал звонков лида + ручное логирование + загрузка записи разговора
export function LeadCalls({ leadId, phone }: { leadId: number; phone: string }) {
  const { data: calls = [] } = useLeadCalls(leadId);
  const mut = useCallMutations();
  const fileRef = useRef<HTMLInputElement>(null);
  const [forCall, setForCall] = useState<number | null>(null);
  const [f, setF] = useState({ direction: 'out' as CallDirection, duration: '', when: '' });
  const [formOpen, setFormOpen] = useState(false);

  const log = () => {
    const started_at = f.when ? new Date(f.when).toISOString() : new Date().toISOString();
    mut.ingest.mutate(
      { phone, direction: f.direction, duration_sec: Number.parseInt(f.duration, 10) * 60 || 0, started_at },
      { onSuccess: () => { setFormOpen(false); setF({ direction: 'out', duration: '', when: '' }); } },
    );
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Звонки</h3>
        <Button size="sm" variant="ghost" onClick={() => setFormOpen((v) => !v)}>+ Записать звонок</Button>
      </div>

      {formOpen && (
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-border p-2.5">
          <Select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value as CallDirection })} className="h-8 w-32 text-xs">
            <option value="out">Исходящий</option>
            <option value="in">Входящий</option>
          </Select>
          <Input type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} className="h-8 w-44 text-xs" />
          <Input value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} placeholder="мин" inputMode="numeric" className="h-8 w-16 text-xs" />
          <Button size="sm" onClick={log} disabled={mut.ingest.isPending}>Сохранить</Button>
        </div>
      )}

      <div className="flex flex-col gap-2">
        {calls.map((c) => (
          <div key={c.id} className="flex items-center gap-2.5 rounded-lg border border-border px-2.5 py-2 text-sm">
            <DirIcon dir={c.direction} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xs">{c.phone || '—'}</span>
                <span className="text-[11px] text-faint">{formatDateTime(c.started_at)}</span>
                <span className="font-mono text-[11px] text-faint">{fmtDur(c.duration_sec)}</span>
              </div>
              {c.recording_name && (
                <audio controls preload="none" src={callsApi.recordingUrl(c.id)} className="mt-1.5 h-8 w-full max-w-64" />
              )}
            </div>
            {c.user && <span title={c.user.name}><Avatar name={c.user.name} id={c.user.id} size={20} /></span>}
            <button
              title={c.recording_name ? 'Заменить запись' : 'Загрузить запись разговора'}
              onClick={() => { setForCall(c.id); fileRef.current?.click(); }}
              className="rounded p-1 text-faint hover:bg-hover hover:text-text"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M8 10V2M8 2L5 5M8 2l3 3M2.5 11v1.5a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V11" /></svg>
            </button>
            <button onClick={() => mut.remove.mutate(c.id)} className="rounded p-1 text-faint hover:bg-hover hover:text-danger" title="Удалить запись">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M3 4h10M6.5 4V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1M4.5 4l.7 8.5a1 1 0 0 0 1 .5h3.6a1 1 0 0 0 1-.5L11.5 4" /></svg>
            </button>
          </div>
        ))}
        {!calls.length && <p className="py-3 text-center text-xs text-faint">Звонков пока не зафиксировано</p>}
      </div>

      <input
        ref={fileRef} type="file" accept="audio/*,.3gp,.amr,.m4a" hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && forCall != null) mut.uploadRecording.mutate({ callId: forCall, file: f });
          e.target.value = '';
        }}
      />
    </div>
  );
}
