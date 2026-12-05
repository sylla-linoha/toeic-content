var PUBLISHING_LOG_HEADERS = [
  'publish_id',
  'content_version',
  'status',
  'validation_errors',
  'manifest_checksum',
  'published_at',
  'publisher_version'
];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('TOEIC Publisher')
    .addItem('Validate Content', 'validateContentAction')
    .addItem('Publish Content', 'publishContentAction')
    .addToUi();
}

function validateContentAction() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var publishId = Utilities.getUuid();
  var now = new Date();
  var logWriter = createSpreadsheetLogWriter(spreadsheet);
  var context = null;
  try {
    context = loadPublisherContext(spreadsheet, false);
    var result = executeValidation(
      context.rows,
      context.appConfigResult,
      context.resolvedConfig,
      now,
      logWriter,
      publishId
    );
    showValidationResult(result.validation, 'Validation');
  } catch (error) {
    var logError = null;
    try {
      recordActionFailure(
        logWriter,
        publishId,
        'VALIDATION_FAILED',
        error,
        now,
        '',
        context && context.resolvedConfig.config.githubToken
      );
    } catch (failure) {
      logError = failure;
    }
    SpreadsheetApp.getUi().alert(
      'TOEIC Publisher',
      'Validation could not run: ' + sanitizeErrorMessage(
        error.message,
        context && context.resolvedConfig.config.githubToken
      ) + (logError
        ? '\nAdditionally, PublishingLog could not be written: ' +
          sanitizeErrorMessage(logError.message)
        : ''),
      SpreadsheetApp.getUi().ButtonSet.OK
    );
  }
}

function publishContentAction() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var publishId = Utilities.getUuid();
  var now = new Date();
  var logWriter = createSpreadsheetLogWriter(spreadsheet);
  var context = null;
  try {
    context = loadPublisherContext(spreadsheet, true);
    var hosting = null;
    var hasConfigErrors =
      context.appConfigResult.issues.length > 0 ||
      context.resolvedConfig.issues.length > 0;
    if (!hasConfigErrors) {
      hosting = new GitHubPagesHosting(context.resolvedConfig.config);
    }
    var result = executePublish(
      context.rows,
      context.appConfigResult,
      context.resolvedConfig,
      now,
      hosting,
      logWriter,
      publishId
    );
    showPublishResult(result);
  } catch (error) {
    var logError = null;
    try {
      recordActionFailure(
        logWriter,
        publishId,
        'PUBLISH_FAILED',
        error,
        now,
        '',
        context && context.resolvedConfig.config.githubToken
      );
    } catch (failure) {
      logError = failure;
    }
    SpreadsheetApp.getUi().alert(
      'TOEIC Publisher',
      'Publishing failed: ' + sanitizeErrorMessage(
        error.message,
        context && context.resolvedConfig.config.githubToken
      ) + (logError
        ? '\nAdditionally, PublishingLog could not be written: ' +
          sanitizeErrorMessage(logError.message)
        : ''),
      SpreadsheetApp.getUi().ButtonSet.OK
    );
  }
}

function loadPublisherContext(spreadsheet, requireHosting) {
  var appConfigResult = readAppConfigSheet(spreadsheet);
  var rows = readContentRows(spreadsheet);
  var resolvedConfig = readPublisherConfig(
    appConfigResult.values,
    readScriptProperties(),
    { requireHosting: requireHosting }
  );
  return {
    rows: rows,
    appConfigResult: appConfigResult,
    resolvedConfig: resolvedConfig
  };
}

