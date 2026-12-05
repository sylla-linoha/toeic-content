function validatePublishingInput(rows, appConfigResult, resolvedConfig, publishedAt) {
  var configIssues = []
    .concat(appConfigResult && appConfigResult.issues || [])
    .concat(resolvedConfig && resolvedConfig.issues || []);
  if (!resolvedConfig || configIssues.length > 0) {
    var configErrors = configIssues.map(function (issue) {
      return issue.severity === 'error'
        ? issue
        : makeValidationIssue(
          issue.code,
          issue.entityType,
          issue.entityId,
          issue.fieldName,
          issue.path,
          issue.message
        );
    });
    return {
      candidate: null,
      validation: {
        errors: configErrors,
        warnings: [],
        isValid: false
      }
    };
  }

  var candidate = buildContentArtifacts(rows, resolvedConfig.config, publishedAt);
  var validation = validateContentArtifacts(
    candidate.manifest,
    candidate.contentPackage,
    candidate.buildIssues
  );
  if (candidate.packageBytes.length > MAX_PUBLISHED_JSON_BYTES) {
    validation.errors.push(makeValidationIssue(
      'publish_payload_too_large',
      'contentPackage',
      resolvedConfig.config.packageId,
      'sizeBytes',
      '$.package',
      'Package exceeds the configured 30 MiB Apps Script publishing limit.'
    ));
    validation.isValid = false;
  }
  var manifestBytes = utf8Bytes(canonicalStringify(candidate.manifest));
  if (manifestBytes.length > MAX_PUBLISHED_JSON_BYTES) {
    validation.errors.push(makeValidationIssue(
      'publish_payload_too_large',
      'manifest',
      null,
      'sizeBytes',
      '$.manifest',
      'Manifest exceeds the configured 30 MiB Apps Script publishing limit.'
    ));
    validation.isValid = false;
  }
  return {
    candidate: candidate,
    validation: validation
  };
}

function executeValidation(
  rows,
  appConfigResult,
  resolvedConfig,
  publishedAt,
  logWriter,
  publishId
) {
  var attemptTime = publishedAt instanceof Date ? publishedAt : new Date(publishedAt);
  var run = validatePublishingInput(
    rows,
    appConfigResult,
    resolvedConfig,
    attemptTime
  );
  var status = run.validation.isValid ? 'VALIDATION_PASSED' : 'VALIDATION_FAILED';
  writePublishingLog(logWriter, createPublishingLogRecord({
    publishId: publishId,
    contentVersion: resolvedConfig && resolvedConfig.config.contentVersion ||
      appConfigResult && appConfigResult.values.content_version || '',
    status: status,
    validation: run.validation,
    manifestChecksum: '',
    publishedAt: attemptTime,
    secret: resolvedConfig && resolvedConfig.config.githubToken
  }));
  return run;
}

