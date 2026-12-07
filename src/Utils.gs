var PUBLISHER_VERSION = '1.1.0';
var CONTENT_SCHEMA_VERSION = 2;

function PublisherError(code, stage, message) {
  this.name = 'PublisherError';
  this.code = code;
  this.stage = stage || '';
  this.message = message;
}

PublisherError.prototype = Object.create(Error.prototype);
PublisherError.prototype.constructor = PublisherError;

function nfc(value) {
  return String(value).normalize('NFC');
}

function compareOrdinal(left, right) {
  left = nfc(left);
  right = nfc(right);
  return left < right ? -1 : left > right ? 1 : 0;
}

function makeValidationIssue(code, entityType, entityId, fieldName, path, message) {
  return {
    code: code,
    entityType: entityType,
    entityId: entityId == null ? null : String(entityId),
    fieldName: fieldName || '',
    path: path || '',
    message: message,
    severity: 'error'
  };
}

function makeWarningIssue(code, entityType, entityId, fieldName, path, message) {
  var issue = makeValidationIssue(
    code,
    entityType,
    entityId,
    fieldName,
    path,
    message
  );
  issue.severity = 'warning';
  return issue;
}

function isBlank(value) {
  return value == null || String(value).trim() === '';
}

function optionalText(value) {
  return isBlank(value) ? null : nfc(value);
}

function splitCommaList(value, issue, entityType, entityId, fieldName, path) {
  if (isBlank(value)) return [];
  var parts = String(value).split(',');
  var result = [];
  parts.forEach(function (part, index) {
    var item = nfc(part.trim());
    if (!item) {
      issue(
        'empty_list_item',
        entityType,
        entityId,
        fieldName,
        path + '[' + index + ']',
        'Comma-separated list entries must not be empty.'
      );
    } else {
      result.push(item);
    }
  });
  return result;
}

function parseIntegerCell(value, issue, entityType, entityId, fieldName, path, options) {
  options = options || {};
  if (isBlank(value)) {
    issue(
      fieldName === 'file_size_bytes' || fieldName === 'sizeBytes'
        ? 'invalid_size_bytes'
        : 'invalid_integer',
      entityType,
      entityId,
      fieldName,
      path,
      'A whole-number value is required.'
    );
    return null;
  }
  var parsed = Number(String(value).trim());
  if (!Number.isSafeInteger(parsed) || (options.positive && parsed <= 0)) {
    var code = fieldName === 'file_size_bytes' || fieldName === 'sizeBytes'
      ? 'invalid_size_bytes'
      : options.positive && parsed <= 0
        ? 'invalid_positive_integer'
        : 'invalid_integer';
    issue(
      code,
      entityType,
      entityId,
      fieldName,
      path,
      options.positive
        ? 'A positive whole-number value is required.'
        : 'A safe whole-number value is required.'
    );
    return null;
  }
  return parsed;
}

function parseDifficultyCell(value, issue, entityType, entityId, fieldName, path) {
  if (isBlank(value)) return null;
  var parsed = parseIntegerCell(
    value,
    issue,
    entityType,
    entityId,
    fieldName,
    path
  );
  if (parsed != null && parsed !== 1 && parsed !== 2 && parsed !== 3) {
    issue(
      'invalid_difficulty',
      entityType,
      entityId,
      fieldName,
      path,
      'Difficulty must be 1, 2, or 3.'
    );
    return null;
  }
  return parsed;
}

function parseBooleanCell(value, issue, entityType, entityId, fieldName, path) {
  var normalized = String(value == null ? '' : value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  issue(
    'invalid_boolean',
    entityType,
    entityId,
    fieldName,
    path,
    'Boolean values must be TRUE or FALSE.'
  );
  return null;
}

function parseJsonCell(value, fallback, issue, entityType, entityId, fieldName, path) {
  if (isBlank(value)) return fallback;
  try {
    return JSON.parse(String(value));
  } catch (error) {
    issue(
      'invalid_json_cell',
      entityType,
      entityId,
      fieldName,
      path,
      'Cell must contain valid JSON.'
    );
    return fallback;
  }
}

function canonicalStringify(value) {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(nfc(value));
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new Error('Canonical JSON only allows safe integers.');
    }
    return String(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalStringify).join(',') + ']';
  }
  if (
    typeof value === 'object' &&
    Object.prototype.toString.call(value) === '[object Object]'
  ) {
    var keysByNormalizedName = Object.create(null);
    Object.keys(value).forEach(function (key) {
      var normalizedKey = nfc(key);
      if (Object.prototype.hasOwnProperty.call(keysByNormalizedName, normalizedKey)) {
        throw new Error('Object keys collide after Unicode NFC normalization.');
      }
      keysByNormalizedName[normalizedKey] = key;
    });
    var normalizedKeys = Object.keys(keysByNormalizedName).sort(compareOrdinal);
    return '{' + normalizedKeys.map(function (normalizedKey) {
      var originalKey = keysByNormalizedName[normalizedKey];
      return JSON.stringify(normalizedKey) + ':' +
        canonicalStringify(value[originalKey]);
    }).join(',') + '}';
  }
  throw new Error('Unsupported value in canonical JSON.');
}

function utf8Bytes(text) {
  return Utilities.newBlob(text, 'application/json').getBytes();
}

function sha256Hex(bytes) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
  return digest.map(function (byte) {
    var unsignedByte = byte < 0 ? byte + 256 : byte;
    return ('0' + unsignedByte.toString(16)).slice(-2);
  }).join('');
}

function base64EncodeBytes(bytes) {
  return Utilities.base64Encode(bytes);
}

function bytesEqual(left, right) {
  if (left.length !== right.length) return false;
  for (var index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function safeRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value !== value.trim() || value.indexOf(':') !== -1) return false;
  if (value.indexOf('\\') !== -1 || value.indexOf('%') !== -1) return false;
  if (value.charAt(0) === '/' || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  if (value.indexOf('?') !== -1 || value.indexOf('#') !== -1) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  var segments = value.split('/');
  return segments.every(function (segment) {
    return segment !== '' && segment !== '.' && segment !== '..';
  });
}

function validHttpsBaseUrl(value) {
  if (typeof value !== 'string' || !value.endsWith('/')) return false;
  if (value.indexOf('?') !== -1 || value.indexOf('#') !== -1) return false;
  var match = /^https:\/\/([A-Za-z0-9.-]+)(?::([0-9]{1,5}))?(\/.*\/)$/.exec(value);
  if (!match) return false;
  var host = match[1];
  if (host.charAt(0) === '.' || host.charAt(host.length - 1) === '.' || host.indexOf('..') !== -1) {
    return false;
  }
  var port = match[2] ? Number(match[2]) : null;
  return port == null || (port > 0 && port <= 65535);
}

function sanitizeErrorMessage(message, secret) {
  var text = String(message || 'Unknown publishing error');
  if (secret) text = text.split(secret).join('[redacted]');
  return text.replace(/[\r\n\t]+/g, ' ').slice(0, 1000);
}

function cloneJsonValue(value) {
  return JSON.parse(JSON.stringify(value));
}

function joinRepositoryPath() {
  return Array.prototype.slice.call(arguments)
    .map(function (part) { return String(part).replace(/^\/+|\/+$/g, ''); })
    .filter(function (part) { return part !== ''; })
    .join('/');
}
