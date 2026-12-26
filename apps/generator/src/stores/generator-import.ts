import { defineStore } from 'pinia'
import { createGeneratorImportWorkflow } from './generator-import/workflow'

export type { FolderType, ProgressOutcome, RecapLink } from './generator-import/types'

export const useGeneratorImportStore = defineStore('generator-import', () =>
  createGeneratorImportWorkflow(),
)
