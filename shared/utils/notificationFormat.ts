const STATUS_TITLE_MAP: Record<string, string> = {
  OPEN: 'Open',
  IN_REVIEW: 'In Review',
  RESOLVED: 'Resolved',
  ESCALATED: 'Escalated',
  PENDING_REVIEW: 'Pending Review',
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  PACKED: 'Packed',
  VEHICLE_ASSIGNED: 'Vehicle Assigned',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  REJECTED: 'Rejected',
  CANCELLATION_REQUESTED: 'Cancel Requested',
  CANCELLED: 'Cancelled',
};

export function formatStatusTitleCase(raw: string): string {
  const key = String(raw || '').trim().toUpperCase();
  if (STATUS_TITLE_MAP[key]) return STATUS_TITLE_MAP[key];
  return key
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function cleanNotificationCopy(text: string): string {
  let out = String(text || '').replace(/\b(Godown Admin|godown admin)\b/g, 'Hub Admin');
  out = out.replace(
    /\b(PENDING_REVIEW|IN_REVIEW|RESOLVED|ESCALATED|OPEN|CANCELLATION_REQUESTED|OUT_FOR_DELIVERY|VEHICLE_ASSIGNED)\b/g,
    (m) => formatStatusTitleCase(m)
  );
  return out;
}

export class SeenNotificationTracker {
  private seen = new Set<string>();
  private order: string[] = [];
  private seeded = false;
  private maxSize: number;

  constructor(maxSize = 400) {
    this.maxSize = maxSize;
  }

  isSeeded(): boolean {
    return this.seeded;
  }

  reset(): void {
    this.seen.clear();
    this.order = [];
    this.seeded = false;
  }

  private addId(id: string): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.order.push(id);
    while (this.order.length > this.maxSize) {
      const oldest = this.order.shift();
      if (oldest) this.seen.delete(oldest);
    }
  }

  seed(ids: string[]): void {
    ids.forEach((id) => this.addId(id));
    this.seeded = true;
  }

  filterNew<T extends { id: string }>(items: T[]): T[] {
    if (!this.seeded) {
      this.seed(items.map((i) => i.id));
      return [];
    }
    const fresh: T[] = [];
    for (const item of items) {
      if (!this.seen.has(item.id)) {
        this.addId(item.id);
        fresh.push(item);
      }
    }
    return fresh;
  }
}
