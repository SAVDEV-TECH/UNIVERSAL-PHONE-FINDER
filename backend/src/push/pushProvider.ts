import type { Device, FindCommand } from '../types.js';

export interface PushDispatchResult {
  delivered: boolean;
  provider: 'fcm' | 'apns' | 'stub';
  reason?: string;
}

export interface PushProvider {
  sendFindCommand(targetDevice: Device, command: FindCommand): Promise<PushDispatchResult>;
}

/**
 * Firebase Cloud Messaging HTTP v1 push provider for Android (Section 6).
 * Push delivery is honest and best-effort: never report delivered if the device has no token
 * or if the upstream push endpoint rejects/fails the request.
 */
export class FcmPushProvider implements PushProvider {
  constructor(
    private readonly projectId: string,
    private readonly accessToken: string,
  ) {}

  async sendFindCommand(targetDevice: Device, command: FindCommand): Promise<PushDispatchResult> {
    if (!targetDevice.push_token_ref) {
      return { delivered: false, provider: 'fcm', reason: 'target_missing_push_token' };
    }
    if (targetDevice.platform !== 'android') {
      return { delivered: false, provider: 'apns', reason: 'apns_not_configured' };
    }

    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: targetDevice.push_token_ref,
            android: {
              priority: 'HIGH',
              ttl: `${Math.max(5, Math.floor((Date.parse(command.expires_at) - Date.parse(command.created_at)) / 1000))}s`,
            },
            data: {
              type: 'UPF_FIND_COMMAND',
              command_id: command.id,
              sender_device_id: command.sender_device_id,
              target_device_id: command.target_device_id,
              requested_actions: JSON.stringify(command.requested_actions),
              expires_at: command.expires_at,
            },
          },
        }),
      });
      if (!response.ok) {
        return { delivered: false, provider: 'fcm', reason: `fcm_http_${response.status}` };
      }
      return { delivered: true, provider: 'fcm' };
    } catch (err) {
      return {
        delivered: false,
        provider: 'fcm',
        reason: err instanceof Error ? err.message : 'fcm_network_error',
      };
    }
  }
}

/**
 * Local development & test stub provider.
 * Marks delivered only when the target device has registered a push_token_ref.
 */
export class StubPushProvider implements PushProvider {
  public readonly dispatched: Array<{ targetDeviceId: string; commandId: string }> = [];

  async sendFindCommand(targetDevice: Device, command: FindCommand): Promise<PushDispatchResult> {
    if (!targetDevice.push_token_ref) {
      return { delivered: false, provider: 'stub', reason: 'target_offline_or_no_push_token' };
    }
    this.dispatched.push({ targetDeviceId: targetDevice.id, commandId: command.id });
    return { delivered: true, provider: 'stub' };
  }
}
