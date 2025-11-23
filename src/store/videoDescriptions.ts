/**
 * Global store for video descriptions received from webhook
 */

// Global Map to store video descriptions indexed by messageId
const videoDescriptionsStore = new Map<string, any>();

// Global flag to track if videos have been received
let isVideoReceived = false;

/**
 * Store a video description for a given message ID
 */
export function setVideoDescription(messageId: string, description: any): void {
  videoDescriptionsStore.set(messageId, {
    messageId,
    description,
    timestamp: new Date()
  });
  console.log(`📝 Stored video description for message: ${messageId}`);
}

/**
 * Get a video description for a given message ID
 */
export function getVideoDescription(messageId: string): any {
  return videoDescriptionsStore.get(messageId);
}

/**
 * Get all video descriptions
 */
export function getAllVideoDescriptions(): any[] {
  return Array.from(videoDescriptionsStore.values());
}

/**
 * Clear a video description for a given message ID
 */
export function clearVideoDescription(messageId: string): boolean {
  return videoDescriptionsStore.delete(messageId);
}

/**
 * Clear all video descriptions
 */
export function clearAllVideoDescriptions(): void {
  videoDescriptionsStore.clear();
  console.log('🗑️  Cleared all video descriptions');
}

/**
 * Set the video received flag
 */
export function setVideoReceivedFlag(): void {
  if (!isVideoReceived) {
    isVideoReceived = true;
    console.log('🎥 Video received flag set');
  }
}

/**
 * Check if videos have been received
 */
export function getVideoReceivedFlag(): boolean {
  return isVideoReceived;
}

/**
 * Reset the video received flag
 */
export function resetVideoReceivedFlag(): void {
  isVideoReceived = false;
  console.log('🔄 Video received flag reset');
}

/**
 * Get the latest video description (most recent)
 */
export function getLatestVideoDescription(): any {
  const descriptions = Array.from(videoDescriptionsStore.values());
  if (descriptions.length === 0) return null;

  // Sort by timestamp and return the most recent
  return descriptions.sort((a, b) =>
    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  )[0];
}
