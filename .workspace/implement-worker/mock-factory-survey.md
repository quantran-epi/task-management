# Mock-factory survey — object-literal `vi.mock` (backlog, MUST NOT be fixed blind)

`vi.mock(mod, () => ({ ... }))` replaces the **whole module**: every export not listed
is `undefined`, and an importer of a missing one dies at import time with
`No "<X>" export is defined on the mock`. Two instances broke `tests/components/settings`
(fixed in `98df5a27`, Task 3.7). This is the complete rest of the survey; nothing here was
changed.

Safe fix when a file is touched for another reason:
```ts
vi.mock('mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('mod')>()),
  theOneThing: vi.fn(),
}));
```

## Counts

- `vi.mock(` occurrences in `tests/`: **220**
- object-literal factory (the trap): **98**, across **64 files**, **52 distinct modules**
- already safe (`importOriginal` form): **113**
- factories that already hide ≥1 RUNTIME export: **44** — these are live landmines: the hiding
  module already exports something the factory does not provide, so the only reason they pass is
  that nothing imported it yet.
- 22 of the 52 modules are external packages (`@tauri-apps/*`, `antd`, `@ant-design/plots`);
  whether their factory hides an export depends on the package, not on this repo.

## Landmines (hidden runtime export already)

| File | Mocked module | Hidden runtime exports | Type-only hidden |
|---|---|---|---|
| `tests/components/AttentionTodayList.test.tsx` | `../../src/db/repositories/taskRepo` | appendTaskLink, createTask, deleteTaskDirect, getAllTasks, getTask, getTasksByCr, getTasksBySystem, reparentTask, updateTask, updateTaskProgress | — |
| `tests/components/TaskTable.test.tsx` | `../../src/db/repositories/cascadeRepo` | deleteChangeRequestWithCascade, deleteCrMilestoneWithCascade | — |
| `tests/components/settings/ConfigProfileExportButton.test.tsx` | `../../../src/services/configProfiles/exportProfile` | buildProfileExportPayload, getDeclaredSecretKeys | 1 type-only |
| `tests/components/settings/GhostDevConfigCard.test.tsx` | `../../../src/utils/documentLinks` | browseLocalFolder, isLocalPath, launchClaudeAtLocalPath, normalizeLocalPath, openDocumentLink, openLocalPathInExplorer, promptLocalPathAction | 2 type-only |
| `tests/components/settings/GraphitiSqlConfigCard.test.tsx` | `../../../src/services/ai/graphitiRules` | GRAPHITI_SECTION_MARKER, RULES_BASE_URL, SOURCE_SECTION_MARKER, SOURCE_TOOL_NAMES, SQL_PROMPT_BEGIN, SQL_PROMPT_END, WRITE_ROUTES_SECTION_MARKER, buildGraphitiSkillSegment, getGraphitiSkillSegment, loadVerifiedRules, resetGraphitiRulesCacheForTests, selectGraphitiSkill | 4 type-only |
| `tests/components/ai/AIChatDrawerNotification.test.ts` | `../../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/components/ai/office/TeamWorkspaceReceipts.test.tsx` | `../../../../src/utils/desktopNotification` | isTauriEnvironment, sendDesktopNotification | 1 type-only |
| `tests/components/notifications/NotificationItemRowContextMenu.test.tsx` | `../../../src/db/repositories/taskRepo` | appendTaskLink, createTask, deleteTaskDirect, getAllTasks, getTask, getTasksByCr, getTasksBySystem, reparentTask, updateTask, updateTaskProgress | — |
| `tests/components/notifications/NotificationItemRowContextMenu.test.tsx` | `../../../src/db/repositories/notificationRepo` | DISMISSED_ALERTS_KEY, clearDismissedAlerts, dismissAlertToday, getDismissedAlerts, isAlertDismissible | — |
| `tests/workbench/AiExplorers.test.tsx` | `../../src/services/ai/nineRouterTokenService` | DEFAULT_CONTEXT_WINDOW_TOKENS, DEFAULT_IMAGE_ENDPOINT, DEFAULT_IMAGE_MODEL, DEFAULT_NINEROUTER_CHAR_LIMIT, DEFAULT_NINEROUTER_ENDPOINT, DEFAULT_NINEROUTER_MODEL, clearNineRouterMemoryCache, forgetImageApiKey, forgetNineRouterApiKey, getImageApiKey, getImageConfig, getNineRouterApiKey, getNineRouterConfig, isImageApiKeyStored, isNineRouterApiKeyStored, setImageApiKey, setImageConfig, setNineRouterApiKey, setNineRouterConfig | — |
| `tests/ai/AIChatDrawer.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/AIChatDrawerConventions.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/AIChatDrawerGroundedWiring.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/AIChatDrawerIsolation.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/AIChatDrawerIsolation.test.tsx` | `../../src/components/ui/message` | ThemeAppHolder | — |
| `tests/ai/AIChatDrawerRetry.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/AIChatDrawerTabs.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/FooterIndicatorFocus.test.tsx` | `../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/ai/knowledgeRetrievalTool.test.ts` | `../../src/services/knowledge/knowledgeClient` | CandidateStatusSchema, ChunkStatusItemSchema, ChunksListResponseSchema, EvidenceRecordSchema, FactEvidenceDetailResponseSchema, FactSummarySchema, FactsListResponseSchema, GraphBuildStageSchema, GraphStateSchema, GraphStatusProgressSchema, GraphStatusResponseSchema, KnowledgeClientError, OntologyProposalSchema, ProposalActionResponseSchema, ProposalAffectedSchema, ProposalStatusSchema, ProposalsListResponseSchema, PublishedSetListSchema, QuarantineItemSchema, QuarantineListResponseSchema, RebuildAcceptedResponseSchema, isFallbackAllowed, isTransportFailure | 25 type-only |
| `tests/ai/knowledgeRetrievalTool.test.ts` | `../../src/db/repositories/documentSetRepo` | computeNoteHashesCached, computeSha256, createDocumentSet, createDocumentSetFromFolder, deleteDocumentSet, getDocumentPublishStatuses, getDocumentSet, listDocumentSets, normalizeMarkdownForHash, updateDocumentSet, updatePresentationOrder | 4 type-only |
| `tests/ai/nineRouterTokenService.test.ts` | `../../src/utils/timerPopout` | TIMER_POPOUT_LABEL, buildTimerPopoutUrl, closeCurrentPopoutWindow, isWindowAlwaysOnTop, openTimerPopout, setWindowAlwaysOnTop, toggleAlwaysOnTop | — |
| `tests/ai/__fixtures__/drawerPromptHarness.test.tsx` | `../../../src/utils/pptxExport` | buildPptxPresentation, generatePptxBlob, generatePptxFromMarkdown, parseMarkdownToSlides | 3 type-only |
| `tests/hooks/useTeamChatNotifications.test.tsx` | `../../src/utils/desktopNotification` | requestNotificationPermission | 1 type-only |
| `tests/telegram/telegramAdminMutation.test.ts` | `../../src/services/ai/intentRouter` | INTENT_SYSTEM_PROMPT, INTENT_TAXONOMY, IntentResultSchema, IntentRouterUnavailableError, buildSystemPrompt | 5 type-only |
| `tests/telegram/telegramDeviceEnrollment.test.ts` | `../../src/utils/desktopNotification` | isNotificationPermissionGranted, isTauriEnvironment, requestNotificationPermission | 1 type-only |
| `tests/telegram/telegramHeadlessWorker.test.ts` | `../../src/services/ai/intentRouter` | INTENT_SYSTEM_PROMPT, INTENT_TAXONOMY, IntentResultSchema, IntentRouterUnavailableError, buildSystemPrompt | 5 type-only |
| `tests/telegram/telegramHeadlessWorker.test.ts` | `../../src/services/ai/groundedTurn` | createFreshLookupTurn, synthesizeFromStoredEvidence | 4 type-only |
| `tests/telegram/telegramHeadlessWorker.test.ts` | `../../src/utils/desktopNotification` | isNotificationPermissionGranted, isTauriEnvironment, requestNotificationPermission | 1 type-only |
| `tests/telegram/telegramPendingUsers.test.ts` | `../../src/services/telegram/telegramHeadlessWorker` | TELEGRAM_MAX_MESSAGE_LENGTH, TELEGRAM_TURN_DEADLINE_MS, broadcastTelegramMessage, cleanCitationTags, clearTelegramProcessedUpdateIdsForTesting, enqueueTelegramInboundMessage, formatGroundedAnswerForTelegram, formatGroundedNonAnswer, notifyAdminsOnInboundMessage, processTelegramInboundMessage, resolveScopedContext, resolveTelegramCaller, runTelegramGroundedTurn, sendTelegramReplyChunks, setTelegramInboundProcessorForTesting, splitTelegramMessage, useTelegramHeadlessWorker | 2 type-only |
| `tests/phase51/AIPopoutView.standalone.test.tsx` | `../../src/components/ui/message` | ThemeAppHolder | — |
| `tests/phase51/groundingSuppression.test.tsx` | `../../src/services/ai/aiOrchestratorLoop` | dispatchAiToolCall, getFriendlyToolLabel | 3 type-only |
| `tests/phase51/standaloneAffordances.test.tsx` | `../../src/services/ai/aiOrchestratorLoop` | dispatchAiToolCall, getFriendlyToolLabel | 3 type-only |
| `tests/phase51/standaloneAttachmentPersistence.test.tsx` | `../../src/services/ai/sshDocumentParser` | parseDocx, parsePdf, parseXlsx | 5 type-only |
| `tests/phase51/standaloneCopy.test.tsx` | `../../src/services/ai/aiOrchestratorLoop` | dispatchAiToolCall, getFriendlyToolLabel | 3 type-only |
| `tests/phase51/standaloneRoute.test.tsx` | `../../src/db/seeds` | resetDatabaseToDefaults | — |
| `tests/phase51/standaloneRoute.test.tsx` | `../../src/services/storage/storagePersistence` | formatBytes, getStorageQuotaEstimate | 2 type-only |
| `tests/phase51/taskmatePathRegression.test.tsx` | `../../src/db/seeds` | initializeDatabaseDefaults, resetDatabaseToDefaults | — |
| `tests/phase51/taskmatePathRegression.test.tsx` | `../../src/services/storage/storagePersistence` | formatBytes, getStorageQuotaEstimate | 2 type-only |
| `tests/services/sshService.test.ts` | `../../src/services/keyringService` | KEYRING_KEYS | — |
| `tests/services/sshService.test.ts` | `../../src/utils/timerPopout` | TIMER_POPOUT_LABEL, buildTimerPopoutUrl, closeCurrentPopoutWindow, isWindowAlwaysOnTop, openTimerPopout, setWindowAlwaysOnTop, toggleAlwaysOnTop | — |
| `tests/services/ai/aiOrchestratorLoop.test.ts` | `../../../src/services/ai/nineRouterClient` | NineRouterClientError, clearCapabilityProbeCache, completeChatText, completeJson, extractJsonContent, mapUsage, probeStructuredOutputCapability, redactApiKey, sanitizeEndpoint, tauriInvoke, testNineRouterConnection | 4 type-only |
| `tests/services/ai/office/budgetWarning.test.ts` | `../../../../src/utils/desktopNotification` | isNotificationPermissionGranted, isTauriEnvironment, requestNotificationPermission | 1 type-only |
| `tests/services/ai/office/teamRunCoordinator.test.ts` | `../../../../src/services/ai/graphitiRules` | GRAPHITI_SECTION_MARKER, GRAPHITI_SQL_SERVER_IDS, RULES_BASE_URL, SOURCE_SECTION_MARKER, SOURCE_TOOL_NAMES, SQL_PROMPT_BEGIN, SQL_PROMPT_END, WRITE_ROUTES_SECTION_MARKER, buildGraphitiSkillSegment, getGraphitiSqlServers, loadVerifiedRules, resetGraphitiRulesCacheForTests, saveGraphitiSqlServers, selectGraphitiSkill | 4 type-only |
| `tests/services/ai/office/teamRunTelemetry.test.ts` | `../../../../src/services/ai/log` | LOG_TAGS, createPhaseLogger | 4 type-only |

