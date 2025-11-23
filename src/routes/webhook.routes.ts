import { Request, Response, Router } from 'express';
import { setVideoDescription } from '../store/videoDescriptions.js';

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

export default router;