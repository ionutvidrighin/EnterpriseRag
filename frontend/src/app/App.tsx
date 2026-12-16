import type { ChatRequest } from '@enterprise-rag/shared';
import { API_BASE_URL } from '../lib/api';

const sample: ChatRequest = { query: 'hello world' };

export function App() {
  return (
    <main>
      <h1>Enterprise RAG</h1>
      <p>Hello world. API base URL: {API_BASE_URL}</p>
      <p>Sample query type: {sample.query}</p>
    </main>
  );
}
