# Development guide

Tamper Hub uses a feature-oriented React/TypeScript structure. Pages compose
features; feature components own their forms and result views; shared UI stays
independent of specific workflows.

```text
src/
├── app/                  App composition, navigation, shared app types
├── api/                  HTTP client, endpoint paths, connection, API types
├── pages/                One file per dashboard page
├── features/
│   ├── comparison/components/
│   ├── datasets/components/
│   ├── evaluation/components/
│   ├── inference/components/
│   ├── jobs/components/
│   ├── overview/components/
│   └── training/components/
├── components/
│   ├── layout/           Top navigation, header, page heading, application layout
│   ├── ui/               Buttons, cards, fields, notices, status, empty states
│   ├── forms/            Dataset/model picker and compute device selection
│   └── data-display/     Tables, charts, metrics, authenticated sample images
├── hooks/                Remote polling, job logs, shared workspace state
├── utils/                Formatting and job state helpers
├── styles/global.css     Shared tokens, layout, and component styles
└── main.tsx              React entry point
server/                   Read-only local Studio discovery and streaming CSV reader
tests/                    Playwright browser tests with mocked APIs
```

## Finding and changing code

| Change                                  | Location                                            |
| --------------------------------------- | --------------------------------------------------- |
| Page navigation and titles              | `src/app/navigation.ts`, `src/app/App.tsx`          |
| Training form and preflight             | `src/features/training/components/TrainingForm.tsx` |
| Batch and image inference               | `src/features/inference/components/`                |
| Threshold tuning and evaluation         | `src/features/evaluation/components/`               |
| Backend route paths                     | `src/api/endpoints.ts`                              |
| JSON and multipart requests             | `src/api/client.ts`                                 |
| Base URL, token, and connection storage | `src/api/config.ts`                                 |
| Downloading reports                     | `src/api/artifacts.ts`                              |
| Polling resource data or logs           | `src/hooks/useRemote.ts`, `src/hooks/useJobLogs.ts` |

For example, `TrainingPage` composes `TrainingForm`, `TrainingImportForm`, the
saved run list, and `TrainingRunDetails`. The form submits through
`submit(endpoints.training.create, body)` and returns the created resource ID
through `onCreated`. The page selects that ID, and the details component polls
its metrics and checkpoints.

The default request flow is:

```text
Feature component → api/client.ts → /api/v1/...
                  → Vite /api proxy → backend api/main.py on port 7501
```

The proxy target remains configurable through `TAMPER_API_URL`. Settings can
also select an absolute API base URL. The production web server must provide
the proxy or the backend must allow the configured frontend origin.

## Direct inference

`DirectInferenceForm` is the primary inference workflow. It accepts a saved
checkpoint or checkpoint/config paths, and an image, image folder, CSV, CSV
folder, or batch YAML. It submits only on user action to
`POST /api/v1/inference-runs/direct`. The companion backend changes in
`api/direct_inference.py` are required; restart the API after updating it.

The threshold field reads `GET /api/v1/inference-defaults` for the selected
checkpoint/config and shows the chosen card's effective default. This read does
not register or submit anything. Untouched values submit `threshold: null`, so
mixed-card CSVs retain per-card thresholds; only an edited value overrides them.

Direct jobs snapshot their input manifest and model config under the API
workspace's `submissions/` directory without adding dataset or model registry
entries. They use the existing inference worker, job polling, cancellation,
crop configuration, and artifact downloads. Images and folders are server paths;
CSV image paths resolve relative to the CSV folder. Batch YAML uses `csv_files`
and optional `base_dir`, with relative base directories resolved from the backend
project root. Missing batch CSVs fail validation before queuing.

Predictions always save in `runs/<inference_id>/<output_name>` (default
`inference_out.csv`). “Results CSV filename” controls the actual downloadable
filename, unlike the CLI's `--output` folder-prefix convention. Optional labels
are retained for the existing evaluation workflow. The previous registered
dataset and image-upload workflows remain in a collapsible section.

“Save full results” is enabled by default for direct inference. The worker then
exports `<workspace>/results/<output_prefix>_<timestamp>/` (default workspace
`/mnt5/dataset/tamper/tamper_hub`, prefix `results`). The Output location on server
field accepts a custom absolute parent folder, validated against allowed roots;
missing folders are created by the worker. This contains `inference_out.csv`, `run_info.txt`, a config
snapshot, and `report.json`. Labeled runs also export
`inference_out_eval_results.txt` and `error_cases/` with FP/FN image copies and a
CSV index. CSV inputs additionally get `per_csv_summary.csv`. Metrics use the
saved prediction decisions; undefined rates/AUC are N/A. Unlabeled/failed rows
are excluded from evaluation but remain in predictions. Name collisions receive
a numeric suffix; image copies include a path hash to avoid basename collisions.

The report tabs use authenticated read-only `/inference-report` endpoints for
metadata, paginated rows, image previews, individual files, and ZIP downloads.
They accept an inference run ID or a saved folder path validated by backend
allowed roots. File downloads reject traversal and symlink escapes. ZIPs are
temporary files removed after the response. The same `InferenceReport`
component serves new runs and existing CLI folders in Saved results; legacy
metrics and error labels are read from their sidecar files. No model execution
or evaluation jobs are submitted by opening a report.

Exporting remains part of the inference job. A `.incomplete` marker prevents
unfinished/cancelled exports from appearing in Saved results or being presented
as completed reports. Copy failures are recorded as report warnings. Backend
`Settings.results_root` can override the export root; Saved results discovery
defaults to `<TAMPER_API_WORKSPACE>/results` and also scans the legacy project
results folder. `TAMPER_STUDIO_RESULTS` overrides the scan root. The authenticated
`/inference-report/saved` index adds completed Hub reports, including custom
locations, to Saved results without registration. Restart the API after
updating these backend modules; workers launch fresh task processes per job.

## Saved Studio data

Use **Edit run name** in a selected training run to update its display name in saved results and checkpoint selectors. The reader handles `PATCH /studio-api/v1/runs/:id` and atomically stores each label under `$TAMPER_API_WORKSPACE/notebook/run-names/`, keyed by the canonical run ID. Job and registered model names are managed separately.

