import React, { createContext, useContext, useState, useCallback, useRef, useMemo, type ReactNode } from 'react';
import type { ChatScopeType } from '../types/models';
import { isChatScopeType } from '../components/ai/runtime/turnOwner';

export interface ActiveScope {
  type: ChatScopeType;
  id?: string | undefined;
  title?: string | undefined;
}

export interface ChatFocusRequest {
  scope: ActiveScope;
  tabId: string;
}

export interface AIChatContextValue {
  isOpen: boolean;
  openChat: (scope?: ActiveScope, initialPrompt?: string) => void;
  openChatWithDraft: (scope?: ActiveScope, draftText?: string) => void;
  /** Open at a specific running tab; the drawer consumes the request once its scope is loaded. */
  openChatAtTab: (scope: ActiveScope, tabId: string) => void;
  closeChat: () => void;
  toggleChat: () => void;
  activeScope: ActiveScope;
  setCustomScope: (scope: ActiveScope) => void;
  registerActiveItem: (scope: ActiveScope | null) => () => void;
  focusRequest: ChatFocusRequest | null;
  clearFocusRequest: () => void;
  pendingPrompt: string | null;
  clearPendingPrompt: () => void;
  pendingDraft: string | null;
  setPendingDraft: (text: string | null) => void;
  clearPendingDraft: () => void;
}

const AIChatContext = createContext<AIChatContextValue | null>(null);

export const AI_CHAT_OPEN_KEY = 'planner:ai_chat_open';
export const AI_CHAT_SCOPE_KEY = 'planner:ai_chat_scope';

export interface AIChatProviderProps {
  children: ReactNode;
}

export const AIChatProvider: React.FC<AIChatProviderProps> = ({ children }) => {
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(AI_CHAT_OPEN_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Stack of registered items from open drawers / modals (most recently opened on top)
  const registeredItemsRef = useRef<ActiveScope[]>([]);
  const [registrationTick, setRegistrationTick] = useState(0);

  // User manually selected scope (overrides registered items if set)
  const [customScope, setCustomScopeState] = useState<ActiveScope | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const value = localStorage.getItem(AI_CHAT_SCOPE_KEY);
      if (!value) return null;
      const parsed = JSON.parse(value) as Partial<ActiveScope>;
      // Whitelist, not a shape check: `type:'team'` rehydrating here would put a
      // coordinator-owned scope into the drawer, whose send path refuses it only later.
      if (!parsed || !isChatScopeType(parsed.type)) return null;
      return { type: parsed.type, id: parsed.id, title: parsed.title };
    } catch {
      return null;
    }
  });
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [pendingDraft, setPendingDraftState] = useState<string | null>(null);
  // One-shot intent: which tab the drawer must focus after it opens at a scope. Cleared by the
  // drawer after applying. Never persisted — a stale focus must not survive a reload.
  const [focusRequest, setFocusRequest] = useState<ChatFocusRequest | null>(null);

  const saveOpenState = (open: boolean) => {
    setIsOpen(open);
    try {
      localStorage.setItem(AI_CHAT_OPEN_KEY, String(open));
    } catch {}
  };

  const persistScope = useCallback((scope: ActiveScope) => {
    setCustomScopeState(scope);
    try {
      localStorage.setItem(AI_CHAT_SCOPE_KEY, JSON.stringify(scope));
    } catch {}
  }, []);

  const openChat = useCallback((scope?: ActiveScope, initialPrompt?: string) => {
    if (scope) {
      persistScope(scope);
    }
    if (initialPrompt && initialPrompt.trim()) {
      setPendingPrompt(initialPrompt.trim());
    }
    saveOpenState(true);
  }, [persistScope]);

  const openChatWithDraft = useCallback((scope?: ActiveScope, draftText?: string) => {
    if (scope) {
      persistScope(scope);
    }
    if (draftText && draftText.trim()) {
      setPendingDraft(draftText.trim());
    }
    saveOpenState(true);
  }, [persistScope]);

  const openChatAtTab = useCallback((scope: ActiveScope, tabId: string) => {
    persistScope(scope);
    setFocusRequest({ scope, tabId });
    saveOpenState(true);
  }, [persistScope]);

  const clearFocusRequest = useCallback(() => {
    setFocusRequest(null);
  }, []);

  const setPendingDraft = useCallback((text: string | null) => {
    setPendingDraftState(text);
  }, []);

  const clearPendingPrompt = useCallback(() => {
    setPendingPrompt(null);
  }, []);

  const clearPendingDraft = useCallback(() => {
    setPendingDraft(null);
  }, []);

  const closeChat = useCallback(() => {
    setPendingPrompt(null);
    setPendingDraft(null);
    saveOpenState(false);
  }, []);

  const toggleChat = useCallback(() => {
    setIsOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AI_CHAT_OPEN_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  const setCustomScope = useCallback((scope: ActiveScope) => {
    persistScope(scope);
  }, [persistScope]);

  const registerActiveItem = useCallback((scope: ActiveScope | null) => {
    if (!scope) {
      return () => {};
    }

    registeredItemsRef.current.push(scope);
    setRegistrationTick((t) => t + 1);

    return () => {
      registeredItemsRef.current = registeredItemsRef.current.filter((item) => item !== scope);
      setRegistrationTick((t) => t + 1);
    };
  }, []);

  // Compute activeScope:
  // If customScope exists, use it.
  // Else if registered items exist, use the most recent registered item.
  // Else fallback to global.
  // registrationTick only affects activeScope when a custom scope is absent;
  // depending on it unconditionally would defeat the memo for callback-only consumers.
  const value: AIChatContextValue = useMemo(() => {
    const registeredTop = registeredItemsRef.current[registeredItemsRef.current.length - 1];
    const activeScope: ActiveScope = customScope ?? (registeredTop ? { ...registeredTop } : { type: 'global' });
    return {
      isOpen,
      openChat,
      openChatWithDraft,
      openChatAtTab,
      closeChat,
      toggleChat,
      activeScope,
      setCustomScope,
      registerActiveItem,
      focusRequest,
      clearFocusRequest,
      pendingPrompt,
      clearPendingPrompt,
      pendingDraft,
      setPendingDraft,
      clearPendingDraft,
    };
  }, [
    isOpen,
    openChat,
    openChatWithDraft,
    openChatAtTab,
    closeChat,
    toggleChat,
    customScope,
    customScope ? registrationTick : 0,
    registerActiveItem,
    focusRequest,
    clearFocusRequest,
    pendingPrompt,
    clearPendingPrompt,
    pendingDraft,
    setPendingDraft,
    clearPendingDraft,
  ]);

  return <AIChatContext.Provider value={value}>{children}</AIChatContext.Provider>;
};

const defaultContextValue: AIChatContextValue = {
  isOpen: false,
  openChat: () => {},
  openChatWithDraft: () => {},
  openChatAtTab: () => {},
  closeChat: () => {},
  toggleChat: () => {},
  activeScope: { type: 'global' },
  setCustomScope: () => {},
  registerActiveItem: () => () => {},
  focusRequest: null,
  clearFocusRequest: () => {},
  pendingPrompt: null,
  clearPendingPrompt: () => {},
  pendingDraft: null,
  setPendingDraft: () => {},
  clearPendingDraft: () => {},
};

export const useAIChat = (): AIChatContextValue => {
  const context = useContext(AIChatContext);
  return context ?? defaultContextValue;
};
