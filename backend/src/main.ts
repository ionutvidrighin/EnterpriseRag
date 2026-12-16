import { app } from './app';
import { loadConfig } from './config';

const { port } = loadConfig();

app.listen(port, () => {
  process.stdout.write(`Backend listening on port ${port}\n`);
});
