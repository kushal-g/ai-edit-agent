/**
 * Global store for server state
 */

// Track when the server was started
let serverStartTime: Date | null = null;

/**
 * Set the server start time (called once when server initializes)
 */
export function setServerStartTime(): void {
    if (!serverStartTime) {
        serverStartTime = new Date();
        console.log(`🕐 Server start time recorded: ${serverStartTime.toISOString()}`);
    }
}

/**
 * Get the server start time
 */
export function getServerStartTime(): Date | null {
    return serverStartTime;
}
