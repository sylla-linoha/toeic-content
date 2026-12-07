# TOEIC Content Publisher (Google Apps Script)

This container-bound Google Apps Script project converts the authoring tabs described in [`docs/06_GOOGLE_SHEETS_SCHEMA.md`](../docs/06_GOOGLE_SHEETS_SCHEMA.md) into the schema-version-1 JSON contract in [`docs/07_JSON_CONTRACTS.md`](../docs/07_JSON_CONTRACTS.md). It validates the complete package before making hosting requests, writes a versioned immutable package to GitHub Pages, updates the latest manifest only after the package is available, and records each validation/publish attempt in `PublishingLog`.

The GitHub Pages adapter is isolated in `src/GitHubPagesHosting.gs`; another hosting adapter can implement `putImmutableFile(path, bytes, message)` and `updateLatestManifest(path, bytes, message)` without changing sheet parsing or content validation.

## Files

- `src/` — Apps Script V8 source and OAuth manifest. Create one `.gs` file in the Apps Script editor for each source file.
- `template/` — CSV header templates and a minimal one-question authoring example. Import each CSV into its own tab.
- `examples/sample-published-manifest.json` and `examples/sample-content-package.json` — sample output only; they have not been uploaded.
- `test/publisher.test.js` — Node.js tests with mocked Apps Script services and mocked GitHub API responses.

## Sheet template and authoring

1. Create a Google spreadsheet.
2. Import the CSV files from `template/` one at a time, selecting **Insert new sheet(s)** and keeping each filename as the tab name. Preserve the header names exactly.
3. Keep `VocabularyExamples` even when it has no rows; the script also accepts that tab being absent.
4. Update the `AppConfig` `assets_base_url` row to the public HTTPS path where media is hosted, ending in `/`.
5. Add content rows. `Tests.is_published`, `Questions.is_active`, `Vocabulary.is_active`, and `Grammar.is_active` must be explicit `TRUE` or `FALSE` values. Publishable tests must use the configured `content_version`.

`QuestionOptions` order is its row order; keep the options ordered by labels such as A, B, C, D. The publisher will not reorder options. `tags` and `related_question_tags` cells use comma-separated values. For multiple vocabulary examples, `VocabularyExamples` takes precedence over the inline example columns and must have contiguous sequence numbers beginning at 1. `Grammar.examples_json` is a JSON array of objects, for example:

```json
[{"sentence":"The manager will review the report.","translationVi":"Quản lý sẽ xem báo cáo."}]
```

The publisher reads these tabs: `Tests`, `TestQuestions`, `Questions`, `QuestionOptions`, `QuestionGroups`, `Assets`, `Vocabulary`, `VocabularyExamples` (optional), `Grammar`, `ScoringProfiles`, and `AppConfig`. `PublishingLog` is created with the documented header if it does not exist.

Only tests marked `is_published=TRUE` and rows marked active are included. Mappings belonging to draft tests are ignored. Active questions must be connected to at least one published test. A published test whose `scoring_profile_id` is non-empty must reference an ID in `ScoringProfiles`.

## GitHub Pages setup

1. Create a repository and enable GitHub Pages for the branch that the publisher will write (for example, `gh-pages`, root `/`).
2. Create a fine-grained GitHub personal access token limited to this repository with **Contents: Read and write**. The publisher uses only the repository Contents API. Do not grant workflow permissions.
3. Set the Apps Script properties below. Store the token only in Script Properties.
4. Set `GITHUB_CONTENT_ROOT=content` and `GITHUB_LATEST_MANIFEST_PATH=content/manifest.json` for the default layout.
5. The public pages base is normally `https://OWNER.github.io/REPOSITORY/`. The versioned package will be written under `content/packages/{packageId}/{contentVersion}.json`; the package reference's `file` is relative to `content/`.
6. Media binaries are **not uploaded by this script**: the agreed `Assets` schema contains metadata and a relative path, but no Drive file ID or binary source. Stage the binaries separately on the Pages branch at `assets/{packageId}/{storage_path}` before publishing content that references them. The generated `assetsBaseUrl` must be the URL prefix ending in `/assets/`.

GitHub Pages is public hosting. Anyone who can access the page can download the package, including answer keys. Publish only content that is intended for public distribution and for which the owner has distribution rights. Do not put a GitHub token in Flutter, a spreadsheet cell, source code, or a log.

### Required Apps Script Properties

Open **Apps Script → Project Settings → Script properties** and add:

