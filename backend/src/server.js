import http from 'node:http';
import { app } from './app.js';
import { config } from './config.js';
import { attachSocketServer } from './realtime/socketServer.js';

const httpServer = http.createServer(app);
attachSocketServer(httpServer, app);

httpServer.listen(config.port, '0.0.0.0', () => {
  console.log(`Backend listening on ${config.port}`);
});
