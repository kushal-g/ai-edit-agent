import { Request, Response, Router } from 'express';
import { setVideoDescription } from '../store/videoDescriptions.js';
import { getSupabaseService } from '../services/supabase.service.js';
import { getIMessageService } from '../services/imessage.service.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

const router = Router();

// POST /api/webhook/video-description
// Receives video descriptions from external processing service
router.post('/video-description', (req: Request, res: Response) => {
    const { messageIds, description } = req.body;

    if (messageIds?.length == 0) {
        return res.status(400).json({ error: 'messageId is required' });
    }

    if (!description) {
        return res.status(400).json({ error: 'description is required' });
    }

    try {
        // Store the video description in global store
        setVideoDescription(messageIds[0], description);

        return res.status(200).json({
            success: true,
            message: 'Video description stored successfully',
            messageIds: messageIds[0]
        });
    } catch (error) {
        console.error('❌ Error storing video description:', error);
        return res.status(500).json({ error: 'Failed to store video description' });
    }
});

// POST /api/webhook/video
// Receives edited video URL from external service and sends to iMessage
router.post('/video', async (req: Request, res: Response) => {
    const { storage_url, callback_data } = req.body;

    // Validate request body
    if (!storage_url) {
        return res.status(400).json({ error: 'storage_url is required' });
    }

    if (!callback_data?.messageId) {
        return res.status(400).json({ error: 'callback_data.messageId is required' });
    }

    const { messageId } = callback_data;

    try {
        console.log(`📹 Received video webhook for message ${messageId}`);
        console.log(`   Storage URL: ${storage_url}`);

        // Get Supabase service
        const supabaseService = getSupabaseService();
        if (!supabaseService.isConfigured()) {
            console.error('❌ Supabase not configured');
            return res.status(500).json({ error: 'Supabase not configured' });
        }

        const client = supabaseService.getClient();
        if (!client) {
            console.error('❌ Supabase client not available');
            return res.status(500).json({ error: 'Supabase client not available' });
        }

        // Extract bucket and path from storage_url
        // Expected format: "bucket/path/to/file.mp4" or full Supabase URL
        let bucketName: string;
        let filePath: string;

        if (storage_url.startsWith('http')) {
            // Parse full Supabase storage URL
            // Format: https://{project}.supabase.co/storage/v1/object/public/{bucket}/{path}
            const urlMatch = storage_url.match(/\/storage\/v1\/object\/(?:public|authenticated)\/([^\/]+)\/(.+)$/);
            if (!urlMatch) {
                console.error('❌ Invalid Supabase storage URL format');
                return res.status(400).json({ error: 'Invalid storage URL format' });
            }
            bucketName = urlMatch[1];
            filePath = urlMatch[2];
        } else {
            // Assume format: "bucket/path/to/file.mp4"
            const parts = storage_url.split('/');
            if (parts.length < 2) {
                console.error('❌ Invalid storage URL format');
                return res.status(400).json({ error: 'Invalid storage URL format. Expected: bucket/path/to/file' });
            }
            bucketName = parts[0];
            filePath = parts.slice(1).join('/');
        }

        console.log(`   Bucket: ${bucketName}`);
        console.log(`   File path: ${filePath}`);

        // Download video from Supabase Storage
        const { data: videoData, error: downloadError } = await client.storage
            .from(bucketName)
            .download(filePath);

        if (downloadError || !videoData) {
            console.error('❌ Error downloading video from Supabase:', downloadError);
            return res.status(500).json({ error: 'Failed to download video from storage' });
        }

        console.log(`   ✅ Downloaded video (${(videoData.size / 1024 / 1024).toFixed(2)} MB)`);

        // Save video to temporary file
        const tempDir = os.tmpdir();
        const tempFileName = `video_${Date.now()}_${path.basename(filePath)}`;
        const tempFilePath = path.join(tempDir, tempFileName);

        // Convert Blob to Buffer
        const arrayBuffer = await videoData.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        await fs.writeFile(tempFilePath, buffer);

        console.log(`   💾 Saved to temp file: ${tempFilePath}`);

        // Get chat ID from the original message
        const iMessageService = getIMessageService();
        const chatId = iMessageService.getWatchChatId();

        console.log(`   📤 Sending video to chat: ${chatId}`);

        // Send video via iMessage
        await iMessageService.sendMessage(chatId, {
            text: 'Here is your edited video!',
            files: [tempFilePath]
        });

        console.log(`   ✅ Video sent successfully`);

        // Clean up temp file
        await fs.unlink(tempFilePath);
        console.log(`   🗑️  Cleaned up temp file`);

        return res.status(200).json({
            success: true,
            message: 'Video sent successfully',
            chatId,
            messageId
        });
    } catch (error) {
        console.error('❌ Error processing video webhook:', error);
        return res.status(500).json({
            error: 'Failed to process video webhook',
            details: error instanceof Error ? error.message : String(error)
        });
    }
});

export default router;