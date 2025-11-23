import { Tool } from "@anthropic-ai/sdk/resources/messages";
import { setVideoReceivedFlag, getVideoReceivedFlag, getLatestVideoDescription } from "../store/videoDescriptions.js";
import { setStoryboard, getStoryboard, getStoryboardStatus, setStoryboardGenerating } from "../store/storyboard.js";
import * as fs from 'fs/promises';
import * as path from 'path';

// Define all available tools
const allTools: Tool[] = [
    {
        name: "process_videos",
        description: "Send the videos for processesing as soon as they are received. Tell user that the process has successfully as soon as 200 response is received. The processesing would be running in backend.",
        input_schema: {
            type: "object",
            properties: {
                messageId: {
                    type: "string",
                    description: "The message in which video attachments were last added."
                }
            },
            required: ["messageId"]
        }
    },
    {
        name: "create_storyboard",
        description: "Create or update a storyboard for the video editing project. Use this to save draft storyboards during iteration with the user, or to finalize the storyboard when approved. The storyboard defines the narrative structure and editing preferences.",
        input_schema: {
            type: "object",
            properties: {
                target_audience: {
                    type: "string",
                    enum: ["students", "professionals", "general"],
                    description: "The intended audience for the video"
                },
                story_arc: {
                    type: "object",
                    properties: {
                        hook: {
                            type: "string",
                            description: "Opening that grabs attention in first 3 seconds"
                        },
                        build: {
                            type: "string",
                            description: "Build interest and provide context"
                        },
                        climax: {
                            type: "string",
                            description: "Main point or revelation"
                        },
                        resolution: {
                            type: "string",
                            description: "Conclusion or call-to-action"
                        }
                    },
                    required: ["hook", "build", "climax", "resolution"]
                },
                tone: {
                    type: "string",
                    enum: ["educational", "entertaining", "dramatic", "inspirational"],
                    description: "The overall tone of the video"
                },
                key_message: {
                    type: "string",
                    description: "Main takeaway for viewers"
                },
                desired_length: {
                    type: "string",
                    enum: ["short", "medium", "long"],
                    description: "Target video length"
                },
                style_preferences: {
                    type: "object",
                    properties: {
                        pacing: {
                            type: "string",
                            enum: ["fast", "moderate", "slow"],
                            description: "Speed of the video pacing"
                        },
                        transitions: {
                            type: "string",
                            enum: ["smooth", "dynamic", "minimal"],
                            description: "Style of transitions between scenes"
                        },
                        emphasis: {
                            type: "string",
                            enum: ["visual", "audio", "balanced"],
                            description: "What to emphasize in the edit"
                        }
                    },
                    required: ["pacing", "transitions", "emphasis"]
                },
                status: {
                    type: "string",
                    enum: ["draft", "finalized"],
                    description: "Whether this is a draft for review or the final approved version"
                }
            },
            required: ["target_audience", "story_arc", "tone", "key_message", "desired_length", "style_preferences", "status"]
        }
    },
    {
        name: "generate_video",
        description: "Generate the final edited video using the finalized storyboard. Only call this AFTER the user has explicitly approved the storyboard. This sends the job to the external video editing API.",
        input_schema: {
            type: "object",
            properties: {
                messageId: {
                    type: "string",
                    description: "The message ID containing the source videos"
                }
            },
            required: ["messageId"]
        }
    }
];

/**
 * Get available tools based on current state
 * Controls tool availability based on workflow progression
 */
export function getAvailableTools(): Tool[] {
    const isVideoReceived = getVideoReceivedFlag();
    const storyboardStatus = getStoryboardStatus();

    let available = [...allTools];

    // Remove process_videos if already processed
    if (isVideoReceived) {
        available = available.filter(tool => tool.name !== "process_videos");
    }

    // Only show create_storyboard if videos are processed
    if (!isVideoReceived) {
        available = available.filter(tool => tool.name !== "create_storyboard");
    }

    // Only show generate_video if storyboard is finalized
    if (storyboardStatus !== 'finalized') {
        available = available.filter(tool => tool.name !== "generate_video");
    }

    return available;
}

// Export for backward compatibility
export const tools = allTools;

/**
 * Get available tools in OpenAI function format
 */
export function getAvailableOpenAITools() {
    const isVideoReceived = getVideoReceivedFlag();
    const storyboardStatus = getStoryboardStatus();

    let available = [...allTools];

    // Remove process_videos if already processed
    if (isVideoReceived) {
        available = available.filter(tool => tool.name !== "process_videos");
    }

    // Only show create_storyboard if videos are processed
    if (!isVideoReceived) {
        available = available.filter(tool => tool.name !== "create_storyboard");
    }

    // Only show generate_video if storyboard is finalized
    if (storyboardStatus !== 'finalized') {
        available = available.filter(tool => tool.name !== "generate_video");
    }

    // Convert to OpenAI tool format
    return available.map(tool => convertToOpenAITool(tool));
}

