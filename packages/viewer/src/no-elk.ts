/** Stands in for ELK in the exported page, which never needs it: see vite.config.ts. */
export default class NoElk {
  layout(): Promise<never> {
    return Promise.reject(new Error('This page cannot arrange a new inside.'));
  }
}
