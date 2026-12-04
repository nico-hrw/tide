import { describe, it, expect } from 'vitest';
import { parseNoteTarget } from '../noteTarget';

describe('parseNoteTarget (text after "@!")', () => {
  it('returns a plain title at the root', () => {
    expect(parseNoteTarget('Einkauf')).toEqual({ safe: null, folders: [], title: 'Einkauf' });
  });

  it('reads folders from a path', () => {
    expect(parseNoteTarget('Projekte/2026/Plan')).toEqual({ safe: null, folders: ['Projekte', '2026'], title: 'Plan' });
  });

  it('reads the workspace prefix, and maps Standard to main', () => {
    expect(parseNoteTarget('Arbeit:Ideen')).toEqual({ safe: 'Arbeit', folders: [], title: 'Ideen' });
    expect(parseNoteTarget('Standard:Ideen')).toEqual({ safe: 'main', folders: [], title: 'Ideen' });
  });

  it('combines workspace and folders', () => {
    expect(parseNoteTarget('Arbeit:Ordner/Unter/Notiz')).toEqual({ safe: 'Arbeit', folders: ['Ordner', 'Unter'], title: 'Notiz' });
  });
});
