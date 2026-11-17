import { useState } from 'react';
import { Modal, Button, Input, Select, Field } from '../../../shared/ui';
import { useStages, useStageMutations } from '../hooks';
import { cn } from '../../../shared/utils/cn';

// Управление этапами воронки: добавить, переименовать, перекрасить, исход, удалить
export function StagesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: stages = [] } = useStages();
  const mut = useStageMutations();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#5e6ad2');

  const move = (i: number, dir: -1 | 1) => {
    const ids = stages.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    mut.reorder.mutate(ids);
  };

  return (
    <Modal open={open} onClose={onClose} className="max-w-xl">
      <div className="p-5">
        <h2 className="mb-4 text-base font-semibold">Этапы воронки</h2>
        <div className="flex flex-col gap-2">
          {stages.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2 rounded-lg border border-border p-2">
              <input
                type="color" value={s.color} title="Цвет этапа"
                onChange={(e) => mut.update.mutate({ id: s.id, color: e.target.value })}
                className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent"
              />
              <Input
                defaultValue={s.name} key={s.id + s.name}
                onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && mut.update.mutate({ id: s.id, name: e.target.value.trim() })}
                className="h-8 flex-1 text-sm"
              />
              <Select
                value={s.outcome ?? ''}
                onChange={(e) => mut.update.mutate({ id: s.id, outcome: (e.target.value || null) as 'won' | 'lost' | null })}
                className="h-8 w-32 text-xs"
                title="Исход этапа"
              >
                <option value="">рабочий</option>
                <option value="won">успех</option>
                <option value="lost">отказ</option>
              </Select>
              <div className="flex flex-col">
                <button onClick={() => move(i, -1)} disabled={i === 0} className={cn('text-[10px] leading-none', i === 0 ? 'text-faint' : 'text-muted hover:text-text')}>▲</button>
                <button onClick={() => move(i, 1)} disabled={i === stages.length - 1} className={cn('text-[10px] leading-none', i === stages.length - 1 ? 'text-faint' : 'text-muted hover:text-text')}>▼</button>
              </div>
              <button
                onClick={() => mut.remove.mutate(s.id)}
                className="rounded p-1 text-faint hover:bg-hover hover:text-danger" title="Удалить этап"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M3 4h10M6.5 4V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1M4.5 4l.7 8.5a1 1 0 0 0 1 .5h3.6a1 1 0 0 0 1-.5L11.5 4" /></svg>
              </button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-end gap-2 border-t border-border pt-4">
          <Field label="Новый этап" className="flex-1">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название этапа" />
          </Field>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-border bg-transparent" title="Цвет" />
          <Button
            onClick={() => { if (name.trim()) { mut.create.mutate({ name: name.trim(), color }); setName(''); } }}
            disabled={!name.trim() || mut.create.isPending}
          >Добавить</Button>
        </div>
      </div>
    </Modal>
  );
}
