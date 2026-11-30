/**
 * Persistence boundary. A future Supabase client can implement this interface
 * without changing domain calculations.
 */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const browserStore: KeyValueStore = {
  getItem(key) {
    return localStorage.getItem(key);
  },
  setItem(key, value) {
    localStorage.setItem(key, value);
  },
};
