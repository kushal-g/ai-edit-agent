import { IMessageSDK, Message } from '@photon-ai/imessage-kit';
import { getSupabaseService } from './supabase.service.js';
import { runAgent } from '../agent.js';

class IMessageService {
  private sdk: IMessageSDK | null = null;
  private isWatching = false;
  private pollInterval: NodeJS.Timeout | null = null;
  private lastMessageId: string | null = null;
  private watchChatId: string;
  private pollIntervalMs: number;
  private isPolling = false; // Lock to prevent concurrent polls
  private messageDebounceTimer: NodeJS.Timeout | null = null;
  private pendingMessages: Message[] = [];
  private debounceDelayMs = 3000; // Wait 3 seconds after last message before processing

  constructor() {
    const debug = process.env.IMESSAGE_DEBUG === 'true';

    // Get configuration from environment variables
    this.watchChatId = process.env.WATCH_CHAT_ID || '+1234567890';
    this.pollIntervalMs = parseInt(process.env.POLL_INTERVAL || '2000', 10);

    this.sdk = new IMessageSDK({
      debug,
      maxConcurrent: 5,
    });

    console.log(`📋 Configuration:`);
    console.log(`   Watch Chat ID: ${this.watchChatId}`);
    console.log(`   Poll Interval: ${this.pollIntervalMs}ms`);
  }

  private async handleNewMessage(message: Message): Promise<void> {
    console.log('\n📨 New message received:');
    console.log('  From:', message.sender || 'Unknown');
    console.log('  Name:', message.senderName || 'N/A');
    console.log('  Text:', message.text || '[No text]');
    console.log('  ID:', message.id);
    console.log('  Chat ID:', message.chatId);
    console.log('  Is Group:', message.isGroupChat);
    console.log('  Is from me:', message.isFromMe);
    console.log('  Service:', message.service);
    console.log('  Date:', message.date);

    if (message.attachments && message.attachments.length > 0) {
      console.log('  Attachments:', message.attachments.length);
      message.attachments.forEach((att, idx) => {
        console.log(`    ${idx + 1}. ${att.filename} (${att.mimeType})`);
        console.log(`       Path: ${att.path}`);
        console.log(`       Size: ${(att.size / 1024).toFixed(2)} KB`);
        console.log(`       Is Image: ${att.isImage}`);
      });
    }

    // Store message in Supabase
    const supabaseService = getSupabaseService();
    if (supabaseService.isConfigured()) {
      await supabaseService.storeMessage(message);
    }

    // Only process messages from others (not from me)
    if (!message.isFromMe && message.text) {
      this.debouncedProcessMessage(message);
    }
  }

  /**
   * Debounce message processing to wait for message bursts to complete
   */
  private debouncedProcessMessage(message: Message): void {
    // Add message to pending queue
    this.pendingMessages.push(message);

    // Clear existing timer
    if (this.messageDebounceTimer) {
      clearTimeout(this.messageDebounceTimer);
    }

    console.log(`⏱️  Debouncing... waiting ${this.debounceDelayMs}ms for more messages`);

    // Set new timer to process messages after delay
    this.messageDebounceTimer = setTimeout(async () => {
      await this.processMessageBatch();
    }, this.debounceDelayMs);
  }

  /**
   * Process batched messages and generate agent response
   */
  private async processMessageBatch(): Promise<void> {
    if (this.pendingMessages.length === 0) {
      return;
    }

    console.log(`\n🔄 Processing ${this.pendingMessages.length} pending message(s)`);

    try {
      // Check if Anthropic API key is configured
      if (!process.env.ANTHROPIC_API_KEY) {
        console.log('⚠️  Anthropic API key not configured - skipping auto-reply');
        this.pendingMessages = [];
        return;
      }


      console.log(`🤖 Running agent with user input: "${this.pendingMessages}"`);

      // Generate response using the agent (with conversation history from chatId)
      const response = await runAgent(this.watchChatId);

      if (response) {
        // Send response via iMessage
        console.log(`\n💬 Sending agent response...`);
        console.log(response)
        await this.sendMessage(this.watchChatId, response);
        console.log('✅ Response sent successfully');
      } else {
        console.log('⚠️  No response generated');
      }
    } catch (error) {
      console.error('❌ Error processing message batch:', error);
    } finally {
      // Clear pending messages
      this.pendingMessages = [];
    }
  }

