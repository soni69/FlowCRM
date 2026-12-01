import { httpError } from '../../core/errors.js';
import { notify } from '../notifications/index.js';
import {
  getLead, attachView, listLeads, createLeadRow, updateLeadRow, deleteLeadRow,
  stageByKey, firstStageKey, findLeadByPhone, recordLeadEvent, createCallRow,
  createOrphanCall, getOrphanCall, deleteOrphanCall, setCallRecording, attachOrphansToLead, normPhone, q, tx,
} from './repo.js';

const userExists = (id) => !!q.get('SELECT 1 FROM users WHERE id = ?', id);

// Видимость: admin/lead — все лиды; manager — только свои (ответственный или создатель)
export function mustSeeLead(user, id) {
  const lead = getLead(id);
  if (!lead) throw httpError(404, 'Лид не найден');
  if (user.role === 'manager' && lead.assignee_id !== user.id && lead.creator_id !== user.id) {
    throw httpError(404, 'Лид не найден');
  }
  return lead;
}

export const canEditLead = (user, lead) =>
  user.role !== 'manager' || lead.assignee_id === user.id || lead.creator_id === user.id;

export function createLead(user, data) {
  // Частый кейс: номер вбили в имя, телефон пуст — считаем имя телефоном
  if (!normPhone(data.phone) && normPhone(data.name).length >= 5) {
    data = { ...data, phone: data.name };
  }
  if (data.assignee_id != null) {
    if (!userExists(data.assignee_id)) throw httpError(400, 'Ответственный не найден');
    // manager может назначить ответственным только себя
    if (user.role === 'manager' && data.assignee_id !== user.id) {
      throw httpError(403, 'Можно назначать только себя');
    }
  }
  if (data.status && !stageByKey(data.status)) throw httpError(400, 'Неизвестный этап');
  const id = tx(() => {
    const id = createLeadRow(data, user.id);
    if (data.assignee_id && data.assignee_id !== user.id) {
      notify(data.assignee_id, { type: 'lead_assigned', title: 'Вам назначен лид', body: `«${data.name}»` });
    }
    recordLeadEvent(id, user.id, 'created', { name: data.name });
    attachOrphansToLead(getLead(id), user);
    return id;
  })();
  return attachView([getLead(id)])[0];
}

export function updateLead(user, id, data) {
  const lead = mustSeeLead(user, id);
  if (!canEditLead(user, lead)) throw httpError(403, 'Нет прав на редактирование');

  const diff = {};
  for (const f of ['name', 'company', 'phone', 'email', 'source', 'amount', 'comment', 'status']) {
    if (f in data) diff[f] = data[f];
  }
  if ('status' in diff && !stageByKey(diff.status)) throw httpError(400, 'Неизвестный этап');
  if ('assignee_id' in data && data.assignee_id !== lead.assignee_id) {
    if (data.assignee_id != null && !userExists(data.assignee_id)) throw httpError(400, 'Ответственный не найден');
    if (user.role === 'manager' && data.assignee_id !== user.id) {
      throw httpError(403, 'Можно назначать только себя');
    }
    diff.assignee_id = data.assignee_id;
  }
  tx(() => {
    if (Object.keys(diff).length) {
      const { status: newStatus, ...rest } = diff;
      updateLeadRow(id, diff);
      if (newStatus && newStatus !== lead.status) {
        recordLeadEvent(id, user.id, 'status', { from: lead.status, to: newStatus });
      }
      if (Object.keys(rest).length) {
        recordLeadEvent(id, user.id, 'field', { fields: Object.keys(rest) });
      }
      if ('phone' in diff) attachOrphansToLead(getLead(id), user);
    }
  })();
  if (diff.assignee_id && diff.assignee_id !== user.id) {
    notify(diff.assignee_id, { type: 'lead_assigned', title: 'Вам назначен лид', body: `«${lead.name}»` });
  }
  return attachView([getLead(id)])[0];
}

export function setLeadStatus(user, id, status) {
  const lead = mustSeeLead(user, id);
  if (!canEditLead(user, lead)) throw httpError(403, 'Нет прав менять этап этого лида');
  if (!stageByKey(status)) throw httpError(400, 'Неизвестный этап');
  tx(() => {
    updateLeadRow(id, { status });
    recordLeadEvent(id, user.id, 'status', { from: lead.status, to: status });
  })();
  return attachView([getLead(id)])[0];
}

