import { createDraftStore } from '@th/core/feedback/draft'
export * from '@th/core/feedback/draft'

export const drafts = createDraftStore(() => chrome.storage.local)
export const { loadDraft, saveDraft, clearDraft, listDrafts, flushDrafts } = drafts
