import { Router } from 'express';
import Papa from 'papaparse';
import fs from 'node:fs/promises';
import { upload } from '../../core/uploads.js';
import { asyncH, httpError } from '../../core/errors.js';
import { listTasks, createTask } from '../tasks/service.js';
import { PRIORITIES } from '@crm/contracts/task';
import { columnByKey, firstColumnKey } from '../columns/index.js';
import { q } from '../../core/db.js';

export const transferRouter = Router();

// Экспорт видимых задач в CSV
transferRouter.get('/api/tasks/export.csv', asyncH(async (req, res) => {
  const tasks = listTasks(req.user);
  const rows = tasks.map((t) => ({
    id: t.id, title: t.title, description: t.description, status: t.status, priority: t.priority,
    start_date: t.start_date ?? '', due_date: t.due_date ?? '',
    assignee_login: t.assignee?.login ?? '', creator_login: t.creator?.login ?? '',
    tags: t.tags.map((x) => x.name).join('|'), created_at: t.created_at,
  }));
  const csv = Papa.unparse(rows, { columns: ['id','title','description','status','priority','start_date','due_date','assignee_login','creator_login','tags','created_at'] });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tasks.csv"');
  res.send('﻿' + csv);
}));

// Импорт CSV: колонки title*, description, status, priority, due_date, assignee_login, tags
transferRouter.post('/api/tasks/import', upload.single('file'), asyncH(async (req, res) => {
  if (!req.file) throw httpError(400, 'Загрузите CSV-файл');
  const text = await fs.readFile(req.file.path, 'utf8');
  const parsed = Papa.parse(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true });
  const userByLogin = new Map(q.all('SELECT id, login FROM users').map((u) => [u.login, u.id]));
  const tagByName = new Map(q.all('SELECT id, name FROM tags').map((t) => [t.name, t.id]));

  let created = 0;
  const errors = [];
  parsed.data.forEach((row, i) => {
    try {
      const title = String(row.title ?? '').trim();
      if (!title) throw new Error('нет title');
      const status = columnByKey(row.status) ? row.status : firstColumnKey();
      const priority = PRIORITIES.includes(row.priority) ? row.priority : 'medium';
      const due = /^\d{4}-\d{2}-\d{2}$/.test(row.due_date ?? '') ? row.due_date : null;
      const assignee = row.assignee_login ? userByLogin.get(row.assignee_login.trim()) ?? null : null;
      const tagIds = String(row.tags ?? '').split('|').map((s) => tagByName.get(s.trim())).filter(Boolean);
      const task = createTask(req.user, {
        title: title.slice(0, 200), description: String(row.description ?? '').slice(0, 5000),
        priority, due_date: due, assignee_id: assignee,
        participant_ids: [], observer_ids: [], tag_ids: tagIds, time_estimate: 0,
      });
      if (status !== firstColumnKey()) {
        q.run('UPDATE tasks SET status = ? WHERE id = ?', status, task.id);
      }
      created++;
    } catch (e) {
      errors.push({ row: i + 2, error: e.message });
    }
  });
  res.json({ created, errors });
}));
