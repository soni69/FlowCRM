import { useState } from 'react';
import type { LeadStage, LeadView } from '@crm/contracts';
import { LeadCard } from './LeadCard';
import { Input } from '../../../shared/ui';
import { leadsApi } from '../api';
import { useCreateLead } from '../hooks';
import { cn } from '../../../shared/utils/cn';

const fmt = (n: number) => new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export function StageColumn({ stage, leads, onOpen, onDropLead }: {
  stage: LeadStage; leads: LeadView[];
  onOpen: (id: number) => void;
  onDropLead: (leadId: number) => void;
}) {
  const create = useCreateLead();
  const [quick, setQuick] = useState('');
  const [over, setOver] = useState(false);
  const sum = leads.reduce((s, l) => s + (l.amount || 0), 0);

  const add = () => {
    const t = quick.trim();
    if (!t) return;
    create.mutate(
      { name: t, company: '', phone: '', email: '', source: '', amount: 0, comment: '' },
      { onSuccess: (d) => { if (stage.key !== 'new') leadsApi.setStatus(d.lead.id, stage.key); } },
    );
    setQuick('');
  };

  return (
    <section
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-lead-id')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = Number(e.dataTransfer.getData('application/x-lead-id'));
        if (id) onDropLead(id);
      }}
      className={cn(
        'flex min-h-40 min-w-60 flex-1 basis-0 flex-col rounded-xl border border-t-2 bg-surface transition-colors',
        over ? 'border-accent bg-accent-soft/40' : 'border-border',
      )}
      style={{ borderTopColor: stage.color }}
    >
      <header className="flex items-center justify-between px-3 py-2.5">
        <h3 className="text-sm font-semibold">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ backgroundColor: stage.color }} />
          {stage.name}
          {stage.outcome === 'won' && <span className="ml-1.5 text-[10px] font-normal text-faint">выиграно</span>}
          {stage.outcome === 'lost' && <span className="ml-1.5 text-[10px] font-normal text-faint">проиграно</span>}
        </h3>
        <span className="text-xs text-faint">{leads.length}{sum > 0 ? ` · ${fmt(sum)} ₽` : ''}</span>
      </header>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-2.5 pb-2">
        {leads.map((l) => <LeadCard key={l.id} lead={l} onOpen={onOpen} />)}
        {!leads.length && <p className="py-6 text-center text-xs text-faint">Пусто</p>}
      </div>
      {!stage.outcome && (
        <div className="flex gap-1.5 p-2.5 pt-1">
          <Input value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="+ Быстрый лид" className="h-8 text-xs" />
        </div>
      )}
    </section>
  );
}
