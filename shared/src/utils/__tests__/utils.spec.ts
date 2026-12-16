import { API_BASE_PATH } from '../../config';
import { buildApiPath } from '..';

describe('shared utils', () => {
  it('builds an api path under the base path', () => {
    expect(buildApiPath('/health')).toBe('/api/health');
    expect(buildApiPath('chat')).toBe(`${API_BASE_PATH}/chat`);
  });
});
