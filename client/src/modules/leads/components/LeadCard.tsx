import type { LeadView } from '@crm/contracts';
import { Avatar } from '../../../shared/ui';
import { LeadStatusMenu } from './LeadStatusMenu';
import { cn } from '../../../shared/utils/cn';

const fmtAmount = (n: number) =>
  n > 0 ? new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 }).format(n) + ' ₽' : '';

function Ico({ path }: { path: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="opacity-70">
      <path d={path} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LeadCard({ lead, onOpen }: { lead: LeadView; onOpen: (id: number) => void }) {
  const c = lead.counts;
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-lead-id', String(lead.id));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpen(lead.id)}
      className="group relative cursor-pointer rounded-lg border border-border bg-raised p-3 shadow-soft transition-all hover:border-border-strong hover:shadow-md"
    >
      <div className="min-w-0">
        <p className="font-medium leading-snug">{lead.name}</p>
        {lead.company && <p className="mt-0.5 truncate text-xs text-muted">{lead.company}</p>}
        {lead.phone && (
          <a
            href={`tel:${lead.phone}`}
            onClick={(e) => e.stopPropagation()}
            className={cn('mt-1 inline-block font-mono text-[11px] text-faint hover:text-accent')}
          >
            {lead.phone}
          </a>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {lead.amount > 0 && (
            <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-hover">
              {fmtAmount(lead.amount)}
            </span>
          )}
          {lead.source && <span className="rounded bg-hover px-1.5 py-0.5 text-[10px] text-muted">{lead.source}</span>}
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] text-faint">
          {c?.tasks ? <span title="Задачи" className="inline-flex items-center gap-0.5"><Ico path="M3 8.5l3 3 7-7" />{c.tasks}</span> : null}
          {c?.comments ? <span title="Комментарии" className="inline-flex items-center gap-0.5"><Ico path="M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-4 3V4a1 1 0 0 1 1-1z" />{c.comments}</span> : null}
          {c?.calls ? <span title="Звонки" className="inline-flex items-center gap-0.5"><Ico path="M3.5 2h3l1.5 4-2 1.5a9 9 0 0 0 3.5 3.5L11 9.5l4 1.5v3a1 1 0 0 1-1.1 1A12.5 12.5 0 0 1 2.5 3.1 1 1 0 0 1 3.5 2z" />{c.calls}</span> : null}
        </div>
        <div className="flex items-center gap-1.5">
          <LeadStatusMenu leadId={lead.id} status={lead.status} />
          {lead.assignee
            ? <Avatar name={lead.assignee.name} id={lead.assignee.id} size={22} />
            : <span title="Нет ответственного" className="flex items-center justify-center rounded-full border border-dashed border-border-strong text-[10px] text-faint" style={{ width: 22, height: 22 }}>?</span>}
        </div>
      </div>
    </div>
  );
}
