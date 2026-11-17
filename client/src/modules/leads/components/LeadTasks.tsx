import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { tasksApi, useCreateTask } from '../../tasks';
import { useColumns } from '../../columns';
import { Avatar, Button, Input } from '../../../shared/ui';
import { formatDate } from '../../../shared/utils/format';
import { cn } from '../../../shared/utils/cn';

// Задачи, привязанные к лиду (создаются прямо из карточки)
export function LeadTasks({ leadId }: { leadId: number }) {
  const nav = useNavigate();
  const { data: tasks = [] } = useQuery({
    queryKey: ['tasks', { lead_id: leadId }],
    queryFn: () => tasksApi.list({ lead_id: leadId }).then((r) => r.tasks),
  });
  const create = useCreateTask();
  const { data: columns = [] } = useColumns();
  const colByKey = new Map(columns.map((c) => [c.key, c]));
  const [title, setTitle] = useState('');

  const add = () => {
    const t = title.trim();
    if (!t) return;
    create.mutate(
      { title: t, description: '', priority: 'medium', time_estimate: 0, participant_ids: [], observer_ids: [], tag_ids: [], lead_id: leadId },
      { onSuccess: () => setTitle('') },
    );
  };

  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Задачи по лиду</h3>
      <div className="flex flex-col gap-1.5">
        {tasks.map((t) => {
          const col = colByKey.get(t.status);
          return (
            <button
              key={t.id} onClick={() => nav(`/tasks/${t.id}`)}
              className="flex items-center gap-2.5 rounded-lg border border-border px-2.5 py-2 text-left text-sm transition-colors hover:bg-hover"
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: col?.color ?? '#888' }} title={col?.name ?? t.status} />
              <span className={cn('min-w-0 flex-1 truncate', t.done && 'text-muted line-through')}>{t.title}</span>
              {t.due_date && <span className="font-mono text-[11px] text-faint">{formatDate(t.due_date)}</span>}
              {t.assignee && <Avatar name={t.assignee.name} id={t.assignee.id} size={20} />}
            </button>
          );
        })}
        {!tasks.length && <p className="py-3 text-center text-xs text-faint">Задач по лиду нет — напомните себе перезвонить</p>}
      </div>
      <div className="mt-2 flex gap-2">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="+ Новая задача (например, перезвонить завтра)" className="h-8 text-xs" />
        <Button size="sm" onClick={add} disabled={!title.trim() || create.isPending}>Добавить</Button>
      </div>
    </div>
  );
}

