var MAX_PUBLISHED_JSON_BYTES = 30 * 1024 * 1024;
var GITHUB_API_BASE = 'https://api.github.com';

function GitHubPagesHosting(config) {
  if (
    !config ||
    !/^[A-Za-z0-9-]+$/.test(config.githubOwner || '') ||
    !/^[A-Za-z0-9._-]+$/.test(config.githubRepository || '') ||
    !config.githubToken ||
    /[\r\n\s]/.test(config.githubToken) ||
    !config.githubBranch
  ) {
    throw new PublisherError(
      'invalid_hosting_configuration',
      'hosting_configuration',
      'GitHub hosting configuration is incomplete or invalid.'
    );
  }
  this.config = config;
}

GitHubPagesHosting.prototype.putImmutableFile = function (path, bytes, message) {
  validateRepositoryPath(path);
  validatePayloadSize(bytes);
  var existing = this.getFile(path);
  if (existing) {
    var existingBytes = this.getFileBytes(existing);
    if (!bytesEqual(existingBytes, bytes)) {
      throw new PublisherError(
        'immutable_version_conflict',
        'package_upload',
        'A different file already exists at immutable package path "' + path + '".'
      );
    }
    return { status: 'existing-identical', path: path };
  }
  this.putFile(path, bytes, message, null, 'upload_package');
  return { status: 'uploaded', path: path };
};

GitHubPagesHosting.prototype.updateLatestManifest = function (path, bytes, message) {
  validateRepositoryPath(path);
  validatePayloadSize(bytes);
  var existing = this.getFile(path);
  if (existing) {
    var existingBytes = this.getFileBytes(existing);
    if (bytesEqual(existingBytes, bytes)) {
      return { status: 'unchanged', path: path };
    }
  }
  this.putFile(
    path,
    bytes,
    message,
    existing ? existing.sha : null,
    'update_manifest'
  );
  return { status: existing ? 'updated' : 'created', path: path };
};

GitHubPagesHosting.prototype.getFile = function (path) {
  var url = this.contentsUrl(path) + '?ref=' +
    encodeURIComponent(this.config.githubBranch);
  var response = UrlFetchApp.fetch(url, this.requestOptions('get'));
  var status = response.getResponseCode();
  if (status === 404) return null;
  if (status !== 200) {
    throw hostingHttpError('read_file', status);
  }
  var data = parseHostingJson(response, 'read_file');
  if (!data || !data.sha) {
    throw new PublisherError(
      'invalid_host_response',
      'read_file',
      'GitHub returned file metadata without a blob SHA.'
    );
  }
  return data;
};

GitHubPagesHosting.prototype.getFileBytes = function (file) {
  if (file.encoding === 'base64' && file.content) {
    return Utilities.base64Decode(String(file.content).replace(/\s/g, ''));
  }
  if (!file.git_url) {
    throw new PublisherError(
      'cannot_verify_existing_file',
      'read_file',
      'GitHub did not return verifiable content for an existing file.'
    );
  }
  var response = UrlFetchApp.fetch(file.git_url, this.requestOptions('get'));
  var status = response.getResponseCode();
  if (status !== 200) throw hostingHttpError('read_blob', status);
  var blob = parseHostingJson(response, 'read_blob');
  if (blob.encoding !== 'base64' || !blob.content) {
    throw new PublisherError(
      'cannot_verify_existing_file',
      'read_blob',
      'GitHub blob response did not contain base64 content.'
    );
  }
  return Utilities.base64Decode(String(blob.content).replace(/\s/g, ''));
};

GitHubPagesHosting.prototype.putFile = function (path, bytes, message, sha, stage) {
  var payload = {
    message: message,
    content: base64EncodeBytes(bytes),
    branch: this.config.githubBranch
  };
  if (sha) payload.sha = sha;
  var options = this.requestOptions('put');
  options.payload = JSON.stringify(payload);
  options.contentType = 'application/json';
  var response = UrlFetchApp.fetch(this.contentsUrl(path), options);
  var status = response.getResponseCode();
  if (status !== 200 && status !== 201) {
    throw hostingHttpError(stage, status);
  }
  parseHostingJson(response, stage);
};

GitHubPagesHosting.prototype.contentsUrl = function (path) {
  var encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return GITHUB_API_BASE + '/repos/' +
    encodeURIComponent(this.config.githubOwner) + '/' +
    encodeURIComponent(this.config.githubRepository) +
    '/contents/' + encodedPath;
};

GitHubPagesHosting.prototype.requestOptions = function (method) {
  return {
    method: method,
    headers: {
      Authorization: 'Bearer ' + this.config.githubToken,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    muteHttpExceptions: true
  };
};

function validateRepositoryPath(path) {
  if (!safeRelativePath(path)) {
    throw new PublisherError(
      'invalid_repository_path',
      'hosting_configuration',
      'GitHub repository path must be a safe relative path.'
    );
  }
}

function validatePayloadSize(bytes) {
  if (!Array.isArray(bytes) || bytes.length <= 0) {
    throw new PublisherError(
      'empty_publish_payload',
      'hosting_upload',
      'Refusing to publish an empty JSON file.'
    );
  }
  if (bytes.length > MAX_PUBLISHED_JSON_BYTES) {
    throw new PublisherError(
      'publish_payload_too_large',
      'hosting_upload',
      'JSON artifact exceeds the configured 30 MiB Apps Script publishing limit.'
    );
  }
}

function parseHostingJson(response, stage) {
  try {
    return JSON.parse(response.getContentText());
  } catch (error) {
    throw new PublisherError(
      'invalid_host_response',
      stage,
      'GitHub returned a response that was not valid JSON.'
    );
  }
}

function hostingHttpError(stage, statusCode) {
  return new PublisherError(
    'github_http_error',
    stage,
    'GitHub API request failed with HTTP ' + statusCode + '.'
  );
}
