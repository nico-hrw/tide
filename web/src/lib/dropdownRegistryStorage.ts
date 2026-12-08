import { createEncryptedSingletonStorage, type SingletonKeys } from './encryptedSingletonStorage';
import { parseDropdownDefs, type DropdownDef, type DropdownStorage } from './dropdownRegistry';

/** Server file type of the dropdown file (a free-form TEXT column, no schema change needed). */
export const DROPDOWN_FILE_TYPE = 'dropdowns';

/** The dropdown registry as one encrypted file, same pattern as the variable registry. */
export function createApiDropdownStorage(getKeys: () => SingletonKeys | null): DropdownStorage {
    return createEncryptedSingletonStorage<DropdownDef[]>(getKeys, {
        type: DROPDOWN_FILE_TYPE,
        label: 'dropdowns',
        blobName: 'dropdown',
        downloadName: 'dropdown registry',
        empty: () => [],
        parse: (text) => parseDropdownDefs(JSON.parse(text)),
    });
}
