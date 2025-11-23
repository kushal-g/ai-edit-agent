import OpenAI from 'openai';
import { getAvailableOpenAITools, toolFns } from "./tools/index.js";
import { getSupabaseService } from "./services/supabase.service.js";
import { getVideoReceivedFlag, getAllVideoDescriptions } from "./store/videoDescriptions.js";
import { getStoryboard, getStoryboardStatus } from "./store/storyboard.js";

const openai = new OpenAI({
    apiKey: process.env.OPENROUTER_KEY || '',
    baseURL: 'https://openrouter.ai/api/v1'
});

export async function runAgent(chatId: string): Promise<string> {
    // Fetch conversation history from Supabase (filtering is now done in getConversationHistory)
    const supabaseService = getSupabaseService();
    const history = await supabaseService.getConversationHistory(chatId);

    const isVideoReceived = getVideoReceivedFlag();

    // Build system instruction
    let systemInstruction = `You are a video editing assistant helping users create engaging videos from their raw footage.

Your workflow:
1. When videos arrive, wait for video analysis to complete, then present a summary
2. Based on the video analysis, suggest a complete storyboard that matches the content but only give high level details to user.
3. Collaborate with the user to refine the storyboard through conversation
4. When the user approves, finalize the storyboard
5. Generate the edited video after user approval

Guidelines:
- Keep your messages short. Only make it long when asking user for final confirmation.
- Be conversational and creative when suggesting storyboards
- Ask clarifying questions about the user's vision and goals
- Iterate on the storyboard based on user feedback
- Clearly present the storyboard structure before finalizing
- Only generate video after user approves
- ONLY RESPOND IN ENGLISH USING PLAIN TEXT AND EMOJIS.
- DO NOT USE MARKDOWN. DO NOT USE ASTERISK.
- DO NOT USE MARKDOWN. DO NOT USE ASTERISK.
- DO NOT USE MARKDOWN. DO NOT USE ASTERISK.
`;

    // Add video descriptions to system instruction if available
    if (isVideoReceived) {
        const videoDescs = getAllVideoDescriptions();
        if (videoDescs.length > 0) {
            const videoContext = JSON.stringify(videoDescs, null, 2)
            systemInstruction += `\n\n[VIDEO ANALYSIS COMPLETE]\n\n${videoContext}\n\nPlease review the video analysis and help the user create a storyboard for editing.`;
        }
    }

    // Add storyboard context if it exists
    const currentStoryboard = getStoryboard();
    const storyboardStatus = getStoryboardStatus();
    if (currentStoryboard && storyboardStatus) {
        systemInstruction += `\n\n[CURRENT STORYBOARD - Status: ${storyboardStatus}]\n${JSON.stringify(currentStoryboard, null, 2)}`;
    }

    // Convert conversation history to OpenAI format
    const messages: any[] = [
        { role: "system", content: systemInstruction }
    ];

    history.forEach((msg) => {
        const role = msg.isFromMe ? "assistant" : "user";
        const parts: string[] = [];

        // Add message ID
        parts.push(`[Message ID: ${msg.messageId}]`);

        // Add message text if available
        if (msg.text) {
            parts.push(msg.text);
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
                parts.push(attachmentInfo);
            });
        }

        // Only add message if it has content (beyond just the message ID)
        if (parts.length > 1) {
            messages.push({
                role: role,
                content: parts.join('\n')
            });
        }
    });

    // Get available tools
    const availableTools = getAvailableOpenAITools();
    console.log(`🔧 Available tools: ${availableTools.map((t: any) => t.function.name).join(', ')}`);

    // If no user messages, add a continuation prompt
    if (messages.length === 1) {
        messages.push({
            role: "user",
            content: "Continue our conversation"
        });
    }

    console.log("📋 Sending message to LLM");
    console.log(`📨 Messages count: ${messages.length}`);

    // Create chat completion
    const completion = await openai.chat.completions.create({
        model: process.env.MODEL_NAME || "google/gemini-2.0-flash-exp:free",
        messages: messages,
        tools: availableTools.length > 0 ? availableTools : undefined,
        tool_choice: availableTools.length > 0 ? "auto" : undefined
    });

    const response = completion.choices[0].message;
    console.log("✅ Received response from LLM");
    console.log("📝 Response:", JSON.stringify(response, null, 2));

    // Handle function calls
    if (response.tool_calls && response.tool_calls.length > 0) {
        console.log(`🔧 Function calls detected: ${response.tool_calls.map((tc: any) => tc.function.name).join(', ')}`);

        // Add assistant's response with tool calls to messages
        messages.push(response);

        // Execute all function calls
        const toolResults = await Promise.all(
            response.tool_calls.map(async (toolCall: any) => {
                const fn = toolFns[toolCall.function.name];
                if (!fn) {
                    console.error(`❌ Function ${toolCall.function.name} not found`);
                    return {
                        tool_call_id: toolCall.id,
                        role: "tool" as const,
                        content: JSON.stringify({ error: `Function ${toolCall.function.name} not implemented` })
                    };
                }

                try {
                    const args = JSON.parse(toolCall.function.arguments);
                    const result = await fn(args);
                    console.log(`✅ Executed ${toolCall.function.name}`);
                    return {
                        tool_call_id: toolCall.id,
                        role: "tool" as const,
                        content: JSON.stringify({ result: result })
                    };
                } catch (error) {
                    console.error(`❌ Error executing ${toolCall.function.name}:`, error);
                    return {
                        tool_call_id: toolCall.id,
                        role: "tool" as const,
                        content: JSON.stringify({ error: String(error) })
                    };
                }
            })
        );

        // Add tool results to messages
        messages.push(...toolResults);

        // Get final response after tool execution
        const finalCompletion = await openai.chat.completions.create({
            model: process.env.MODEL_NAME || "google/gemini-2.0-flash-exp:free",
            messages: messages,
            tool_choice: "none" // force a direct reply
        });

        console.log("finalCompletion", JSON.stringify(finalCompletion, null, 3));

        const finalResponse = finalCompletion.choices[0].message.content;
        console.log("📝 Final response after tools:", finalResponse);
        return finalResponse || "No response";
    }

    // Return text response
    console.log("📝 Direct response content:", response.content);
    return response.content || "No response";
}
