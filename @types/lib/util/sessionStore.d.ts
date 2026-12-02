export default sessionStore;
declare namespace sessionStore {
    /**
     * Read one session value.
     *
     * @param {string} key session key
     * @returns {unknown} stored value
     */
    function get(key: string): unknown;
    /**
     * Persist one session value while preserving unrelated keys.
     *
     * @param {string} key session key
     * @param {unknown} value session value
     * @returns {void}
     */
    function set(key: string, value: unknown): void;
    /**
     * Remove the stored sessions whose key matches, while preserving all other keys.
     *
     * @param {function(string): boolean} predicate returns true for keys to remove
     * @returns {void}
     */
    function remove(predicate: (arg0: string) => boolean): void;
    /**
     * Remove all stored sessions.
     *
     * @returns {void}
     */
    function clear(): void;
}
//# sourceMappingURL=sessionStore.d.ts.map