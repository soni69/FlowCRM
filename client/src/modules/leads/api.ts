import { api } from '../../shared/api/client';
import {
  API, type LeadView, type LeadStage, type LeadComment, type LeadCall,
  type CreateLeadInput, type UpdateLeadInput, type CallDirection, type OrphanCall,
} from '@crm/contracts';

export const leadsApi = {
  list: (params?: { q?: string; status?: string; assignee_id?: number }) => {
    const qs = new URLSearchParams(
      Object.entries(params ?? {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]),
    ).toString();
    return api.get<{ leads: LeadView[] }>(API.leads.list + (qs ? `?${qs}` : ''));
  },
  one: (id: number) => api.get<{ lead: LeadView; events: LeadEvent[]; pins: LeadPin[] }>(API.leads.one(id)),
  togglePin: (leadId: number, kind: 'comment' | 'task' | 'call', itemId: number) =>
    api.post<{ pinned: boolean; pins: LeadPin[] }>(API.leads.pins(leadId), { kind, item_id: itemId }),
  create: (d: CreateLeadInput) => api.post<{ lead: LeadView }>(API.leads.list, d),
  update: (id: number, d: UpdateLeadInput) => api.patch<{ lead: LeadView }>(API.leads.one(id), d),
  setStatus: (id: number, status: string) => api.patch<{ lead: LeadView }>(API.leads.status(id), { status }),
  remove: (id: number) => api.delete(API.leads.one(id)),
  exportUrl: API.leads.exportCsv,
  import: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<{ created: number; errors: { row: number; error: string }[] }>(API.leads.import, fd);
  },
};

export type LeadEvent = {
  id: number; lead_id: number; actor_id: number; type: string;
  payload: Record<string, unknown>; created_at: string;
  actor?: { id: number; name: string };
};

export type LeadPin = { kind: 'comment' | 'task' | 'call'; item_id: number; created_at: string };

export const stagesApi = {
  list: () => api.get<{ stages: LeadStage[] }>(API.leadStages.list),
  create: (d: { name: string; color?: string }) => api.post<{ stage: LeadStage }>(API.leadStages.list, d),
  update: (id: number, d: { name?: string; color?: string; outcome?: 'won' | 'lost' | null }) =>
    api.patch<{ stage: LeadStage }>(API.leadStages.one(id), d),
  reorder: (ids: number[]) => api.post<{ stages: LeadStage[] }>(API.leadStages.reorder, { ids }),
  remove: (id: number) => api.delete(API.leadStages.one(id)),
};

export const leadCommentsApi = {
  list: (leadId: number) => api.get<{ comments: LeadComment[] }>(API.leads.comments(leadId)),
  add: (leadId: number, body: string) => api.post<{ comment: LeadComment }>(API.leads.comments(leadId), { body }),
  remove: (id: number) => api.delete(API.leadComments.one(id)),
};

export const callsApi = {
  list: () => api.get<{ calls: (LeadCall & { lead_name?: string; lead_company?: string })[] }>(API.calls.list),
  listForLead: (leadId: number) => api.get<{ calls: LeadCall[] }>(API.leads.calls(leadId)),
  ingest: (d: { phone: string; direction: CallDirection; duration_sec: number; started_at: string; create_if_missing?: boolean }) =>
    api.post<{ matched: boolean; lead: LeadView | null; call_id?: number }>(API.calls.ingest, d),
  uploadRecording: (callId: number, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return api.post<{ call: LeadCall }>(API.calls.recording(callId), fd);
  },
  recordingUrl: (callId: number) => API.calls.recordingDownload(callId),
  remove: (id: number) => api.delete(API.calls.one(id)),
  orphanList: () => api.get<{ calls: OrphanCall[] }>(API.calls.orphan),
  orphanRecordingUrl: (id: number) => API.calls.orphanRecording(id),
  orphanPromote: (id: number) => api.post<{ lead: LeadView }>(API.calls.orphanPromote(id)),
  orphanRemove: (id: number) => api.delete(API.calls.orphanOne(id)),
  transcribe: (id: number) => api.post<{ call: LeadCall }>(API.calls.transcribe(id)),
  orphanTranscribe: (id: number) => api.post<{ call: OrphanCall }>(API.calls.orphanTranscribe(id)),
};
