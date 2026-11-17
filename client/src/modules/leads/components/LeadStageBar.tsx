import type { LeadStage } from '@crm/contracts';
import { cn } from '../../../shared/utils/cn';

// Прогресс-бар этапов воронки (как в Bitrix24):
// пройденные и текущий — залиты своим цветом, будущие — контурные.
// Клик по этапу переводит лида, если есть права.
export function LeadStageBar({ stages, current, editable, onSelect }: {
  stages: LeadStage[];
  current: string;
  editable: boolean;
  onSelect: (key: string) => void;
}) {
  const idx = stages.findIndex((s) => s.key === current);
  return (
    <div className="mb-4 flex items-center gap-1 overflow-x-auto pb-1.5 pt-0.5">
      {stages.map((s, i) => {
        const reached = idx >= 0 && i <= idx;
        const isCur = i === idx;
        return (
          <button
            key={s.key}
            type="button"
            disabled={!editable}
            onClick={() => !isCur && onSelect(s.key)}
            title={
              s.outcome === 'won' ? `${s.name} — успешное завершение`
                : s.outcome === 'lost' ? `${s.name} — отказ`
                : s.name
            }
            className={cn(
              'whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all',
              reached ? 'text-white' : 'border bg-raised text-muted',
              editable && !reached && 'hover:text-text hover:brightness-95',
              !editable && 'cursor-default',
            )}
            style={{
              ...(reached ? { backgroundColor: s.color } : { borderColor: s.color + '66' }),
              ...(isCur ? { boxShadow: `0 0 0 2px var(--bg), 0 0 0 4px ${s.color}` } : {}),
            }}
          >
            {s.outcome === 'won' && isCur ? '✓ ' : s.outcome === 'lost' && isCur ? '✕ ' : ''}{s.name}
          </button>
        );
      })}
    </div>
  );
}