`server/studio.ts` follows the file contracts in the reference repository's
`training_studio/run_sources.py`, `artifacts.py`, `inference_page.py`, and
`evaluation_artifacts_page.py`. It scans immediate checkpoint run directories,
merges Studio registry metadata by canonical artifact path, and discovers
`inference_out.csv` under Studio outputs and the legacy `results/` tree (up to
8 directory levels). Stable opaque IDs identify discovered runs; requests do not
accept arbitrary filesystem paths. Canonical path checks reject symlink escapes.

`server/csv.ts` streams CSV/gzip data, including quoted multiline fields, keeps
identifiers as text, converts known numeric metrics, and leaves unavailable
numbers null. Prediction browsing filters the entire artifact and retains only
the requested page in memory. Outcome filters accept both `tamper` and `tampered`
labels and use saved inference-job default labels when present. Metadata JSON is
expanded into prefixed columns. Failed and unlabeled rows remain visible.

`server/middleware.ts` exposes only GET routes under `/studio-api/v1/runs`:
collection discovery, `/{id}` details, `/{id}/table?artifact=…` with pagination
and filters, and `/{id}/download?artifact=…` for original CSV/gzip downloads.
Summaries derived from history or old text reports have no standalone download.
Tables read files again on refresh, so ongoing runs can acquire new artifacts.
Malformed files produce visible errors instead of silently returning no data.

Vite mounts the reader for dev and preview. `server/start.ts` provides the same
reader for a production reverse proxy; it listens on loopback only. Configuration
is server-side environment variables, documented in the README. There is no
Python/model dependency or connection to the operations job queue.

`SavedResultsPage` owns run selection. Its feature components own split/artifact
selection and table filters. Every request and download uses `api/client.ts`;
only `/studio-api/` paths bypass the operations base URL from Settings. Bearer
headers still apply. `useRemote` cancels requests and timers on unmount. The
reader refreshes independently of the operations API and never imports runs into
its registry automatically.

Run `npm run test:results` for isolated filesystem and HTTP regressions covering
legacy fallbacks, separate splits, gzip/CSV quoting, filtering/pagination, null
metrics, read-only methods, and path confinement. Fixtures live in temporary
folders; real result files and the operations backend remain unchanged.

The operations API defaults to `/mnt5/dataset/tamper/tamper_hub` for persistent
state. Its registry, dataset manifests, model metadata, frozen submissions,
imports, uploads, locks, and run outputs have separate subdirectories. API and
worker processes must use the same `TAMPER_API_WORKSPACE` value when overridden.

## Liveness Hub design and workflow arrangement

The interface follows the reference pages in
`../liveness_hub/api/static/`: the gradient home portal and feature cards from
`index.html`, numbered setup from `training.html`, and light configuration/results
panels from `inference.html` and `summary.html`. Shared tokens and responsive
layouts live in `src/styles/global.css`; no external UI package is required.

- Home groups Training, Inference, Summary & evaluation, Job monitor, Model
  registry, and Data management into six cards. The top navigation keeps each
  operation directly accessible.
- Training follows Compute → Datasets → Configuration → Review. Back navigation
  preserves inputs. Missing training data or empty configuration prevents advancing;
  the configuration step loads the full selected YAML template and edits a
  private per-run copy. Dataset and region paths remain controlled by registered
  inputs. Preflight and submission use the same YAML snapshot. Only the final
  Start training action queues a run. Run history and progress sit beside setup.
- Inference places batch setup beside single-image inspection and run history.
  Both forms still share device and crop settings. Single-image inspection lists
  registered models and checkpoints discovered from saved training runs, and
  accepts one or many browser uploads, an absolute backend-visible image path,
  or a saved server path persisted in the operations registry.
  Selecting an unregistered saved checkpoint registers its frozen metadata before
  prediction. Registration remains accessible in inference and also has a
  dedicated Model registry workspace.
- Saved Studio results, Evaluation & thresholds, and Model comparison share a
  results navigation strip. Saved-run selection sits beside its results;
  evaluation and comparison put configuration beside history and output.
- Data management scans the configured training and testing roots, groups source
  CSVs by role/card type/label, and saves selected sources as immutable dataset
  snapshots. Saved training collections only appear in the training/validation
  pickers; saved testing collections appear in the test picker. The library and
  sample preview remain beside the source browser.
  Job monitoring places the job list beside the selected job's logs and controls.
- Columns stack on smaller screens. Navigation remains visible on mobile.
  Buttons expose current navigation/step state, and a skip link reaches content.

Existing Playwright regressions cover the home card, all navigation destinations,
training step validation/back navigation, and registry-to-inference selection.
Browser checks continue to mock backend submissions.

## Component and state conventions

- One exported React component per file, named to match its PascalCase filename.
  Use named exports and `@/` imports; the alias is configured for Vite and TypeScript.
- Pages coordinate selection and compose feature components. Move form fields,
  result rendering, and their private state into the relevant feature folder.
- Keep state as close to its owner as possible. Inference lifts device, crop,
  and model selection to the page because multiple forms share them.
  Evaluation keeps its thresholds with the form; sweep results apply changes
  through callbacks.
- Reuse `components/` across features. Keep domain-specific UI under `features/`.
  Import shared types without importing a page or the application implementation.
- Add endpoint names to `api/endpoints.ts`; use `api`, `submit`, or `fetchBlob`
  from the HTTP client. `submit` sets JSON encoding and job idempotency headers.
  File uploads use `FormData` so the browser supplies its multipart boundary.
- Clear polling timers and ignore responses after unmount. Navigation and
  rendering are read-only; mutations require an explicit user action.
- The existing API `Row` type permits heterogeneous model metrics and artifact
  metadata. Add narrower resource and request types as individual API contracts
  evolve; do not spread new untyped state throughout the UI.

Repository-level instructions for future coding work are in `AGENTS.md`.

## Checks

```bash
npm run format         # Apply the shared Prettier configuration
npm run check          # Strict TypeScript plus formatting verification
npm run build          # Compile and build the standalone frontend
npm test               # Browser navigation and workflow regressions
```

Install the browser once with `npx playwright install chromium`. If using an
existing custom browser cache, set `PLAYWRIGHT_BROWSERS_PATH` consistently for
installation and testing. On the current development host it is
`/tmp/tamper-playwright-browsers`.

