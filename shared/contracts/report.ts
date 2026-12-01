import { z } from 'zod';

export const REPORT_GROUPS = ['stage', 'user', 'period'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export const REPORT_WIDGETS = ['sales', 'tasks', 'calls', 'time', 'overdue'] as const;
export type ReportWidget = (typeof REPORT_WIDGETS)[number];

// Сохраняемая конфигурация фильтров/виджетов отчёта
export const reportConfigSchema = z.object({
  period: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  users: z.array(z.number()).optional(),
  stage: z.string().optional(),
  status: z.string().optional(),
  source: z.string().optional(),
  tag_id: z.number().nullable().optional(),
  group: z.enum(REPORT_GROUPS).optional(),
  widgets: z.array(z.enum(REPORT_WIDGETS)).optional(),
});
export type ReportConfig = z.infer<typeof reportConfigSchema>;

export const reportPresetSchema = z.object({
  id: z.number(),
  user_id: z.number(),
  name: z.string(),
  config: reportConfigSchema,
  created_at: z.string(),
});
export type ReportPreset = z.infer<typeof reportPresetSchema>;

// Строки группировки продаж — форма зависит от group
export const salesStageRowSchema = z.object({
  key: z.string(), name: z.string(), color: z.string(), outcome: z.enum(['won', 'lost']).nullable(),
  count: z.number(), amount: z.number(),
});
export const salesUserRowSchema = z.object({
  user_id: z.number().nullable(), name: z.string(),
  count: z.number(), amount: z.number(), won: z.number(), won_amount: z.number(),
});
export const salesPeriodRowSchema = z.object({ period: z.string(), count: z.number(), amount: z.number() });
export type SalesStageRow = z.infer<typeof salesStageRowSchema>;
export type SalesUserRow = z.infer<typeof salesUserRowSchema>;
export type SalesPeriodRow = z.infer<typeof salesPeriodRowSchema>;

export const reportOverviewSchema = z.object({
  sources: z.array(z.string()),
  sales: z.object({
    totals: z.object({
      leads: z.number(), amount: z.number(),
      won: z.number(), won_amount: z.number(),
      lost: z.number(), lost_amount: z.number(),
      conversion: z.number().nullable(),
    }),
    rows: z.array(z.record(z.string(), z.unknown())),
  }),
  tasks: z.object({
    totals: z.object({ total: z.number(), done: z.number(), in_progress: z.number(), overdue: z.number() }),
    by_status: z.array(z.object({ key: z.string(), name: z.string(), color: z.string(), count: z.number() })),
    by_user: z.array(z.object({ user_id: z.number(), name: z.string(), done_count: z.number() })),
    overdue: z.array(z.object({
      task_id: z.number(), title: z.string(), due_date: z.string(), assignee_name: z.string().nullable(),
    })),
  }),
  calls: z.object({
    totals: z.object({ count: z.number(), seconds: z.number() }),
    by_user: z.array(z.object({
      user_id: z.number().nullable(), name: z.string(), count: z.number(),
      seconds: z.number(), in_count: z.number(), out_count: z.number(),
    })),
  }),
  time: z.object({
    by_user: z.array(z.object({ user_id: z.number(), name: z.string(), minutes: z.number() })),
  }),
});
export type ReportOverview = z.infer<typeof reportOverviewSchema>;