export function deleteLead(user, id) {
  const lead = mustSeeLead(user, id);
  if (user.role === 'manager') throw httpError(403, 'Удалять лиды могут только тимлид и админ');
  deleteLeadRow(id);
  return lead;
}

// Входящий/исходящий звонок от приложения: ищем лид по номеру, пишем в журнал.
// create_if_missing — пользователь приложения явно просит завести лида по незнакомому номеру.
export function ingestCall(user, { phone, direction, duration_sec, started_at, create_if_missing }) {
  // Повторная отправка того же звонка (ретраи приложения) — возвращаем уже созданную запись
  const dupOrphan = q.get('SELECT id FROM orphan_calls WHERE user_id = ? AND phone = ? AND started_at = ?', user.id, phone, started_at);
  if (dupOrphan) return { matched: false, lead: null, call: null, orphan_call_id: dupOrphan.id };
  const dupCall = q.get('SELECT id, lead_id FROM lead_calls WHERE user_id = ? AND phone = ? AND started_at = ?', user.id, phone, started_at);
  if (dupCall) return { matched: true, lead: attachView([getLead(dupCall.lead_id)])[0], call_id: dupCall.id };

  let lead = findLeadByPhone(phone);
  if (!lead && create_if_missing) {
    const id = tx(() => {
      const id = createLeadRow(
        { name: phone, phone, status: firstStageKey(), assignee_id: user.id },
        user.id,
      );
      recordLeadEvent(id, user.id, 'created', { via: 'call' });
      return id;
    })();
    lead = getLead(id);
    tx(() => attachOrphansToLead(lead, user))();
  }
  // Нет лида (или чужой для менеджера) — звонок уходит в журнал неопознанных
  if (!lead || (user.role === 'manager' && lead.assignee_id !== user.id && lead.creator_id !== user.id)) {
    const orphanId = createOrphanCall({ user_id: user.id, phone, direction, duration_sec, started_at });
    return { matched: false, lead: null, call: null, orphan_call_id: orphanId };
  }
  const callId = tx(() => {
    const callId = createCallRow({ lead_id: lead.id, user_id: user.id, phone, direction, duration_sec, started_at });
    recordLeadEvent(lead.id, user.id, 'call', { direction, duration_sec });
    q.run('UPDATE leads SET updated_at = ? WHERE id = ?', new Date().toISOString(), lead.id);
    return callId;
  })();
  return { matched: true, lead: attachView([lead])[0], call_id: callId };
}

// Превратить неопознанный звонок в лида: создаём лид по номеру и переносим звонок с записью
export function promoteOrphanCall(user, orphanId) {
  const oc = getOrphanCall(orphanId);
  if (!oc) throw httpError(404, 'Звонок не найден');
  if (user.role === 'manager' && oc.user_id !== user.id) {
    throw httpError(403, 'Можно обрабатывать только свои звонки');
  }
  const existing = findLeadByPhone(oc.phone);
  const leadId = tx(() => {
    const id = existing?.id ?? createLeadRow(
      { name: oc.phone, phone: oc.phone, status: firstStageKey(), assignee_id: oc.user_id ?? user.id },
      oc.user_id ?? user.id,
    );
    const callId = createCallRow({
      lead_id: id, user_id: oc.user_id, phone: oc.phone,
      direction: oc.direction, duration_sec: oc.duration_sec, started_at: oc.started_at,
    });
    if (oc.recording_name) {
      setCallRecording(callId, oc.recording_name, oc.recording_orig);
      q.run('UPDATE lead_calls SET transcription = ?, transcription_status = ? WHERE id = ?',
        oc.transcription, oc.transcription_status, callId);
    }
    deleteOrphanCall(oc.id);
    if (!existing) recordLeadEvent(id, user.id, 'created', { via: 'orphan_call' });
    recordLeadEvent(id, user.id, 'call', { direction: oc.direction, duration_sec: oc.duration_sec });
    attachOrphansToLead(getLead(id), user); // остальные сироты с этого номера — тоже в лида
    return id;
  })();
  return attachView([getLead(leadId)])[0];
}

export { listLeads, attachView, getLead };