function createSpreadsheetLogWriter(spreadsheet) {
  return {
    append: function (record) {
      var sheet = spreadsheet.getSheetByName('PublishingLog');
      if (!sheet) {
        sheet = spreadsheet.insertSheet('PublishingLog');
      }
      var lastRow = sheet.getLastRow();
      if (lastRow === 0) {
        sheet.getRange(1, 1, 1, PUBLISHING_LOG_HEADERS.length)
          .setValues([PUBLISHING_LOG_HEADERS]);
      } else {
        var existingHeaders = sheet.getRange(
          1,
          1,
          1,
          PUBLISHING_LOG_HEADERS.length
        ).getDisplayValues()[0].map(function (value) {
          return String(value || '').trim().toLowerCase();
        });
        if (existingHeaders.join('|') !== PUBLISHING_LOG_HEADERS.join('|')) {
          throw new PublisherError(
            'invalid_publishing_log_headers',
            'publishing_log',
            'PublishingLog headers must match the documented schema.'
          );
        }
      }
      sheet.appendRow(PUBLISHING_LOG_HEADERS.map(function (header) {
        return record[header] == null ? '' : record[header];
      }));
    }
  };
}

function recordActionFailure(
  logWriter,
  publishId,
  status,
  error,
  now,
  contentVersion,
  secret
) {
  var issue = issueFromException(error, error && error.stage || 'preflight', secret);
  var validation = { errors: [issue], warnings: [], isValid: false };
  writePublishingLog(logWriter, createPublishingLogRecord({
    publishId: publishId,
    contentVersion: contentVersion,
    status: status,
    validation: validation,
    manifestChecksum: '',
    publishedAt: now,
    secret: secret
  }));
}

function showValidationResult(validation, title) {
  var ui = SpreadsheetApp.getUi();
  var lines = [
    validation.isValid
      ? 'No validation errors.'
      : validation.errors.length + ' validation error(s).',
    validation.warnings.length + ' warning(s).'
  ];
  lines = lines.concat(formatIssues(validation.errors, 12));
  if (validation.errors.length === 0) {
    lines = lines.concat(formatIssues(validation.warnings, 8));
  }
  ui.alert('TOEIC Publisher — ' + title, lines.join('\n'), ui.ButtonSet.OK);
}

function showPublishResult(result) {
  var ui = SpreadsheetApp.getUi();
  if (result.ok) {
    ui.alert(
      'TOEIC Publisher',
      'Published content version ' +
        result.contentVersion +
        '.\nPackage: ' + result.packagePath +
        '\nPackage URL: ' + result.packageUrl +
        '\nManifest URL: ' + result.manifestUrl +
        '\nSHA-256: ' + result.packageSha256 +
        '\nPackage size: ' + result.packageSizeBytes + ' bytes' +
        '\nManifest SHA-256: ' + result.manifestChecksum +
        '\nManifest size: ' + result.manifestSizeBytes + ' bytes' +
        '\nWarnings: ' + result.validation.warnings.length,
      ui.ButtonSet.OK
    );
    return;
  }
  if (result.status === 'VALIDATION_FAILED') {
    showValidationResult(result.validation, 'Publish blocked');
    return;
  }
  var lines = [
    result.status === 'PUBLISHED_LOG_FAILED'
      ? 'Content is live, but PublishingLog could not be written. Record this publish manually.'
      : 'Publishing failed; latest manifest was not updated.'
  ];
  if (result.packagePath) {
    lines.push('Versioned package path: ' + result.packagePath);
  }
  if (result.packageUrl) {
    lines.push('Package URL (if upload completed): ' + result.packageUrl);
  }
  if (result.manifestPath) {
    lines.push('Latest manifest path: ' + result.manifestPath);
  }
  if (result.manifestUrl) {
    lines.push('Latest manifest URL: ' + result.manifestUrl);
  }
  lines = lines.concat(formatIssues(result.validation && result.validation.errors || result.errors || [], 12));
  ui.alert('TOEIC Publisher', lines.join('\n'), ui.ButtonSet.OK);
}

function formatIssues(issues, limit) {
  return (issues || []).slice(0, limit).map(function (issue) {
    var entity = issue.entityType || 'content';
    if (issue.entityId) entity += ' ' + issue.entityId;
    return '[' + issue.code + '] ' + entity +
      (issue.fieldName ? '.' + issue.fieldName : '') +
      ': ' + issue.message;
  });
}
