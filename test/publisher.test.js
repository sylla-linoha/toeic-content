const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const sourceDirectory = path.join(__dirname, '..', 'src');

function signedBytes(buffer) {
  return Array.from(buffer, byte => (byte > 127 ? byte - 256 : byte));
}

function unsignedBytes(bytes) {
  return Buffer.from(bytes.map(byte => (byte < 0 ? byte + 256 : byte)));
}

function makeContext() {
  const context = {
    console,
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA-256' },
      newBlob(text) {
        return {
          getBytes() {
            return signedBytes(Buffer.from(String(text), 'utf8'));
          },
        };
      },
      computeDigest(_algorithm, bytes) {
        return signedBytes(crypto.createHash('sha256').update(unsignedBytes(bytes)).digest());
      },
      base64Encode(bytes) {
        return unsignedBytes(bytes).toString('base64');
      },
      base64Decode(value) {
        return signedBytes(Buffer.from(value, 'base64'));
      },
      getUuid() {
        return 'mock-publish-id';
      },
    },
  };
  vm.createContext(context);
  for (const file of fs.readdirSync(sourceDirectory).filter(name => name.endsWith('.gs')).sort()) {
    const source = fs.readFileSync(path.join(sourceDirectory, file), 'utf8');
    new vm.Script(source, { filename: file }).runInContext(context);
  }
  return context;
}

function makeRows() {
  const commonOptions = questionId => [
    {
      _rowNumber: 2,
      option_id: `${questionId}-a`,
      question_id: questionId,
      option_label: 'A',
      option_text: 'will review',
      option_image_asset_id: '',
      is_correct: 'TRUE',
      explanation: '',
    },
    {
      _rowNumber: 3,
      option_id: `${questionId}-b`,
      question_id: questionId,
      option_label: 'B',
      option_text: 'will reviews',
      option_image_asset_id: '',
      is_correct: 'FALSE',
      explanation: '',
    },
  ];
  const questions = ['q-002', 'q-001'].map((questionId, index) => ({
    _rowNumber: index + 2,
    question_id: questionId,
    part_number: '5',
    question_type: 'single_choice',
    prompt: 'The manager will _____ the report.',
    audio_asset_id: '',
    image_asset_id: '',
    question_group_id: '',
    difficulty: '1',
    tags: 'business,verb_form',
    explanation: 'A modal is followed by the base form.',
    explanation_vi: '',
    is_active: 'TRUE',
    updated_at: '',
  }));
  return {
    Tests: [{
      _rowNumber: 2,
      test_id: 'sample-test',
      title: 'Sample Practice',
      test_type: 'practice',
      content_version: '2026.12.1',
      duration_seconds: '600',
      question_count: '2',
      scoring_profile_id: '',
      is_published: 'TRUE',
      instructions: '',
    }],
    TestQuestions: [
      {
        _rowNumber: 2,
        test_id: 'sample-test',
        question_id: 'q-001',
        sequence_number: '1',
        section: 'reading',
        part_number: '5',
      },
      {
        _rowNumber: 3,
        test_id: 'sample-test',
        question_id: 'q-002',
        sequence_number: '2',
        section: 'reading',
        part_number: '5',
      },
    ],
    Questions: questions,
    QuestionOptions: [...commonOptions('q-001'), ...commonOptions('q-002')],
    QuestionGroups: [],
    Assets: [],
    Vocabulary: [],
    VocabularyExamples: [],
    Grammar: [],
    ScoringProfiles: [],
  };
}

function appConfig() {
  return {
    schema_version: '2',
    content_version: '2026.12.1',
    package_id: 'toeic-sample',
    min_app_version: '0.1.0',
    assets_base_url: 'https://acme.github.io/toeic-content/assets/',
  };
}

function scriptProperties() {
  return {
    GITHUB_TOKEN: 'TEST_TOKEN_DO_NOT_USE',
    GITHUB_OWNER: 'acme',
    GITHUB_REPOSITORY: 'toeic-content',
    GITHUB_BRANCH: 'gh-pages',
    GITHUB_PAGES_BASE_URL: 'https://acme.github.io/toeic-content/',
    GITHUB_CONTENT_ROOT: 'content',
    GITHUB_LATEST_MANIFEST_PATH: 'content/manifest.json',
  };
}

function resolvedConfiguration(context, requireHosting = true) {
  return context.readPublisherConfig(
    appConfig(),
    scriptProperties(),
    { requireHosting },
  );
}

function mockResponse(status, value) {
  return {
    getResponseCode: () => status,
    getContentText: () => JSON.stringify(value),
  };
}

