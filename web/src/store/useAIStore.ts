import { create } from 'zustand';
import { apiFetch } from '@/lib/api';

export type AIResourceType = 'note' | 'event' | 'todo';
export type AIProposalAction = 'create' | 'update' | 'delete';
export type AIProposalStatus = 'pending' | 'accepted' | 'rejected';

export interface AIProposal {
    id: string;
    user_id: string;
    token_id: string;
    batch_id: string;
    batch_title: string;
    resource_type: AIResourceType;
    action: AIProposalAction;
    target_id?: string | null;
    title: string;
    payload: Record<string, unknown>;
    status: AIProposalStatus;
    created_at: string;
    resolved_at?: string | null;
}

export interface AIProposalBatch {
    batch_id: string;
    batch_title: string;
    resource_type: AIResourceType;
    count: number;
    items: AIProposal[];
}

export interface AIReportItem {
    label: string;
    kind?: 'event' | 'todo' | 'note' | 'warn' | 'text';
    id?: string;
    time?: string;
    color?: string;
    meta?: string;
    tooltip?: string;
}

export interface AIReportSource {
    label: string;
    detail?: string;
    count?: number;
}

export interface AIReportSection {
    title: string;
    layout?: 'blobs' | 'triage' | 'reviews' | 'list';
    items?: Array<string | AIReportItem>;
    content?: string;
    severity?: 'info' | 'warn' | 'alert';
}

export interface AIReportBubble {
    kicker: string;
    title: string;
    subtitle?: string;
    tone?: 'hero' | 'indigo' | 'amber' | 'emerald' | 'rose' | 'neutral' | 'praktikum' | 'studium' | 'social' | 'uni' | 'geb';
    kind?: 'event' | 'todo' | 'note';
    id?: string;
}

export interface AIReportTag {
    label: string;
    tone?: 'neutral' | 'todo' | 'event' | 'warn' | 'accent';
}

export interface AIReportBlock {
    label?: string;
    text: string;
    divider?: boolean;
    tags?: AIReportTag[];
}

export interface AIReportSuggestion {
    label: string;
    count?: number | string;
    kind?: 'event' | 'todo' | 'note';
    id?: string;
}

export interface AIReportTodoItem {
    title: string;
    meta?: string;
    due?: string;
    overdue?: boolean;
    id?: string;
}

export interface AIReportGradientConfig {
    from?: string;
    via?: string;
    to?: string;
    angle?: number;
    opacity?: number;
}

export type AIReportGradient = string[] | AIReportGradientConfig;

export interface AIReport {
    id: string;
    user_id: string;
    token_id: string;
    report_date: string;
    title: string;
    summary: string;
    sections: AIReportSection[];
    metadata: {
        subtitle?: string;
        paragraphs?: string[];
        blocks?: AIReportBlock[];
        tasks_note?: string;
        bubbles?: AIReportBubble[];
        suggestions?: AIReportSuggestion[];
        sources?: AIReportSource[];
        important_todos?: Array<string | AIReportTodoItem>;
        gradient?: AIReportGradient;
        [key: string]: unknown;
    };
    created_at: string;
}

interface AIStoreState {
    proposals: AIProposal[];
    batches: AIProposalBatch[];
    latestReport: AIReport | null;
    loading: boolean;
    fetchProposals: () => Promise<void>;
    fetchLatestReport: () => Promise<void>;
    acceptProposal: (id: string) => Promise<void>;
    rejectProposal: (id: string) => Promise<void>;
    acceptBatch: (batchId: string) => Promise<void>;
    rejectBatch: (batchId: string) => Promise<void>;
    deleteReport: (id: string) => Promise<void>;
    handleSSEProposalCreated: (proposal: AIProposal) => void;
    handleSSEProposalResolved: (id?: string, batchId?: string) => void;
    handleSSEReportCreated: (report: AIReport) => void;
}

function rebuildBatches(proposals: AIProposal[]): AIProposalBatch[] {
    const map = new Map<string, AIProposalBatch>();
    for (const p of proposals) {
        if (p.status !== 'pending') continue;
        let g = map.get(p.batch_id);
        if (!g) {
            g = {
                batch_id: p.batch_id,
                batch_title: p.batch_title,
                resource_type: p.resource_type,
                count: 0,
                items: [],
            };
            map.set(p.batch_id, g);
        }
        g.count += 1;
        g.items.push(p);
    }
    return Array.from(map.values());
}

export const useAIStore = create<AIStoreState>((set, get) => ({
    proposals: [],
    batches: [],
    latestReport: null,
    loading: false,

    fetchProposals: async () => {
        set({ loading: true });
        try {
            const res = await apiFetch('/api/v1/ai/proposals?status=pending');
            if (!res.ok) return;
            const data: { proposals?: AIProposal[]; batches?: AIProposalBatch[] } = await res.json();
            const proposals = Array.isArray(data.proposals) ? data.proposals : [];
            const batches = Array.isArray(data.batches) ? data.batches : rebuildBatches(proposals);
            set({ proposals, batches });
        } finally {
            set({ loading: false });
        }
    },

    fetchLatestReport: async () => {
        try {
            const res = await apiFetch('/api/v1/ai/reports/latest');
            if (!res.ok) return;
            const data: { report?: AIReport | null } = await res.json();
            set({ latestReport: data.report ?? null });
        } catch {
            // Silent ignore if offline
        }
    },

    acceptProposal: async (id: string) => {
        const res = await apiFetch(`/api/v1/ai/proposals/${encodeURIComponent(id)}/accept`, { method: 'POST' });
        if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
        const next = get().proposals.filter((p) => p.id !== id);
        set({ proposals: next, batches: rebuildBatches(next) });
    },

    rejectProposal: async (id: string) => {
        const res = await apiFetch(`/api/v1/ai/proposals/${encodeURIComponent(id)}/reject`, { method: 'POST' });
        if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
        const next = get().proposals.filter((p) => p.id !== id);
        set({ proposals: next, batches: rebuildBatches(next) });
    },

    acceptBatch: async (batchId: string) => {
        const res = await apiFetch(`/api/v1/ai/proposals/batch/${encodeURIComponent(batchId)}/accept`, { method: 'POST' });
        if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
        const next = get().proposals.filter((p) => p.batch_id !== batchId);
        set({ proposals: next, batches: rebuildBatches(next) });
    },

    rejectBatch: async (batchId: string) => {
        const res = await apiFetch(`/api/v1/ai/proposals/batch/${encodeURIComponent(batchId)}/reject`, { method: 'POST' });
        if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
        const next = get().proposals.filter((p) => p.batch_id !== batchId);
        set({ proposals: next, batches: rebuildBatches(next) });
    },

    deleteReport: async (id: string) => {
        const res = await apiFetch(`/api/v1/ai/reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
        if (get().latestReport?.id === id) {
            set({ latestReport: null });
        }
    },

    handleSSEProposalCreated: (proposal: AIProposal) => {
        const existing = get().proposals.filter((p) => p.id !== proposal.id);
        const next = [proposal, ...existing];
        set({ proposals: next, batches: rebuildBatches(next) });
    },

    handleSSEProposalResolved: (id?: string, batchId?: string) => {
        const next = get().proposals.filter((p) => {
            if (id && p.id === id) return false;
            if (batchId && p.batch_id === batchId) return false;
            return true;
        });
        set({ proposals: next, batches: rebuildBatches(next) });
    },

    handleSSEReportCreated: (report: AIReport) => {
        set({ latestReport: report });
    },
}));
