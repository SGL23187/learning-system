import { codingPracticeStateSchema, experimentObservationSchema, type CodingPracticeState, type CommandInvocation, type ExperimentObservation, type SurfaceSnapshot } from '@lms/contracts';
import { bootstrapInfoSchema, diagnosticsResponseSchema, environmentReportSchema, hostEventSchema, protocolPaths, rpcResponseSchema, terminalReplaySchema, terminalSessionInfoSchema, terminalSessionListSchema, type BootstrapInfo, type DiagnosticsResponse, type EnvironmentReport, type HostEvent, type LearningTransport, type TerminalReplay, type TerminalSessionInfo } from './wire.ts';
import { z } from 'zod';

/** Browser/Electron renderer transport. It only talks to the loopback endpoint supplied by the shell. */
export class HttpLearningTransport implements LearningTransport {
  private token = '';
  private controller: AbortController | null = null;
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly origin: string, fetchImpl?: typeof fetch) { this.origin = origin.replace(/\/$/, ''); this.fetchImpl = (fetchImpl ?? globalThis.fetch).bind(globalThis); }
  async bootstrap(): Promise<BootstrapInfo> {
    const res = await this.fetchImpl(this.origin + protocolPaths.bootstrap);
    if (!res.ok) throw new Error(`宿主握手失败 (${res.status})`);
    const info = bootstrapInfoSchema.parse(await res.json());
    this.token = info.token;
    return info;
  }
  private headers(): Record<string, string> { return { 'content-type': 'application/json', 'x-lms-token': this.token }; }
  async surface(): Promise<SurfaceSnapshot> {
    const res = await this.fetchImpl(this.origin + protocolPaths.surface, { headers: this.headers() });
    if (!res.ok) throw new Error(`读取界面状态失败 (${res.status})`);
    const body = await res.json() as { surface: SurfaceSnapshot };
    return body.surface;
  }
  async invoke(invocation: CommandInvocation) {
    const res = await this.fetchImpl(this.origin + protocolPaths.invoke, { method: 'POST', headers: this.headers(), body: JSON.stringify({ invocation }) });
    if (!res.ok) throw new Error(`命令请求失败 (${res.status})`);
    return rpcResponseSchema.parse(await res.json());
  }
  async diagnostics(afterSeq = 0, limit = 200): Promise<DiagnosticsResponse> { const query = `?afterSeq=${encodeURIComponent(String(afterSeq))}&limit=${encodeURIComponent(String(limit))}`; const res = await this.fetchImpl(this.origin + protocolPaths.diagnostics + query, { headers: this.headers() }); if (!res.ok) throw new Error(`读取系统诊断失败 (${res.status})`); return diagnosticsResponseSchema.parse(await res.json()); }
  async listTerminals() { const r = await this.fetchImpl(this.origin + '/api/terminals', { headers: this.headers() }); return terminalSessionListSchema.parse(await r.json()); }
  async createTerminal(): Promise<{ session: TerminalSessionInfo }> { const r = await this.fetchImpl(this.origin + '/api/terminals', { method: 'POST', headers: this.headers(), body: '{}' }); const body = await r.json() as { session?: unknown; error?: string }; if (!r.ok) throw new Error(body.error || '终端暂时不可用'); return { session: terminalSessionInfoSchema.parse(body.session) }; }
  async terminalOutput(id: string, afterSeq = 0): Promise<TerminalReplay> { const r = await this.fetchImpl(this.origin + `/api/terminals/${encodeURIComponent(id)}/output?afterSeq=${afterSeq}`, { headers: this.headers() }); if (!r.ok) throw new Error('读取终端输出失败'); return terminalReplaySchema.parse(await r.json()); }
  async terminalInput(id: string, data: string): Promise<{ accepted: boolean }> { const r = await this.fetchImpl(this.origin + `/api/terminals/${encodeURIComponent(id)}/input`, { method: 'POST', headers: this.headers(), body: JSON.stringify({ data }) }); return z.object({ accepted: z.boolean() }).parse(await r.json()); }
  async closeTerminal(id: string): Promise<{ closed: boolean }> { const r = await this.fetchImpl(this.origin + `/api/terminals/${encodeURIComponent(id)}/close`, { method: 'POST', headers: this.headers(), body: '{}' }); return z.object({ closed: z.boolean() }).parse(await r.json()); }
  async environment(): Promise<EnvironmentReport> { const res = await this.fetchImpl(this.origin + protocolPaths.environments, { headers: this.headers() }); if (!res.ok) throw new Error(`读取实验环境失败 (${res.status})`); return environmentReportSchema.parse((await res.json() as { report: EnvironmentReport }).report); }
  async observeExperiment(): Promise<ExperimentObservation> { const res = await this.fetchImpl(this.origin + '/api/experiment-observation', { headers: { 'x-lms-token': this.token, accept: 'application/json' }, cache: 'no-store' }); if (!res.ok) { let detail = ''; try { const body = await res.json() as { error?: { message?: string } | string }; detail = typeof body.error === 'string' ? body.error : body.error?.message ?? ''; } catch { /* optional diagnostics only */ } throw new Error(detail || `读取当前实验状态失败 (${res.status})`); } return experimentObservationSchema.parse(await res.json() as ExperimentObservation); }
  private async practiceRequest(method: 'GET' | 'PUT' | 'POST', source?: string): Promise<CodingPracticeState> { const res = await this.fetchImpl(this.origin + '/api/coding-practice', { method, headers: this.headers(), cache: 'no-store', ...(source !== undefined ? { body: JSON.stringify({ source }) } : {}) }); let raw: unknown; try { raw = await res.json(); } catch { throw new Error('编程练习返回内容无法读取。'); } if (!res.ok) { const detail = raw && typeof raw === 'object' && 'error' in raw ? (raw as { error?: unknown }).error : undefined; throw new Error(typeof detail === 'string' ? detail : '编程练习操作失败。'); } const parsed = codingPracticeStateSchema.safeParse(raw && typeof raw === 'object' && 'practice' in raw ? (raw as { practice?: unknown }).practice : undefined); if (!parsed.success) throw new Error('编程练习状态格式无效。'); return parsed.data; }
  codingPractice(): Promise<CodingPracticeState> { return this.practiceRequest('GET'); }
  saveCodingPractice(source: string): Promise<CodingPracticeState> { return this.practiceRequest('PUT', source); }
  compileCodingPractice(source: string): Promise<CodingPracticeState> { return this.practiceRequest('POST', source); }
  subscribe(listener: (event: HostEvent) => void, onConnection?: (connected: boolean) => void): () => void {
    this.controller?.abort(); const ctrl = new AbortController(); this.controller = ctrl; let stopped = false;
    const connect = async (): Promise<void> => {
      let first = true;
      while (!stopped && !ctrl.signal.aborted) {
        try {
          const res = await this.fetchImpl(this.origin + protocolPaths.events + `?token=${encodeURIComponent(this.token)}`, { headers: { accept: 'text/event-stream' }, signal: ctrl.signal });
          if (!res.ok || !res.body) throw new Error(`事件连接失败 (${res.status})`);
          if (!first) onConnection?.(true); first = false;
          const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
          for (;;) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n'); let idx; while ((idx = buffer.indexOf('\n\n')) >= 0) { const block = buffer.slice(0, idx); buffer = buffer.slice(idx + 2); const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n'); if (!data) continue; const event = hostEventSchema.parse(JSON.parse(data)); listener(event); } }
        } catch (error) { if (stopped || ctrl.signal.aborted) break; onConnection?.(false); await new Promise((r) => setTimeout(r, 750)); }
      }
    };
    void connect();
    return () => { stopped = true; ctrl.abort(); if (this.controller === ctrl) this.controller = null; };
  }
}