| Property | Example | Notes |
|---|---|---|
| `GITHUB_TOKEN` | `github_pat_...` | Fine-grained token; never logged. |
| `GITHUB_OWNER` | `toeic-team` | Repository owner. |
| `GITHUB_REPOSITORY` | `toeic-content` | Repository name. |
| `GITHUB_BRANCH` | `gh-pages` | Pages source branch. |
| `GITHUB_PAGES_BASE_URL` | `https://toeic-team.github.io/toeic-content/` | HTTPS base URL ending in `/`. |
| `GITHUB_CONTENT_ROOT` | `content` | Optional; defaults to `content`. |
| `GITHUB_LATEST_MANIFEST_PATH` | `content/manifest.json` | Optional; defaults to `{GITHUB_CONTENT_ROOT}/manifest.json`. Must remain under the content root. |

`AppConfig` must contain unique `config_key` rows for:

| Key | Example |
|---|---|
| `schema_version` | `2` |
| `content_version` | `2026.12.1` |
| `package_id` | `toeic-core-2026-12` |
| `min_app_version` | `0.1.0` |
| `assets_base_url` | `https://toeic-team.github.io/toeic-content/assets/` |

## TOEIC test and media structure

`TestQuestions.part_number` (and its matching `Questions.part_number`) is restricted to 1–7; Parts 1–4 are listening and Parts 5–7 are reading. A `full_mock` follows Parroto's full-length TOEIC Listening & Reading structure: 200 questions in 120 minutes, distributed as Parts 1–7 = 6, 25, 39, 30, 30, 16, 54 questions. `practice` and `diagnostic` tests may contain a subset of parts for focused practice. `question_count` counts individual questions, not media groups.

`QuestionGroups` supports all three shared-media cases: (1) multiple questions share one audio, (2) multiple questions share one image, or (3) multiple questions share one image and one audio together. Create one group row with a unique `question_group_id`; fill `audio_asset_id`, `image_asset_id`, or both. Put that same `question_group_id` on every related question in `Questions`. For example, questions 32–34 may share one audio; another set of 3, 4, or more questions may share one image; and questions 62–64 may share one audio plus one image. The asset files themselves remain single rows in `Assets` and are referenced by ID.

Passage screenshots are ordinary image assets, not a special passage type or a separate sheet. Add the image once to `Assets` with `asset_type=image`. Use the generic `Questions.image_asset_id` for an image attached to one question, or put the shared image in `QuestionGroups.image_asset_id` and reference the same group from every question that uses that passage. The publisher validates image/audio references against `Assets`.

The sheet tabs and exact columns are represented by the CSV files under [`template/`](./template/), including the new `QuestionGroups.csv`.

### Sheet inventory

| Sheet | Chức năng |
|---|---|
| `AppConfig` | Cấu hình phiên bản schema/nội dung, mã package, phiên bản app tối thiểu và URL gốc lưu media. |
| `Tests` | Khai báo đề thi, loại đề, thời lượng, số câu, phiên bản nội dung và scoring profile. Chỉ đề được đánh dấu `is_published=TRUE` mới được đóng gói. |
| `TestQuestions` | Gắn câu hỏi vào đề và quy định thứ tự, section, part; mỗi câu trong đề có một dòng. |
| `Questions` | Nội dung/cấu hình từng câu, part, audio/ảnh asset trực tiếp nếu có, nhóm tài nguyên dùng chung, độ khó và giải thích. |
| `QuestionOptions` | Các lựa chọn của câu hỏi, gồm đáp án đúng, nhãn và giải thích tùy chọn. |
| `QuestionGroups` | Khai báo audio/ảnh dùng chung; nhiều câu có thể cùng tham chiếu một `question_group_id`. |
| `Assets` | Metadata để kiểm tra và dựng URL cho file audio/ảnh (loại, đường dẫn, MIME, kích thước, SHA-256). |
| `ScoringProfiles` | Bảng quy đổi điểm Listening/Reading; được tham chiếu tùy chọn từ `Tests`. |
| `Vocabulary` | Từ vựng và thông tin chính, bao gồm một ví dụ đơn giản, bản dịch, chủ đề và audio tùy chọn. |
| `VocabularyExamples` | Danh sách nhiều ví dụ có thứ tự cho mỗi từ; tùy chọn. Nếu có các dòng ở đây, chúng thay thế ví dụ đơn lẻ trong `Vocabulary`. |
| `Grammar` | Bài ngữ pháp, giải thích, ví dụ JSON và tag câu hỏi liên quan. |
| `PublishingLog` | Nhật ký validate/publish và lỗi/checksum. Apps Script tự tạo sheet này khi cần; không cần tạo từ template. |

Sheet `Passages` đã được bỏ: passage screenshot dùng chung mô hình asset ảnh thường. Không có sheet nội dung nào khác hiện là dư thừa theo source. `template/PublishingLog.csv` đã được bỏ vì chỉ là header khởi tạo cho sheet do ứng dụng tự quản lý; không xóa sheet `PublishingLog` khỏi spreadsheet đang dùng vì publisher vẫn ghi lịch sử vào đó.