## Same shape, no runtime export hidden yet

| File | Mocked module | Type-only hidden |
|---|---|---|
| `tests/components/TaskTable.test.tsx` | `../../src/components/common/QuickReminderModal` | 1 type-only |
| `tests/components/settings/ConfigProfileExportButton.test.tsx` | `../../../src/components/common/AriaLiveRegion` | — |
| `tests/components/settings/StoragePersistenceCard.test.tsx` | `../../../src/hooks/useStoragePersistence` | 1 type-only |
| `tests/components/tasks/TaskTable.test.tsx` | `../../../src/hooks/useTimer` | — |
| `tests/components/ai/office/TeamWorkspaceDraft.test.tsx` | `../../../../src/components/ai/AiChatWidget` | 6 type-only |
| `tests/components/ai/office/TeamWorkspacePinnedContext.test.tsx` | `../../../../src/components/ai/AiChatWidget` | 6 type-only |
| `tests/components/ai/office/TeamWorkspaceSendScroll.test.tsx` | `../../../../src/components/ai/AiChatWidget` | 6 type-only |
| `tests/components/ai/office/TeamWorkspaceSettingsPersist.test.tsx` | `../../../../src/components/ai/AiChatWidget` | 6 type-only |
| `tests/components/ai/office/TeamWorkspaceWhitespaceSubmit.test.tsx` | `../../../../src/components/ai/AiChatWidget` | 6 type-only |
| `tests/knowledge/KnowledgeServerConfigCard.test.tsx` | `../../src/components/settings/McpConfigCard` | 1 type-only |
| `tests/knowledge/KnowledgeServerConfigCard.test.tsx` | `../../src/components/settings/GhostDevConfigCard` | — |
| `tests/knowledge/KnowledgeServerConfigCard.test.tsx` | `../../src/components/settings/NineRouterConfigCard` | 2 type-only |
| `tests/workbench/ConfigProfilesEntryPoint.test.tsx` | `../../src/hooks/useTelegramPendingUsers` | 1 type-only |
| `tests/workbench/ConfigProfilesEntryPoint.test.tsx` | `../../src/components/common/AriaLiveRegion` | — |
| `tests/ai/nineRouterTokenService.test.ts` | `../../src/services/keyringService` | — |
| `tests/views/ConfigProfilesView.test.tsx` | `../../src/components/common/AriaLiveRegion` | — |
| `tests/views/SettingsViewToolCatalogSync.test.tsx` | `../../src/components/settings/McpConfigCard` | 1 type-only |
| `tests/views/SettingsViewToolCatalogSync.test.tsx` | `../../src/components/settings/AiToolCatalogCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/NineRouterConfigCard` | 2 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/KnowledgeServerConfigCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/McpConfigCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/GraphitiSqlConfigCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/OracleAiToolConfigCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/SshFsAiToolConfigCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/SshConfigCard` | 1 type-only |
| `tests/phase51/AISettingsDrawer.test.tsx` | `../../src/components/settings/AiToolCatalogCard` | 1 type-only |
| `tests/phase51/standaloneRoute.test.tsx` | `../../src/views/AIPopoutView` | 1 type-only |
| `tests/phase51/standaloneRoute.test.tsx` | `../../src/workbench/WorkbenchLayout` | 1 type-only |
| `tests/phase51/taskmatePathRegression.test.tsx` | `../../src/workbench/WorkbenchLayout` | 1 type-only |
| `tests/phase51/taskmatePathRegression.test.tsx` | `../../src/views/AIPopoutView` | 1 type-only |
| `tests/services/ai/aiOrchestratorLoop.test.ts` | `../../../src/services/ai/inLoopCompaction` | 2 type-only |
| `tests/services/ai/office/teamRunCoordinator.test.ts` | `../../../../src/utils/desktopNotification` | 1 type-only |

## External packages

| File | Package |
|---|---|
| `tests/agents/AgentControlView.test.tsx` | `@tauri-apps/api/core` |
| `tests/agents/AgentControlView.test.tsx` | `@tauri-apps/api/event` |
| `tests/utils/desktopNotification.test.ts` | `@tauri-apps/plugin-notification` |
| `tests/utils/documentLinks.test.ts` | `@tauri-apps/api/core` |
| `tests/components/settings/LocalSqlitePersistenceCard.test.tsx` | `@tauri-apps/api/core` |
| `tests/components/settings/NotificationSettingsCard.test.tsx` | `@tauri-apps/plugin-notification` |
| `tests/components/settings/NotificationSettingsCard.test.tsx` | `@tauri-apps/api/core` |
| `tests/ai/ChatInputBar.test.tsx` | `@tauri-apps/api/core` |
| `tests/ai/graphitiMcpClient.test.ts` | `@tauri-apps/api/core` |
| `tests/ai/nineRouterClient.test.ts` | `@tauri-apps/api/core` |
| `tests/hooks/useDesktopNotification.test.ts` | `@tauri-apps/api/core` |
| `tests/hooks/useDesktopNotification.test.ts` | `@tauri-apps/plugin-notification` |
| `tests/hooks/useNetworkStatus.test.tsx` | `antd` |
| `tests/telegram/standaloneAccessService.test.ts` | `@tauri-apps/api/core` |
| `tests/telegram/telegramMonitorConfig.test.tsx` | `@tauri-apps/api/core` |
| `tests/telegram/telegramMonitorConfig.test.tsx` | `@tauri-apps/api/event` |
| `tests/views/AIPopoutView.test.tsx` | `@tauri-apps/api/window` |
| `tests/views/AnalyticsView.test.tsx` | `@ant-design/plots` |
| `tests/phase51/AIPopoutView.legacy.test.tsx` | `@tauri-apps/api/window` |
| `tests/phase51/AIPopoutView.standalone.test.tsx` | `@tauri-apps/api/core` |
| `tests/services/localSqlitePersistence.test.ts` | `@tauri-apps/api/core` |
| `tests/services/sshService.test.ts` | `@tauri-apps/api/core` |
