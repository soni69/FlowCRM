import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { leadsApi, stagesApi, leadCommentsApi, callsApi } from './api';
import { useToast } from '../../shared/ui';
import { ApiError } from '../../shared/api/client';

const LEADS = ['leads'];
const STAGES = ['lead-stages'];

const invalidateLeads = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: LEADS }),
    qc.invalidateQueries({ queryKey: ['lead'] }),
    qc.invalidateQueries({ queryKey: ['lead-calls'] }),
    qc.invalidateQueries({ queryKey: ['calls'] }),
  ]);

export function useLeads(params?: { q?: string; status?: string; assignee_id?: number }) {
  return useQuery({
    queryKey: [...LEADS, params],
    queryFn: () => leadsApi.list(params).then((r) => r.leads),
  });
}

export function useLead(id: number | null) {
  return useQuery({
    queryKey: ['lead', id],
    queryFn: () => leadsApi.one(id!),
    enabled: id !== null,
  });
}

export function useStages() {
  return useQuery({ queryKey: STAGES, queryFn: () => stagesApi.list().then((r) => r.stages), staleTime: 60_000 });
}

export function useStageByKey() {
  const { data: stages = [] } = useStages();
  const map = new Map(stages.map((s) => [s.key, s]));
  return (key: string) => map.get(key);
}

function useLeadMutation<T, R>(fn: (v: T) => Promise<R>, ok?: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => { if (ok) toast(ok); await invalidateLeads(qc); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err'),
  });
}

export const useCreateLead = () =>
  useLeadMutation((d: Parameters<typeof leadsApi.create>[0]) => leadsApi.create(d), 'Лид создан');
export const useUpdateLead = (id: number) =>
  useLeadMutation((d: Parameters<typeof leadsApi.update>[1]) => leadsApi.update(id, d));
export const useSetLeadStatus = () =>
  useLeadMutation((v: { id: number; status: string }) => leadsApi.setStatus(v.id, v.status));
export const useDeleteLead = () =>
  useLeadMutation((id: number) => leadsApi.remove(id), 'Лид удалён');

export function useTogglePin(leadId: number) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ kind, item_id }: { kind: 'comment' | 'task' | 'call'; item_id: number }) =>
      leadsApi.togglePin(leadId, kind, item_id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lead', leadId] }),
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err'),
  });
}

export function useStageMutations() {
  const qc = useQueryClient();
  const toast = useToast();
  const inv = () => {
    qc.invalidateQueries({ queryKey: STAGES });
    qc.invalidateQueries({ queryKey: LEADS });
  };
  const onErr = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err');
  return {
    create: useMutation({ mutationFn: stagesApi.create, onSuccess: () => { toast('Этап создан'); inv(); }, onError: onErr }),
    update: useMutation({
      mutationFn: ({ id, ...d }: { id: number } & Parameters<typeof stagesApi.update>[1]) => stagesApi.update(id, d),
      onSuccess: inv, onError: onErr,
    }),
    reorder: useMutation({ mutationFn: (ids: number[]) => stagesApi.reorder(ids), onSuccess: inv, onError: onErr }),
    remove: useMutation({ mutationFn: (id: number) => stagesApi.remove(id), onSuccess: () => { toast('Этап удалён'); inv(); }, onError: onErr }),
  };
}

export function useLeadComments(leadId: number) {
  return useQuery({
    queryKey: ['lead-comments', leadId],
    queryFn: () => leadCommentsApi.list(leadId).then((r) => r.comments),
  });
}

export function useLeadCommentMutations(leadId: number) {
  const qc = useQueryClient();
  const toast = useToast();
  const inv = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['lead-comments', leadId] }),
    qc.invalidateQueries({ queryKey: LEADS }),
  ]);
  const onErr = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err');
  return {
    add: useMutation({ mutationFn: (body: string) => leadCommentsApi.add(leadId, body), onSuccess: inv, onError: onErr }),
    remove: useMutation({ mutationFn: (id: number) => leadCommentsApi.remove(id), onSuccess: inv, onError: onErr }),
  };
}

// Пока есть расшифровка в очереди — подтягиваем результат каждые 10 сек
const pendingPoll = (q: { state: { data?: { transcription_status?: string | null }[] } }) =>
  q.state.data?.some((c) => c.transcription_status === 'pending') ? 10_000 : false;

export function useLeadCalls(leadId: number) {
  return useQuery({
    queryKey: ['lead-calls', leadId],
    queryFn: () => callsApi.listForLead(leadId).then((r) => r.calls),
    refetchInterval: pendingPoll,
  });
}

export function useCalls() {
  return useQuery({
    queryKey: ['calls'],
    queryFn: () => callsApi.list().then((r) => r.calls),
    refetchInterval: pendingPoll,
  });
}

export function useOrphanCalls() {
  return useQuery({
    queryKey: ['orphan-calls'],
    queryFn: () => callsApi.orphanList().then((r) => r.calls),
    refetchInterval: pendingPoll,
  });
}

export function useOrphanMutations() {
  const qc = useQueryClient();
  const toast = useToast();
  const inv = () => {
    qc.invalidateQueries({ queryKey: ['orphan-calls'] });
    qc.invalidateQueries({ queryKey: LEADS });
    qc.invalidateQueries({ queryKey: ['calls'] });
  };
  const onErr = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err');
  return {
    promote: useMutation({
      mutationFn: (id: number) => callsApi.orphanPromote(id),
      onSuccess: () => { toast('Лид создан'); inv(); }, onError: onErr,
    }),
    remove: useMutation({ mutationFn: (id: number) => callsApi.orphanRemove(id), onSuccess: inv, onError: onErr }),
    transcribe: useMutation({
      mutationFn: (id: number) => callsApi.orphanTranscribe(id),
      onSuccess: () => { toast('Расшифровка запрошена'); inv(); }, onError: onErr,
    }),
  };
}

export function useCallMutations() {
  const qc = useQueryClient();
  const toast = useToast();
  const inv = () => invalidateLeads(qc);
  const onErr = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'err');
  return {
    ingest: useMutation({ mutationFn: callsApi.ingest, onSuccess: inv, onError: onErr }),
    uploadRecording: useMutation({
      mutationFn: ({ callId, file }: { callId: number; file: File }) => callsApi.uploadRecording(callId, file),
      onSuccess: () => { toast('Запись загружена'); inv(); }, onError: onErr,
    }),
    remove: useMutation({ mutationFn: (id: number) => callsApi.remove(id), onSuccess: inv, onError: onErr }),
    transcribe: useMutation({
      mutationFn: (id: number) => callsApi.transcribe(id),
      onSuccess: () => { toast('Расшифровка запрошена'); inv(); }, onError: onErr,
    }),
  };
}
