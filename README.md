# iMessage Webhook Backend

A TypeScript-based Node.js backend that integrates with iMessage using the `@photon-ai/advanced-imessage-kit` SDK. This server listens to iMessage events in real-time and provides webhook endpoints for message automation.

## Features

- **Real-time iMessage Listening**: Automatically receives and processes incoming iMessage messages
- **Webhook Endpoints**: REST API for sending messages and retrieving chat data
- **Event-driven Architecture**: Real-time event handling for messages, typing indicators, group changes, and more
- **Type-safe**: Full TypeScript support with type definitions
- **Graceful Shutdown**: Proper cleanup and disconnection handling

## Prerequisites

- Node.js 18+ or Bun runtime
- macOS with iMessage configured
- Photon iMessage Server URL (subdomain provided by Photon)

## Installation

1. Install dependencies:
```bash
npm install
```

2. Configure environment variables:
```bash
cp .env.example .env
```

3. Edit `.env` and add your Photon server URL:
```env
IMESSAGE_SERVER_URL=your-subdomain.imsgd.photon.codes
PORT=3000
IMESSAGE_LOG_LEVEL=info
```

## Usage

### Development Mode
```bash
npm run dev
```

### Production Mode
```bash
npm run build
npm start
```

## API Endpoints

### GET /
Returns server information and available endpoints.

### GET /api/webhook/status
Check the iMessage connection status.

**Response:**
```json
{
  "success": true,
  "data": {
    "connected": true,
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

### POST /api/webhook/send
Send an iMessage.

**Request Body:**
```json
{
  "chatGuid": "any;-;+1234567890",
  "message": "Hello from the webhook!",
  "options": {
    "subject": "Optional subject",
    "effectId": "com.apple.messages.effect.CKConfettiEffect"
  }
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "guid": "message-guid",
    "text": "Hello from the webhook!"
  }
}
```

### GET /api/webhook/chats
Retrieve all chats.

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "guid": "chat-guid",
      "displayName": "John Doe",
      "participants": [...]
    }
  ]
}
```

### GET /api/webhook/chats/:chatGuid/messages
Get messages from a specific chat.

**Query Parameters:**
- `limit` (optional): Number of messages to retrieve (default: 50)
- `offset` (optional): Offset for pagination (default: 0)

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "guid": "message-guid",
      "text": "Message content",
      "handle": {
        "address": "+1234567890"
      }
    }
  ]
}
```

### POST /api/webhook/notifications
Receive webhook notifications (for external integrations).

**Request Body:**
```json
{
  "type": "new-message",
  "message": {
    "text": "Message content",
    "handle": {
      "address": "+1234567890"
    }
  }
}
```

## Real-time Events

The server automatically listens to and logs the following iMessage events:

- **new-message**: Incoming or sent messages
- **updated-message**: Message status changes (delivered, read)
- **message-send-error**: Failed message sends
- **chat-read-status-changed**: Chat read/unread status
- **group-name-change**: Group chat renamed
- **participant-added/removed/left**: Group membership changes
- **typing-indicator**: Typing status updates

## Event Handling

To customize message handling, edit [src/services/imessage.service.ts](src/services/imessage.service.ts):

```typescript
private handleNewMessage(message: any) {
  console.log('New message:', message.text);

  // Add your custom logic here:
  // - Auto-reply to specific messages
  // - Forward to external webhooks
  // - Store in database
  // - Trigger notifications
}
```

## Project Structure

```
photon-imessage/
├── src/
│   ├── index.ts                      # Main server entry point
│   ├── services/
│   │   └── imessage.service.ts       # iMessage SDK service
│   ├── controllers/
│   │   └── webhook.controller.ts     # Webhook endpoints logic
│   └── routes/
│       └── webhook.routes.ts         # API route definitions
├── .env                              # Environment configuration
├── tsconfig.json                     # TypeScript configuration
└── package.json                      # Dependencies
```

## Example: Sending a Message

```bash
curl -X POST http://localhost:3000/api/webhook/send \
  -H "Content-Type: application/json" \
  -d '{
    "chatGuid": "any;-;+1234567890",
    "message": "Hello from webhook!"
  }'
```

## Example: Getting Chat Status

```bash
curl http://localhost:3000/api/webhook/status
```

## Troubleshooting

### Connection Issues
- Verify your `IMESSAGE_SERVER_URL` is correct in `.env`
- Ensure your Photon server is running and accessible
- Check that iMessage is properly configured on your Mac

### Message Not Received
- The SDK will log all incoming messages to the console
- Check the `new-message` event handler in [imessage.service.ts](src/services/imessage.service.ts)

## License

MIT

## Resources

- [Advanced iMessage Kit Documentation](https://github.com/photon-hq/advanced-imessage-kit)
- [Photon Discord](https://discord.gg/RSJUUHTV)
