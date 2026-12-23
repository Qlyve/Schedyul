export {
  buildMeetingSlots,
  computeBundleTimeSignature,
  parseTime12hToMinutes,
} from './time.ts';
export {
  buildSectionComponent,
  extractInstructors,
  extractPrerequisites,
  isRecordActive,
  normalizeComponentType,
  normalizeCourseCode,
  parseNumericUnits,
} from './normalize.ts';
export {
  mergeRawPages,
  parseAndMergeCatalog,
  parseRawImportPayload,
} from './parser.ts';
export {
  loadSampleCatalog,
  SAMPLE_MOCK_PAGES,
} from './sampleCatalog.ts';
