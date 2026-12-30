import type { Connection } from 'home-assistant-js-websocket';

const sendMessage = (connection: unknown, message: { type: string; [key: string]: unknown }): Promise<unknown> => {
  if (!connection) return Promise.reject(new Error('No connection to Home Assistant'));
  try {
    return (connection as Connection).sendMessagePromise<unknown>(message);
  } catch (error) {
    return Promise.reject(error);
  }
};

/**
 * Fires a Home Assistant event over the websocket (the `fire_event` command), which HA only lets an admin
 * send. Rejects without a connection and when HA refuses or the send fails, so a caller that has to know
 * whether it went through can tell. Never set `id` here: the connection assigns it.
 */
export const fireHaEvent = (connection: unknown, eventType: string, eventData?: Record<string, unknown>): Promise<unknown> =>
  sendMessage(connection, { type: 'fire_event', event_type: eventType, event_data: eventData });

/** Runs a Home Assistant script and waits for it to end, which any user may do. Rejects as `fireHaEvent` does. */
export const runScript = (connection: unknown, script: string, data: Record<string, unknown>): Promise<unknown> =>
  sendMessage(connection, { type: 'call_service', domain: 'script', service: script, service_data: data });
