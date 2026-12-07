var ALLOWED_TEST_TYPES = ['practice', 'diagnostic', 'full_mock'];
var TOEIC_FULL_MOCK_QUESTION_COUNTS = [6, 25, 39, 30, 30, 16, 54];
var ALLOWED_QUESTION_TYPES = [
  'image_based',
  'question_response',
  'conversation_comprehension',
  'talk_comprehension',
  'single_choice',
  'text_completion',
  'reading_comprehension'
];
var ALLOWED_ASSET_TYPES = ['audio', 'image', 'other'];
var ALLOWED_SECTIONS = ['listening', 'reading'];

function validateContentArtifacts(manifest, contentPackage, buildIssues) {
  var errors = (buildIssues || []).filter(function (issue) {
    return issue.severity === 'error';
  });
  var warnings = (buildIssues || []).filter(function (issue) {
    return issue.severity === 'warning';
  });
  var packageId = contentPackage && contentPackage.packageId;

  function error(code, entityType, entityId, fieldName, path, message) {
    errors.push(makeValidationIssue(
      code, entityType, entityId, fieldName, path, message
    ));
  }

  function warning(code, entityType, entityId, fieldName, path, message) {
    warnings.push(makeWarningIssue(
      code, entityType, entityId, fieldName, path, message
    ));
  }

  function requireText(value, entityType, entityId, fieldName, path) {
    if (typeof value !== 'string' || value.trim() === '') {
      error(
        'empty_required_field',
        entityType,
        entityId,
        fieldName,
        path,
        'Required text must not be empty.'
      );
    }
  }

  function requireId(value, entityType, entityId, fieldName, path) {
    if (typeof value !== 'string' || nfc(value).trim() === '') {
      error(
        'empty_id',
        entityType,
        entityId,
        fieldName,
        path,
        'IDs must contain at least one non-whitespace character.'
      );
    }
  }

  function requireArray(value, entityType, entityId, fieldName, path) {
    if (!Array.isArray(value)) {
      error(
        'invalid_array',
        entityType,
        entityId,
        fieldName,
        path,
        'Field must be an array.'
      );
      return [];
    }
    return value;
  }

  function requireInteger(value, entityType, entityId, fieldName, path, positive) {
    if (
      !Number.isSafeInteger(value) ||
      (positive && value <= 0)
    ) {
      error(
        positive ? 'invalid_positive_integer' : 'invalid_integer',
        entityType,
        entityId,
        fieldName,
        path,
        positive
          ? 'Value must be a positive whole number.'
          : 'Value must be a safe whole number.'
      );
      return false;
    }
    return true;
  }

  function requireSize(value, entityType, entityId, path) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      error(
        'invalid_size_bytes',
        entityType,
        entityId,
        'sizeBytes',
        path,
        'sizeBytes must be a positive whole number.'
      );
      return false;
    }
    return true;
  }

  function checkEnum(value, allowed, entityType, entityId, fieldName, path) {
    if (allowed.indexOf(value) === -1) {
      error(
        'invalid_enum_value',
        entityType,
        entityId,
        fieldName,
        path,
        'Value is not supported by the content contract.'
      );
    }
  }

  function checkTags(value, entityType, entityId, fieldName, path) {
    var tags = requireArray(value, entityType, entityId, fieldName, path);
    tags.forEach(function (tag, index) {
      requireText(
        tag,
        entityType,
        entityId,
        fieldName,
        path + '[' + index + ']'
      );
    });
  }

  if (!manifest || typeof manifest !== 'object') {
    error(
      'invalid_manifest',
      'manifest',
      null,
      '',
      '$.manifest',
      'Manifest must be an object.'
    );
    return { errors: errors, warnings: warnings, isValid: false };
  }
  if (!contentPackage || typeof contentPackage !== 'object') {
    error(
      'invalid_package',
      'contentPackage',
      null,
      '',
      '$.package',
      'Content package must be an object.'
    );
    return { errors: errors, warnings: warnings, isValid: false };
  }

  if (manifest.schemaVersion !== CONTENT_SCHEMA_VERSION) {
    error(
      'unsupported_schema_version',
      'manifest',
      null,
      'schemaVersion',
      '$.manifest.schemaVersion',
      'Manifest schema version is not supported.'
    );
  }
  if (contentPackage.schemaVersion !== CONTENT_SCHEMA_VERSION) {
    error(
      'unsupported_schema_version',
      'contentPackage',
      packageId,
      'schemaVersion',
      '$.package.schemaVersion',
      'Package schema version is not supported.'
    );
  }
  requireId(
    contentPackage.packageId,
    'contentPackage',
    packageId,
    'packageId',
    '$.package.packageId'
  );
  if (!/^[1-9]\d{3}\.(?:[1-9]|1[0-2])\.[1-9]\d*$/.test(manifest.contentVersion || '')) {
    error(
      'invalid_content_version',
      'manifest',
      null,
      'contentVersion',
      '$.manifest.contentVersion',
      'Expected contentVersion format YYYY.M.PATCH.'
    );
  }
  if (manifest.contentVersion !== contentPackage.contentVersion) {
    error(
      'content_version_mismatch',
      'contentPackage',
      packageId,
      'contentVersion',
      '$.package.contentVersion',
      'Manifest and package contentVersion values must match.'
    );
  }
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(manifest.minAppVersion || '')) {
    error(
      'invalid_min_app_version',
      'manifest',
      null,
      'minAppVersion',
      '$.manifest.minAppVersion',
      'Expected a stable MAJOR.MINOR.PATCH app version.'
    );
  }
  if (
    typeof manifest.publishedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(manifest.publishedAt) ||
    isNaN(Date.parse(manifest.publishedAt))
  ) {
    error(
      'invalid_published_at',
      'manifest',
      null,
      'publishedAt',
      '$.manifest.publishedAt',
      'publishedAt must be UTC ISO-8601 with millisecond precision.'
    );
  }
  if (!validHttpsBaseUrl(manifest.assetsBaseUrl)) {
    error(
      'invalid_assets_base_url',
      'manifest',
      null,
      'assetsBaseUrl',
      '$.manifest.assetsBaseUrl',
      'assetsBaseUrl must be an absolute HTTPS URL ending in a slash.'
    );
  }

  var packageReferences = requireArray(
    manifest.packages, 'manifest', null, 'packages', '$.manifest.packages'
  );
  var manifestPackageIds = Object.create(null);
  packageReferences.forEach(function (reference, index) {
    var path = '$.manifest.packages[' + index + ']';
    var id = reference && reference.packageId;
    requireId(id, 'packageReference', id, 'packageId', path + '.packageId');
    if (id && manifestPackageIds[nfc(id)]) {
      error(
        'duplicate_package_id',
        'packageReference',
        id,
        'packageId',
        path + '.packageId',
        'Package IDs must be unique within the manifest.'
      );
    }
    if (id) manifestPackageIds[nfc(id)] = true;
    if (!safeRelativePath(reference && reference.file)) {
      error(
        'invalid_path',
        'packageReference',
        id,
        'file',
        path + '.file',
        'Package file must be a safe relative path.'
      );
    }
    requireText(
      reference && reference.contentType,
      'packageReference',
      id,
      'contentType',
      path + '.contentType'
    );
    if (reference && reference.contentType !== 'application/json') {
      error(
        'invalid_mime_type',
        'packageReference',
        id,
        'contentType',
        path + '.contentType',
        'Content package references must use application/json.'
      );
    }
    requireSize(reference && reference.sizeBytes, 'packageReference', id, path + '.sizeBytes');
    if (!/^[0-9a-f]{64}$/.test(reference && reference.sha256 || '')) {
      error(
        'invalid_sha256',
        'packageReference',
        id,
        'sha256',
        path + '.sha256',
        'Expected a 64-character lowercase hexadecimal SHA-256 digest.'
      );
    }
  });
  if (!manifestPackageIds[nfc(packageId || '')]) {
    error(
      'missing_package_reference',
      'contentPackage',
      packageId,
      'packageId',
      '$.package.packageId',
      'Package must be declared in the manifest.'
    );
  }
  if (typeof packageId !== 'string' || packageId.trim() === '') {
    error(
      'empty_id',
      'contentPackage',
      packageId,
      'packageId',
      '$.package.packageId',
      'Package ID must not be empty.'
    );
  }
  var packageReferencesForContent = packageReferences.filter(function (reference) {
    return reference && nfc(reference.packageId || '') === nfc(packageId || '');
  });
  if (packageReferencesForContent.length === 1) {
    var packageReference = packageReferencesForContent[0];
    var expectedFile = 'packages/' + packageId + '/' +
      contentPackage.contentVersion + '.json';
    if (packageReference.file !== expectedFile) {
      error(
        'invalid_package_file',
        'packageReference',
        packageId,
        'file',
        '$.manifest.packages.file',
        'Versioned package file must use packages/{packageId}/{contentVersion}.json.'
      );
    }
    var canonicalPackageBytes = utf8Bytes(
      canonicalStringify(canonicalizeContentPackage(contentPackage))
    );
    if (packageReference.sizeBytes !== canonicalPackageBytes.length) {
      error(
        'package_size_mismatch',
        'packageReference',
        packageId,
        'sizeBytes',
        '$.manifest.packages.sizeBytes',
        'Package sizeBytes must equal its exact canonical UTF-8 byte length.'
      );
    }
    if (packageReference.sha256 !== sha256Hex(canonicalPackageBytes)) {
      error(
        'package_checksum_mismatch',
        'packageReference',
        packageId,
        'sha256',
        '$.manifest.packages.sha256',
        'Package SHA-256 must match the exact canonical UTF-8 package bytes.'
      );
    }
  }

  var assets = requireArray(manifest.assets, 'manifest', null, 'assets', '$.manifest.assets');
  var assetsByPackage = Object.create(null);
  var assetsById = Object.create(null);
  var assetPathsByPackage = Object.create(null);
  assets.forEach(function (asset, index) {
    var path = '$.manifest.assets[' + index + ']';
    var id = asset && asset.assetId;
    var ownerId = asset && asset.packageId;
    requireId(id, 'asset', id, 'assetId', path + '.assetId');
    requireId(ownerId, 'asset', id, 'packageId', path + '.packageId');
    checkEnum(asset && asset.assetType, ALLOWED_ASSET_TYPES, 'asset', id, 'assetType', path + '.assetType');
    if (!manifestPackageIds[nfc(ownerId || '')]) {
      error(
        'unknown_package',
        'asset',
        id,
        'packageId',
        path + '.packageId',
        'Asset packageId must reference a package declared in the manifest.'
      );
    }
    if (!safeRelativePath(asset && asset.path)) {
      error(
        'invalid_path',
        'asset',
        id,
        'path',
        path + '.path',
        'Asset path must be a safe relative path.'
      );
    }
    requireSize(asset && asset.sizeBytes, 'asset', id, path + '.sizeBytes');
    if (!/^[0-9a-f]{64}$/.test(asset && asset.sha256 || '')) {
      error(
        'invalid_sha256',
        'asset',
        id,
        'sha256',
        path + '.sha256',
        'Expected a 64-character lowercase hexadecimal SHA-256 digest.'
      );
    }
    var mimeType = asset && asset.mimeType;
    if (typeof mimeType !== 'string' || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(mimeType)) {
      error(
        'invalid_mime_type',
        'asset',
        id,
        'mimeType',
        path + '.mimeType',
        'MIME type must be a valid type/subtype value.'
      );
    } else {
      var typeMatches =
        (asset.assetType === 'audio' && /^audio\//i.test(mimeType)) ||
        (asset.assetType === 'image' && /^image\//i.test(mimeType)) ||
        (asset.assetType === 'other' && !/^(audio|image)\//i.test(mimeType));
      if (!typeMatches) {
        error(
          'asset_mime_type_mismatch',
          'asset',
          id,
          'mimeType',
          path + '.mimeType',
          'MIME type must match assetType.'
        );
      }
    }
    if (
      asset && asset.durationMs != null &&
      (!Number.isSafeInteger(asset.durationMs) ||
        asset.durationMs <= 0 ||
        asset.assetType !== 'audio')
    ) {
      error(
        'invalid_duration',
        'asset',
        id,
        'durationMs',
        path + '.durationMs',
        'durationMs must be positive and may only be set for audio assets.'
      );
    }
    var normalizedPackageId = nfc(ownerId || '');
    var normalizedId = nfc(id || '');
    if (!assetsByPackage[normalizedPackageId]) {
      assetsByPackage[normalizedPackageId] = Object.create(null);
      assetPathsByPackage[normalizedPackageId] = Object.create(null);
    }
    if (assetsByPackage[normalizedPackageId][normalizedId]) {
      error(
        'duplicate_id',
        'asset',
        id,
        'assetId',
        path + '.assetId',
        'Asset IDs must be unique within their package.'
      );
    } else {
      assetsByPackage[normalizedPackageId][normalizedId] = asset;
    }
    if (assetsById[normalizedId]) {
      assetsById[normalizedId].push(asset);
    } else {
      assetsById[normalizedId] = [asset];
    }
    var normalizedPath = nfc(asset && asset.path || '');
    if (assetPathsByPackage[normalizedPackageId][normalizedPath]) {
      error(
        'duplicate_asset_path',
        'asset',
        id,
        'path',
        path + '.path',
        'Asset paths must be unique within a package.'
      );
    }
    assetPathsByPackage[normalizedPackageId][normalizedPath] = true;
  });

  var assetReferences = Object.create(null);
  function validateAssetReference(assetId, expectedType, entityType, entityId, fieldName, path) {
    if (assetId == null || assetId === '') return;
    var normalizedId = nfc(assetId);
    var found = assetsByPackage[nfc(packageId || '')] &&
      assetsByPackage[nfc(packageId || '')][normalizedId];
    if (!found) {
      var inOtherPackage = assetsById[normalizedId] &&
        assetsById[normalizedId].length > 0;
      error(
        inOtherPackage ? 'asset_package_mismatch' : 'missing_asset',
        entityType,
        entityId,
        fieldName,
        path,
        inOtherPackage
          ? 'Asset belongs to another package.'
          : 'Asset reference must resolve in the manifest.'
      );
      return;
    }
    if (found.assetType !== expectedType) {
      error(
        'asset_type_mismatch',
        entityType,
        entityId,
        fieldName,
        path,
        'Referenced asset must have type ' + expectedType + '.'
      );
    }
    assetReferences[nfc(found.packageId) + '\u0000' + normalizedId] = true;
  }

  var tests = requireArray(contentPackage.tests, 'contentPackage', packageId, 'tests', '$.package.tests');
  var testsById = Object.create(null);
  tests.forEach(function (test, index) {
    var path = '$.tests[' + index + ']';
    var id = test && test.testId;
    requireId(id, 'test', id, 'testId', path + '.testId');
    requireText(test && test.title, 'test', id, 'title', path + '.title');
    checkEnum(test && test.testType, ALLOWED_TEST_TYPES, 'test', id, 'testType', path + '.testType');
    requireInteger(test && test.durationSeconds, 'test', id, 'durationSeconds', path + '.durationSeconds', true);
    requireInteger(test && test.questionCount, 'test', id, 'questionCount', path + '.questionCount', true);
    if (id && testsById[nfc(id)]) {
      error('duplicate_id', 'test', id, 'testId', path + '.testId', 'Test IDs must be unique.');
    } else if (id) {
      testsById[nfc(id)] = test;
    }
  });

  var questionGroups = requireArray(contentPackage.questionGroups || [], 'contentPackage', packageId, 'questionGroups', '$.package.questionGroups');
  var questionGroupsById = Object.create(null);
  questionGroups.forEach(function (group, index) {
    var path = '$.questionGroups[' + index + ']';
    var id = group && group.questionGroupId;
    requireId(id, 'questionGroup', id, 'questionGroupId', path + '.questionGroupId');
    if (id && questionGroupsById[nfc(id)]) {
      error('duplicate_id', 'questionGroup', id, 'questionGroupId', path + '.questionGroupId', 'Question group IDs must be unique.');
    } else if (id) {
      questionGroupsById[nfc(id)] = group;
    }
    if (group && group.audioAssetId != null) {
      validateAssetReference(group.audioAssetId, 'audio', 'questionGroup', id, 'audioAssetId', path + '.audioAssetId');
    }
    if (group && group.imageAssetId != null) {
      validateAssetReference(group.imageAssetId, 'image', 'questionGroup', id, 'imageAssetId', path + '.imageAssetId');
    }
    if (!group || (group.audioAssetId == null && group.imageAssetId == null)) {
      error('empty_question_group', 'questionGroup', id, 'audioAssetId,imageAssetId', path, 'A question group must reference at least one shared audio or image asset.');
    }
  });

  var questions = requireArray(contentPackage.questions, 'contentPackage', packageId, 'questions', '$.package.questions');
  var questionsById = Object.create(null);
  var globalOptionIds = Object.create(null);
  questions.forEach(function (question, index) {
    var path = '$.questions[' + index + ']';
    var id = question && question.questionId;
    requireId(id, 'question', id, 'questionId', path + '.questionId');
    requireInteger(question && question.partNumber, 'question', id, 'partNumber', path + '.partNumber', false);
    if (Number.isSafeInteger(question && question.partNumber) &&
        (question.partNumber < 1 || question.partNumber > 7)) {
      error('invalid_part_number', 'question', id, 'partNumber', path + '.partNumber', 'Question partNumber must be from 1 through 7.');
    }
    checkEnum(question && question.questionType, ALLOWED_QUESTION_TYPES, 'question', id, 'questionType', path + '.questionType');
    requireText(question && question.prompt, 'question', id, 'prompt', path + '.prompt');
    checkTags(question && question.tags, 'question', id, 'tags', path + '.tags');
    if (question && question.difficulty != null &&
        [1, 2, 3].indexOf(question.difficulty) === -1) {
      error('invalid_difficulty', 'question', id, 'difficulty', path + '.difficulty', 'Difficulty must be 1, 2, or 3.');
    }
    if (id && questionsById[nfc(id)]) {
      error('duplicate_id', 'question', id, 'questionId', path + '.questionId', 'Question IDs must be unique.');
    } else if (id) {
      questionsById[nfc(id)] = question;
    }
    if (question && question.questionGroupId != null &&
        !questionGroupsById[nfc(question.questionGroupId)]) {
      error('missing_question_group', 'question', id, 'questionGroupId', path + '.questionGroupId', 'questionGroupId must reference a question group in this package.');
    }
    if (question && question.audioAssetId != null) {
      validateAssetReference(question.audioAssetId, 'audio', 'question', id, 'audioAssetId', path + '.audioAssetId');
    }
    if (question && question.imageAssetId != null) {
      validateAssetReference(question.imageAssetId, 'image', 'question', id, 'imageAssetId', path + '.imageAssetId');
    }

    var options = requireArray(question && question.options, 'question', id, 'options', path + '.options');
    if (options.length < 2) {
      error('single_choice_requires_two_options', 'question', id, 'options', path + '.options', 'Single-answer questions must provide at least two options.');
    }
    var optionIds = Object.create(null);
    var optionLabels = Object.create(null);
    var correctOptionMatches = 0;
    var previousLabel = null;
    options.forEach(function (option, optionIndex) {
      var optionPath = path + '.options[' + optionIndex + ']';
      var optionId = option && option.optionId;
      requireId(optionId, 'questionOption', optionId, 'optionId', optionPath + '.optionId');
      requireText(option && option.label, 'questionOption', optionId, 'label', optionPath + '.label');
      requireText(option && option.text, 'questionOption', optionId, 'text', optionPath + '.text');
      var normalizedOptionId = nfc(optionId || '');
      if (optionIds[normalizedOptionId]) {
        error('duplicate_option_id', 'questionOption', optionId, 'optionId', optionPath + '.optionId', 'Option IDs must be unique within a question.');
      }
      optionIds[normalizedOptionId] = true;
      if (globalOptionIds[normalizedOptionId]) {
        error('duplicate_id', 'questionOption', optionId, 'optionId', optionPath + '.optionId', 'Option IDs must be unique within this package.');
      }
      globalOptionIds[normalizedOptionId] = true;
      var normalizedLabel = nfc(option && option.label || '');
      if (optionLabels[normalizedLabel]) {
        error('duplicate_option_label', 'questionOption', optionId, 'label', optionPath + '.label', 'Option labels must be unique within a question.');
      }
      optionLabels[normalizedLabel] = true;
      if (previousLabel != null && compareOrdinal(previousLabel, normalizedLabel) > 0) {
        error('invalid_option_order', 'questionOption', optionId, 'label', optionPath + '.label', 'Option labels must be in strictly ascending ordinal order.');
      }
      previousLabel = normalizedLabel;
      if (question && question.answerKey &&
          nfc(optionId || '') === nfc(question.answerKey.correctOptionId || '')) {
        correctOptionMatches++;
      }
      if (option && option.imageAssetId != null) {
        validateAssetReference(option.imageAssetId, 'image', 'questionOption', optionId, 'imageAssetId', optionPath + '.imageAssetId');
      }
      if (option && option.explanation != null) {
        requireText(option.explanation, 'questionOption', optionId, 'explanation', optionPath + '.explanation');
      }
    });
    if (
      !question || !question.answerKey ||
      typeof question.answerKey.correctOptionId !== 'string' ||
      question.answerKey.correctOptionId.trim() === ''
    ) {
      error('correct_option_missing', 'answerKey', id, 'correctOptionId', path + '.answerKey.correctOptionId', 'Answer key must reference an option in this question.');
    } else if (correctOptionMatches === 0) {
      error('correct_option_missing', 'answerKey', id, 'correctOptionId', path + '.answerKey.correctOptionId', 'correctOptionId must reference an option belonging to this question.');
    } else if (correctOptionMatches !== 1) {
      error('correct_option_not_unique', 'answerKey', id, 'correctOptionId', path + '.answerKey.correctOptionId', 'correctOptionId must resolve to exactly one option.');
    }
    if (question && question.explanation != null) {
      requireText(question.explanation.text, 'questionExplanation', id, 'text', path + '.explanation.text');
    } else {
      warning('missing_explanation', 'questionExplanation', id, 'explanation', path + '.explanation', 'Question has no optional explanation.');
    }
  });

  var mappings = requireArray(contentPackage.testQuestions, 'contentPackage', packageId, 'testQuestions', '$.package.testQuestions');
  var mappingsByTest = Object.create(null);
  var mappingIds = Object.create(null);
  var sequenceByTest = Object.create(null);
  var mappedQuestionIds = Object.create(null);
  mappings.forEach(function (mapping, index) {
    var path = '$.testQuestions[' + index + ']';
    var testId = mapping && mapping.testId;
    var questionId = mapping && mapping.questionId;
    requireId(testId, 'testQuestion', null, 'testId', path + '.testId');
    requireId(questionId, 'testQuestion', null, 'questionId', path + '.questionId');
    var testKey = nfc(testId || '');
    var questionKey = nfc(questionId || '');
    var naturalIdentity = testKey + '\u0000' + questionKey;
    if (mappingIds[naturalIdentity]) {
      error('duplicate_id', 'testQuestion', naturalIdentity, 'testId,questionId', path, 'TestQuestion identity (testId, questionId) must be unique.');
    }
    mappingIds[naturalIdentity] = true;
    if (!testsById[testKey]) {
      error('missing_test', 'testQuestion', naturalIdentity, 'testId', path + '.testId', 'testId must reference a test in this package.');
    } else {
      if (!mappingsByTest[testKey]) mappingsByTest[testKey] = [];
      mappingsByTest[testKey].push(mapping);
      if (!sequenceByTest[testKey]) sequenceByTest[testKey] = Object.create(null);
      if (sequenceByTest[testKey][mapping.sequenceNumber]) {
        error('duplicate_sequence_number', 'testQuestion', naturalIdentity, 'sequenceNumber', path + '.sequenceNumber', 'sequenceNumber must be unique within a test.');
      }
      sequenceByTest[testKey][mapping.sequenceNumber] = true;
    }
    var question = questionsById[questionKey];
    if (!question) {
      error('missing_question', 'testQuestion', naturalIdentity, 'questionId', path + '.questionId', 'questionId must reference a question in this package.');
    } else {
      mappedQuestionIds[questionKey] = true;
      if (mapping.partNumber !== question.partNumber) {
        error('part_number_mismatch', 'testQuestion', naturalIdentity, 'partNumber', path + '.partNumber', 'TestQuestion.partNumber must equal Question.partNumber.');
      }
    }
    requireInteger(mapping && mapping.sequenceNumber, 'testQuestion', naturalIdentity, 'sequenceNumber', path + '.sequenceNumber', true);
    requireInteger(mapping && mapping.partNumber, 'testQuestion', naturalIdentity, 'partNumber', path + '.partNumber', false);
    checkEnum(mapping && mapping.section, ALLOWED_SECTIONS, 'testQuestion', naturalIdentity, 'section', path + '.section');
    if (Number.isSafeInteger(mapping && mapping.partNumber) &&
        mapping.partNumber >= 1 && mapping.partNumber <= 7) {
      var expectedSection = mapping.partNumber <= 4 ? 'listening' : 'reading';
      if (mapping.section !== expectedSection) {
        error('section_mismatch', 'testQuestion', naturalIdentity, 'section', path + '.section', 'Part ' + mapping.partNumber + ' belongs to ' + expectedSection + '.');
      }
    } else if (Number.isSafeInteger(mapping && mapping.partNumber)) {
      error('invalid_part_number', 'testQuestion', naturalIdentity, 'partNumber', path + '.partNumber', 'TestQuestion partNumber must be from 1 through 7.');
    }
  });

  Object.keys(testsById).forEach(function (testId) {
    var test = testsById[testId];
    var testMappings = mappingsByTest[testId] || [];
    if (test.questionCount !== testMappings.length) {
      error('question_count_mismatch', 'test', test.testId, 'questionCount', '$.tests.' + test.testId + '.questionCount', 'Test questionCount must equal its TestQuestions mapping count.');
    }
    var sequenceNumbers = Object.keys(sequenceByTest[testId] || {}).map(Number).sort(function (a, b) { return a - b; });
    var contiguous = sequenceNumbers.length === testMappings.length &&
      sequenceNumbers.every(function (sequence, index) { return sequence === index + 1; });
    if (!contiguous) {
      error('non_contiguous_sequence_numbers', 'test', test.testId, 'testQuestions.sequenceNumber', '$.tests.' + test.testId + '.testQuestions', 'Each test sequence must be contiguous, starting at 1.');
    }
    if (test.testType === 'full_mock') {
      var partCounts = [0, 0, 0, 0, 0, 0, 0];
      testMappings.forEach(function (mapping) {
        if (Number.isSafeInteger(mapping.partNumber) &&
            mapping.partNumber >= 1 && mapping.partNumber <= 7) {
          partCounts[mapping.partNumber - 1]++;
        }
      });
      TOEIC_FULL_MOCK_QUESTION_COUNTS.forEach(function (expectedCount, index) {
        if (partCounts[index] !== expectedCount) {
          error('invalid_full_mock_part_count', 'test', test.testId, 'testQuestions.partNumber', '$.tests.' + test.testId + '.testQuestions', 'A TOEIC full_mock requires ' + expectedCount + ' questions in Part ' + (index + 1) + '; found ' + partCounts[index] + '.');
        }
      });
      if (test.questionCount !== 200) {
        error('invalid_full_mock_question_count', 'test', test.testId, 'questionCount', '$.tests.' + test.testId + '.questionCount', 'A TOEIC full_mock must contain exactly 200 questions.');
      }
      if (test.durationSeconds !== 7200) {
        error('invalid_full_mock_duration', 'test', test.testId, 'durationSeconds', '$.tests.' + test.testId + '.durationSeconds', 'A TOEIC full_mock must have a duration of 120 minutes (7200 seconds).');
      }
    }
  });

  questions.forEach(function (question) {
    var id = nfc(question.questionId || '');
    if (!mappedQuestionIds[id]) {
      error('question_without_test', 'question', question.questionId, 'testQuestions', '$.questions.' + question.questionId + '.testQuestions', 'Every question must be linked to at least one published test.');
    }
  });

  var vocabulary = requireArray(contentPackage.vocabulary, 'contentPackage', packageId, 'vocabulary', '$.package.vocabulary');
  var vocabularyIds = Object.create(null);
  vocabulary.forEach(function (item, index) {
    var path = '$.vocabulary[' + index + ']';
    var id = item && item.vocabularyId;
    requireId(id, 'vocabulary', id, 'vocabularyId', path + '.vocabularyId');
    requireText(item && item.term, 'vocabulary', id, 'term', path + '.term');
    requireText(item && item.meaning, 'vocabulary', id, 'meaning', path + '.meaning');
    if (id && vocabularyIds[nfc(id)]) {
      error('duplicate_id', 'vocabulary', id, 'vocabularyId', path + '.vocabularyId', 'Vocabulary IDs must be unique.');
    }
    vocabularyIds[nfc(id || '')] = true;
    if (item && item.difficulty != null && [1, 2, 3].indexOf(item.difficulty) === -1) {
      error('invalid_difficulty', 'vocabulary', id, 'difficulty', path + '.difficulty', 'Difficulty must be 1, 2, or 3.');
    }
    var examples = requireArray(item && item.examples, 'vocabulary', id, 'examples', path + '.examples');
    examples.forEach(function (example, exampleIndex) {
      requireText(example && example.sentence, 'vocabularyExample', id, 'sentence', path + '.examples[' + exampleIndex + '].sentence');
    });
    if (item && item.audioAssetId != null) {
      validateAssetReference(item.audioAssetId, 'audio', 'vocabulary', id, 'audioAssetId', path + '.audioAssetId');
    }
  });

  var grammar = requireArray(contentPackage.grammar, 'contentPackage', packageId, 'grammar', '$.package.grammar');
  var grammarIds = Object.create(null);
  grammar.forEach(function (item, index) {
    var path = '$.grammar[' + index + ']';
    var id = item && item.grammarId;
    requireId(id, 'grammar', id, 'grammarId', path + '.grammarId');
    requireText(item && item.title, 'grammar', id, 'title', path + '.title');
    requireText(item && item.explanation, 'grammar', id, 'explanation', path + '.explanation');
    if (id && grammarIds[nfc(id)]) {
      error('duplicate_id', 'grammar', id, 'grammarId', path + '.grammarId', 'Grammar IDs must be unique.');
    }
    grammarIds[nfc(id || '')] = true;
    if (item && item.difficulty != null && [1, 2, 3].indexOf(item.difficulty) === -1) {
      error('invalid_difficulty', 'grammar', id, 'difficulty', path + '.difficulty', 'Difficulty must be 1, 2, or 3.');
    }
    checkTags(item && item.relatedQuestionTags, 'grammar', id, 'relatedQuestionTags', path + '.relatedQuestionTags');
    var examples = requireArray(item && item.examples, 'grammar', id, 'examples', path + '.examples');
    examples.forEach(function (example, exampleIndex) {
      requireText(example && example.sentence, 'grammarExample', id, 'sentence', path + '.examples[' + exampleIndex + '].sentence');
    });
  });

  assets.forEach(function (asset) {
    var key = nfc(asset.packageId || '') + '\u0000' + nfc(asset.assetId || '');
    if (!assetReferences[key]) {
      warning('unused_asset', 'asset', asset.assetId, 'assetId', '$.manifest.assets.' + asset.assetId, 'Asset is not referenced by this content package.');
    }
  });

  return {
    errors: errors,
    warnings: warnings,
    isValid: errors.length === 0
  };
}