Browser tests intercept API requests. They verify navigation, request payloads,
error presentation, mobile layout, model registration, shared inference settings,
threshold application, comparison policies, job cancellation, and authenticated
image/report downloads without creating
real backend jobs.

## Optional development skills

The project already includes TypeScript, Prettier, and Playwright. No additional
plugin is required to run or develop it.

- The official [Playwright skill](https://github.com/openai/skills/tree/main/skills/.curated/playwright)
  is useful for interactive browser navigation, screenshots, and debugging UI
  flows during coding. The npm Playwright test runner is already installed;
  this optional skill adds an agent workflow, not an application dependency.
- If designs later come from Figma, consider the official
  [Figma design implementation skill](https://github.com/openai/skills/tree/main/skills/.curated/figma-implement-design).
  It is useful when translating actual Figma designs and requires its Figma
  connection. It is unnecessary for the current code refactor.

The Playwright skill was installed on 2026-09-15 at
`/home/bryanchang/.codex/skills/playwright`. The Figma skill remains optional and
has not been installed.

Training step 3 exposes an editable **Output location on server**, defaulting to
`<TAMPER_API_WORKSPACE>/checkpoints` (normally
`/mnt5/dataset/tamper/tamper_hub/checkpoints`). Validation and submission use the
same `output_root`, validated against backend allowed roots. The worker reserves
an `experiment_name_<YYYYMMDD_HHMMSS>` folder (with a numeric suffix on collision)
and passes its exact path to the trainer's `--output-dir`. Config, checkpoints,
reports, and TensorBoard logs stay with that run. Tracking reads only that
reserved folder so concurrent runs cannot pick up each other's files. Existing
queued payloads without `output_root` retain their original job-local output.
The local Saved results reader also scans the Hub checkpoints folder; custom
locations remain accessible through the training run's recorded artifact path.

### Saved training diagnostics

Saved results includes Dataset distribution and Epoch details tabs. The local
reader exposes read-only `/studio-api/v1/runs/:id/distribution`, `/epochs`, and
`/performance?artifact=:artifactId` endpoints through the shared HTTP client.
Epochs combine training history, split-specific checkpoint summaries (or legacy
text reports), per-CSV summaries, and prediction artifact references. Checkpoint
and split remain separate keys; history is matched by epoch number. Saved
summary metrics take precedence over validation-history fallback metrics.

Per-card performance streams the entire selected prediction artifact, independently
of table pagination. It uses saved decisions (or saved probabilities and thresholds
when decisions are absent), with tamper as the positive class. FAR is FN/(TP+FN)
and FRR is FP/(TN+FP). Missing labels or decisions are excluded and counted;
undefined denominators return null. ROC AUC uses tie-aware ranks and is available
only when all evaluated rows have tamper probabilities and both classes exist.
Legacy confidence is never interpreted as a tamper probability. Explicitly
mismatched checkpoint/split rows are excluded with a warning. No diagnostics
request submits jobs or reruns evaluation.

Job history supports deleting terminal jobs and their generated files from the
job details panel after confirmation. The API rejects active jobs and outputs
referenced by another job or registered model. Deletion removes the owned run,
submission, checkpoint/report, and managed-upload files. Shared datasets and
source images are preserved. Success clears selection and refreshes the list.

The job monitor displays experiment/run names as the primary row label and
selected-job heading, with job type and ID as secondary information.

Model Comparison starts with a saved run/checkpoint comparison. It uses the
existing saved-results checkpoint catalog and epoch metrics endpoints, supports
validation or test results, and displays candidates beside a selected baseline
with percentage-point deltas. Changing the split clears selections; checkpoints
without saved metrics cannot be added. This view does not submit jobs or claim
matching dataset coverage/thresholds. The existing evaluation comparison remains
available below for coverage and threshold compatibility checks.

## Grad-CAM workspace

The sidebar places Grad-CAM immediately after Inference. `GradcamPage` composes
`features/gradcam/components/GradcamForm` and `GradcamResults`. The form loads
the existing saved-checkpoint catalog, supports registered models, and submits
only on an explicit button click. Uploads use the shared multipart client and
idempotency headers. The result gallery polls the Python API, renders twelve
composites per page, downloads authenticated artifacts, and links to Job Monitor.
No inference or training work is triggered by navigating to this page.

Inference and saved-result image actions pass image/card/checkpoint context to
the page. Legacy results without an identifiable checkpoint require a selection.
The existing CLI's uncropped input preprocessing is used; heatmaps show class
attribution rather than a tamper mask. Grad-CAM++ is not included.

Backend endpoints are centralized under `endpoints.gradcam`; the Python backend
must be restarted after installing the new routes. Run `npm run check`,
`npm run build`, and `npx playwright test tests/gradcam.spec.ts` to validate the
UI with mocked job submissions.

## Inference uploads

`DirectInferenceForm` now switches between server paths, local image selection,
and local folder selection. `InferenceUploadInput` owns file-picker validation
and selection feedback; folders use `webkitdirectory` and retain relative
paths. Non-image files are excluded with a visible count. Limits are 1,000
images, 20 MB/image and 500 MB combined.

Only clicking Run inference uploads files. The shared API client sends multipart
`request` JSON and repeated `files` entries to `endpoints.inference.upload`,
with an idempotency header. Existing model, device, crop, threshold, and output
options apply. A failed request preserves the selected files for retry; changing
the input source clears them. Server-path behavior remains available.
`tests/inference-upload.spec.ts` mocks submissions and exercises single-image,
nested-folder, and error flows.

### Grad-CAM layout alignment

Grad-CAM follows the Inference page's numbered checkpoint/input/run sections,
shared compute selector and busy button, and collapsed advanced options.
Checkpoint source has exactly two choices: a saved checkpoint or an explicit
path. The saved dropdown groups Models first, then Training checkpoints, matching
Inference. Input source separates server paths and single-image upload.
The main page shows a run table with status, counts, and the shared deletion
action. Selecting or creating a run opens details with a back button; the form
stays mounted but hidden so returning preserves its selections. Navigation does
not submit work. Output location on server and Output folder name mirror
Inference, with a default-location reset and a timestamped-folder preview.
The backend creates a dedicated output folder and records it for job deletion.

Grad-CAM's Input source also includes **Upload image folder**, reusing
`InferenceUploadInput` and the backend's shared upload transport through
`endpoints.gradcam.uploads`. Folder selection preserves subfolders and skips
non-image files. The Grad-CAM image limit continues to apply; changing sources
clears selected files. Existing single-image uploads keep their endpoint.

### Saved training Overview

Saved training runs include an Overview tab alongside Results, Dataset
distribution, and Epoch details. The existing default Results tab is retained.
`TrainingOverview` uses the shared client and `endpoints.training.overview`
to read the Python backend's summary of the selected run folder. It shows
completed/configured epochs, model/training settings, saved split counts,
recorded stage totals, per-epoch/test timings, recorded timestamps, and loss
curves. Missing values are explicit and the UI distinguishes stage time from
elapsed wall time. The endpoint reuses the original Training Studio readers;
no browser-side reconstruction from file modification dates is performed.
Browser coverage is in `tests/training-overview.spec.ts`.

## Container deployment

The frontend `Dockerfile` has a `web` target (production Vite build served by
Nginx) and a `reader` target (standalone Node saved-results service). Nginx routes
`/api/` to the API and `/studio-api/` to the reader, preserving the Host header
and bearer authentication. Uploads permit 520 MiB including multipart overhead.
The reader accepts `TAMPER_STUDIO_HOST` (local default `127.0.0.1`, container
`0.0.0.0`) and exposes `/healthz` for readiness checks.

The complete stack is defined in `../face-tamper-multiclass/compose.hub.yaml`;
GPU access is included in that file. Follow
[the Docker deployment guide](../../face-tamper-multiclass/README_DOCKER.md).
Local `npm run dev` still uses the Vite proxy and middleware as before.

### Training evaluation controls

Training step 3 exposes per-card classification thresholds and the FAR constraint
in a collapsed Evaluation settings section. Defaults come from the selected
configuration; FAR is displayed as a percentage and submitted as a fraction.
Reset removes only evaluation overrides. Review shows effective values, and the
existing API override/config snapshot flow persists them with the run. Inputs are
checked before advancing or submitting. Training loss behavior is unchanged.

### Results leaderboard thresholds

The model registry stores optional saved-result cutoffs for MyKad front, back, front 2026, and back 2026 in the model’s `result_thresholds` field. Opening a checkpoint from Models passes those cutoffs to Epoch details. Each blank field keeps that card type’s saved predictions. Changes applied while viewing results are local to the view.

Applying a card cutoff requests `GET /studio-api/v1/runs/:id/leaderboard` with the selected artifact and card-type overrides. The reader evaluates saved predictions for the selected split using the Epoch details decision rule, then applies the selected leaderboard’s eligibility and tie-break rules. The production and FAR-under-FRR boards use the run’s evaluation constraints. The response includes skipped checkpoints with missing or incomplete predictions. Search and pagination operate on the returned ranking. Restore saved thresholds reloads the original artifact.

### Epoch CSV metrics and predictions

Epoch details includes a bottom section for per-CSV metrics and saved prediction
rows. The saved-results reader reuses its existing confusion-count/AUC aggregation
for each full `source_csv` path, preserving duplicate samples and filtering out
other checkpoints/splits. Missing denominators remain unavailable. Existing
per-CSV summaries provide a fallback when predictions were not saved. Prediction
search, paging, downloads and navigation reuse `SavedArtifactTable`. Switching
epoch, run or split resets this section's state.

### Epoch image drilldown

Per-CSV names and TP/TN/FP/FN counts open an inline, paginated image viewer for
that exact source CSV, epoch and evaluation split. The reader shares source
provenance and prediction classification helpers with the metric aggregation so
confusion-cell image counts match the table. Images are addressed by saved
prediction artifact and row index, never by an arbitrary browser-supplied path.
Real paths must remain under `TAMPER_STUDIO_IMAGE_ROOTS` (by default the project,
`/mnt3`, `/mnt5`, and `/routine_data`). The reader mounts these roots
read-only. The old standalone prediction table in Epoch details is removed;
prediction labels, scores and thresholds appear with each image instead.

## Notebook

`NotebookPage` composes `NotebookEditor`. The Save notes button writes through
`PUT /studio-api/v1/notebook`; GET loads the shared notebook. The local server
stores notes at `$TAMPER_API_WORKSPACE/notebook/notes.json`, defaulting to
`/mnt5/dataset/tamper/tamper_hub/notebook/notes.json`. Back up this directory
with the workspace. Atomic file replacement prevents partial writes; revisions
reject stale saves from another browser. Use one reader process for this store.
The existing same-origin and optional bearer-token checks also protect notebook
requests.

Browser local storage is only an unsaved-draft fallback. Existing browser notes
appear automatically when the server notebook is new; click Save notes to migrate.
If disk notes already exist, Restore browser draft lets you recover local edits
without automatically overwriting the shared notes.

Development and preview use the Vite middleware; Docker uses the reader service.
The compose reader mounts only the notebook subdirectory writable. Create that
directory with ownership matching the service UID before starting containers.
Rebuild/recreate the reader and web services after this change. Notes survive
browser data clearing, server restarts, and container recreation on the bind mount.

Notebook items use the reader's same-origin, bearer-protected
`/studio-api/v1/notebook/items` endpoints. The existing `notes.json` is preserved
and shown as a “Future updates” item until the first item write migrates the
content into `notebook/items.json`. Each item has independent notes, a title,
an optimistic edit revision, and attachment metadata. Files are stored using
server-generated IDs in `notebook/attachments/`, with a 500 MiB per-file limit,
and downloaded as attachments through the authenticated reader. The existing
writable notebook bind mount persists these files across container updates.
Browser draft recovery is scoped to each notebook item.

Notebook attachment transfers stream to/from disk. Deleting an item removes its
notes and stored attachments; the UI asks for confirmation before deletion.

The notebook opens on an item list. Add item opens a modal where title, notes,
and attachments are prepared before Submit. POST item creation accepts optional
`text` alongside `title`; files then upload to that item. If a file upload fails,
the modal retains the created item and retries only remaining files. Closing
after a partial upload keeps the saved item visible. Existing items open in a
modal with note editing, attachment downloads/uploads, and deletion.

Notebook items optionally store `linkedJobIds` in `notebook/items.json`.
POST/DELETE `/studio-api/v1/notebook/items/{item_id}/jobs/{job_id}` updates one
association atomically without changing the note revision or attachments.
The frontend reads job names through the existing jobs API and navigates to
Job monitor. Unavailable jobs remain unlinkable; unlinking never deletes a job.

## Saved comparison workspace

Comparison now starts with a saved library and a setup modal. It accepts successful
registered evaluation evidence, saved training checkpoint predictions, or inference predictions (including separate model
choices for a multi-model inference job). The adapter verifies the artifact's
actual model ID; manual checkpoint/job links are not used as proof of model identity.
Legacy checkpoint metric summaries remain available under **Summary only**.

`GET /comparison-sources` discovers paginated evidence. The existing comparison
request fields remain compatible: `baseline_evaluation_id` and
`candidate_evaluation_ids` accept evaluation IDs, or `inference_id@model_id` source
references, or `training:<run_id>:<test|validation>:<prediction_filename>` for
completed/imported training runs. `purpose` is validation, test, or exploratory. Preflight is a read-only
`POST /comparisons/preflight`; saving queues a CPU comparison job. Neither action
runs a model. Changing setup invalidates the displayed preflight. Duplicate setup
creates a new comparison and leaves the old evidence intact.

The backend `api/comparisons.py` reuses `src/evaluation.py` for calculations and
writes independent normalized prediction tables, grouped metrics, and sample
changes to `runs/<comparison_id>/comparison.sqlite3`. Its artifact ID is stored in
the existing registry (`registry/registry.sqlite3`); the result JSON contains
source artifact hashes, checkpoint/configuration identity, thresholds, purpose,
and cohort hash. The **Evidence** tab downloads both the JSON report and SQLite
snapshot. Original images are loaded on demand through authenticated, allowed-root
checked endpoints; images are not copied or claimed to be immutable.

The global eligible intersection drives every paired metric and change category.
Dataset slices use baseline CSV/card membership, then the first available source
for samples absent from the baseline. Failures and exclusions are separate from
TP/TN/FP/FN. Rates without the required class remain undefined. Path-derived sample
IDs do not establish image-content or preprocessing equivalence, so the UI calls
these reports aligned with unverified provenance and assigns no verified winner.
The legacy API `ranking` field remains a descriptive metric ordering for compatibility.

Dataset and sample tables are paginated server-side. Name/notes edits use
`expected_updated_at` to reject stale writes; numerical results are unchanged.
Deleting a comparison uses the existing terminal-job cleanup and retains source
jobs and models. Existing dependency guards can prevent deleting referenced source
jobs. If original evidence files disappear outside that API, completed comparison
numbers remain readable from their independent snapshot.

Current boundaries: one evidence record per baseline/candidate (an inference record
may contain multiple dataset artifacts); no arbitrary legacy-CSV import here, no
content-hash verification, combined evidence from multiple jobs, threshold tuning,
automatic inference, or notebook integration. The preflight currently runs
synchronously; large-source background preflight and artifact caching are follow-up
scaling work. The purpose field records the reviewer's declaration and does not
independently prove that a dataset was held out. Names/notes are mutable; changing
comparison policy requires duplicating the setup into a new record.

### Test-set comparison and side-by-side predictions

Test-purpose comparisons open on the dataset matrix: one CSV/card group per row,
with a column for each baseline/candidate showing the highlighted metric,
TP/TN/FP/FN, FAR/FRR, denominators, failures, and exclusions. **View predictions**
opens all saved image predictions for that group across every model; the separate
Changed predictions tab keeps the focused regression/improvement workflow.

`GET /comparisons/{id}/dataset-matrix` paginates whole CSV/card groups so a model
column cannot disappear at a page boundary. `GET /comparisons/{id}/prediction-matrix`
paginates unique sample IDs and returns every model's decision, tamper probability,
threshold, change category, and image reference for that page. Both endpoints read
existing comparison snapshots and reuse the authenticated image route.

`api/comparison_training.py` discovers prediction CSVs (including gzip) under
`eval_results/predictions` and `val_eval_results/predictions` for registered or
imported completed training runs. It validates the file's checkpoint and split
columns, identities, scores, and per-card thresholds. Test and validation purpose
selections hide the opposite split in setup; preflight rejects mismatches as well.
Original CSV provenance is recovered from `metadata_source_csv` or
`metadata_json.source_csv`, retaining the recorded manifest CSV in the normalized
snapshot. Aggregate-only legacy checkpoints still use the summary-only view.

A confirmed saved split means the rows came from the explicit training test/validation
output; it does not prove that training/test data were disjoint or that the image
bytes have not changed. Ordinary inference/evaluation evidence with an unspecified
split keeps its reviewer-declared designation. No inference is started by browsing.

## Data collection CSV export

CSV export lists card-type folders (such as
`v1_mykad26_tamper/tamper_ic_1digit_crop/mykadfront`) under
`/mnt5/auto-ekyc/idphysicaltamper`, with searchable relative paths and recursive
crop counts. Users select card folders and explicitly choose `genuine` or `tamper`
for each. The exporter automatically reads their `crop/` subfolders; raw, orig,
and crop internals are not separate picker rows.

The optional bearer-protected `GET/POST /studio-api/v1/collection-export` endpoint
runs in the local reader. It includes images beneath card-type `crop/` directories,
including the 2026 card types, and normalizes legacy `mykadfornt` to `mykadfront`.
Symbolic links, raw/original images, and non-image files are excluded. Each card
type gets a separate CSV with `image_path,fraud_type,card_type` columns and absolute
image paths. Relative collection names are joined with underscores, removing
repeated boundary words: `v1_mykad26_tamper/tamper_islam_crop` produces
`v1_mykad26_tamper_islam_crop_mykadfront.csv` for front images.
A class suffix on the collection is replaced by the scenario class:
`v1_mykad26_tamper/genuine/mykadfront` saves
`genuine/v1_mykad26_genuine_mykadfront.csv` in source mode.

POST accepts `destination: "source"` to save in the selected card folder's parent
collection folder, or an
absolute destination within the collection root or
`/mnt5/dataset/tamper/tamper_csv/data`. Omission retains the legacy
`data_collection_export` destination. Missing destinations are created; symlink
paths and destinations outside these roots are rejected. Writes atomically replace
matching CSV filenames. Results identify each file and row count or a folder error.
Browsing never writes CSVs. The reader requires writable mounts for the collection
root and CSV data root. The Docker reader runs with the configured host UID (`1003:1003` by default)
and also joins `data_dev` (GID 1046). Running it as root causes write failures on
this NFS mount, including in the otherwise writable CSV export destination.
On network storage, an administrator must grant access on the storage server if
ACL or ownership changes from the host are rejected. Image file permissions do
not need to change. Rebuild reader
and web containers to deploy. The API needs
the source mount and allowed root to consume image paths in subsequent jobs.

### Missing images during training

Training validation and submission skip missing image rows in selected training,
validation, and test datasets before splitting and freezing job manifests. Warnings
report exclusions per dataset/split, and split counts reflect available images.
Registered datasets and source CSVs are preserved. Changed-image checks still
block submission, as do datasets with no available images and invalid class coverage.
Before execution, the worker verifies frozen input hashes and the size/mtime of
images in those job manifests, rather than revalidating excluded source rows.
An included image that disappears after submission requires resubmission; an
included image whose metadata changes still requires a new dataset version.

### Grad-CAM from image outcomes

The epoch image viewer offers individual and batch Grad-CAM actions. The batch
button calls `POST /studio-api/v1/runs/:id/gradcam-batch` with the prediction
artifact, source CSV, and confusion outcome. The reader uses the same epoch,
split, CSV, and outcome filters as the viewer, but collects all matching rows
in one scan without pagination. It writes a uniquely named CSV under
`TRAINING_STUDIO_WORKSPACE/gradcam-inputs` (default:
`<TAMPER_STUDIO_PROJECT>/training_studio/workspace/gradcam-inputs`). Preparing a
batch does not submit a job. These snapshots are retained for review/retries;
operators can remove unused snapshots once no pending form references them.

In Docker, create `$TAMPER_HUB_WORKSPACE/studio/gradcam-inputs` as the
configured Hub user before starting the stack. Compose mounts this directory
writable in the reader at the same absolute path used by the API and worker.

The operations backend must have access to that directory and the absolute
image paths in the CSV. The Grad-CAM form fixes the prepared input selection,
preserves per-image card types, and submits one existing `/gradcam-runs` job
with `input_type: "csv"` and `limit: null` only after Generate is clicked.
A common saved threshold is prefilled; mixed or missing thresholds use the
checkpoint configuration unless the user supplies an override. Existing
Grad-CAM polling, per-image failure reporting, and downloads handle results.

Saved results shows training and legacy training runs only. Runs with associated
jobs retain job deletion; unlinked runs can delete their entire saved folder after
confirmation. `DELETE /studio-api/v1/runs/:id` rediscovers the folder, restricts it
to configured result roots, protects the roots themselves, and checks the operations
API for associated training jobs before removal. This check uses `TAMPER_API_URL`
(default `http://127.0.0.1:7501`) and forwards bearer authentication; if verification
fails, the folder is kept. Configure it to match the frontend's operations backend.

When local run-folder deletion returns `EACCES` or `EPERM`, the reader repeats
its path and associated-job checks, then retries using `docker run --rm` with
`alpine:latest` (override with `TAMPER_STUDIO_DELETE_IMAGE`). The image must already
exist locally; no image is pulled. The container has no network, a read-only root
filesystem, and only DAC_OVERRIDE/FOWNER capabilities. It mounts the run's parent
and invokes `rm` with the single validated run path as an argument, without a shell.
If Docker reports that `rm` was denied permission, the reader rechecks the path
and associated jobs. It then retries as the run directory owner with the parent
directory group and all capabilities dropped. This supports root-squashed NFS
exports where those identities have directory write access.
The reader process needs Docker CLI/daemon access on the same host and identical
host paths. Containerized readers without Docker access do not support this
fallback; read-only mount errors are deliberately not retried through Docker.

The Hub Compose deployment enables the Docker fallback in its reader image,
mounts `/var/run/docker.sock`, and adds the host socket group through
`TAMPER_DOCKER_GID` (default `984`). Docker socket access grants host-level control;
keep the reader behind the same-origin app and its configured authentication.
`TAMPER_API_URL=http://api:7501` enables associated-job checks inside Compose.
`TAMPER_STUDIO_DELETE_READONLY=1` explicitly permits the validated Docker fallback
for `EROFS` as well, so normal reader mounts can remain read-only. The helper uses
identical host paths and a locally available `alpine:latest` image.

Dataset library CSV names open a read-only, paginated image-path viewer.
The local Studio server reads these CSVs and their images through
`/studio-api/v1/dataset-csv`; CSVs and images must be inside
`TAMPER_STUDIO_IMAGE_ROOTS` (including resolved symlink targets). Relative
`image_path` values resolve from the CSV directory. Previewing does not register
a dataset or submit a job. Remote backend paths must also be mounted locally
for this viewer to read them.

The Docker reader also mounts `/mnt3` and `/mnt5` read-only for CSV image
previews, including client-issue folders and original routine-data paths.
Existing narrower writable mounts for exports and notebook files are preserved.
Set `TAMPER_STUDIO_IMAGE_ROOTS` to a colon-separated list to override image access.

### Checkpoint score distributions and FRR selection

Evaluation now places **Score distribution & threshold selection** beneath the
checkpoint/prediction selectors, above the threshold fields. Select registered
checkpoint prediction artifacts to load ground-truth genuine/tampered histograms
per card type. Ground-truth overrides also reload the chart. The chart normalizes
each class independently; its metrics and recommendation use all eligible exact
scores, not histogram bins or a paginated prediction subset.

The operations backend must include `POST /api/v1/evaluations/score-distribution`
from the matching `feat/checkpoint-score-distribution` branch. Restart the API
process after updating it. This authenticated read-only endpoint accepts
`model_id`, `prediction_artifact_ids`, and `ground_truth_dataset_ids`. It reuses
`load_predictions` for checkpoint consistency, overrides, completeness checks,
deduplication, and eligibility diagnostics, then returns sorted exact score counts
per card type. It neither creates jobs nor runs inference. The shared HTTP client
supplies bearer authentication; changing selections aborts stale requests.

Enter **Maximum acceptable FRR (%)**, preview the recommendation, and apply the
preview threshold to the evaluation form. Recommendations find the lowest
attainable threshold in [0, 1] satisfying the observed FRR budget, maximizing
empirical tamper detection. Rejection uses `score >= threshold`; tied scores move
together, and cutoffs immediately above a score retain their full floating-point
precision. Genuine scores at 1 can make a budget unattainable. Both classes are
required for recommendations; missing denominators display N/A. Small-sample
uncertainty is not modeled: calibrate on validation data and verify on held-out
test data. Applying updates only this evaluation form, not checkpoint defaults.
The existing FAR-constrained queued sweep remains available separately.

Checks: `npx playwright test tests/score-distribution.spec.ts` (all backend calls
mocked), and in the backend repository
`python -m pytest api/tests/test_score_distribution.py -q` (temporary fixtures;
no training or real inference).

Training-run score distributions are also available at the top of **Evaluation**
and in **Saved results → training run → Score distributions**. These read saved
checkpoint artifacts directly through the results reader, without registering a
model or importing inference outputs. `GET /studio-api/v1/runs/:id/score-distribution?artifact=:artifact`
streams the full selected CSV/gzip file, groups exact scores by ground-truth class
and card type, and excludes failed, invalid, unlabeled, or checkpoint/split-mismatched
rows. Selection is training run → checkpoint → Training/Validation/Test split.

Validation predictions come from `val_eval_results/predictions`, test predictions
from `eval_results/predictions`, and explicitly saved training predictions from
`train_eval_results/predictions`. The current trainer writes validation/test
predictions only; its train metrics and `dataset/train.csv` contain insufficient
information to reconstruct checkpoint scores. Missing training scores are shown
as unavailable, never substituted with test results or generated automatically.
This change does not add a training-set inference job or alter training behavior.
Rebuild/restart the reader and web containers to deploy this view.

The score explorer also supports **Score selection source → Saved model**.
Registered models are matched to the saved-checkpoint catalog by exact checkpoint
path. Selecting a model fixes the score view to that checkpoint and its training
run; switching models resets the preview. Missing matches or missing per-image
scores show an unavailable message, without falling back to another epoch or
running inference. Select **Training run** to browse other checkpoints freely.

### Durable queue storage and worker recovery

The operations backend uses `TAMPER_API_STATE_DIR` for its SQLite registry and
worker/device locks. These must live on persistent local disk, shared by the API
and its workers. In `compose.hub.yaml`, `TAMPER_HUB_STATE_DIR` defaults to
`/home/bryanchang/.local/share/tamper-hub` and is mounted at `/var/lib/tamper-hub`.
`TAMPER_API_WORKSPACE` continues to hold artifacts on `/mnt5`; moving queue state
does not change dataset or result paths. Existing deployments must migrate the
registry with all writers stopped, using SQLite backup rather than copying a live
main database. See the backend `api/README.md` for migration details.

The backend supervises worker processes and reports degraded worker health through
`/api/v1/health`. Device locks remain authoritative during recovery, including when
a task survives its worker. A healthy HTTP server alone does not mean its device
workers can consume queued jobs.

## Training runtime and explicit split folders

The Docker deployment runs the device worker pool inside
`tamper-detection-multiclass`, using its Python/model environment. In the backend
repository, `docker-compose.yml` starts `python -m api.supervisor`, which supervises
one CPU worker and one worker per visible GPU. `compose.hub.yaml` sets
`TAMPER_API_MANAGE_WORKERS=0` on the API. The worker pool handles training and the
other queued operations, keeping one shared device lock per GPU. API requests,
authentication, idempotency, log polling, and cancellation use the existing API.

Both containers mount the same host-local state directory at
`/var/lib/tamper-hub`; the registry and locks must not be placed on NFS. Use the
same `TAMPER_HUB_STATE_DIR`, `TAMPER_HUB_WORKSPACE`, and `TAMPER_HUB_USER` for both
Compose projects. Before switching worker deployments, wait for the queue to be
empty, stop the old workers, then start the model container and API. Recreate
containers after changing their mounts/environment. The model container uses the
existing model image; rebuild it when its dependencies change. Rebuild the API
when model code changes so the API and worker engine fingerprints match.

Training uses the separate `train`, `val`, and `test` CSV folders under the
`data.root_dir` in `configs/config.yaml`, currently
`/mnt5/dataset/tamper/tamper_csv/data/data_2026`. The source catalog lists every CSV
inside these split folders, including files excluded from the config. CSVs outside
the split folders are reported separately and never assigned a split implicitly.
`GET /dataset-sources?config_id=...` marks defaults from the selected template's
`data.split_csv_files`; empty/omitted lists follow the engine's automatic discovery
rules. Changing templates resets the custom defaults. Explicit checkbox edits are
preserved during polling. No source YAML or CSV files are rewritten by selection.

The form registers one collection per selected split and sends validation IDs in
`validation_dataset_ids`. Validation is required and is never generated from a
fraction of the training data. Configuration and Training runs each span the full
page width, with runs immediately below configuration and import below the runs.
The frontend remains independently runnable with `npm run dev`.

## Inference capture metadata

Inference report images expose an independent **Capture details** disclosure,
including device, lighting, channel, and field provenance. The **Metadata
breakdown** tab aggregates the entire run by each dimension; its counts open
paginated image galleries with the same metadata and outcome filters. Error
rate is `(fp + fn) / evaluated`; failed and unlabeled rows are counted separately,
and groups without evaluated rows have an N/A rate. Unknown values remain visible.

This requires the companion operations API update in `api/capture_metadata.py`
and `api/report_routes.py`; restart the API after deploying those files. The new
read-only `GET /inference-report/metadata` endpoint accepts the same run ID,
report path, or artifact ID as existing report routes. Rows include
`capture_metadata` and accept `metadata_field` and `metadata_value` filters,
applied before pagination. Existing predictions and exports are not rewritten.

Resolution prefers saved prediction fields and `metadata_json`, then the exact
image stem in the sibling `datacollector_annotation/*.json`, then exact
`ocr_path`, `ori_path`, or `image_path` matches in the category's
`index_annotation.csv`, `index_annotation_.csv`, or card-specific annotation CSV.
All annotation reads use backend allowed-root checks, including symlink checks.
Only capture fields are returned; unrelated annotation data is not exposed.
Explicit recognized path segments are the final fallback. Missing or malformed
annotations produce Unknown rather than inferred device/lighting labels.

`input_sensor` containing `websdk` maps to Web SDK; native `ios:` or
`android_version` markers map to App. A bare SDK marker remains SDK
(unspecified). OS markers do not identify a particular capture device. Field
sources are shown in the disclosure so these mappings can be audited.

For datasets stored under `/mnt5/auto-ekyc`, include that directory in
`TAMPER_API_DATA_ROOTS` and mount it in the API container if applicable. Reports
remain readable when annotations are inaccessible, but their missing fields are
Unknown. Do not broaden the allowed roots merely to resolve an unrelated path.

In Job monitor and Saved results, **Apply threshold** previews a cutoff from 0 to 1.
**Save threshold** makes that cutoff the default for the selected prediction report.
The operations API handles `PATCH /inference-report/threshold` and stores the value
in `.<prediction filename>.display-threshold.json` beside the predictions.
Successful rows with `prob_tampered >= threshold` count as tampered. Evaluation
uses saved row labels. **Restore inference thresholds** clears the override and
reloads the original decisions for each card type. File and archive downloads
contain the original inference outputs.

In a completed inference job, **Save fraud type** sets a job-wide default of
`genuine` or `tamper` for unlabeled predictions. The operations API stores it on
the inference resource. Select **Unspecified** and save to remove the default.
The report shows the active threshold and fraud type, and uses both when
calculating evaluation metrics and filtering images.

For a migrated training folder, keep a sibling symlink with the original folder name pointing to the new directory. Store that original basename in the new directory's `.tamper-hub-identity.json` as the string field `originalFolder`. The reader verifies that the symlink resolves to this run before using the original path for run and checkpoint IDs. The directory and checkpoint paths it returns use the current folder name.

Inference reports prepare category-wide Grad-CAM inputs through
`POST /inference-report/gradcam-batch` on the operations API. The endpoint uses
the report viewer's filters and writes a CSV under the API workspace's
`gradcam-inputs/` directory. The Grad-CAM form submits the batch when the user
selects Generate.

### Saved inference paths

The **Inference → Inference paths** section uses the operations API's persistent inference-path registry, shared with **Inference → Predict images**. Users can save a single image, image folder, CSV, CSV folder, or batch YAML. A CSV folder includes CSVs in its subfolders. Older browser entries offer **Save on server** for explicit migration. Deleting an entry removes its registry record.

Choose a registered model, a saved training checkpoint, or a server checkpoint path with an optional configuration file. Saved path records keep the server path, input type, default card type, crop option, and known label. Selecting a record restores its input settings. Older records without a card type use the fallback in the multi-path runner. Check any combination of saved files and folders. The Run button queues one direct inference job per checked path with the selected checkpoint and configuration. Rows use the normal CSV card-type resolution and per-card checkpoint thresholds. An explicit threshold override applies to every checked path. The selected compute device applies to every checked path and defaults to CPU. A failed submission stays selected for retry.

### Codex workspace

The Codex page sends explicit questions to a dedicated gateway. Nginx routes
`/studio-api/v1/codex/` to the gateway on the Hub network. The Vite dev server
proxies the same path to localhost port 7503. The rest of the Hub can run
independently. Connect through HTTPS or the localhost SSH forward to use the page.

The gateway runs Codex CLI in non-interactive mode with a separate service login.
A Unix socket connects its MCP client to the workspace container. That container
has networking disabled, read-only mounts of the Hub workspace and checkpoint
folders, and temporary storage for analysis. The gateway receives only the data
returned by the tools. Data excerpts used in a question can be sent to the
configured Codex account. Responses are displayed in the requesting browser.

On the Docker host, provision the runner once from this repository:

```bash
export HUB_CODEX_STATE="$HOME/.local/share/tamper-hub-codex"
export HUB_CODEX_BIN="$HOME/.codex/packages/standalone/current/bin"
umask 077
mkdir -p "$HUB_CODEX_STATE"/{link,login,skills}
test -s "$HUB_CODEX_STATE/token" || openssl rand -hex 32 > "$HUB_CODEX_STATE/token"
docker compose -f docker/compose.codex.yaml up -d --build --wait
docker compose -f docker/compose.codex.yaml exec codex-gateway codex login --device-auth
```

Use a dedicated Codex account. For API-key authentication, pipe the dedicated
key to `codex login --with-api-key` inside the gateway. Keep model credentials
on the server. Copy the **workspace access token** from `$HUB_CODEX_STATE/token`
into the Codex page. It authorizes access to both mounted data folders and use
of that service account. The page keeps the token in component memory. Rebuild
the Hub web service to install the page and Nginx route. This setup uses the
existing `tamper-hub_default` network and the standalone Codex CLI 0.177.1.
Set `TAMPER_HUB_USER` to the owner UID:GID of the private state directory on
other hosts. The worker must also have read access to the mounted data.

**Analysis skills.** The bundled `summarize-predictions` skill counts prediction
rows and card types from CSV or gzip CSV files. Install another trusted analysis
skill by copying its directory into `$HUB_CODEX_STATE/skills/`, then reconnect
the page. Each directory contains a `SKILL.md` and optionally Python helpers
under `scripts/`. For example, copy the backend’s
`.agents/skills/ml-rank-epochs` directory for saved-epoch ranking. Include the
run folder and FRR cap in that question. The skill receives the directory and
text tools plus access to its own Python helpers. Helpers run in a temporary
session directory with a 90-second limit. Support for a skill depends on the
analysis container having its required libraries and data. Reports in temporary
storage last for the request. The gateway accepts one active request and returns
the final answer within five minutes. Each request starts a fresh session.

[Codex non-interactive runs](https://developers.openai.com/codex/noninteractive/)
and [Codex skills](https://developers.openai.com/codex/skills/) describe the CLI
and skill file conventions.
