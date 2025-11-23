import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Message } from '@photon-ai/imessage-kit';
import * as fs from 'fs/promises';
import * as path from 'path';
import { getServerStartTime } from '../store/serverState.js';
import { getVideoReceivedFlag } from '../store/videoDescriptions.js';

interface DatabaseMessage {
  imessage_id: string;
  imessage_guid: string;
  text: string | null;
  sender: string;
  sender_name: string | null;
  chat_id: string;
  is_group_chat: boolean;
  service: string;
  is_read: boolean;
  is_from_me: boolean;
  message_date: string;
}

interface DatabaseAttachment {
  message_id: string;
  imessage_attachment_id: string;
  filename: string;
  mime_type: string;
  file_path: string;
  file_size: number;
  is_image: boolean;
  storage_path?: string;
  attachment_created_at: string;
}

class SupabaseService {
  private client: SupabaseClient | null = null;
  private isEnabled = false;
  private storageBucket: string;

  constructor() {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_ANON_KEY;
    this.storageBucket = process.env.SUPABASE_STORAGE_BUCKET || 'imessage-attachments';

    if (supabaseUrl && supabaseKey) {
      this.client = createClient(supabaseUrl, supabaseKey);
      this.isEnabled = true;
      console.log('✅ Supabase client initialized');
      console.log(`   Storage bucket: ${this.storageBucket}`);
    } else {
      console.log('⚠️  Supabase not configured - messages will not be stored');
    }
  }

  /**
   * Store a message and its attachments in Supabase
   */
  async storeMessage(message: Message): Promise<void> {
    if (!this.isEnabled || !this.client) {
      return;
    }

    try {
      // Prepare message data
      const messageData: DatabaseMessage = {
        imessage_id: message.id,
        imessage_guid: message.guid,
        text: message.text,
        sender: message.sender,
        sender_name: message.senderName,
        chat_id: message.chatId,
        is_group_chat: message.isGroupChat,
        service: message.service,
        is_read: message.isRead,
        is_from_me: message.isFromMe,
        message_date: message.date.toISOString(),
      };

      // Insert message (using upsert to handle duplicates)
      const { data: insertedMessage, error: messageError } = await this.client
        .from('messages')
        .upsert(messageData, {
          onConflict: 'imessage_id',
          ignoreDuplicates: false,
        })
        .select('id')
        .single();

      if (messageError) {
        console.error('❌ Error storing message:', messageError);
        return;
      }

      console.log(`💾 Message stored: ${message.id}`);

      // Store attachments if any
      if (message.attachments && message.attachments.length > 0 && insertedMessage) {
        await this.storeAttachments(insertedMessage.id, message.attachments);
      }
    } catch (error) {
      console.error('❌ Error in storeMessage:', error);
    }
  }

  /**
   * Upload a file to Supabase Storage
   */
  private async uploadFileToStorage(
    filePath: string,
    filename: string,
    mimeType: string
  ): Promise<string | null> {
    if (!this.client) return null;

    try {
      // Check if file exists
      try {
        await fs.access(filePath);
      } catch {
        console.error(`   ⚠️  File not found: ${filePath}`);
        return null;
      }

      // Read file
      const fileBuffer = await fs.readFile(filePath);

      // Generate unique storage path: attachments/{date}/{timestamp}_{filename}
      // Sanitize filename: replace spaces and special chars with underscores
      const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const date = new Date().toISOString().split('T')[0];
      const timestamp = Date.now();
      const storagePath = `attachments/${date}/${timestamp}_${sanitizedFilename}`;

      // Upload to Supabase Storage
      const { error } = await this.client.storage
        .from(this.storageBucket)
        .upload(storagePath, fileBuffer, {
          contentType: mimeType,
          upsert: false, // Don't overwrite existing files
        });

      if (error) {
        // If file already exists, that's okay - return the path
        if (error.message.includes('already exists')) {
          return storagePath;
        }
        console.error(`   ❌ Error uploading file: ${error.message}`);
        return null;
      }

      console.log(`   ⬆️  Uploaded: ${filename} -> ${storagePath}`);
      return storagePath;
    } catch (error) {
      console.error(`   ❌ Error in uploadFileToStorage:`, error);
      return null;
    }
  }

