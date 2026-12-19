import { once } from 'node:events';
import { server } from '../server/index.ts';

if (!server.listening) await once(server, 'listening');
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Missing test port');
process.send?.(address.port);
process.once('disconnect', () => {
  server.close();
  server.closeAllConnections();
});