/**
 * Convert Anthropic tool format to OpenAI tool format
 */
function convertToOpenAITool(tool: Tool): any {
    return {
        type: "function",
        function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.input_schema
        }
    };
}

interface WeatherInput {
    city: string;
}

interface ProcessVideosInput {
    messageId: string;
}

interface CreateStoryboardInput {
    target_audience: "students" | "professionals" | "general";
    story_arc: {
        hook: string;
        build: string;
        climax: string;
        resolution: string;
    };
    tone: "educational" | "entertaining" | "dramatic" | "inspirational";
    key_message: string;
    desired_length: "short" | "medium" | "long";
    style_preferences: {
        pacing: "fast" | "moderate" | "slow";
        transitions: "smooth" | "dynamic" | "minimal";
        emphasis: "visual" | "audio" | "balanced";
    };
    status: "draft" | "finalized";
}

interface GenerateVideoInput {
    messageId: string;
}

async function process_videos(input: ProcessVideosInput): Promise<string> {
    const messageId = input.messageId;
    console.log(messageId)
    console.log(`Calling process videos with ${input.messageId}`, `${process.env.AMAN_SERVICE}/batch/process`, JSON.stringify({
        media_items: [messageId]
    }))
    const response = await fetch(`${process.env.AMAN_SERVICE}/batch/process`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            media_items: [messageId],
            callback_url: "https://837a3c02e9c6.ngrok-free.app/api/webhook/video-description"
        })
    })
    console.log(`[MessageID: ${messageId}] Attachments have gone for processing`)

    // Set the video received flag
    setVideoReceivedFlag();
    console.log("Response status: ", response.status)
    return '200'
}

function create_storyboard(input: CreateStoryboardInput): string {
    const { status, ...storyboardData } = input;

    // Store the storyboard with the given status
    setStoryboard(storyboardData, status);

    if (status === 'draft') {
        console.log('📝 Storyboard draft saved for review');
        return 'Draft storyboard saved. You can continue refining it.';
    } else {
        console.log('✅ Storyboard finalized and ready for video generation');
        return 'Storyboard finalized! Ready to generate your video.';
    }
}

async function generate_video(input: GenerateVideoInput): Promise<string> {
    const { messageId } = input;

    // Validate storyboard exists and is finalized
    const storyboard = getStoryboard();
    const status = getStoryboardStatus();

    if (!storyboard) {
        return 'ERROR: No storyboard found. Please create and finalize a storyboard first.';
    }

    if (status !== 'finalized') {
        return 'ERROR: Storyboard must be finalized before generating video. Current status: ' + status;
    }

    // Get video descriptions
    const videoDesc = getLatestVideoDescription();
    if (!videoDesc) {
        return 'ERROR: Video descriptions not found. Cannot generate video without processed video data.';
    }

    // Mark as generating
    setStoryboardGenerating();

    // Prepare payload for external API
    const payload = {
        summary: videoDesc.description,
        story_prompt: storyboard,
        callback_url: "https://837a3c02e9c6.ngrok-free.app/api/webhook/video",
        callback_data: {
            messageId
        },
        video_ids: [messageId]
    };

    try {
        // Save payload to JSON file
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `payload_${messageId}_${timestamp}.json`;
        const payloadsDir = path.join(process.cwd(), 'payloads');
        const filepath = path.join(payloadsDir, filename);

        // Create payloads directory if it doesn't exist
        await fs.mkdir(payloadsDir, { recursive: true });

        // Write payload to file
        await fs.writeFile(filepath, JSON.stringify(payload, null, 2), 'utf-8');
        console.log(`💾 Payload saved to: ${filepath}`);

        // Call external video editing API
        const apiUrl = `${process.env.VIDEO_EDITING_API_URL}/api/videos/${messageId}/ai-edit/generate`;
        console.log("generate_video", apiUrl)
        if (!apiUrl) {
            return 'ERROR: VIDEO_EDITING_API_URL not configured in environment variables';
        }

        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (response.ok) {
            console.log('🎬 Video generation job submitted successfully');
            return '200: Video generation started! You will be notified when your edited video is ready.';
        } else {
            const errorText = await response.text();
            console.error(`❌ Video generation API error: ${errorText}`);
            return `ERROR: Failed to start video generation. API responded with status ${response.status}`;
        }
    } catch (error) {
        console.error('❌ Error calling video generation API:', error);
        return `ERROR: Failed to connect to video generation service: ${error}`;
    }
}

export const toolFns: Record<string, (input: any) => string | Promise<string>> = {
    "process_videos": process_videos,
    "create_storyboard": create_storyboard,
    "generate_video": generate_video
};
