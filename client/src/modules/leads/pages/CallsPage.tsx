import { useNavigate } from 'react-router-dom';
import { useCalls } from '../hooks';
import { callsApi } from '../api';
import { Avatar, PageSpinner, EmptyState } from '../../../shared/ui';
import { formatDateTime } from '../../../shared/utils/format';

const fmtDur = (s: number) => {
  if (!s) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

// Общий журнал звонков по всем лидам
export function CallsPage() {
  const nav = useNavigate();
  const { data: calls = [], isLoading } = useCalls();

  if (isLoading) return <PageSpinner />;

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <h1 className="mb-4 text-lg font-semibold">Журнал звонков</h1>
      {!calls.length ? (
        <EmptyState title="Звонков пока нет" hint="Звонки появятся из карточек лидов и из мобильного приложения" />
      ) : (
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
                  <td className="px-3 py-2 text-center">
                    <span title={c.direction === 'in' ? 'Входящий' : 'Исходящий'} className={c.direction === 'in' ? 'text-accent' : 'text-muted'}>
                      {c.direction === 'in' ? '↙' : '↗'}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <p className="font-medium">{c.lead_name}</p>
                    {c.lead_company && <p className="text-xs text-muted">{c.lead_company}</p>}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted">{c.phone || '—'}</td>
                  <td className="px-3 py-2 text-xs text-muted">{formatDateTime(c.started_at)}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{fmtDur(c.duration_sec)}</td>
                  <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                    {c.recording_name
                      ? <audio controls preload="none" src={callsApi.recordingUrl(c.id)} className="h-7 w-40" />
                      : <span className="text-xs text-faint">—</span>}
                  </td>
                  <td className="px-3 py-2">{c.user && <Avatar name={c.user.name} id={c.user.id} size={20} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
