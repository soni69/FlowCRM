import { api } from '../../shared/api/client';
import { API, type ReportConfig, type ReportOverview, type ReportPreset } from '@crm/contracts';

export const reportsApi = {
  overview: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => [k, String(v)]),
    ).toString();
    return api.get<ReportOverview>(`${API.reports.overview}?${qs}`);
  },
  presets: () => api.get<{ presets: ReportPreset[] }>(API.reports.presets),
  savePreset: (name: string, config: ReportConfig) =>
    api.post<{ preset: ReportPreset }>(API.reports.presets, { name, config }),
  deletePreset: (id: number) => api.delete(API.reports.preset(id)),
};