test('menu registers Validate Content and Publish Content actions', () => {
  const context = makeContext();
  const entries = [];
  const menu = {
    addItem(label, action) {
      entries.push([label, action]);
      return menu;
    },
    addToUi() {},
  };
  context.SpreadsheetApp = { getUi: () => ({ createMenu: () => menu }) };

  context.onOpen();

  assert.deepEqual(entries, [
    ['Validate Content', 'validateContentAction'],
    ['Publish Content', 'publishContentAction'],
  ]);
});

test('reads configured tabs by header and fails explicitly for missing required columns', () => {
  const context = makeContext();
  const sheets = new Map(
    Object.keys(context.SHEET_HEADERS)
      .filter(name => name !== 'VocabularyExamples')
      .map(name => [
        name,
        {
          getDataRange: () => ({
            getDisplayValues: () => [Array.from(context.SHEET_HEADERS[name])],
          }),
        },
      ]),
  );
  const spreadsheet = { getSheetByName: name => sheets.get(name) || null };
  const rows = context.readContentRows(spreadsheet);

  assert.equal(Object.keys(rows).length, Object.keys(context.SHEET_HEADERS).length);
  assert.equal(rows.Tests.length, 0);
  assert.equal(rows.VocabularyExamples.length, 0);
  assert.throws(
    () => context.readSheetRows(
      { getSheetByName: () => ({
        getDataRange: () => ({ getDisplayValues: () => [['test_id']] }),
      }) },
      'Tests',
      context.SHEET_HEADERS.Tests,
      false,
    ),
    error => error.code === 'missing_headers',
  );
});

test('sample published artifacts match the current schema and canonical bytes', () => {
  const context = makeContext();
  const manifestPath = path.join(__dirname, '..', 'examples', 'sample-published-manifest.json');
  const packagePath = path.join(
    __dirname,
    '..',
    'examples',
    'sample-content-package.json',
  );
  const manifestText = fs.readFileSync(manifestPath, 'utf8').trimEnd();
  const manifest = JSON.parse(manifestText);
  const packageText = fs.readFileSync(packagePath, 'utf8');
  const contentPackage = JSON.parse(packageText);
  const result = context.validateContentArtifacts(manifest, contentPackage);

  assert.equal(context.canonicalStringify(manifest), manifestText);
  assert.equal(result.errors.length, 0, JSON.stringify(result.errors));
  assert.equal(result.warnings.length, 0);
  assert.equal(
    crypto.createHash('sha256').update(packageText, 'utf8').digest('hex'),
    manifest.packages[0].sha256,
  );
  assert.equal(Buffer.byteLength(packageText, 'utf8'), manifest.packages[0].sizeBytes);
});

test('builds valid deterministic canonical package and matching manifest metadata', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  assert.equal(config.issues.length, 0);
  const rows = makeRows();
  rows.QuestionGroups.push({
    _rowNumber: 2,
    question_group_id: 'unused-group',
    audio_asset_id: 'unused-audio',
    image_asset_id: '',
    context_note: '',
  });
  rows.Assets.push({
    _rowNumber: 2,
    asset_id: 'unused-audio',
    package_id: 'toeic-sample',
    asset_type: 'audio',
    storage_path: 'audio/unused.mp3',
    mime_type: 'audio/mpeg',
    file_size_bytes: '100',
    sha256: 'a'.repeat(64),
    duration_seconds: '10',
  });
  const first = context.buildContentArtifacts(
    rows,
    config.config,
    '2026-12-05T08:00:00.000Z',
  );
  const reordered = makeRows();
  reordered.QuestionGroups = [...rows.QuestionGroups].reverse();
  reordered.Assets = [...rows.Assets].reverse();
  reordered.Tests.reverse();
  reordered.TestQuestions.reverse();
  reordered.Questions.reverse();
  reordered.Vocabulary.reverse();
  reordered.Grammar.reverse();
  const second = context.buildContentArtifacts(
    reordered,
    config.config,
    '2026-12-05T08:00:00.000Z',
  );
  const result = context.validateContentArtifacts(
    first.manifest,
    first.contentPackage,
    first.buildIssues,
  );

  assert.equal(result.errors.length, 0);
  assert.equal(result.warnings.length, 0);
  assert.equal(first.packageJson, second.packageJson);
  assert.equal(first.packageBytes.length, first.manifest.packages[0].sizeBytes);
  assert.equal(
    context.sha256Hex(first.packageBytes),
    first.manifest.packages[0].sha256,
  );
  assert.equal(first.packageJson.endsWith('\n'), false);
  assert.deepEqual(
    Array.from(first.contentPackage.questions, item => item.questionId),
    ['q-001', 'q-002'],
  );
  assert.deepEqual(
    Array.from(first.contentPackage.questions[0].options, item => item.label),
    ['A', 'B'],
  );
  assert.deepEqual(Array.from(first.contentPackage.questionGroups), []);
  assert.deepEqual(Array.from(first.manifest.assets), []);
});

