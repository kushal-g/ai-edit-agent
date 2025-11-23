import Anthropic from '@anthropic-ai/sdk';
import { getAvailableTools, toolFns } from "./tools/index.js";
import { getSupabaseService } from "./services/supabase.service.js";
import { getVideoReceivedFlag, getAllVideoDescriptions } from "./store/videoDescriptions.js";
import { getStoryboard, getStoryboardStatus } from "./store/storyboard.js";

const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY
});

export async function runAgent(chatId: string): Promise<string> {
    // Fetch conversation history from Supabase (filtering is now done in getConversationHistory)
    const supabaseService = getSupabaseService();
    const history = await supabaseService.getConversationHistory(chatId);

    // Build messages array from conversation history
    const messages: Anthropic.MessageParam[] = [];

    const isVideoReceived = getVideoReceivedFlag();

    history.forEach((msg) => {
        const role = msg.isFromMe ? "assistant" : "user";
        const contentParts: string[] = [];

        // Add message ID
        contentParts.push(`[Message ID: ${msg.messageId}]`);

        // Add message text if available
        if (msg.text) {
            contentParts.push(msg.text);
        }

        // Add attachment information
        if (msg.attachments && msg.attachments.length > 0) {
            msg.attachments.forEach((att) => {
                const attachmentType = att.isImage ? "image" :
                    att.mimeType.startsWith('video/') ? "video" :
                        "file";
                let attachmentInfo = `[Sent ${attachmentType}: ${att.filename}`;
                if (att.storagePath) {
                    attachmentInfo += ` (stored at: ${att.storagePath})`;
                }
                attachmentInfo += ']';
                contentParts.push(attachmentInfo);
            });
        }

        // Only add message if it has content (beyond just the message ID)
        if (contentParts.length > 1) {
            messages.push({
                role: role as "user" | "assistant",
                content: contentParts.join('\n')
            });
        }
    });

    // If no history, add a default message
    if (messages.length === 0) {
        messages.push({
            role: "user",
            content: "Hello"
        });
    }

    // Add system prompt to guide the agent's behavior
    const systemPrompt = `You are a video editing assistant helping users create engaging videos from their raw footage.

Your workflow:
1. When videos arrive, wait for video analysis to complete, then present a summary
2. Based on the video analysis, suggest a complete storyboard that matches the content
3. Collaborate with the user to refine the storyboard through conversation
4. When the user approves, finalize the storyboard
5. Generate the edited video only after explicit user approval

Guidelines:
- Be conversational and creative when suggesting storyboards
- Ask clarifying questions about the user's vision and goals
- Iterate on the storyboard based on user feedback
- Clearly present the storyboard structure before finalizing
- Only generate video after user explicitly approves`;

    messages.unshift({
        role: "user",
        content: systemPrompt
    });

    // Inject video descriptions if available
    if (isVideoReceived) {
        const videoDescs = getAllVideoDescriptions();
        if (videoDescs.length > 0) {
            const videoContext = videoDescs.map(desc =>
                `Video Analysis (Message ID: ${desc.messageId}):\n${JSON.stringify(desc.description, null, 2)}`
            ).join('\n\n');

            messages.push({
                role: "user",
                content: `[VIDEO ANALYSIS COMPLETE]\n\n${videoContext}\n\nPlease review the video analysis and help the user create a storyboard for editing.`
            });
        }
    }

    // Inject storyboard context if it exists
    const currentStoryboard = getStoryboard();
    const storyboardStatus = getStoryboardStatus();
    if (currentStoryboard && storyboardStatus) {
        messages.push({
            role: "user",
            content: `[CURRENT STORYBOARD - Status: ${storyboardStatus}]\n${JSON.stringify(currentStoryboard, null, 2)}`
        });
    }

    console.log("📋 Messages being sent to API:", JSON.stringify(messages, null, 2));

    // Get available tools based on current state
    const availableTools = getAvailableTools();
    console.log(`🔧 Available tools: ${availableTools.map(t => t.name).join(', ')}`);

    const response = await client.messages.create({
        model: "claude-3-7-sonnet-latest",
        max_tokens: 1024,
        messages: messages,
        tools: availableTools
    });

    // Handle tool use
    if (response.stop_reason === "tool_use") {
        const toolUse = response.content.find(block => block.type === "tool_use");

        if (toolUse && toolUse.type === "tool_use") {
            console.log("response", response.content);

            const fn = toolFns[toolUse.name];
            const toolResult = await fn(toolUse.input);

            // Continue conversation with tool result
            messages.push({ role: "assistant", content: response.content });
            messages.push({
                role: "user",
                content: [{
                    type: "tool_result",
                    tool_use_id: toolUse.id,
                    content: toolResult
                }]
            });

            const finalResponse = await client.messages.create({
                model: "claude-3-7-sonnet-latest",
                max_tokens: 1024,
                messages: messages,
                tools: availableTools
            });

            return finalResponse.content[0].type === "text"
                ? finalResponse.content[0].text
                : "";
        }
    }

    return response.content[0].type === "text"
        ? response.content[0].text
        : "";
}
