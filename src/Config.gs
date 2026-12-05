var REQUIRED_APP_CONFIG_KEYS = [
  'schema_version',
  'content_version',
  'package_id',
  'min_app_version',
  'assets_base_url'
];

var REQUIRED_SCRIPT_PROPERTIES = [
  'GITHUB_TOKEN',
  'GITHUB_OWNER',
  'GITHUB_REPOSITORY',
  'GITHUB_BRANCH',
  'GITHUB_PAGES_BASE_URL'
];

function readPublisherConfig(appConfig, scriptProperties, options) {
  options = options || {};
  var requireHosting = options.requireHosting === true;
  var issues = [];

  function appValue(key) {
    var value = appConfig[key];
    if (isBlank(value)) {
      issues.push(makeValidationIssue(
        'missing_app_config',
        'appConfig',
        key,
        key,
        '$.AppConfig.' + key,
        'AppConfig must define ' + key + '.'
      ));
      return '';
    }
    return String(value).trim();
  }

  function propertyValue(key, required) {
    var value = scriptProperties[key];
    if (isBlank(value)) {
      if (required) {
        issues.push(makeValidationIssue(
          'missing_script_property',
          'scriptProperty',
          key,
          key,
          '$.ScriptProperties.' + key,
          'Apps Script property ' + key + ' is required.'
        ));
      }
      return '';
    }
    var text = String(value);
    return key === 'GITHUB_TOKEN' ? text : text.trim();
  }

  var appValues = Object.create(null);
  REQUIRED_APP_CONFIG_KEYS.forEach(function (key) {
    appValues[key] = appValue(key);
  });
  var propertyValues = Object.create(null);
  REQUIRED_SCRIPT_PROPERTIES.forEach(function (key) {
    propertyValues[key] = propertyValue(key, requireHosting);
  });
  propertyValues.GITHUB_CONTENT_ROOT =
    propertyValue('GITHUB_CONTENT_ROOT', false) || 'content';
  propertyValues.GITHUB_LATEST_MANIFEST_PATH =
    propertyValue('GITHUB_LATEST_MANIFEST_PATH', false);

  var schemaVersion = Number(appValues.schema_version);
  var contentVersion = appValues.content_version;
  var packageId = appValues.package_id;
  var minAppVersion = appValues.min_app_version;
  var assetsBaseUrl = appValues.assets_base_url;
  var owner = propertyValues.GITHUB_OWNER;
  var repository = propertyValues.GITHUB_REPOSITORY;
  var branch = propertyValues.GITHUB_BRANCH;
  var token = propertyValues.GITHUB_TOKEN;
  var pagesBaseUrl = propertyValues.GITHUB_PAGES_BASE_URL;
  var contentRoot = propertyValues.GITHUB_CONTENT_ROOT;
  var latestManifestPath =
    propertyValues.GITHUB_LATEST_MANIFEST_PATH ||
    joinRepositoryPath(contentRoot, 'manifest.json');

  function configError(code, field, message) {
    issues.push(makeValidationIssue(
      code,
      'configuration',
      field,
      field,
      '$.configuration.' + field,
      message
    ));
  }

  if (schemaVersion !== CONTENT_SCHEMA_VERSION) {
    configError(
      'unsupported_schema_version',
      'schema_version',
      'Only content schema version ' + CONTENT_SCHEMA_VERSION + ' is supported.'
    );
  }
  if (!/^[1-9]\d{3}\.(?:[1-9]|1[0-2])\.[1-9]\d*$/.test(contentVersion)) {
    configError(
      'invalid_content_version',
      'content_version',
      'Use contentVersion format YYYY.M.PATCH, with an unpadded month.'
    );
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(packageId)) {
    configError(
      'invalid_package_id',
      'package_id',
      'package_id may contain only letters, digits, dot, underscore, and hyphen.'
    );
  }
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(minAppVersion)) {
    configError(
      'invalid_min_app_version',
      'min_app_version',
      'Use a stable MAJOR.MINOR.PATCH app version.'
    );
  }
  if (!validHttpsBaseUrl(assetsBaseUrl)) {
    configError(
      'invalid_assets_base_url',
      'assets_base_url',
      'assets_base_url must be an absolute HTTPS URL ending in a slash.'
    );
  }
  if (owner && !/^[A-Za-z0-9-]+$/.test(owner)) {
    configError('invalid_github_owner', 'GITHUB_OWNER', 'GitHub owner is invalid.');
  }
  if (repository && !/^[A-Za-z0-9._-]+$/.test(repository)) {
    configError(
      'invalid_github_repository',
      'GITHUB_REPOSITORY',
      'GitHub repository name is invalid.'
    );
  }
  if (
    branch && (
      !/^[A-Za-z0-9._/-]+$/.test(branch) ||
      branch.indexOf('..') !== -1 ||
      branch.indexOf('//') !== -1 ||
      branch.charAt(0) === '/' ||
      branch.charAt(branch.length - 1) === '/' ||
      branch.charAt(branch.length - 1) === '.'
    )
  ) {
    configError(
      'invalid_github_branch',
      'GITHUB_BRANCH',
      'GitHub branch must be a safe branch name.'
    );
  }
  if (token && /[\r\n\s]/.test(token)) {
    configError(
      'invalid_github_token',
      'GITHUB_TOKEN',
      'GitHub token must be non-empty and contain no whitespace.'
    );
  }
  if (pagesBaseUrl && !validHttpsBaseUrl(pagesBaseUrl)) {
    configError(
      'invalid_pages_base_url',
      'GITHUB_PAGES_BASE_URL',
      'GitHub Pages base URL must be an absolute HTTPS URL ending in a slash.'
    );
  }
  if (!safeRelativePath(contentRoot)) {
    configError(
      'invalid_github_content_root',
      'GITHUB_CONTENT_ROOT',
      'GitHub content root must be a safe relative path.'
    );
  }
  if (!safeRelativePath(latestManifestPath)) {
    configError(
      'invalid_manifest_path',
      'GITHUB_LATEST_MANIFEST_PATH',
      'Latest manifest path must be a safe relative path.'
    );
  } else if (
    latestManifestPath.indexOf(contentRoot + '/') !== 0
  ) {
    configError(
      'invalid_manifest_path',
      'GITHUB_LATEST_MANIFEST_PATH',
      'Latest manifest must be inside GITHUB_CONTENT_ROOT.'
    );
  }

  return {
    config: {
      schemaVersion: schemaVersion,
      contentVersion: contentVersion,
      packageId: packageId,
      minAppVersion: minAppVersion,
      assetsBaseUrl: assetsBaseUrl,
      githubToken: token,
      githubOwner: owner,
      githubRepository: repository,
      githubBranch: branch,
      githubPagesBaseUrl: pagesBaseUrl,
      githubContentRoot: contentRoot,
      latestManifestPath: latestManifestPath
    },
    issues: issues
  };
}