test('builds and validates groups sharing audio, image, or both across three questions', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const rows = makeRows();
  const questionTemplate = rows.Questions[0];
  const optionTemplates = rows.QuestionOptions.slice(0, 2);
  const groupIds = ['audio-only', 'image-only', 'audio-and-image'];
  const mediaByGroup = [
    { audio_asset_id: 'shared-audio', image_asset_id: '' },
    { audio_asset_id: '', image_asset_id: 'shared-image' },
    { audio_asset_id: 'combined-audio', image_asset_id: 'combined-image' },
  ];
  rows.QuestionGroups = groupIds.map((question_group_id, index) => ({
    _rowNumber: index + 2,
    question_group_id,
    ...mediaByGroup[index],
    context_note: '',
  }));
  rows.Assets = [
    ['shared-audio', 'audio', 'audio/shared.mp3', 'audio/mpeg', '10'],
    ['shared-image', 'image', 'images/shared.jpg', 'image/jpeg', ''],
    ['combined-audio', 'audio', 'audio/combined.mp3', 'audio/mpeg', '12'],
    ['combined-image', 'image', 'images/combined.jpg', 'image/jpeg', ''],
  ].map(([asset_id, asset_type, storage_path, mime_type, duration_seconds], index) => ({
    _rowNumber: index + 2,
    asset_id,
    package_id: 'toeic-sample',
    asset_type,
    storage_path,
    mime_type,
    file_size_bytes: '1024',
    sha256: String(index + 1).repeat(64),
    duration_seconds,
  }));
  rows.Questions = [];
  rows.TestQuestions = [];
  rows.QuestionOptions = [];
  for (let index = 0; index < 9; index++) {
    const questionId = `shared-q${index + 1}`;
    rows.Questions.push({
      ...questionTemplate,
      question_id: questionId,
      question_group_id: groupIds[Math.floor(index / 3)],
    });
    rows.TestQuestions.push({
      _rowNumber: index + 2,
      test_id: 'sample-test',
      question_id: questionId,
      sequence_number: String(index + 1),
      section: 'reading',
      part_number: '5',
    });
    optionTemplates.forEach((option, optionIndex) => {
      rows.QuestionOptions.push({
        ...option,
        option_id: `${questionId}-${optionIndex ? 'b' : 'a'}`,
        question_id: questionId,
        _rowNumber: rows.QuestionOptions.length + 2,
      });
    });
  }
  rows.Tests[0].question_count = '9';

  const artifacts = context.buildContentArtifacts(
    rows,
    config.config,
    '2026-12-05T08:00:00.000Z',
  );
  const validation = context.validateContentArtifacts(
    artifacts.manifest,
    artifacts.contentPackage,
    artifacts.buildIssues,
  );

  assert.equal(validation.errors.length, 0, JSON.stringify(validation.errors));
  assert.equal(validation.warnings.length, 0);
  assert.equal(artifacts.contentPackage.questionGroups.length, 3);
  assert.equal(artifacts.manifest.assets.length, 4);
  assert.deepEqual(
    groupIds.map(groupId => artifacts.contentPackage.questions.filter(
      question => question.questionGroupId === groupId,
    ).length),
    [3, 3, 3],
  );
});

test('rejects invalid relationships, required text, ordering, and media metadata', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const rows = makeRows();
  rows.Questions[0].part_number = '8';
  rows.Questions[0].prompt = ' ';
  rows.Questions[0].audio_asset_id = 'asset-audio';
  rows.QuestionOptions[0].option_label = 'B';
  rows.QuestionOptions[1].option_label = 'A';
  rows.Assets.push({
    _rowNumber: 2,
    asset_id: 'asset-audio',
    package_id: 'toeic-sample',
    asset_type: 'audio',
    storage_path: 'audio/../unsafe.mp3',
    mime_type: 'image/png',
    file_size_bytes: '0',
    sha256: 'BAD',
    duration_seconds: '0',
  });
  const candidate = context.buildContentArtifacts(
    rows,
    config.config,
    '2026-12-05T08:00:00.000Z',
  );
  const result = context.validateContentArtifacts(
    candidate.manifest,
    candidate.contentPackage,
    candidate.buildIssues,
  );
  const codes = new Set(result.errors.map(issue => issue.code));

  for (const code of [
    'invalid_part_number',
    'part_number_mismatch',
    'empty_required_field',
    'invalid_option_order',
    'invalid_path',
    'asset_mime_type_mismatch',
    'invalid_size_bytes',
    'invalid_sha256',
    'invalid_duration',
  ]) {
    assert.ok(codes.has(code), `expected validation error ${code}`);
  }
});

