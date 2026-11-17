import { Router } from 'express';
import Papa from 'papaparse';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  createLeadSchema, updateLeadSchema, createLeadStageSchema, updateLeadStageSchema,
  reorderLeadStagesSchema, ingestCallSchema, createCommentSchema, pinSchema,
} from '@crm/contracts';
import { asyncH, parseBody, httpError } from '../../core/errors.js';
import { upload } from '../../core/uploads.js';
import { config } from '../../core/config.js';
import { mustSeeLead, createLead, updateLead, setLeadStatus, deleteLead, listLeads, ingestCall, canEditLead } from './service.js';
import {
  listStages, createStage, updateStage, deleteStage, reorderStages,
  listComments, getComment, listCalls, listAllCalls, getCall, setCallRecording,
  recordLeadEvent, listLeadEvents, getLead, findLeadByPhone, attachView, stageByKey, q,
  listPins, togglePin,
} from './repo.js';
import { requirePermission } from '../roles/index.js';

export const leadsRouter = Router();
const manage = requirePermission('board.manage'); // этапы воронки = тот же уровень прав, что колонки доски

// ---- Этапы воронки ----
leadsRouter.get('/api/lead-stages', (_req, res) => res.json({ stages: listStages() }));
leadsRouter.post('/api/lead-stages', manage, asyncH(async (req, res) => {
  res.status(201).json({ stage: createStage(parseBody(createLeadStageSchema, req.body)) });
}));
leadsRouter.post('/api/lead-stages/reorder', manage, asyncH(async (req, res) => {
  reorderStages(parseBody(reorderLeadStagesSchema, req.body).ids);
  res.json({ stages: listStages() });
}));
leadsRouter.patch('/api/lead-stages/:id', manage, asyncH(async (req, res) => {
  const st = updateStage(Number(req.params.id), parseBody(updateLeadStageSchema, req.body));
  if (!st) throw httpError(404, 'Этап не найден');
  res.json({ stage: st });
}));
leadsRouter.delete('/api/lead-stages/:id', manage, asyncH(async (req, res) => {
  const r = deleteStage(Number(req.params.id));
  if (r.error) throw httpError(r.status, r.error);
  res.status(204).end();
}));

// ---- Лиды ----
// Специальные маршруты раньше /api/leads/:id
leadsRouter.get('/api/leads', asyncH(async (req, res) => {
  res.json({ leads: listLeads(req.user, req.query) });
}));

leadsRouter.get('/api/leads/by-phone', asyncH(async (req, res) => {
  const lead = findLeadByPhone(String(req.query.phone ?? ''));
  if (!lead) return res.json({ lead: null });
  if (req.user.role === 'manager' && lead.assignee_id !== req.user.id && lead.creator_id !== req.user.id) {
    return res.json({ lead: null });
  }
  res.json({ lead: attachView([lead])[0] });
}));

