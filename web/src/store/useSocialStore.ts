import { create } from 'zustand';
import { apiFetch } from '@/lib/api';

export type UserStatus = 'online' | 'away' | 'offline';

export interface SocialContact {
    contact_row_id: string;
    status: string;
    partner: {
        id: string;
        username: string;
        email: string;
        public_key: string;
        avatar_seed: string;
        avatar_salt: string;
        avatar_style: string;
        status?: UserStatus;
    };
}

export interface ContactRequest {
    id: string;
    user_id: string;
    username: string;
    avatar_seed: string;
    avatar_salt?: string;
    avatar_style: string;
    created_at: string;
}

interface SocialState {
    contacts: SocialContact[];
    pendingRequests: ContactRequest[];
    sentRequests: Record<string, boolean>; // track locally sent requests
    unreadMessageCount: number;
    isFetching: boolean;
    myStatus: UserStatus;
    partnerStatuses: Record<string, UserStatus>;

    setMyStatus: (status: UserStatus) => Promise<void>;
    updatePartnerStatus: (userId: string, status: UserStatus) => void;
    incrementUnreadMessages: () => void;
    clearUnreadMessages: () => void;
    fetchContacts: () => Promise<void>;
    fetchPendingRequests: () => Promise<void>;
    sendRequest: (targetUserId: string) => Promise<boolean>;
    acceptRequest: (requestId: string) => Promise<boolean>;
    declineRequest: (requestId: string) => Promise<boolean>;
    removeContact: (contactUserId: string) => Promise<boolean>;

    // Derived
    requestCount: () => number;
    isContact: (userId: string) => boolean;
    hasSentRequest: (userId: string) => boolean;
}

export const useSocialStore = create<SocialState>((set, get) => ({
    contacts: [],
    pendingRequests: [],
    sentRequests: {},
    unreadMessageCount: 0,
    isFetching: false,
    myStatus: (typeof window !== 'undefined' ? (localStorage.getItem('tide_user_status') as UserStatus) || 'online' : 'online'),
    partnerStatuses: {},

    incrementUnreadMessages: () => set((s) => ({ unreadMessageCount: s.unreadMessageCount + 1 })),
    clearUnreadMessages: () => set({ unreadMessageCount: 0 }),

    setMyStatus: async (status: UserStatus) => {
        set({ myStatus: status });
        if (typeof window !== 'undefined') {
            try {
                localStorage.setItem('tide_user_status', status);
            } catch (e) {
                console.warn('Failed to save status to localStorage', e);
            }
        }
        try {
            await apiFetch('/api/v1/user/status', {
                method: 'PUT',
                body: JSON.stringify({ status }),
            });
        } catch (e) {
            console.error('[SocialStore] setMyStatus failed', e);
        }
    },

    updatePartnerStatus: (userId: string, status: UserStatus) => {
        set((s) => ({
            partnerStatuses: {
                ...s.partnerStatuses,
                [userId]: status,
            },
        }));
    },

    requestCount: () => get().pendingRequests.length,

    isContact: (userId: string) =>
        get().contacts.some(c => c.partner.id === userId),

    hasSentRequest: (userId: string) => !!get().sentRequests[userId],

    fetchContacts: async () => {
        try {
            const res = await apiFetch('/api/v1/contacts');
            if (res.ok) {
                const data = await res.json();
                if (Array.isArray(data)) {
                    set({ contacts: data });
                }
            }
        } catch (e) {
            console.error('[SocialStore] fetchContacts failed', e);
        }
    },

    fetchPendingRequests: async () => {
        try {
            console.log('[SocialStore] Fetching pending requests...');
            const res = await apiFetch('/api/v1/contacts/requests');
            if (res.ok) {
                const data = await res.json();
                console.log('[SocialStore] Pending requests data:', data);
                if (Array.isArray(data)) {
                    set({ pendingRequests: data });
                }
            } else {
                console.error('[SocialStore] Failed to fetch requests. Status:', res.status);
            }
        } catch (e) {
            console.error('[SocialStore] fetchPendingRequests failed', e);
        }
    },

    sendRequest: async (targetUserId: string) => {
        try {
            const res = await apiFetch(`/api/v1/contacts/${encodeURIComponent(targetUserId)}`, { method: 'POST' });
            if (res.ok) {
                set(s => ({ sentRequests: { ...s.sentRequests, [targetUserId]: true } }));
                return true;
            }
            return false;
        } catch (e) {
            console.error('[SocialStore] sendRequest failed', e);
            return false;
        }
    },

    acceptRequest: async (requestId: string) => {
        try {
            const res = await apiFetch(`/api/v1/contacts/accept/${encodeURIComponent(requestId)}`, { method: 'POST' });
            if (res.ok) {
                set(s => ({
                    pendingRequests: s.pendingRequests.filter(r => r.id !== requestId)
                }));
                // Refresh contacts list after accepting
                await get().fetchContacts();
                return true;
            }
            return false;
        } catch (e) {
            console.error('[SocialStore] acceptRequest failed', e);
            return false;
        }
    },

    declineRequest: async (requestId: string) => {
        try {
            const res = await apiFetch(`/api/v1/contacts/decline/${encodeURIComponent(requestId)}`, { method: 'POST' });
            if (res.ok) {
                set(s => ({
                    pendingRequests: s.pendingRequests.filter(r => r.id !== requestId)
                }));
                return true;
            }
            return false;
        } catch (e) {
            console.error('[SocialStore] declineRequest failed', e);
            return false;
        }
    },

    removeContact: async (contactUserId: string) => {
        const contact = get().contacts.find(c => c.partner.id === contactUserId);
        if (!contact) return false;
        try {
            const res = await apiFetch(`/api/v1/contacts/${encodeURIComponent(contact.contact_row_id)}`, { method: 'DELETE' });
            if (res.ok) {
                set(s => ({
                    contacts: s.contacts.filter(c => c.partner.id !== contactUserId)
                }));
                return true;
            }
            return false;
        } catch (e) {
            console.error('[SocialStore] removeContact failed', e);
            return false;
        }
    },
}));
