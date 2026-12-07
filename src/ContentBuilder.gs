function buildContentArtifacts(rows, config, publishedAt) {
  var buildIssues = [];
  var timestamp = publishedAt instanceof Date ? publishedAt : new Date(publishedAt);
  if (isNaN(timestamp.getTime())) {
    throw new PublisherError(
      'invalid_published_at',
      'build_content',
      'Publishing timestamp is invalid.'
    );
  }

  function issue(code, entityType, entityId, fieldName, path, message) {
    buildIssues.push(makeValidationIssue(
      code,
      entityType,
      entityId,
      fieldName,
      path,
      message
    ));
  }

  function text(value) {
    return nfc(value == null ? '' : value);
  }

  function rowPath(sheetName, row, fieldName) {
    return '$.' + sheetName + '[' + row._rowNumber + '].' + fieldName;
  }

  function integer(row, sheetName, field, entityType, entityId, positive) {
    return parseIntegerCell(
      row[field],
      issue,
      entityType,
      entityId,
      field,
      rowPath(sheetName, row, field),
      { positive: !!positive }
    );
  }

  function difficulty(row, sheetName, field, entityType, entityId) {
    return parseDifficultyCell(
      row[field],
      issue,
      entityType,
      entityId,
      field,
      rowPath(sheetName, row, field)
    );
  }

  function boolean(row, sheetName, field, entityType, entityId) {
    return parseBooleanCell(
      row[field],
      issue,
      entityType,
      entityId,
      field,
      rowPath(sheetName, row, field)
    );
  }

  function optionalExamples(row, field, entityType, entityId) {
    var raw = parseJsonCell(
      row[field],
      [],
      issue,
      entityType,
      entityId,
      field,
      rowPath('Grammar', row, field)
    );
    if (!Array.isArray(raw)) {
      issue(
        'invalid_examples',
        entityType,
        entityId,
        field,
        rowPath('Grammar', row, field),
        'Examples must be a JSON array.'
      );
      return [];
    }
    return raw.map(function (example, index) {
      var path = rowPath('Grammar', row, field) + '[' + index + ']';
      if (!example || typeof example !== 'object' || Array.isArray(example)) {
        issue(
          'invalid_example',
          entityType,
          entityId,
          field,
          path,
          'Each example must be an object with a sentence.'
        );
        return { sentence: '', translationVi: null };
      }
      Object.keys(example).forEach(function (key) {
        if (key !== 'sentence' && key !== 'translationVi' && key !== 'translation_vi') {
          issue(
            'unknown_example_field',
            entityType,
            entityId,
            field,
            path + '.' + key,
            'Example objects may contain only sentence and translationVi.'
          );
        }
      });
      if (typeof example.sentence !== 'string') {
        issue(
          'invalid_example',
          entityType,
          entityId,
          field,
          path + '.sentence',
          'Example sentence must be a string.'
        );
      }
      return {
        sentence: text(example.sentence),
        translationVi: optionalText(
          example.translationVi == null
            ? example.translation_vi
            : example.translationVi
        )
      };
    });
  }

  var allTestIds = Object.create(null);
  var publishedTests = [];
  (rows.Tests || []).forEach(function (row) {
    var testId = text(row.test_id);
    if (testId) allTestIds[testId] = true;
    var isPublished = boolean(row, 'Tests', 'is_published', 'test', testId);
    if (isPublished === false) return;
    var contentVersion = text(row.content_version);
    if (contentVersion !== config.contentVersion) {
      issue(
        'content_version_mismatch',
        'test',
        testId,
        'content_version',
        rowPath('Tests', row, 'content_version'),
        'Published test content_version must equal AppConfig content_version.'
      );
    }
    publishedTests.push({
      testId: testId,
      title: text(row.title),
      testType: text(row.test_type),
      durationSeconds: integer(
        row, 'Tests', 'duration_seconds', 'test', testId, true
      ),
      questionCount: integer(
        row, 'Tests', 'question_count', 'test', testId, true
      ),
      scoringProfileId: optionalText(row.scoring_profile_id),
      instructions: optionalText(row.instructions)
    });
  });
  if (publishedTests.length === 0) {
    issue(
      'no_published_tests',
      'contentPackage',
      config.packageId,
      'tests',
      '$.Tests',
      'At least one test must have is_published=TRUE.'
    );
  }

  var publishedTestIds = Object.create(null);
  publishedTests.forEach(function (test) {
    publishedTestIds[test.testId] = true;
  });

  var testQuestions = [];
  (rows.TestQuestions || []).forEach(function (row) {
    var testId = text(row.test_id);
    if (allTestIds[testId] && !publishedTestIds[testId]) return;
    testQuestions.push({
      testId: testId,
      questionId: text(row.question_id),
      sequenceNumber: integer(
        row, 'TestQuestions', 'sequence_number', 'testQuestion',
        testId + ':' + text(row.question_id), true
      ),
      section: text(row.section),
      partNumber: integer(
        row, 'TestQuestions', 'part_number', 'testQuestion',
        testId + ':' + text(row.question_id), true
      )
    });
  });

  var activeQuestionRows = [];
  var allQuestionIds = Object.create(null);
  (rows.Questions || []).forEach(function (row) {
    var questionId = text(row.question_id);
    if (questionId) allQuestionIds[questionId] = true;
    var active = boolean(row, 'Questions', 'is_active', 'question', questionId);
    if (active !== false) activeQuestionRows.push(row);
  });

  var optionsByQuestion = Object.create(null);
  (rows.QuestionOptions || []).forEach(function (row) {
    var questionId = text(row.question_id);
    if (!allQuestionIds[questionId]) {
      issue(
        'missing_question',
        'questionOption',
        text(row.option_id),
        'question_id',
        rowPath('QuestionOptions', row, 'question_id'),
        'QuestionOptions.question_id must reference a Questions row.'
      );
    }
    if (!optionsByQuestion[questionId]) optionsByQuestion[questionId] = [];
    optionsByQuestion[questionId].push(row);
  });

  var questionGroups = (rows.QuestionGroups || []).map(function (row) {
    return {
      questionGroupId: text(row.question_group_id),
      audioAssetId: optionalText(row.audio_asset_id),
      imageAssetId: optionalText(row.image_asset_id),
      contextNote: optionalText(row.context_note)
    };
  });

  var questions = activeQuestionRows.map(function (row) {
    var questionId = text(row.question_id);
    var optionRows = optionsByQuestion[questionId] || [];
    var correctOptionIds = [];
    var options = optionRows.map(function (optionRow) {
      var optionId = text(optionRow.option_id);
      var correct = boolean(
        optionRow,
        'QuestionOptions',
        'is_correct',
        'questionOption',
        optionId
      );
      if (correct === true) correctOptionIds.push(optionId);
      return {
        optionId: optionId,
        label: text(optionRow.option_label),
        text: text(optionRow.option_text),
        imageAssetId: optionalText(optionRow.option_image_asset_id),
        explanation: optionalText(optionRow.explanation)
      };
    });
    var answerId = '';
    if (correctOptionIds.length === 1) {
      answerId = correctOptionIds[0];
    } else {
      issue(
        correctOptionIds.length === 0
          ? 'correct_option_missing'
          : 'correct_option_not_unique',
        'question',
        questionId,
        'answerKey.correctOptionId',
        '$.Questions[' + row._rowNumber + '].answerKey',
        'Exactly one QuestionOptions row must have is_correct=TRUE.'
      );
    }

    var tags = splitCommaList(
      row.tags,
      issue,
      'question',
      questionId,
      'tags',
      rowPath('Questions', row, 'tags')
    );
    var explanationText = optionalText(row.explanation);
    var explanationVi = optionalText(row.explanation_vi);

    return {
      questionId: questionId,
      partNumber: integer(row, 'Questions', 'part_number', 'question', questionId, true),
      questionType: text(row.question_type),
      prompt: text(row.prompt),
      audioAssetId: optionalText(row.audio_asset_id),
      imageAssetId: optionalText(row.image_asset_id),
      questionGroupId: optionalText(row.question_group_id),
      difficulty: difficulty(row, 'Questions', 'difficulty', 'question', questionId),
      tags: tags,
      options: options,
      answerKey: { correctOptionId: answerId },
      explanation: explanationText != null || explanationVi != null
        ? { text: explanationText || '', translationVi: explanationVi }
        : null
    };
  });

  var referencedQuestionGroupIds = Object.create(null);
  questions.forEach(function (question) {
    if (question.questionGroupId) {
      referencedQuestionGroupIds[question.questionGroupId] = true;
    }
  });
  questionGroups = questionGroups.filter(function (group) {
    return !!referencedQuestionGroupIds[group.questionGroupId];
  });

  var vocabularyExamplesById = Object.create(null);
  var vocabularyExampleRows = rows.VocabularyExamples || [];
  var vocabularyIds = Object.create(null);
  (rows.Vocabulary || []).forEach(function (row) {
    vocabularyIds[text(row.vocabulary_id)] = true;
  });
  vocabularyExampleRows.forEach(function (row) {
    var vocabularyId = text(row.vocabulary_id);
    if (!vocabularyIds[vocabularyId]) {
      issue(
        'missing_vocabulary',
        'vocabularyExample',
        vocabularyId,
        'vocabulary_id',
        rowPath('VocabularyExamples', row, 'vocabulary_id'),
        'VocabularyExamples.vocabulary_id must reference a Vocabulary row.'
      );
    }
    if (!vocabularyExamplesById[vocabularyId]) {
      vocabularyExamplesById[vocabularyId] = [];
    }
    var sequenceNumber = integer(
      row,
      'VocabularyExamples',
      'sequence_number',
      'vocabularyExample',
      vocabularyId,
      true
    );
    vocabularyExamplesById[vocabularyId].push({
      sequenceNumber: sequenceNumber,
      sentence: text(row.sentence),
      translationVi: optionalText(row.translation_vi),
      row: row
    });
  });

  var vocabulary = [];
  (rows.Vocabulary || []).forEach(function (row) {
    var vocabularyId = text(row.vocabulary_id);
    var active = boolean(row, 'Vocabulary', 'is_active', 'vocabulary', vocabularyId);
    if (active === false) return;
    var rowsForEntry = vocabularyExamplesById[vocabularyId] || [];
    var examples;
    if (rowsForEntry.length > 0) {
      rowsForEntry.sort(function (left, right) {
        return (left.sequenceNumber || 0) - (right.sequenceNumber || 0);
      });
      var seenSequences = Object.create(null);
      rowsForEntry.forEach(function (example, index) {
        var sequence = example.sequenceNumber;
        if (sequence == null || seenSequences[sequence]) {
          issue(
            'duplicate_sequence_number',
            'vocabularyExample',
            vocabularyId,
            'sequence_number',
            rowPath('VocabularyExamples', example.row, 'sequence_number'),
            'Vocabulary example sequence numbers must be unique and contiguous from 1.'
          );
        }
        seenSequences[sequence] = true;
        if (sequence !== index + 1) {
          issue(
            'non_contiguous_sequence_numbers',
            'vocabularyExample',
            vocabularyId,
            'sequence_number',
            rowPath('VocabularyExamples', example.row, 'sequence_number'),
            'Vocabulary example sequence numbers must be contiguous from 1.'
          );
        }
      });
      examples = rowsForEntry.map(function (example) {
        return {
          sentence: example.sentence,
          translationVi: example.translationVi
        };
      });
    } else {
      var sentence = optionalText(row.example_sentence);
      examples = sentence == null
        ? []
        : [{
          sentence: sentence,
          translationVi: optionalText(row.example_translation_vi)
        }];
    }
    vocabulary.push({
      vocabularyId: vocabularyId,
      term: text(row.term),
      phonetic: optionalText(row.phonetic),
      partOfSpeech: optionalText(row.part_of_speech),
      meaning: text(row.meaning),
      translationVi: optionalText(row.translation_vi),
      examples: examples,
      topic: optionalText(row.topic),
      audioAssetId: optionalText(row.audio_asset_id),
      difficulty: difficulty(row, 'Vocabulary', 'difficulty', 'vocabulary', vocabularyId)
    });
  });

  var grammar = [];
  (rows.Grammar || []).forEach(function (row) {
    var grammarId = text(row.grammar_id);
    var active = boolean(row, 'Grammar', 'is_active', 'grammar', grammarId);
    if (active === false) return;
    grammar.push({
      grammarId: grammarId,
      title: text(row.title),
      explanation: text(row.explanation),
      explanationVi: optionalText(row.explanation_vi),
      examples: optionalExamples(row, 'examples_json', 'grammar', grammarId),
      relatedQuestionTags: splitCommaList(
        row.related_question_tags,
        issue,
        'grammar',
        grammarId,
        'relatedQuestionTags',
        rowPath('Grammar', row, 'related_question_tags')
      ).sort(compareOrdinal),
      difficulty: difficulty(row, 'Grammar', 'difficulty', 'grammar', grammarId)
    });
  });

  var scoringProfileIds = Object.create(null);
  (rows.ScoringProfiles || []).forEach(function (row) {
    var profileId = text(row.scoring_profile_id);
    if (!profileId.trim()) {
      issue(
        'empty_id',
        'scoringProfile',
        null,
        'scoring_profile_id',
        rowPath('ScoringProfiles', row, 'scoring_profile_id'),
        'scoring_profile_id must not be empty.'
      );
    } else if (scoringProfileIds[profileId]) {
      issue(
        'duplicate_id',
        'scoringProfile',
        profileId,
        'scoring_profile_id',
        rowPath('ScoringProfiles', row, 'scoring_profile_id'),
        'Scoring profile IDs must be unique.'
      );
    } else {
      scoringProfileIds[profileId] = true;
    }
  });
  publishedTests.forEach(function (test) {
    if (test.scoringProfileId && !scoringProfileIds[test.scoringProfileId]) {
      issue(
        'missing_scoring_profile',
        'test',
        test.testId,
        'scoringProfileId',
        '$.Tests.' + test.testId + '.scoring_profile_id',
        'scoring_profile_id must reference a ScoringProfiles row.'
      );
    }
  });

  var referencedAssetIds = Object.create(null);
  function referenceAsset(assetId) {
    if (assetId) referencedAssetIds[assetId] = true;
  }
  questions.forEach(function (question) {
    referenceAsset(question.audioAssetId);
    referenceAsset(question.imageAssetId);
    question.options.forEach(function (option) {
      referenceAsset(option.imageAssetId);
    });
  });
  questionGroups.forEach(function (group) {
    referenceAsset(group.audioAssetId);
    referenceAsset(group.imageAssetId);
  });
  vocabulary.forEach(function (item) {
    referenceAsset(item.audioAssetId);
  });

  var assets = [];
  (rows.Assets || []).forEach(function (row) {
    if (text(row.package_id) !== config.packageId) return;
    var assetId = text(row.asset_id);
    if (!referencedAssetIds[assetId]) return;
    var sizeBytes = integer(row, 'Assets', 'file_size_bytes', 'asset', assetId, true);
    var durationMs = null;
    if (!isBlank(row.duration_seconds)) {
      var seconds = Number(String(row.duration_seconds).trim());
      if (!Number.isFinite(seconds) || seconds <= 0 ||
          !Number.isSafeInteger(seconds * 1000)) {
        issue(
          'invalid_duration',
          'asset',
          assetId,
          'durationMs',
          rowPath('Assets', row, 'duration_seconds'),
          'duration_seconds must be positive and convertible to whole milliseconds.'
        );
      } else {
        durationMs = seconds * 1000;
      }
    }
    assets.push({
      assetId: assetId,
      packageId: config.packageId,
      assetType: text(row.asset_type),
      path: text(row.storage_path),
      mimeType: text(row.mime_type),
      sizeBytes: sizeBytes,
      sha256: text(row.sha256),
      durationMs: durationMs
    });
  });

  var contentPackage = {
    schemaVersion: config.schemaVersion,
    contentVersion: config.contentVersion,
    packageId: config.packageId,
    tests: publishedTests,
    testQuestions: testQuestions,
    questionGroups: questionGroups,
    questions: questions,
    vocabulary: vocabulary,
    grammar: grammar
  };
  contentPackage = canonicalizeContentPackage(contentPackage);
  assets.sort(function (left, right) {
    var packageOrder = compareOrdinal(left.packageId, right.packageId);
    return packageOrder || compareOrdinal(left.assetId, right.assetId);
  });

  var packageJson = canonicalStringify(contentPackage);
  var packageBytes = utf8Bytes(packageJson);
  var packageFile = 'packages/' + config.packageId + '/' +
    config.contentVersion + '.json';
  var packageReference = {
    packageId: config.packageId,
    file: packageFile,
    sha256: sha256Hex(packageBytes),
    sizeBytes: packageBytes.length,
    contentType: 'application/json'
  };
  var manifest = {
    schemaVersion: config.schemaVersion,
    contentVersion: config.contentVersion,
    publishedAt: timestamp.toISOString(),
    minAppVersion: config.minAppVersion,
    packages: [packageReference],
    assetsBaseUrl: config.assetsBaseUrl,
    assets: assets
  };
  manifest.packages.sort(function (left, right) {
    return compareOrdinal(left.packageId, right.packageId);
  });

  return {
    contentPackage: contentPackage,
    packageJson: packageJson,
    packageBytes: packageBytes,
    manifest: manifest,
    buildIssues: buildIssues
  };
}

function canonicalizeContentPackage(contentPackage) {
  var result = cloneJsonValue(contentPackage);
  result.tests.sort(function (left, right) {
    return compareOrdinal(left.testId, right.testId);
  });
  result.testQuestions.sort(function (left, right) {
    var testOrder = compareOrdinal(left.testId, right.testId);
    if (testOrder) return testOrder;
    var sequenceOrder = (left.sequenceNumber || 0) - (right.sequenceNumber || 0);
    return sequenceOrder || compareOrdinal(left.questionId, right.questionId);
  });
  result.questionGroups.sort(function (left, right) {
    return compareOrdinal(left.questionGroupId, right.questionGroupId);
  });
  result.questions.forEach(function (question) {
    question.tags.sort(compareOrdinal);
  });
  result.questions.sort(function (left, right) {
    return compareOrdinal(left.questionId, right.questionId);
  });
  result.vocabulary.sort(function (left, right) {
    return compareOrdinal(left.vocabularyId, right.vocabularyId);
  });
  result.grammar.forEach(function (item) {
    item.relatedQuestionTags.sort(compareOrdinal);
  });
  result.grammar.sort(function (left, right) {
    return compareOrdinal(left.grammarId, right.grammarId);
  });
  return result;
}
