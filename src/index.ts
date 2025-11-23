import 'dotenv/config';
import express, { Request, Response } from 'express';
import { getIMessageService } from './services/imessage.service.js';
import webhookRoutes from './routes/webhook.routes.js';
import { setServerStartTime } from './store/serverState.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Root endpoint
app.get('/', (_req: Request, res: Response) => {
  res.json({
    message: 'iMessage Webhook Server',
    version: '2.0.0',
    sdk: '@photon-ai/imessage-kit',
    endpoints: {
      status: 'GET /api/webhook/status',
      send: 'POST /api/webhook/send',
      chats: 'GET /api/webhook/chats',
      messages: 'GET /api/webhook/messages',
      unread: 'GET /api/webhook/messages/unread',
      watchChat: 'POST /api/webhook/watch-chat',
      notifications: 'POST /api/webhook/notifications',
      videoDescription: 'POST /api/webhook/video-description',
      video: 'POST /api/webhook/video'
    }
  });
});

// Webhook routes
app.use('/api/webhook', webhookRoutes);

// Initialize iMessage service and start server
async function startServer() {
  try {
    console.log('🚀 Starting iMessage Webhook Server...\n');

    // Record server start time
    setServerStartTime();

    // Initialize iMessage SDK
    const iMessageService = getIMessageService();

    // Start watching for messages
    await iMessageService.startWatching();

    // Start Express server
    app.listen(PORT, () => {
      console.log(`\n✅ Server is running on port ${PORT}`);
      console.log(`📡 API available at http://localhost:${PORT}`);
      console.log(`📝 Documentation at http://localhost:${PORT}\n`);
    });

    // Graceful shutdown
    process.on('SIGINT', async () => {
      console.log('\n\n🛑 Shutting down gracefully...');
      iMessageService.stopWatching();
      await iMessageService.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      console.log('\n\n🛑 Shutting down gracefully...');
      iMessageService.stopWatching();
      await iMessageService.close();
      process.exit(0);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();
