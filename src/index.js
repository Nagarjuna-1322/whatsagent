const { AgentManager } = require('./whatsapp-agent');
const { createServer } = require('./server');

// Prevent Windows file-lock EBUSY errors in whatsapp-web.js LocalAuth from crashing the process
process.on('uncaughtException', (err) => {
  if (err && (err.code === 'EBUSY' || String(err.message).includes('EBUSY'))) {
    console.warn('[WhatsAgent] Ignored Windows file-lock (EBUSY) during session cleanup.');
    return;
  }
  console.error('[WhatsAgent] Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  if (reason && (reason.code === 'EBUSY' || String(reason).includes('EBUSY'))) {
    console.warn('[WhatsAgent] Ignored Windows file-lock (EBUSY) rejection during session cleanup.');
    return;
  }
  console.error('[WhatsAgent] Unhandled rejection:', reason);
});

async function main() {
  const agentManager = new AgentManager();
  const server = createServer(agentManager);
  agentManager.restore();
  process.once('SIGTERM', async () => {
    server.close();
    await agentManager.shutdown();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[WhatsAgent] Fatal error:', err);
  process.exit(1);
});
