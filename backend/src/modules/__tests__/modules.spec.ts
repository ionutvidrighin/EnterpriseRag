import { loadConfig } from '../../config';
import { createModules } from '..';

describe('module registry', () => {
  const modules = createModules({ config: loadConfig({}) });

  it('returns the ingestion and chat modules', () => {
    expect(modules.map((m) => m.name)).toEqual(['ingestion', 'chat']);
  });

  it('has unique module names', () => {
    const names = modules.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('reports each module healthy', () => {
    for (const m of modules) {
      expect(m.getHealth()).toEqual({ status: 'ok' });
    }
  });
});