function executePublish(
  rows,
  appConfigResult,
  resolvedConfig,
  publishedAt,
  hosting,
  logWriter,
  publishId
) {
  var attemptTime = publishedAt instanceof Date ? publishedAt : new Date(publishedAt);
  var run;
  try {
    run = validatePublishingInput(
      rows,
      appConfigResult,
      resolvedConfig,
      attemptTime
    );
  } catch (error) {
    var secret = resolvedConfig && resolvedConfig.config.githubToken;
    var buildFailure = issueFromException(error, 'build_content', secret);
    var failedValidation = { errors: [buildFailure], warnings: [], isValid: false };
    writePublishingLog(logWriter, createPublishingLogRecord({
      publishId: publishId,
      contentVersion: resolvedConfig && resolvedConfig.config.contentVersion ||
        appConfigResult && appConfigResult.values.content_version || '',
      status: 'PUBLISH_FAILED',
      validation: failedValidation,
      manifestChecksum: '',
      publishedAt: attemptTime,
      secret: secret
    }));
    return { ok: false, status: 'PUBLISH_FAILED', validation: failedValidation };
  }

  if (!run.validation.isValid) {
    writePublishingLog(logWriter, createPublishingLogRecord({
      publishId: publishId,
      contentVersion: resolvedConfig && resolvedConfig.config.contentVersion ||
        appConfigResult && appConfigResult.values.content_version || '',
      status: 'PUBLISH_FAILED',
      validation: run.validation,
      manifestChecksum: '',
      publishedAt: attemptTime,
      secret: resolvedConfig && resolvedConfig.config.githubToken
    }));
    return { ok: false, status: 'VALIDATION_FAILED', validation: run.validation };
  }

  var candidate = run.candidate;
  var packageBytes = candidate.packageBytes;
  var manifestBytes = utf8Bytes(canonicalStringify(candidate.manifest));
  var manifestChecksum = sha256Hex(manifestBytes);
  var contentRoot = resolvedConfig.config.githubContentRoot;
  var packagePath = joinRepositoryPath(
    contentRoot,
    candidate.manifest.packages[0].file
  );
  var manifestPath = resolvedConfig.config.latestManifestPath;
  var packageUrl = resolvePagesUrl(
    resolvedConfig.config.githubPagesBaseUrl,
    packagePath
  );
  var manifestUrl = resolvePagesUrl(
    resolvedConfig.config.githubPagesBaseUrl,
    manifestPath
  );
  try {
    hosting.putImmutableFile(
      packagePath,
      packageBytes,
      'Publish TOEIC content ' + candidate.manifest.contentVersion
    );
    hosting.updateLatestManifest(
      manifestPath,
      manifestBytes,
      'Update TOEIC content manifest to ' +
        candidate.manifest.contentVersion
    );
  } catch (error) {
    var secret = resolvedConfig.config.githubToken;
    var publishFailure = issueFromException(error, error.stage || 'hosting', secret);
    var failureValidation = {
      errors: run.validation.errors.concat([publishFailure]),
      warnings: run.validation.warnings,
      isValid: false
    };
    writePublishingLog(logWriter, createPublishingLogRecord({
      publishId: publishId,
      contentVersion: candidate.manifest.contentVersion,
      status: 'PUBLISH_FAILED',
      validation: failureValidation,
      manifestChecksum: manifestChecksum,
      publishedAt: attemptTime,
      secret: secret
    }));
    return {
      ok: false,
      status: 'PUBLISH_FAILED',
      validation: failureValidation,
      packagePath: packagePath,
      manifestPath: manifestPath,
      packageUrl: packageUrl,
      manifestUrl: manifestUrl,
      manifestChecksum: manifestChecksum
    };
  }

  try {
    writePublishingLog(logWriter, createPublishingLogRecord({
      publishId: publishId,
      contentVersion: candidate.manifest.contentVersion,
      status: 'PUBLISHED',
      validation: run.validation,
      manifestChecksum: manifestChecksum,
      publishedAt: attemptTime,
      secret: resolvedConfig.config.githubToken
    }));
  } catch (logError) {
    return {
      ok: false,
      status: 'PUBLISHED_LOG_FAILED',
      validation: run.validation,
      manifestChecksum: manifestChecksum,
      errors: [issueFromException(
        logError,
        'publishing_log',
        resolvedConfig.config.githubToken
      )]
    };
  }
  return {
    ok: true,
    status: 'PUBLISHED',
    validation: run.validation,
    contentVersion: candidate.manifest.contentVersion,
    packagePath: packagePath,
    manifestPath: manifestPath,
    packageUrl: packageUrl,
    manifestUrl: manifestUrl,
    packageSha256: candidate.manifest.packages[0].sha256,
    packageSizeBytes: packageBytes.length,
    manifestChecksum: manifestChecksum,
    manifestSizeBytes: manifestBytes.length
  };
}

function resolvePagesUrl(baseUrl, repositoryPath) {
  if (!validHttpsBaseUrl(baseUrl) || !safeRelativePath(repositoryPath)) {
    throw new PublisherError(
      'invalid_pages_url',
      'hosting_configuration',
      'Cannot resolve a public Pages URL from the configured values.'
    );
  }
  return baseUrl + repositoryPath.split('/').map(encodeURIComponent).join('/');
}

function issueFromException(error, stage, secret) {
  var message = error && error.message
    ? error.message
    : 'Unexpected publishing failure.';
  return makeValidationIssue(
    error && error.code || 'publishing_failed',
    'publishing',
    null,
    error && error.stage || stage,
    '$.publishing.' + (error && error.stage || stage),
    sanitizeErrorMessage(message, secret)
  );
}

function createPublishingLogRecord(options) {
  var validation = options.validation || { errors: [], warnings: [] };
  var serializedValidation = JSON.stringify({
    errors: validation.errors || [],
    warnings: validation.warnings || []
  });
  if (options.secret) {
    serializedValidation = serializedValidation.split(options.secret).join('[redacted]');
  }
  return {
    publish_id: options.publishId,
    content_version: options.contentVersion || '',
    status: options.status,
    validation_errors: serializedValidation,
    manifest_checksum: options.manifestChecksum || '',
    published_at: options.publishedAt.toISOString(),
    publisher_version: PUBLISHER_VERSION
  };
}

function writePublishingLog(logWriter, record) {
  if (!logWriter || typeof logWriter.append !== 'function') {
    throw new PublisherError(
      'publishing_log_unavailable',
      'publishing_log',
      'PublishingLog writer is unavailable.'
    );
  }
  logWriter.append(record);
}