test('invalid content is logged and never reaches the hosting adapter', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const rows = makeRows();
  rows.QuestionOptions[0].is_correct = 'FALSE';
  const log = [];
  const host = {
    putImmutableFile() {
      assert.fail('invalid content must not upload a package');
    },
    updateLatestManifest() {
      assert.fail('invalid content must not update the manifest');
    },
  };

  const result = context.executePublish(
    rows,
    { values: appConfig(), issues: [] },
    config,
    '2026-12-05T08:00:00.000Z',
    host,
    { append: record => log.push(record) },
    'publish-invalid',
  );

  assert.equal(result.ok, false);
  assert.equal(result.status, 'VALIDATION_FAILED');
  assert.ok(result.validation.errors.some(issue => issue.code === 'correct_option_missing'));
  assert.equal(log.length, 1);
  assert.equal(log[0].status, 'PUBLISH_FAILED');
  assert.ok(JSON.parse(log[0].validation_errors).errors.length > 0);
});

test('publisher uploads immutable package before updating latest manifest', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const rows = makeRows();
  const files = new Map();
  const calls = [];
  const log = [];
  const host = {
    putImmutableFile(path, bytes) {
      calls.push(['package', path]);
      if (files.has(path)) {
        assert.deepEqual(files.get(path), bytes);
      } else {
        files.set(path, [...bytes]);
      }
    },
    updateLatestManifest(path, bytes) {
      calls.push(['manifest', path]);
      files.set(path, [...bytes]);
    },
  };

  const result = context.executePublish(
    rows,
    { values: appConfig(), issues: [] },
    config,
    '2026-12-05T08:00:00.000Z',
    host,
    { append: record => log.push(record) },
    'publish-valid',
  );

  assert.equal(result.ok, true);
  assert.equal(
    result.packageUrl,
    'https://acme.github.io/toeic-content/content/packages/toeic-sample/2026.12.1.json',
  );
  assert.equal(
    result.manifestUrl,
    'https://acme.github.io/toeic-content/content/manifest.json',
  );
  assert.deepEqual(calls, [
    ['package', 'content/packages/toeic-sample/2026.12.1.json'],
    ['manifest', 'content/manifest.json'],
  ]);
  assert.equal(log[0].status, 'PUBLISHED');
  assert.equal(log[0].manifest_checksum, result.manifestChecksum);
  assert.ok(!log[0].validation_errors.includes(scriptProperties().GITHUB_TOKEN));
});

test('GitHub API adapter commits package before manifest and keeps the token out of logs', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const requests = [];
  context.UrlFetchApp = {
    fetch(url, options) {
      requests.push({ url, options });
      if (options.method === 'get') return mockResponse(404, { message: 'Not Found' });
      return mockResponse(201, { content: { path: url }, commit: { sha: 'mock-sha' } });
    },
  };
  const log = [];
  const result = context.executePublish(
    makeRows(),
    { values: appConfig(), issues: [] },
    config,
    '2026-12-05T08:00:00.000Z',
    new context.GitHubPagesHosting(config.config),
    { append: record => log.push(record) },
    'publish-api',
  );

  assert.equal(result.ok, true);
  assert.deepEqual(requests.map(request => request.options.method), ['get', 'put', 'get', 'put']);
  assert.match(requests[0].url, /contents\/content\/packages\/toeic-sample\/2026\.12\.1\.json/);
  assert.match(requests[2].url, /contents\/content\/manifest\.json/);
  assert.equal(
    requests[1].options.headers.Authorization,
    `Bearer ${scriptProperties().GITHUB_TOKEN}`,
  );
  assert.ok(!JSON.stringify(log).includes(scriptProperties().GITHUB_TOKEN));
});

test('GitHub adapter refuses to overwrite a different immutable version', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const requests = [];
  const existing = Buffer.from('different bytes').toString('base64');
  context.UrlFetchApp = {
    fetch(url, options) {
      requests.push({ url, options });
      return mockResponse(200, {
        sha: 'existing-sha',
        encoding: 'base64',
        content: existing,
      });
    },
  };
  const host = new context.GitHubPagesHosting(config.config);

  assert.throws(
    () => host.putImmutableFile('content/packages/toeic-sample/2026.12.1.json', [1, 2, 3], 'test'),
    error => error.code === 'immutable_version_conflict',
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, 'get');
});

