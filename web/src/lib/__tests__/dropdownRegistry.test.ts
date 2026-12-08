import { describe, it, expect, vi } from 'vitest';
import { DropdownRegistry, isDropdownDef, parseDropdownDefs, type DropdownDef, type DropdownStorage } from '../dropdownRegistry';

const status: DropdownDef = {
  id: 'd1',
  name: 'Status',
  color: '#EAF3DE',
  options: [{ id: 'o1', label: 'Offen' }, { id: 'o2', label: 'In Arbeit' }],
};

function fakeStorage(initial: DropdownDef[] = []) {
  const state = { remote: initial, loads: 0, saves: 0 };
  const storage: DropdownStorage = {
    load: async () => { state.loads++; return structuredClone(state.remote); },
    save: async (defs) => { state.saves++; state.remote = structuredClone(defs); },
  };
  return { state, storage };
}

describe('isDropdownDef / parseDropdownDefs', () => {
  it('accepts a well-formed dropdown', () => {
    expect(isDropdownDef(status)).toBe(true);
  });

  it('rejects a color that is not a 6-digit hex value', () => {
    expect(isDropdownDef({ ...status, color: 'red; background:url(x)' })).toBe(false);
  });

  it('rejects options without string id and label', () => {
    expect(isDropdownDef({ ...status, options: [{ id: 1, label: 'x' }] })).toBe(false);
  });

  it('drops damaged entries and keeps valid ones', () => {
    expect(parseDropdownDefs([status, { nope: true }, null])).toEqual([status]);
  });

  it('returns an empty list for non-array input', () => {
    expect(parseDropdownDefs({ id: 'x' })).toEqual([]);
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
