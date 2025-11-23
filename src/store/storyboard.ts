/**
 * Global store for storyboard state management
 */

type StoryboardStatus = 'draft' | 'finalized' | 'generating';

let currentStoryboard: any = null;
let storyboardStatus: StoryboardStatus | null = null;
let storyboardTimestamp: Date | null = null;

/**
 * Set or update the storyboard
 */
export function setStoryboard(storyboard: any, status: StoryboardStatus): void {
  currentStoryboard = storyboard;
  storyboardStatus = status;
  storyboardTimestamp = new Date();

  console.log(`📋 Storyboard ${status}: ${JSON.stringify(storyboard).substring(0, 100)}...`);
}

/**
 * Get the current storyboard
 */
export function getStoryboard(): any {
  return currentStoryboard;
}

/**
 * Get storyboard status
 */
export function getStoryboardStatus(): StoryboardStatus | null {
  return storyboardStatus;
}

/**
 * Check if storyboard is finalized
 */
export function isStoryboardFinalized(): boolean {
  return storyboardStatus === 'finalized';
}

/**
 * Finalize the current storyboard
 */
export function finalizeStoryboard(): void {
  if (currentStoryboard) {
    storyboardStatus = 'finalized';
    console.log('✅ Storyboard finalized and ready for video generation');
  }
}

/**
 * Mark storyboard as generating
 */
export function setStoryboardGenerating(): void {
  if (storyboardStatus === 'finalized') {
    storyboardStatus = 'generating';
    console.log('🎬 Video generation started');
  }
}

/**
 * Clear the storyboard
 */
export function clearStoryboard(): void {
  currentStoryboard = null;
  storyboardStatus = null;
  storyboardTimestamp = null;
  console.log('🗑️  Storyboard cleared');
}

/**
 * Get storyboard metadata
 */
export function getStoryboardMetadata(): { status: StoryboardStatus | null; timestamp: Date | null } {
  return {
    status: storyboardStatus,
    timestamp: storyboardTimestamp
  };
}
