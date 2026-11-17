import { useEffect, useState } from 'react';
import type { LeadView } from '@crm/contracts';
import { LEAD_SOURCES } from '@crm/contracts';
import { Modal, Button, Input, Field, Textarea } from '../../../shared/ui';
import { useCreateLead, useUpdateLead, useStages } from '../hooks';
import { AssigneeSelect } from '../../users';

export function LeadFormModal({ open, onClose, lead }: {
  open: boolean; onClose: () => void; lead?: LeadView | null;
}) {
  const create = useCreateLead();
  const update = useUpdateLead(lead?.id ?? 0);
  const { data: stages = [] } = useStages();
  const [f, setF] = useState({ name: '', company: '', phone: '', email: '', source: '', amount: '', comment: '', assignee_id: null as number | null });

  useEffect(() => {
    if (open) {
      setF({
        name: lead?.name ?? '', company: lead?.company ?? '', phone: lead?.phone ?? '',
        email: lead?.email ?? '', source: lead?.source ?? '',
        amount: lead?.amount ? String(lead.amount) : '', comment: lead?.comment ?? '',
        assignee_id: lead?.assignee_id ?? null,
      });
    }
  }, [open, lead]);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.value });

  const pending = create.isPending || update.isPending;
  const submit = () => {
    const d = {
      name: f.name.trim(), company: f.company.trim(), phone: f.phone.trim(), email: f.email.trim(),
      source: f.source.trim(), amount: Number.parseInt(f.amount, 10) || 0, comment: f.comment,
      assignee_id: f.assignee_id,
    };
    if (!d.name) return;
    if (lead) update.mutate(d, { onSuccess: onClose });
    else create.mutate({ ...d, status: stages[0]?.key }, { onSuccess: onClose });
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div className="p-5">
        <h2 className="mb-4 text-base font-semibold">{lead ? 'Редактировать лида' : 'Новый лид'}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Имя / название *" className="sm:col-span-2">
            <Input autoFocus value={f.name} onChange={set('name')} placeholder="Иван Петров или ООО «Ромашка»" />
          </Field>
          <Field label="Компания"><Input value={f.company} onChange={set('company')} /></Field>
          <Field label="Телефон"><Input value={f.phone} onChange={set('phone')} placeholder="+7 900 000-00-00" /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Источник">
            <Input list="lead-sources" value={f.source} onChange={set('source')} />
            <datalist id="lead-sources">{LEAD_SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Сумма сделки, ₽"><Input inputMode="numeric" value={f.amount} onChange={set('amount')} placeholder="0" /></Field>
          <Field label="Ответственный">
            <AssigneeSelect value={f.assignee_id} onChange={(v) => setF({ ...f, assignee_id: v })} />
          </Field>
          <Field label="Комментарий" className="sm:col-span-2">
            <Textarea value={f.comment} onChange={set('comment')} rows={3} placeholder="Что продаём, нюансы, договорённости…" />
          </Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Отмена</Button>
          <Button onClick={submit} disabled={!f.name.trim() || pending}>{lead ? 'Сохранить' : 'Создать'}</Button>
        </div>
      </div>
    </Modal>
  );
}
