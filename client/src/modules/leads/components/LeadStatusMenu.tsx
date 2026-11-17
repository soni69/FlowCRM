import { Dropdown, DropdownItem } from '../../../shared/ui';
import { useStages, useSetLeadStatus, useStageByKey } from '../hooks';

// Маленький значок этапа на карточке — клик открывает меню перевода
export function LeadStatusMenu({ leadId, status }: { leadId: number; status: string }) {
  const { data: stages = [] } = useStages();
  const byKey = useStageByKey();
  const setStatus = useSetLeadStatus();
  const cur = byKey(status);

  return (
    <Dropdown
      align="right"
      trigger={
        <button
          onClick={(e) => e.stopPropagation()}
          title={cur ? `Этап: ${cur.name}` : status}
          className="inline-block h-3.5 w-3.5 rounded-full border border-black/10 transition-transform hover:scale-125"
          style={{ backgroundColor: cur?.color ?? '#888' }}
        />
      }
    >
      <div onClick={(e) => e.stopPropagation()}>
        {stages.map((s) => (
          <DropdownItem key={s.key} onClick={() => setStatus.mutate({ id: leadId, status: s.key })}>
            <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
            {s.name}{s.key === status ? ' ✓' : ''}
          </DropdownItem>
        ))}
      </div>
    </Dropdown>
  );
}
