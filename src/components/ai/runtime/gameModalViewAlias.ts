import { useEffect } from 'react';
import type { ConversationRuntimeRegistry } from './conversationRuntimeRegistry';

/** The alias every game surface registers under, so a review can grep one name. */
export const GAME_MODAL_VIEW_ID = 'game-modal';

/**
 * The game modal's view alias on a conversation runtime.
 *
 * `subscribeUiSignal(key, 'game-modal', …)` calls `ensure(key, viewId)`, which ADDS the alias to
 * the entry's views; the subscription's own teardown removes only the listener, never the
 * alias. So without this effect the alias survives every close and every unmount, and any
 * future eviction that reads `viewsOf` sees a live surface that is not there.
 *
 * It releases on close (`active` → false) and on unmount, using the key held AT THAT MOMENT —
 * a thread switch must release the old conversation, not the new one. Never aborts: closing a
 * surface only detaches it, and the turn keeps running (lifecycle rule in the registry).
 */
export function useGameModalViewAlias(
  registry: ConversationRuntimeRegistry,
  key: string | null,
  active: boolean
): void {
  useEffect(() => {
    if (!key) return undefined;
    // `subscribeUiSignal` adds the alias on mount even while the modal is closed, so a closed
    // surface releases immediately instead of waiting for a close that already happened.
    if (!active) {
      registry.releaseView(key, GAME_MODAL_VIEW_ID);
      return undefined;
    }
    // Re-open with the SAME key does not re-run `subscribeUiSignal` (its deps are [registry, key]),
    // so nothing re-adds the alias that the close released — `viewsOf` would stay empty forever.
    // Re-attach explicitly. This must not go through `get()`: that throws when deps are absent.
    registry.retainView(key, GAME_MODAL_VIEW_ID);
    return () => registry.releaseView(key, GAME_MODAL_VIEW_ID);
  }, [registry, key, active]);
}