test('GitHub adapter reuses identical package bytes without writing again', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const bytes = [10, 20, 30];
  const requests = [];
  context.UrlFetchApp = {
    fetch(url, options) {
      requests.push({ url, options });
      return mockResponse(200, {
        sha: 'existing-sha',
        encoding: 'base64',
        content: Buffer.from(bytes).toString('base64'),
      });
    },
  };
  const host = new context.GitHubPagesHosting(config.config);

  const result = host.putImmutableFile(
    'content/packages/toeic-sample/2026.12.1.json',
    bytes,
    'idempotent retry',
  );

  assert.equal(result.status, 'existing-identical');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.method, 'get');
});

test('GitHub adapter updates a mutable latest manifest using its current blob SHA', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const requests = [];
  context.UrlFetchApp = {
    fetch(url, options) {
      requests.push({ url, options });
      if (options.method === 'get') {
        return mockResponse(200, {
          sha: 'old-manifest-blob',
          encoding: 'base64',
          content: Buffer.from('old manifest').toString('base64'),
        });
      }
      return mockResponse(200, { content: { path: url } });
    },
  };
  const host = new context.GitHubPagesHosting(config.config);

  const result = host.updateLatestManifest(
    'content/manifest.json',
    [1, 2, 3],
    'update current pointer',
  );

  assert.equal(result.status, 'updated');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].options.method, 'put');
  assert.equal(JSON.parse(requests[1].options.payload).sha, 'old-manifest-blob');
});

test('failed package upload leaves latest manifest untouched and is logged', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const requests = [];
  context.UrlFetchApp = {
    fetch(url, options) {
      requests.push({ url, options });
      if (options.method === 'get') return mockResponse(404, {});
      return mockResponse(500, { message: 'simulated failure' });
    },
  };
  const log = [];
  const result = context.executePublish(
    makeRows(),
    { values: appConfig(), issues: [] },
    config,
    '2026-12-05T08:00:00.000Z',
    new context.GitHubPagesHosting(config.config),
    { append: record => log.push(record) },
    'publish-failure',
  );

  assert.equal(result.ok, false);
  assert.deepEqual(requests.map(request => request.options.method), ['get', 'put']);
  assert.ok(!requests.some(request => /contents\/content\/manifest\.json/.test(request.url)));
  assert.equal(log[0].status, 'PUBLISH_FAILED');
  assert.equal(log[0].manifest_checksum, result.manifestChecksum);
});

test('manifest update failure leaves the uploaded immutable package logged for retry', () => {
  const context = makeContext();
  const config = resolvedConfiguration(context);
  const requests = [];
  context.UrlFetchApp = {
    fetch(url, options) {
      requests.push({ url, options });
      if (options.method === 'get' && /packages\/toeic-sample/.test(url)) {
        return mockResponse(404, {});
      }
      if (options.method === 'put' && /packages\/toeic-sample/.test(url)) {
        return mockResponse(201, { content: { path: url } });
      }
      if (options.method === 'get') {
        return mockResponse(404, {});
      }
      return mockResponse(500, { message: 'simulated manifest failure' });
    },
  };
  const log = [];
  const result = context.executePublish(
    makeRows(),
    { values: appConfig(), issues: [] },
    config,
    '2026-12-05T08:00:00.000Z',
    new context.GitHubPagesHosting(config.config),
    { append: record => log.push(record) },
    'publish-manifest-failure',
  );

  assert.equal(result.ok, false);
  assert.deepEqual(requests.map(request => request.options.method), ['get', 'put', 'get', 'put']);
  assert.equal(log[0].status, 'PUBLISH_FAILED');
  assert.equal(log[0].manifest_checksum, result.manifestChecksum);
  assert.match(log[0].validation_errors, /update_manifest/);
});

test('validation runs without GitHub credentials and validates external configuration strictly', () => {
  const context = makeContext();
  const noHostingConfig = context.readPublisherConfig(appConfig(), {}, {
    requireHosting: false,
  });
  assert.equal(noHostingConfig.issues.length, 0);
  const invalid = context.readPublisherConfig(
    { ...appConfig(), assets_base_url: 'http://example.invalid/assets/' },
    {
      ...scriptProperties(),
      GITHUB_REPOSITORY: '../unsafe',
      GITHUB_PAGES_BASE_URL: 'https://example.invalid/no-trailing-slash',
    },
    { requireHosting: true },
  );
  assert.ok(invalid.issues.some(issue => issue.code === 'invalid_assets_base_url'));
  assert.ok(invalid.issues.some(issue => issue.code === 'invalid_github_repository'));
  assert.ok(invalid.issues.some(issue => issue.code === 'invalid_pages_base_url'));
});
