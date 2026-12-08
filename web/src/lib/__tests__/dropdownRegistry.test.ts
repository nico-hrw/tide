import { describe, it, expect, vi } from 'vitest';
import { DropdownRegistry, isDropdownDef, parseDropdownDefs, type DropdownDef, type DropdownStorage } from '../dropdownRegistry';

const status: DropdownDef = {
  id: 'd1',
  name: 'Status',
  options: [
    { id: 'o1', label: 'Offen', color: '#EAF3DE' },
    { id: 'o2', label: 'In Arbeit', color: '#FAEEDA' },
  ],
};

function fakeStorage(initial: unknown[] = []) {
  const state = { remote: initial as DropdownDef[], loads: 0, saves: 0 };
  const storage: DropdownStorage = {
    load: async () => { state.loads++; return structuredClone(state.remote) as DropdownDef[]; },
    save: async (defs) => { state.saves++; state.remote = structuredClone(defs); },
  };
  return { state, storage };
}

describe('isDropdownDef / parseDropdownDefs', () => {
  it('accepts a well-formed dropdown with a color per option', () => {
    expect(isDropdownDef(status)).toBe(true);
  });

  it('rejects an option color that is not a 6-digit hex value', () => {
    const bad = { ...status, options: [{ id: 'o1', label: 'x', color: 'red; background:url(x)' }] };
    expect(isDropdownDef(bad)).toBe(false);
  });

  it('rejects options without string id and label', () => {
    expect(isDropdownDef({ ...status, options: [{ id: 1, label: 'x', color: '#EAF3DE' }] })).toBe(false);
  });

  it('drops damaged entries and keeps valid ones', () => {
    expect(parseDropdownDefs([status, { nope: true }, null])).toEqual([status]);
  });

  it('returns an empty list for non-array input', () => {
    expect(parseDropdownDefs({ id: 'x' })).toEqual([]);
  });

  it('takes the old single color of a dropdown over to every option without one', () => {
    const legacy = { id: 'd9', name: 'Alt', color: '#FBEAF0', options: [{ id: 'a', label: 'Eins' }, { id: 'b', label: 'Zwei' }] };
    expect(parseDropdownDefs([legacy])).toEqual([{
      id: 'd9',
      name: 'Alt',
      options: [
        { id: 'a', label: 'Eins', color: '#FBEAF0' },
        { id: 'b', label: 'Zwei', color: '#FBEAF0' },
      ],
    }]);
  });
});

describe('DropdownRegistry', () => {
  it('loads once and exposes definitions synchronously afterwards', async () => {
    const { state, storage } = fakeStorage([status]);
    const reg = new DropdownRegistry(storage);
    expect(reg.definitions()).toEqual([]);
    await reg.ensureLoaded();
    await reg.ensureLoaded();
    expect(state.loads).toBe(1);
    expect(reg.get('d1')?.name).toBe('Status');
  });

  it('retries the load after a failure', async () => {
    let fail = true;
    const storage: DropdownStorage = {
      load: async () => { if (fail) throw new Error('502'); return [status]; },
      save: async () => undefined,
    };
    const reg = new DropdownRegistry(storage);
    await expect(reg.ensureLoaded()).rejects.toThrow('502');
    fail = false;
    await reg.ensureLoaded();
    expect(reg.get('d1')).toBeDefined();
  });

  it('notifies subscribers after an upsert and saves the whole list', async () => {
    const { state, storage } = fakeStorage();
    const reg = new DropdownRegistry(storage);
    const cb = vi.fn();
    reg.subscribe(cb);
    await reg.upsert(status);
    expect(state.saves).toBe(1);
    expect(state.remote).toEqual([status]);
    expect(cb).toHaveBeenCalled();
  });

  it('replaces an existing dropdown with the same id instead of duplicating it', async () => {
    const { state, storage } = fakeStorage([status]);
    const reg = new DropdownRegistry(storage);
    await reg.upsert({ ...status, name: 'Umbenannt' });
    expect(state.remote).toHaveLength(1);
    expect(state.remote[0].name).toBe('Umbenannt');
  });

  it('keeps changes that another device saved in the meantime', async () => {
    const other: DropdownDef = { ...status, id: 'd2', name: 'Priorität' };
    const { state, storage } = fakeStorage([status]);
    const reg = new DropdownRegistry(storage);
    await reg.ensureLoaded();
    state.remote = [status, other]; // written by another device after we loaded
    await reg.remove('d1');
    expect(state.remote).toEqual([other]);
  });
});

import { DROPDOWN_PALETTE, isHexColor } from '../dropdownRegistry';

describe('color presets', () => {
  it('offers 16 valid hex colors', () => {
    expect(DROPDOWN_PALETTE).toHaveLength(16);
    expect(DROPDOWN_PALETTE.every(isHexColor)).toBe(true);
  });
});