  private async pollForMessages(): Promise<void> {
    if (!this.sdk) return;

    // Prevent concurrent polls
    if (this.isPolling) {
      console.log('⏭️  Skipping poll - previous poll still in progress');
      return;
    }

    this.isPolling = true;
    try {
      // Get the last message ID from Supabase (if configured)
      const supabaseService = getSupabaseService();
      if (this.lastMessageId === null && supabaseService.isConfigured()) {
        const dbLastMessageId = await supabaseService.getLatestMessageId(this.watchChatId);
        if (dbLastMessageId) {
          this.lastMessageId = dbLastMessageId;
          console.log(`📍 Resuming from database - last message ID: ${this.lastMessageId}`);
        }
      }

      // Query messages for the specific chatId
      const result = await this.sdk.getMessages({
        chatId: this.watchChatId,
        excludeOwnMessages: false, // Include messages sent by me
      });

      if (result.messages.length === 0) {
        return;
      }

      // Get the most recent message
      const latestMessage = result.messages[0];

      // If this is the first poll, just store the latest message ID
      if (this.lastMessageId === null) {
        this.lastMessageId = latestMessage.id;
        console.log(`📍 Starting to watch chat: ${this.watchChatId}`);
        console.log(`   Latest message ID: ${this.lastMessageId}`);
        return;
      }

      // Check if there are new messages
      const newMessages: Message[] = [];
      for (const message of result.messages) {
        if (message.id === this.lastMessageId) {
          break; // Found the last message we saw, stop here
        }
        newMessages.push(message);
      }

      // Process new messages (in chronological order)
      for (const message of newMessages.reverse()) {
        await this.handleNewMessage(message);
      }

      // Update the last seen message ID
      if (newMessages.length > 0) {
        this.lastMessageId = latestMessage.id;
      }
    } catch (error) {
      console.error('❌ Error polling for messages:', error);
    } finally {
      this.isPolling = false;
    }
  }

  async startWatching(): Promise<void> {
    if (!this.sdk) {
      throw new Error('SDK not initialized');
    }

    if (this.isWatching) {
      console.log('⚠️  Already watching for messages');
      return;
    }

    try {
      // Start polling every 2 seconds
      this.isWatching = true;

      // Do initial poll
      await this.pollForMessages();

      // Set up interval
      this.pollInterval = setInterval(() => {
        this.pollForMessages();
      }, this.pollIntervalMs);

      console.log(`✅ Started watching chat: ${this.watchChatId}`);
    } catch (error) {
      console.error('Failed to start watching:', error);
      throw error;
    }
  }

  stopWatching(): void {
    if (!this.isWatching) {
      console.log('⚠️  Not currently watching');
      return;
    }

    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }

    this.isWatching = false;
    this.lastMessageId = null;
    console.log('🛑 Stopped watching for iMessages');
  }

  setWatchChatId(chatId: string): void {
    const wasWatching = this.isWatching;

    if (wasWatching) {
      this.stopWatching();
    }

    this.watchChatId = chatId;
    console.log(`📍 Watch chatId set to: ${chatId}`);

    if (wasWatching) {
      this.startWatching();
    }
  }

  getWatchChatId(): string {
    return this.watchChatId;
  }

  async close(): Promise<void> {
    if (!this.sdk) return;

    try {
      await this.sdk.close();
      this.isWatching = false;
      console.log('👋 Closed iMessage SDK');
    } catch (error) {
      console.error('Error closing iMessage SDK:', error);
      throw error;
    }
  }

  async sendMessage(to: string, content: string | { text?: string; images?: string[]; files?: string[] }): Promise<any> {
    if (!this.sdk) {
      throw new Error('SDK not initialized');
    }
    console.log(to, content)
    return this.sdk.send(to, content);
  }

  async getChats(options?: any): Promise<any> {
    if (!this.sdk) {
      throw new Error('SDK not initialized');
    }

    return this.sdk.listChats(options);
  }

  async getMessages(filter?: any): Promise<any> {
    if (!this.sdk) {
      throw new Error('SDK not initialized');
    }

    return this.sdk.getMessages(filter);
  }

  async getUnreadMessages(): Promise<any> {
    if (!this.sdk) {
      throw new Error('SDK not initialized');
    }

    return this.sdk.getUnreadMessages();
  }

  getWatchingStatus(): boolean {
    return this.isWatching;
  }

  getSDK(): IMessageSDK | null {
    return this.sdk;
  }
}

// Singleton instance
let iMessageServiceInstance: IMessageService | null = null;

export const getIMessageService = (): IMessageService => {
  if (!iMessageServiceInstance) {
    iMessageServiceInstance = new IMessageService();
  }
  return iMessageServiceInstance;
};

export default IMessageService;