  /**
   * Store attachments for a message
   */
  private async storeAttachments(
    messageId: string,
    attachments: readonly {
      id: string;
      filename: string;
      mimeType: string;
      path: string;
      size: number;
      isImage: boolean;
      createdAt: Date;
    }[]
  ): Promise<void> {
    if (!this.client) return;

    try {
      const attachmentData: DatabaseAttachment[] = [];
      let newUploads = 0;
      let existingCount = 0;

      // Upload each attachment to storage and prepare database records
      for (const att of attachments) {
        // Check if this attachment already exists in the database
        const { data: existing } = await this.client
          .from('attachments')
          .select('storage_path')
          .eq('imessage_attachment_id', att.id)
          .single();

        let storagePath: string | undefined;

        if (existing && existing.storage_path) {
          // Attachment already exists with a storage path, reuse it
          storagePath = existing.storage_path;
          existingCount++;
          console.log(`   ♻️  Reusing existing: ${att.filename}`);
        } else {
          // Upload new file to Supabase Storage
          const uploadedPath = await this.uploadFileToStorage(
            att.path,
            att.filename,
            att.mimeType
          );
          storagePath = uploadedPath || undefined;
          if (uploadedPath) newUploads++;
        }

        attachmentData.push({
          message_id: messageId,
          imessage_attachment_id: att.id,
          filename: att.filename,
          mime_type: att.mimeType,
          file_path: att.path,
          file_size: att.size,
          is_image: att.isImage,
          storage_path: storagePath,
          attachment_created_at: att.createdAt.toISOString(),
        });
      }

      // Insert attachment records into database
      const { error } = await this.client
        .from('attachments')
        .upsert(attachmentData, {
          onConflict: 'imessage_attachment_id',
          ignoreDuplicates: false, // Update if exists
        });

      if (error) {
        console.error('❌ Error storing attachments:', error);
        return;
      }

      console.log(`   📎 Stored ${attachments.length} attachment(s) (${newUploads} new uploads, ${existingCount} reused)`);
    } catch (error) {
      console.error('❌ Error in storeAttachments:', error);
    }
  }

  /**
   * Get the most recent message from Supabase for a chat
   */
  async getLatestMessageId(chatId: string): Promise<string | null> {
    if (!this.client) return null;

    try {
      const { data, error } = await this.client
        .from('messages')
        .select('imessage_id')
        .eq('chat_id', chatId)
        .order('message_date', { ascending: false })
        .limit(1)
        .single();

      if (error) {
        // No messages found is not an error
        if (error.code === 'PGRST116') {
          return null;
        }
        console.error('❌ Error getting latest message:', error);
        return null;
      }

      return data?.imessage_id || null;
    } catch (error) {
      console.error('❌ Error in getLatestMessageId:', error);
      return null;
    }
  }

  /**
   * Get conversation history for a chat
   */
  async getConversationHistory(chatId: string): Promise<Array<{
    messageId: string;
    text: string | null;
    isFromMe: boolean;
    timestamp: Date;
    attachments: Array<{
      filename: string;
      mimeType: string;
      isImage: boolean;
      storagePath?: string;
    }>;
  }>> {
    if (!this.client) return [];

    try {
      const { data: messages, error } = await this.client
        .from('messages')
        .select('id, text, is_from_me, message_date')
        .eq('chat_id', chatId)
        .order('message_date', { ascending: true })

      if (error) {
        console.error('❌ Error getting conversation history:', error);
        return [];
      }

      // Fetch attachments for each message
      let result = await Promise.all((messages || []).map(async (msg) => {
        const { data: attachments } = await this.client!
          .from('attachments')
          .select('filename, mime_type, is_image, storage_path')
          .eq('message_id', msg.id);

        return {
          messageId: msg.id,
          text: msg.text,
          isFromMe: msg.is_from_me,
          timestamp: new Date(msg.message_date),
          attachments: (attachments || []).map(att => ({
            filename: att.filename,
            mimeType: att.mime_type,
            isImage: att.is_image,
            storagePath: att.storage_path,
          })),
        };
      }));

      // Filter to only messages after server start time
      const serverStartTime = getServerStartTime();
      if (serverStartTime) {
        result = result.filter((msg, idx) => {
          console.log(idx, msg.text, msg.timestamp, serverStartTime, msg.timestamp >= serverStartTime)
          return msg.timestamp >= serverStartTime
        });
        console.log(`🕐 Filtered to ${result.length} messages after server start (${serverStartTime.toISOString()})`);
      }

      // If video has been received, filter to only messages after the latest video message
      const isVideoReceived = getVideoReceivedFlag();
      if (isVideoReceived && result.length > 0) {
        // Find the index of the LAST message with a video attachment
        let lastVideoIndex = -1;
        for (let i = result.length - 1; i >= 0; i--) {
          const hasVideo = result[i].attachments.some(att => att.mimeType.startsWith('video/'));
          if (hasVideo) {
            lastVideoIndex = i;
            break;
          }
        }

        // If we found a video, only keep messages from that point onwards
        if (lastVideoIndex !== -1) {
          result = result.slice(lastVideoIndex);
          console.log(`🎥 Filtered to ${result.length} messages after latest video`);
        }
      }

      return result;
    } catch (error) {
      console.error('❌ Error in getConversationHistory:', error);
      return [];
    }
  }

  /**
   * Check if Supabase is enabled
   */
  isConfigured(): boolean {
    return this.isEnabled;
  }

  /**
   * Get Supabase client (for custom queries)
   */
  getClient(): SupabaseClient | null {
    return this.client;
  }
}

// Singleton instance
let supabaseServiceInstance: SupabaseService | null = null;

export const getSupabaseService = (): SupabaseService => {
  if (!supabaseServiceInstance) {
    supabaseServiceInstance = new SupabaseService();
  }
  return supabaseServiceInstance;
};

export default SupabaseService;