leadsRouter.get('/api/leads/export.csv', asyncH(async (req, res) => {
  const rows = listLeads(req.user).map((l) => ({
    id: l.id, name: l.name, company: l.company, phone: l.phone, email: l.email,
    source: l.source, amount: l.amount, comment: l.comment, status: l.status,
    assignee_email: l.assignee?.email ?? '', created_at: l.created_at,
  }));
  const csv = Papa.unparse(rows, {
    columns: ['id', 'name', 'company', 'phone', 'email', 'source', 'amount', 'comment', 'status', 'assignee_email', 'created_at'],
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="leads.csv"');
  res.send('﻿' + csv);
}));

// Импорт CSV: колонки name*, company, phone, email, source, amount, comment, status, assignee_email
leadsRouter.post('/api/leads/import', upload.single('file'), asyncH(async (req, res) => {
  if (!req.file) throw httpError(400, 'Загрузите CSV-файл');
  try {
    const text = await fsp.readFile(req.file.path, 'utf8');
    const parsed = Papa.parse(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true });
    const userByEmail = new Map(q.all('SELECT id, email FROM users').map((u) => [u.email, u.id]));
    let created = 0;
    const errors = [];
    parsed.data.forEach((row, i) => {
      try {
        const name = String(row.name ?? row.title ?? '').trim();
        if (!name) throw new Error('нет name');
        const status = stageByKey(row.status) ? row.status : undefined;
        const assignee = row.assignee_email ? userByEmail.get(String(row.assignee_email).trim()) ?? null : null;
        createLead(req.user, {
          name: name.slice(0, 200),
          company: String(row.company ?? '').slice(0, 200),
          phone: String(row.phone ?? '').slice(0, 40),
          email: String(row.email ?? '').slice(0, 200),
          source: String(row.source ?? '').slice(0, 80),
          amount: Number.parseInt(row.amount, 10) || 0,
          comment: String(row.comment ?? '').slice(0, 5000),
          status,
          assignee_id: assignee,
        });
        created++;
      } catch (e) {
        errors.push({ row: i + 2, error: e.message });
      }
    });
    res.json({ created, errors });
  } finally {
    fs.unlink(req.file.path, () => {});
  }
}));

leadsRouter.post('/api/leads', asyncH(async (req, res) => {
  res.status(201).json({ lead: createLead(req.user, parseBody(createLeadSchema, req.body)) });
}));

leadsRouter.get('/api/leads/:id', asyncH(async (req, res) => {
  const lead = mustSeeLead(req.user, Number(req.params.id));
  res.json({
    lead: attachView([lead])[0],
    events: listLeadEvents(lead.id),
    pins: listPins(lead.id),
  });
}));

leadsRouter.patch('/api/leads/:id', asyncH(async (req, res) => {
  res.json({ lead: updateLead(req.user, Number(req.params.id), parseBody(updateLeadSchema, req.body)) });
}));

leadsRouter.patch('/api/leads/:id/status', asyncH(async (req, res) => {
  const { status } = parseBody(updateLeadSchema.pick({ status: true }).required(), req.body);
  res.json({ lead: setLeadStatus(req.user, Number(req.params.id), status) });
}));

leadsRouter.delete('/api/leads/:id', asyncH(async (req, res) => {
  deleteLead(req.user, Number(req.params.id));
  res.status(204).end();
}));

// ---- Закрепы ленты ----
leadsRouter.post('/api/leads/:id/pins', asyncH(async (req, res) => {
  const lead = mustSeeLead(req.user, Number(req.params.id));
  if (!canEditLead(req.user, lead)) throw httpError(403, 'Недостаточно прав');
  const { kind, item_id } = parseBody(pinSchema, req.body);
  const pinned = togglePin(lead.id, kind, item_id);
  res.json({ pinned, pins: listPins(lead.id) });
}));

// ---- Комментарии к лиду ----
leadsRouter.get('/api/leads/:id/comments', asyncH(async (req, res) => {
  const lead = mustSeeLead(req.user, Number(req.params.id));
  res.json({ comments: listComments(lead.id) });
}));

leadsRouter.post('/api/leads/:id/comments', asyncH(async (req, res) => {
  const lead = mustSeeLead(req.user, Number(req.params.id));
  const { body } = parseBody(createCommentSchema, req.body);
  const { lastInsertRowid } = q.run(
    'INSERT INTO lead_comments (lead_id, author_id, body) VALUES (?,?,?)', lead.id, req.user.id, body,
  );
  recordLeadEvent(lead.id, req.user.id, 'comment', { body: body.slice(0, 120) });
  res.status(201).json({ comment: { ...getComment(Number(lastInsertRowid)), author: req.user } });
}));

leadsRouter.delete('/api/lead-comments/:id', asyncH(async (req, res) => {
  const c = getComment(Number(req.params.id));
  if (!c) throw httpError(404, 'Комментарий не найден');
  mustSeeLead(req.user, c.lead_id);
  if (c.author_id !== req.user.id && req.user.role === 'manager') {
    throw httpError(403, 'Можно удалять только свои комментарии');
  }
  q.run('DELETE FROM lead_comments WHERE id = ?', c.id);
  res.status(204).end();
}));

// ---- Звонки ----
leadsRouter.get('/api/calls', asyncH(async (req, res) => {
  res.json({ calls: listAllCalls(req.user) });
}));

// Приём звонка от Android-приложения (и ручное логирование из веба)
leadsRouter.post('/api/calls/ingest', asyncH(async (req, res) => {
  const data = parseBody(ingestCallSchema, req.body);
  res.json(ingestCall(req.user, data));
}));

leadsRouter.get('/api/leads/:id/calls', asyncH(async (req, res) => {
  const lead = mustSeeLead(req.user, Number(req.params.id));
  res.json({ calls: listCalls(lead.id) });
}));

// Загрузка записи разговора к звонку (аудио-файл с телефона)
leadsRouter.post('/api/calls/:id/recording', upload.single('file'), asyncH(async (req, res) => {
  const call = getCall(Number(req.params.id));
  if (!call) { if (req.file) fs.unlinkSync(req.file.path); throw httpError(404, 'Звонок не найден'); }
  const lead = mustSeeLead(req.user, call.lead_id);
  if (!canEditLead(req.user, lead)) {
    if (req.file) fs.unlinkSync(req.file.path);
    throw httpError(403, 'Недостаточно прав');
  }
  if (!req.file) throw httpError(400, 'Нет файла');
  const orig = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  setCallRecording(call.id, req.file.filename, orig);
  recordLeadEvent(lead.id, req.user.id, 'recording', { call_id: call.id });
  res.status(201).json({ call: getCall(call.id) });
}));

leadsRouter.get('/api/calls/:id/recording', asyncH(async (req, res) => {
  const call = getCall(Number(req.params.id));
  if (!call || !call.recording_name) throw httpError(404, 'Запись не найдена');
  mustSeeLead(req.user, call.lead_id);
  res.download(path.join(config.uploadsDir, call.recording_name), call.recording_orig || 'recording');
}));

leadsRouter.delete('/api/calls/:id', asyncH(async (req, res) => {
  const call = getCall(Number(req.params.id));
  if (!call) throw httpError(404, 'Звонок не найден');
  const lead = mustSeeLead(req.user, call.lead_id);
  if (req.user.role === 'manager' && call.user_id !== req.user.id) {
    throw httpError(403, 'Можно удалять только свои записи звонков');
  }
  if (call.recording_name) fs.unlink(path.join(config.uploadsDir, call.recording_name), () => {});
  q.run('DELETE FROM lead_calls WHERE id = ?', call.id);
  res.status(204).end();
}));

export { getLead };