function readAppConfigSheet(spreadsheet) {
  var rows = readSheetRows(spreadsheet, 'AppConfig', [
    'config_key',
    'config_value',
    'description',
    'updated_at'
  ], false);
  var config = Object.create(null);
  var issues = [];
  rows.forEach(function (row) {
    var key = String(row.config_key || '').trim();
    if (!key) {
      issues.push(makeValidationIssue(
        'invalid_app_config_key',
        'appConfig',
        null,
        'config_key',
        '$.AppConfig[' + row._rowNumber + '].config_key',
        'Non-empty AppConfig rows must have a config_key.'
      ));
      return;
    }
    if (Object.prototype.hasOwnProperty.call(config, key)) {
      issues.push(makeValidationIssue(
        'duplicate_app_config_key',
        'appConfig',
        key,
        'config_key',
        '$.AppConfig[' + row._rowNumber + '].config_key',
        'AppConfig keys must be unique.'
      ));
    } else {
      config[key] = row.config_value;
    }
  });
  return { values: config, issues: issues };
}

function readScriptProperties() {
  var properties = PropertiesService.getScriptProperties();
  return {
    GITHUB_TOKEN: properties.getProperty('GITHUB_TOKEN'),
    GITHUB_OWNER: properties.getProperty('GITHUB_OWNER'),
    GITHUB_REPOSITORY: properties.getProperty('GITHUB_REPOSITORY'),
    GITHUB_BRANCH: properties.getProperty('GITHUB_BRANCH'),
    GITHUB_PAGES_BASE_URL: properties.getProperty('GITHUB_PAGES_BASE_URL'),
    GITHUB_CONTENT_ROOT: properties.getProperty('GITHUB_CONTENT_ROOT'),
    GITHUB_LATEST_MANIFEST_PATH: properties.getProperty(
      'GITHUB_LATEST_MANIFEST_PATH'
    )
  };
}
