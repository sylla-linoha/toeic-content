var SHEET_HEADERS = {
  Tests: [
    'test_id', 'title', 'test_type', 'content_version', 'duration_seconds',
    'question_count', 'scoring_profile_id', 'is_published', 'instructions',
    'created_at', 'updated_at'
  ],
  TestQuestions: [
    'test_id', 'question_id', 'sequence_number', 'section', 'part_number'
  ],
  Questions: [
    'question_id', 'part_number', 'question_type', 'prompt', 'passage_id',
    'audio_asset_id', 'image_asset_id', 'difficulty', 'tags', 'explanation',
    'explanation_vi', 'is_active', 'updated_at'
  ],
  QuestionOptions: [
    'option_id', 'question_id', 'option_label', 'option_text',
    'option_image_asset_id', 'is_correct', 'explanation'
  ],
  Passages: [
    'passage_id', 'passage_type', 'title', 'body', 'audio_asset_id',
    'transcript', 'context_note'
  ],
  Assets: [
    'asset_id', 'package_id', 'asset_type', 'storage_path', 'mime_type',
    'file_size_bytes', 'sha256', 'duration_seconds'
  ],
  Vocabulary: [
    'vocabulary_id', 'term', 'phonetic', 'part_of_speech', 'meaning',
    'translation_vi', 'example_sentence', 'example_translation_vi', 'topic',
    'audio_asset_id', 'difficulty', 'is_active'
  ],
  VocabularyExamples: [
    'vocabulary_id', 'sequence_number', 'sentence', 'translation_vi'
  ],
  Grammar: [
    'grammar_id', 'title', 'explanation', 'explanation_vi', 'examples_json',
    'related_question_tags', 'difficulty', 'is_active'
  ],
  ScoringProfiles: [
    'scoring_profile_id', 'version', 'test_id', 'listening_map_json',
    'reading_map_json', 'method', 'notes', 'is_estimate'
  ],
  AppConfig: ['config_key', 'config_value', 'description', 'updated_at']
};

function readSheetRows(spreadsheet, sheetName, requiredHeaders, optional) {
  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    if (optional) return [];
    throw new PublisherError(
      'missing_sheet',
      'read_sheets',
      'Required sheet "' + sheetName + '" is missing.'
    );
  }

  var values = sheet.getDataRange().getDisplayValues();
  if (!values || values.length === 0 || values[0].length === 0) {
    throw new PublisherError(
      'missing_headers',
      'read_sheets',
      'Sheet "' + sheetName + '" has no header row.'
    );
  }
  var headers = values[0].map(function (value) {
    return String(value || '').trim().toLowerCase();
  });
  var duplicateHeaders = headers.filter(function (header, index) {
    return header && headers.indexOf(header) !== index;
  });
  if (duplicateHeaders.length > 0) {
    throw new PublisherError(
      'duplicate_headers',
      'read_sheets',
      'Sheet "' + sheetName + '" contains duplicate header "' +
        duplicateHeaders[0] + '".'
    );
  }
  var missing = requiredHeaders.filter(function (header) {
    return headers.indexOf(header) === -1;
  });
  if (missing.length > 0) {
    throw new PublisherError(
      'missing_headers',
      'read_sheets',
      'Sheet "' + sheetName + '" is missing required columns: ' +
        missing.join(', ') + '.'
    );
  }

  var rows = [];
  for (var rowIndex = 1; rowIndex < values.length; rowIndex++) {
    var cells = values[rowIndex];
    if (cells.every(function (cell) { return isBlank(cell); })) continue;
    var row = { _rowNumber: rowIndex + 1 };
    headers.forEach(function (header, columnIndex) {
      if (header) row[header] = cells[columnIndex] == null ? '' : cells[columnIndex];
    });
    rows.push(row);
  }
  return rows;
}

function readContentRows(spreadsheet) {
  var result = {};
  Object.keys(SHEET_HEADERS).forEach(function (sheetName) {
    result[sheetName] = readSheetRows(
      spreadsheet,
      sheetName,
      SHEET_HEADERS[sheetName],
      sheetName === 'VocabularyExamples'
    );
  });
  return result;
}

function readContentRowsFromSpreadsheet() {
  return readContentRows(SpreadsheetApp.getActiveSpreadsheet());
}
