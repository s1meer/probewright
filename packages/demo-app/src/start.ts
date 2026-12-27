import * as process from 'node:process';
import { createServer } from './server.js';

if (!process.env.DEMO_LOGIN_PASSWORD) {
  process.stderr.write('DEMO_LOGIN_PASSWORD is not set\n');
  process.exit(1);
}

const port = Number(process.env.PORT ?? 4300);
const server = createServer();
server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Demo app listening on http://127.0.0.1:${port}\n`);
});
