import type { Response } from 'express';
import type { SSEEventPayload, UserRole } from '../../../shared/types';

interface SSEClient {
  id: string;
  userId: string;
  role: UserRole;
  locationId: string | null;
  res: Response;
}

class SSEHub {
  private clients = new Map<string, SSEClient>();

  addClient(client: SSEClient): void {
    this.clients.set(client.id, client);
    this.sendToClient(client, {
      type: 'CONNECTED',
      timestamp: new Date().toISOString(),
      message: 'Real-time sync connected',
    });
  }

  removeClient(clientId: string): void {
    this.clients.delete(clientId);
  }

  broadcast(event: SSEEventPayload, targetCustomerId?: string): void {
    for (const client of this.clients.values()) {
      if (client.role === 'SUPER_ADMIN') {
        this.sendToClient(client, event);
        continue;
      }

      if (client.role === 'LOCATION_ADMIN') {
        const isGlobalEvent =
          (!event.locationId && event.type === 'PRODUCT_UPDATED') ||
          event.type === 'LOCATION_UPDATED' ||
          event.type === 'ADMIN_UPDATED' ||
          (!event.locationId && (event.type === 'RATE_UPDATED' || event.type === 'UNIT_UPDATED'));
        if (isGlobalEvent || (event.locationId && event.locationId === client.locationId)) {
          this.sendToClient(client, event);
        }
        continue;
      }

      if (client.role === 'GODOWN_STAFF' || client.role === 'STAFF') {
        if (event.locationId && event.locationId === client.locationId) {
          this.sendToClient(client, event);
        }
        continue;
      }

      if (client.role === 'CUSTOMER') {
        if (
          event.type === 'BOOKING_CREATED' ||
          event.type === 'BOOKING_UPDATED' ||
          event.type === 'DELIVERY_UPDATED' ||
          event.type === 'COMPLAINT_UPDATED'
        ) {
          if (targetCustomerId && targetCustomerId === client.userId) {
            this.sendToClient(client, event);
          }
        } else {
          this.sendToClient(client, event);
        }
      }
    }
  }

  private sendToClient(client: SSEClient, event: SSEEventPayload): void {
    try {
      client.res.write(`event: ${event.type}\n`);
      client.res.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch {
      this.removeClient(client.id);
    }
  }
}

export const sseHub = new SSEHub();
