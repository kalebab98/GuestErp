import { afterEach, describe, expect, it, vi } from 'vitest';
import * as sync from '@/lib/supabaseSync';
import { requestService } from '@/features/requests/requestService';
import { portalConfigService } from '@/features/config/portalConfigService';

const input = {
  reservationRef: 'QA-DB', apartmentRef: 'Test', guestName: 'QA Guest',
  categoryId: 'cat-maint', title: 'Test request', description: 'Testing confirmed writes.',
};
afterEach(() => vi.restoreAllMocks());

describe('Database confirmation', () => {
  it('does not show a request when its insert fails', async () => {
    const count = requestService.listRequests().length;
    vi.spyOn(sync, 'insertRequestToSupabase').mockRejectedValueOnce(new Error('DB rejected insert'));
    await expect(requestService.createRequest(input)).rejects.toThrow('DB rejected insert');
    expect(requestService.listRequests()).toHaveLength(count);
  });

  it('does not change status when the server rejects an update', async () => {
    const created = await requestService.createRequest(input);
    vi.spyOn(sync, 'updateRequestInSupabase').mockRejectedValueOnce(new Error('Conflict'));
    await expect(requestService.updateStatus({ requestId: created.id, newStatus: 'assigned' })).rejects.toThrow('Conflict');
    expect(requestService.getRequestById(created.id)?.status).toBe('new');
  });

  it('does not publish settings when the database rejects the change', async () => {
    const previous = portalConfigService.getWifi();
    vi.spyOn(sync, 'upsertSettingToSupabase').mockRejectedValueOnce(new Error('Permission denied'));
    await expect(portalConfigService.updateWifi({ networkName: 'NOT SAVED' })).rejects.toThrow('Permission denied');
    expect(portalConfigService.getWifi()).toEqual(previous);
  });
});
