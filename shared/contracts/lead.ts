import { z } from 'zod';
import { userSchema } from './user.js';

// Источники лидов — подсказки в форме (поле свободное, не enum)
export const LEAD_SOURCES = ['Реклама', 'Сайт', 'Звонок', 'Рекомендация', 'Соцсети', 'Выставка', 'Другое'] as const;

// Исход этапа воронки: won — успешная сделка, lost — отказ; null — рабочий этап
export const LEAD_OUTCOMES = ['won', 'lost'] as const;
export type LeadOutcome = (typeof LEAD_OUTCOMES)[number];

export const leadStageSchema = z.object({
  id: z.number(),
  key: z.string(),
  name: z.string(),
  color: z.string(),
  position: z.number(),
  outcome: z.enum(LEAD_OUTCOMES).nullable(),
});
export type LeadStage = z.infer<typeof leadStageSchema>;

const phoneStr = z.string().max(40);
const emailStr = z.string().max(200).refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Некорректный email');

export const leadSchema = z.object({
  id: z.number(),
  name: z.string(),
  company: z.string(),
  phone: z.string(),
  email: z.string(),
  source: z.string(),
  amount: z.number(),
  comment: z.string(),
  status: z.string(),
  assignee_id: z.number().nullable(),
  creator_id: z.number(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Lead = z.infer<typeof leadSchema>;

// Лид с подгруженными связями — формат списка и карточки
export const leadViewSchema = leadSchema.extend({
  assignee: userSchema.nullable().optional(),
  creator: userSchema.optional(),
  counts: z
    .object({ comments: z.number(), tasks: z.number(), calls: z.number() })
    .optional(),
});
export type LeadView = z.infer<typeof leadViewSchema>;

export const leadCommentSchema = z.object({
  id: z.number(),
  lead_id: z.number(),
  author_id: z.number(),
  body: z.string(),
  created_at: z.string(),
  author: userSchema.optional(),
});
export type LeadComment = z.infer<typeof leadCommentSchema>;

export const CALL_DIRECTIONS = ['in', 'out'] as const;
export type CallDirection = (typeof CALL_DIRECTIONS)[number];

export const leadCallSchema = z.object({
  id: z.number(),
  lead_id: z.number(),
  user_id: z.number().nullable(),
  phone: z.string(),
  direction: z.enum(CALL_DIRECTIONS),
  duration_sec: z.number(),
  started_at: z.string(),
  recording_name: z.string().nullable(),
  recording_orig: z.string().nullable(),
  transcription: z.string().nullable().optional(),
  transcription_status: z.enum(['pending', 'done', 'error']).nullable().optional(),
  created_at: z.string(),
  user: userSchema.nullable().optional(),
});
export type LeadCall = z.infer<typeof leadCallSchema>;

// Звонок без лида («неопознанный») — отдельный журнал, из него создают лида
export const orphanCallSchema = leadCallSchema.omit({ lead_id: true });
export type OrphanCall = z.infer<typeof orphanCallSchema>;

export const createLeadSchema = z.object({
  name: z.string().trim().min(1, 'Введите имя или название лида').max(200, 'Слишком длинно'),
  company: z.string().max(200).default(''),
  phone: phoneStr.default(''),
  email: emailStr.default(''),
  source: z.string().max(80).default(''),
  amount: z.number().int().min(0).default(0),
  comment: z.string().max(5000).default(''),
  status: z.string().max(80).optional(),
  assignee_id: z.number().int().positive().nullish(),
});
export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const updateLeadSchema = createLeadSchema.omit({ status: true }).partial().extend({
  status: z.string().max(80).optional(),
});
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;

export const createLeadStageSchema = z.object({
  name: z.string().trim().min(1, 'Введите название').max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#5e6ad2'),
});
export const updateLeadStageSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  outcome: z.enum(LEAD_OUTCOMES).nullable().optional(),
});
export const reorderLeadStagesSchema = z.object({ ids: z.array(z.number().int().positive()).min(1) });

// Закреплённый элемент ленты лида
export const pinSchema = z.object({
  kind: z.enum(['comment', 'task', 'call']),
  item_id: z.number().int().positive(),
});
export type PinInput = z.infer<typeof pinSchema>;

export const ingestCallSchema = z.object({
  phone: z.string().min(3).max(40),
  direction: z.enum(CALL_DIRECTIONS).default('in'),
  duration_sec: z.number().int().min(0).default(0),
  started_at: z.string().min(4),
  // Автосоздание лида по незнакомому номеру — только по явному запросу клиента
  create_if_missing: z.boolean().default(false),
});
export type IngestCallInput = z.infer<typeof ingestCallSchema>;
