import { API_BASE_PATH } from '../config';

export const buildApiPath = (path: string): string =>
  `${API_BASE_PATH}/${path.replace(/^\/+/, '')}`;
