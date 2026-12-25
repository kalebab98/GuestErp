// Shared connection feedback. Never treat a failed database write as success.
type Listener = () => void;
const errors = new Map<string, string>();
const listeners = new Set<Listener>();
export const backendStatus = {
  getError: () => [...errors.values()].join(' · '),
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  fail(scope: string, message: string) {
    errors.set(scope, message);
    listeners.forEach(listener => listener());
  },
  clear(scope: string) {
    if (errors.delete(scope)) listeners.forEach(listener => listener());
  },
};
