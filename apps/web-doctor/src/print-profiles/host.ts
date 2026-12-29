/**
 * Set only by the admin panel, which embeds these same pages to set up a
 * doctor's profiles for them (apps/web-admin/src/print-admin). Null in the doctor app.
 */
export type AdminHost = {
  doctorName: string;
  /** Sends a /print-profiles request to the admin route for this doctor. */
  request: <T>(path: string, options?: RequestInit) => Promise<T>;
};

let host: AdminHost | null = null;

export const adminHost = () => host;
export function setAdminHost(next: AdminHost | null) {
  host = next;
}
