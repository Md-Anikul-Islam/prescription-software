/** Stands in for the doctor app's sign-in: the session of the doctor being helped. */
let value = { session: null };

export const useAuth = () => value;
export const setHelperSession = (session) => {
  value = { session, loading: false };
};
