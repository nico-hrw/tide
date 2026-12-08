import { useDataStore } from '@/store/useDataStore';
import { DropdownRegistry } from './dropdownRegistry';
import { createApiDropdownStorage } from './dropdownRegistryStorage';

let instance: { userId: string | null; registry: DropdownRegistry } | null = null;

/** The dropdown registry of the signed-in user; a new one is created when another user signs in. */
export function getDropdownRegistry(): DropdownRegistry {
    const userId = useDataStore.getState().myId ?? null;
    if (!instance || instance.userId !== userId) {
        const storage = createApiDropdownStorage(() => {
            const s = useDataStore.getState();
            return s.privateKey && s.publicKey && s.myId
                ? { privateKey: s.privateKey, publicKey: s.publicKey, userId: s.myId }
                : null;
        });
        instance = { userId, registry: new DropdownRegistry(storage) };
    }
    return instance.registry;
}
