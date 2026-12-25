// PMS Service Provider
// Factory that exposes the configured PMS adapter

import { IPMSAdapter } from '@/types/pms';
import { mockPMSAdapter } from './mockAdapter';

class PMSService {
  private adapter: IPMSAdapter;

  constructor() {
    // The built-in directory is database-backed in production and seeded only in demo mode.
    // External PMS integrations can replace it via setAdapter.
    this.adapter = mockPMSAdapter;
  }

  getAdapter(): IPMSAdapter {
    return this.adapter;
  }

  setAdapter(customAdapter: IPMSAdapter): void {
    this.adapter = customAdapter;
  }
}

export const pmsService = new PMSService();

