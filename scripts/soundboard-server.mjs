import { createAppServer } from '../server.mjs';

const port = Number(process.env.PORT) || 3001;
const { server, rooms } = createAppServer({ enableDevTools: true });

server.listen(port, '127.0.0.1', () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  console.log('Starfront Local Dev Soundboard running:');
  console.log(`  Soundboard: http://127.0.0.1:${actualPort}/tools/soundboard.html`);
  console.log(`  Game:       http://127.0.0.1:${actualPort}/`);
});

const shutdown = (signal) => {
  console.log(`Received ${signal}, shutting down soundboard server...`);
  rooms.closeAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
