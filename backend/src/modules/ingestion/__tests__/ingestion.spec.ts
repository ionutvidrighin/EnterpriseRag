import { loadConfig } from '../../../config';
import { IngestionController } from '../ingestion-controller';
import { IngestionService } from '../ingestion-service';
import { createIngestionModule } from '..';

const ctx = { config: loadConfig({}) };

describe('ingestion module', () => {
  it('service reports ok', () => {
    expect(new IngestionService(ctx).getHealth()).toEqual({ status: 'ok' });
  });

  it('controller delegates to the service', () => {
    const service = new IngestionService(ctx);
    jest.spyOn(service, 'getHealth').mockReturnValue({ status: 'degraded' });
    expect(new IngestionController(service).getHealth()).toEqual({ status: 'degraded' });
  });

  it('bootstraps with name, router and healthy status', () => {
    const m = createIngestionModule(ctx);
    expect(m.name).toBe('ingestion');
    expect(typeof m.router).toBe('function');
    expect(m.getHealth()).toEqual({ status: 'ok' });
  });
});