The script manifest requests current-spreadsheet, container UI, and outbound HTTP scopes. On first use, authorize the project with the Google account that owns the spreadsheet and has write access to the target repository's token.

## Install and deploy

### Apps Script editor

1. In the spreadsheet, choose **Extensions → Apps Script**.
2. Create a `.gs` file for each `.gs` file under `src/` and paste its contents. Do not paste the GitHub token into any code file.
3. In **Project Settings**, enable access to the `appsscript.json` manifest if needed, then copy `src/appsscript.json` into the project manifest.
4. Save, return to the spreadsheet, and reload it. The `TOEIC Publisher` menu should appear.
5. Add the Script Properties and authorize the requested scopes.

No Web App deployment is required; this is a manual, spreadsheet-bound publisher, not a public result-sync endpoint.

### Optional `clasp` deployment

For source-controlled deployments, copy `.clasp.json.example` to `.clasp.json`, replace the placeholder with the container-bound script ID, install and authenticate `@google/clasp`, then run `clasp push` from `apps_script/`. The example sets `rootDir` to `src/`, so the test files and templates are not uploaded. Enable the Apps Script API for the Google account if `clasp` requests it. `clasp` is not required to run the local Node tests.

## Manual end-to-end publishing

1. Confirm GitHub Pages is enabled for the configured branch and verify the `GITHUB_PAGES_BASE_URL` opens.
2. Stage every referenced audio/image binary in the repository under a package-scoped path, for example `assets/toeic-core-2026-12/audio/p3-0001.mp3`. In the `Assets.storage_path` cell, store the path relative to `assets_base_url` (for this example: `toeic-core-2026-12/audio/p3-0001.mp3`, without the leading `assets/`). Confirm the resulting public URL is readable, and that MIME type, byte size, and lowercase SHA-256 match the `Assets` row.
3. Set a new `content_version` in `AppConfig` and set each intended `Tests.content_version` to the same value. Never reuse a released version for changed content.
4. Reload the sheet and choose **TOEIC Publisher → Validate Content**. Fix every error; warnings are recorded and shown but do not block publishing.
5. Choose **TOEIC Publisher → Publish Content**. The publisher revalidates, creates compact canonical UTF-8 bytes, computes package SHA-256 and exact byte size, uploads the immutable package, and then updates `content/manifest.json`.
6. Open the package and manifest URLs on GitHub Pages. Check that the manifest package `sha256` and `sizeBytes` match the exact downloaded package bytes.
7. Review the newest `PublishingLog` row. It includes a status, structured errors/warnings, manifest checksum, attempt timestamp, and publisher version.

If package upload succeeds but the manifest update fails, the old manifest remains untouched and the uploaded package remains immutable. Correct the hosting/configuration failure and retry the same content version only if its generated bytes are unchanged; the adapter verifies and reuses identical existing bytes. Different bytes at that version path are rejected. Publish corrections under a new `content_version`.

The publisher enforces a 30 MiB JSON-file limit to stay within practical Apps Script request limits. The limit applies to JSON artifacts, not to the separately staged media.

## Validation and logging

`Validate Content` and `Publish Content` use the same cross-reference checks: required text and IDs, unique IDs, supported enums/schema, answer-option membership and option ordering, test-question references and counts, contiguous sequences, canonical part/section mapping, passages, package-scoped media, safe paths, MIME types, positive byte sizes, checksum format, and version compatibility. `QuestionOptions.is_correct` must produce exactly one `answerKey.correctOptionId`; `is_correct` is never emitted in JSON.

Validation errors and warnings are returned separately. A publish attempt with any error makes no hosting request and is logged as `PUBLISH_FAILED`. Validation-only runs use `VALIDATION_PASSED` or `VALIDATION_FAILED`. Successful publication uses `PUBLISHED`. A failure between package upload and manifest update is logged with its stage and manifest checksum; the manifest is never updated first.

The manifest checksum is the SHA-256 of the exact canonical manifest bytes and is stored in `PublishingLog.manifest_checksum`. The package checksum and size are written into the manifest package reference. Logs do not contain the GitHub token or response bodies.

## Mock tests and live verification status

Run the Apps Script logic and hosting adapter tests from this directory:

```text
npm test
```

The tests exercise canonical deterministic output, validation blocking, menu entries, package-before-manifest ordering, immutable-path conflict handling, successful GitHub API mock responses, upload failure behavior, and token exclusion from logs. They do not contact Google Sheets or GitHub.

**No configured Google Sheets document, Script Properties, GitHub token, or Pages repository was available during implementation. Therefore this publisher has not been tested against a live spreadsheet or hosting repository, and live publishing is not claimed.** Follow the manual end-to-end procedure above in the configured environment before treating it as production-ready.
