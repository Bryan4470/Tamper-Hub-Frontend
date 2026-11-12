# Model comparison enhancement proposal

Status: **First-release workspace implemented; later phases remain proposed**

Prepared: 9 October 2026

Scope: Tamper Hub frontend and its existing Python operations API

## Implementation update

The current release implements the saved library, inference/evaluation evidence
selection, preflight, persisted policies and snapshots, per-CSV/card metrics,
image disagreements, notes, duplication, and comparison deletion. See
[development notes](development.md#saved-comparison-workspace) for API/storage
details and explicit first-release boundaries. This proposal still describes the
broader target; verified provenance, multi-job evidence bundles, background
preflight, advanced exports, and the later threshold/automation phases are not
claimed as delivered.

## Recommendation

Replace the current two comparison panels with **one saved comparison workspace**.
Start with a baseline checkpoint and candidate checkpoints, attach their evaluation
or inference evidence, then answer three questions:

1. Are these results comparable on the same samples and evaluation conditions?
2. Which model improves tamper detection and genuine acceptance, overall and for each CSV?
3. Which exact images improve, regress, or fail to process?

The central view should be a **dataset-by-model comparison matrix**, supported by
an image disagreement viewer. More aggregate charts alone would not address the
main gap: understanding why one model is preferable and where it gets worse.

Example intended workflow: compare an epoch 28 checkpoint with epoch 36 against
the same production CSVs, inspect changes in FP/FN per month and card type, open
the affected images, and save a review conclusion with links back to both jobs.
This example describes the desired workflow, not a conclusion about those models.

## 1. What exists today

The following findings are based on the current source files, not a visual audit
of the running comparison page.

| Existing capability         | Current behavior                                                                                                                  | Main limitation                                                                                                             |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Saved checkpoint comparison | Select baseline and candidates from training runs; choose Validation or Test; show saved metrics and percentage-point differences | Local component state; not a saved comparison. Dataset membership and thresholds are explicitly unverified                  |
| Evaluation comparison       | Queue a comparison using successful evaluation records, a ranking metric, coverage policy, and threshold policy                   | Separate setup flow; users must already have evaluation records                                                             |
| Compatibility checks        | Backend checks sample coverage, thresholds, and shared label/card/version metadata                                                | Not surfaced as an actionable preflight before submission; checks do not establish all preprocessing or artifact provenance |
| Saved comparison report     | Shows coverage, FAR, FRR, FRR change, F2, and ranking                                                                             | Limited per-dataset and sample-level investigation; delta column stays FRR regardless of chosen ranking metric              |
| Inference reports           | Per-CSV metrics, prediction rows, errors, configuration/checkpoint provenance, images                                             | Useful evidence is outside comparison                                                                                       |
| Epoch details               | Per-CSV metrics, confusion counts, predictions, and image inspection                                                              | Useful components exist but are not integrated into comparison                                                              |
| Registered checkpoints      | Names, paths, configuration, and manually linked jobs                                                                             | A manual link is organizational metadata; it does not prove that a job used that checkpoint                                 |
| Notebook                    | Items, attachments, and job links                                                                                                 | Can hold review notes, but has no first-class comparison reference                                                          |

A useful detail in the current backend: strict comparison checks that models have
matching expected sets and matching eligible sets. It can still compare when all
models fail on the same samples. The new UI must therefore show processing
failures even when matching-coverage checks pass.

Source entry points:

- [Comparison page](../src/pages/ComparisonPage.tsx)
- [Saved checkpoint comparison](../src/features/comparison/components/CheckpointComparison.tsx)
- [Evaluation comparison setup](../src/features/comparison/components/ComparisonForm.tsx)
- [Comparison result rendering](../src/features/comparison/components/ComparisonResults.tsx)
- [Shared evaluation engine](../../face-tamper-multiclass/src/evaluation.py)
- [Prediction loading and validation](../../face-tamper-multiclass/api/metrics.py)
- [Comparison request schema](../../face-tamper-multiclass/api/schemas.py)
- [Analysis worker](../../face-tamper-multiclass/api/tasks.py)

## 2. Proposed user experience

### A. Comparison library

Make the initial page a list of saved comparisons with a **New comparison** button.
Each entry shows its name, baseline, number of candidates, split, last computed
revision, and evidence state. Users can reopen, rename, duplicate, or delete a
comparison record. Deleting a comparison must not delete source jobs or models.

Keep drafts visible separately from completed results. Editing a completed setup
creates a new draft revision; it must not silently change an old report.

### B. New comparison setup

Use one modal or focused setup view with four sections:

1. **Name and purpose:** model selection on validation data, final assessment on
   held-out test data, or exploratory review of production results.
2. **Models:** choose a baseline and add candidates from registered checkpoints
   or saved training checkpoints. Show run name, checkpoint/epoch, card types,
   and a copyable checkpoint path. Start with up to five candidates in the UI;
   the current API already permits 30, so this is a readability default rather
   than a proposed reduction of the backend limit.
3. **Evidence:** choose successful evaluations or inference jobs for each model.
   Show checkpoint-linked jobs first, plus a Browse all option. Verify the actual
   checkpoint/configuration recorded by the job before accepting the association.
   One model may need several jobs to cover the chosen datasets.
4. **Comparison policy:** evaluation split, coverage mode, threshold mode, and
   the acceptance criteria described below.

Selecting a checkpoint alone is not enough for a verified comparison. The UI
should say whether it has saved aggregate metrics, usable prediction rows, or
no evaluation evidence.

Do not launch GPU inference when the page opens or the user changes selections.
Offer a separate **Run missing evaluations** action with an explicit summary of
models, inputs, device, and expected jobs. This orchestration belongs in a later
phase; the first release should reuse existing predictions.

### C. Preflight before Compare

Show a compact evidence report with concrete actions:

| Check               | Example message                             | Action                                                           |
| ------------------- | ------------------------------------------- | ---------------------------------------------------------------- |
| Dataset membership  | Candidate is missing 1,200 expected samples | Choose another job or explicitly compare common samples          |
| Processing coverage | Candidate has 56 failed images              | Inspect failures; keep them in the coverage report               |
| Ground truth        | 12 shared samples have different labels     | Choose an authoritative label snapshot and recompute             |
| Card type           | Front and back results are mixed            | Compare separately by card type                                  |
| Thresholds          | Different thresholds were used              | Choose the intended threshold mode                               |
| Preprocessing       | Crop/segmentation settings differ           | Decide whether this is a model-only or whole-pipeline comparison |
| Provenance          | Legacy summary has no sample identities     | Allow descriptive summary view only                              |

Proposed evidence states:

- **Verified:** required sample and provenance checks pass for the declared scope.
- **Common samples only:** verified alignment on an explicitly selected intersection;
  exclusions remain visible and prevent a blanket full-dataset recommendation.
- **Summary only:** metrics can be viewed, but no verified winner or image pairing.
- **Blocked:** conflicting labels, ambiguous identities, or unusable inputs require resolution.

### D. Opened comparison workspace

Use one header containing the name, baseline, candidates, split, coverage, and
threshold policy. Below it, use these tabs:

| Tab                 | Content                                                                               |
| ------------------- | ------------------------------------------------------------------------------------- |
| Summary             | Acceptance checks, paired metrics, deltas, failures, and a concise tradeoff statement |
| Dataset comparison  | CSV-by-model matrix, card-type filters, raw counts, and drilldowns                    |
| Changed predictions | Images corrected or newly misclassified versus the baseline                           |
| Thresholds          | Operating points, FAR/FRR curves, and validation-derived threshold selection          |
| Evidence & notes    | Source jobs, hashes, settings, exclusions, reviewer notes, and export                 |

Do not show every metric and every chart at once. Keep the baseline column fixed
and allow users to select metric groups, following the current epoch-details pattern.

## 3. Dataset-by-model matrix

Rows represent a stable dataset snapshot and card type. Display readable CSV
names, with full source paths available on hover or copy. Equal filenames alone
must not merge two datasets.

Columns represent the baseline and each candidate. Provide these metric groups:

- **Operational:** FAR, FRR, missed tampering (FN), false alarms (FP).
- **Confusion counts:** TP, TN, FP, FN.
- **Coverage:** expected, scored, labeled/evaluated, failed, missing, and excluded.
- **Other metrics:** F1, F2, precision, recall, ROC AUC, accuracy.

Show rate differences as percentage points and count differences as integers.
Use words or arrows as well as color. A lower FAR/FRR is favorable; a higher
recall/F-score is favorable. Missing data is N/A, never a green zero.

Clicking an FP/FN cell opens the matching images. Clicking a delta opens images
that explain that change. Filters should include card type, source CSV, date or
source metadata when available, and tamper type when supplied by the dataset.

Always distinguish:

- **Original result:** that model's full saved evaluation.
- **Comparison result:** recomputed on the declared common cohort.

Default overall metrics to pooled confusion counts over unique samples; do not
average CSV percentages. Optional equal-dataset averages must be explicitly
labeled and show their weighting. A sample present in several CSVs may appear in
several CSV rows, but is counted once in the overall unique-sample result.

## 4. Image disagreement review

For each candidate versus the baseline, provide filters for:

- Baseline wrong, candidate correct.
- Baseline correct, candidate wrong.
- Both wrong.
- Both correct, with changed scores available on request.
- Processing failed or missing for either model.

Split classification changes by genuine versus tampered ground truth. For example,
a newly missed tamper is TP → FN; a corrected false alarm is FP → TN. A changed
score without a changed decision is not automatically an improvement.

Display the source image, verified label, source CSV, each model's tamper score,
threshold, prediction, and error. If preprocessing differs, show the actual input
or crop for each pipeline where available. Missing files get an explicit unavailable
state, not a substituted image from a similarly named path.

Reuse the existing image/report access mechanisms. Link to existing Grad-CAM
results when the checkpoint and sample match. Generating new Grad-CAM work must
remain an explicit action and is not needed for the first release.

## 5. Ranking and threshold policy

### Recommended default

Make acceptance criteria explicit before sorting. For example:

> Among candidates meeting the chosen FAR limit and coverage requirements, prefer
> lower FRR, while checking regressions on required datasets and card types.

Read the initial FAR limit from configuration where available, display it, and
save any user override. Do not silently impose one universal limit on every run.
If no candidate qualifies, show **No candidate meets the criteria**. Do not award
a winner based only on accuracy. Ties should remain ties unless a saved secondary
criterion distinguishes them.

Preserve Tamper Hub's definitions: tampered is the positive class;
FAR = FN / (TP + FN), FRR = FP / (TN + FP).

A genuine-only CSV cannot establish FAR or tamper recall. A tamper-only CSV cannot
establish FRR. ROC AUC needs both classes. Zero observed misses on a tiny tamper
sample must not be presented as proof of production reliability. Show denominators
beside rates; uncertainty intervals can follow in a later validated phase.

### Threshold modes

1. **As run:** keep each evaluation's thresholds. Label this a comparison of the
   deployed operating points, rather than implying identical settings.
2. **Common threshold:** recompute all models at the same per-card threshold map
   when genuine tamper-probability scores are available. Equal numeric thresholds
   do not prove equal score calibration; make this an explicit experiment mode.
3. **Target FAR:** select each model's operating point using a designated validation
   cohort, freeze the thresholds, and assess them on a separate test cohort.

Never tune thresholds on the same held-out test rows used for the final report.
If a test cohort is reused for exploration, label the result exploratory. Legacy
confidence values must not be assumed to be tamper probabilities.

## 6. Data alignment and failure handling

Build on the current evaluation engine, but add a normalization/manifest layer.
The existing `sample_id` is derived from a path, with lexical and resolved-path
variants in different flows. It is not an image-content hash. Moving a file or
using a different mount can break alignment; reusing a path for new content can
also produce misleading matches.

For verified comparisons:

- Prefer a canonical dataset sample ID tied to a versioned manifest; retain
  original IDs and paths for traceability.
- Verify image content or a trusted immutable dataset snapshot where needed.
  Path normalization alone is not sufficient evidence of identical inputs.
- Preserve source-to-canonical mappings. Reject conflicting duplicate scores or
  labels. Do not join images using only their basename.
- Compare the same card type and compatible labels. Unknown provenance is
  reported as unknown, not implicitly compatible.
- Allow known preprocessing differences only in an explicitly named pipeline
  comparison; a model-only comparison requires controlled input preparation.

Use a global common cohort for a multi-model ranking. Pairwise image inspection
may use a larger baseline/candidate intersection, but must display its different
sample count and must not overwrite leaderboard metrics.

Keep operational failures outside TP/TN/FP/FN unless an explicit operational policy
maps failures to a decision. Report success rate and failures against the full
expected cohort so intersection filtering cannot hide a weak pipeline.

## 7. Proposed implementation

### Storage

Use the existing SQLite registry for comparison records, with artifact files for
large tables and images. Do not put comparison truth into browser local storage
or notebook JSON.

Store:

- Comparison ID, name, baseline, candidates, purpose, and immutable result revision.
- Source evaluation/job/artifact IDs and their hashes or versions.
- Checkpoint identity and hashes, configuration/preprocessing identity, and source paths.
- Dataset/label manifests, sample mapping, inclusion/exclusion reasons, and cohort hash.
- Threshold maps, how they were chosen, ranking constraints, and engine version.
- Summary, grouped-metric, aligned-sample, and disagreement artifact references.
- Optional reviewer notes and notebook references.

Names can change; IDs and hashes define the computed result. Persist enough
normalized evidence to reproduce the report without rereading mutable CSVs.
Use independent immutable snapshots, not hard links to files a source job can edit.
Retain existing deletion behavior for source jobs, but show dependent comparisons
before confirmation. Stored summaries can remain readable; unavailable original
images or drilldowns must be marked clearly. A comparison export should include
its manifest and numeric evidence, not claim to contain images it does not include.

### API changes — proposed, not existing

| Endpoint or extension            | Purpose                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `GET /comparison-sources`        | Paginated discovery of checkpoints, evaluations, and inference evidence         |
| `POST /comparisons/preflight`    | Validate sources and explain compatibility without launching inference          |
| Extend `POST /comparisons`       | Accept normalized source references and a versioned policy; queue computation   |
| Extend `GET /comparisons/{id}`   | Summary, evidence state, active/result revisions, and artifact references       |
| `GET /comparisons/{id}/datasets` | Paginated grouped metrics and candidate deltas                                  |
| `GET /comparisons/{id}/samples`  | Filtered disagreement rows and processing failures                              |
| `GET /comparisons/{id}/image`    | Authorized image retrieval by stored sample reference                           |
| `PATCH /comparisons/{id}`        | Name and review-note edits without rewriting computed evidence                  |
| Comparison export                | Manifest, summary CSV, per-CSV metrics, changed-sample CSV, and readable report |

Keep the current evaluation-ID request compatible. Normalize supported inference
artifacts into evaluation evidence through an adapter; do not implement a second
set of metric formulas in React or the Node saved-results reader.

Retain bearer authentication, allowed-path checks, request idempotency, and worker
cancellation. Cache normalized evidence by artifact hash plus normalization version.
Compute joins and metrics in the Python worker; use paginated server-side filtering
and lazy thumbnails in the browser. Preflight should queue a CPU validation task
for large inputs instead of tying up an HTTP request indefinitely.

### Frontend structure

Continue using `src/pages/ComparisonPage.tsx` for composition and place workflow
components under `src/features/comparison/components/`:

- `ComparisonLibrary`, `ComparisonSetup`, `ComparisonSourcePicker`.
- `ComparisonPreflight`, `ComparisonSummary`, `ComparisonDatasetMatrix`.
- `ComparisonDisagreements`, `ComparisonThresholds`, `ComparisonEvidence`.

Use typed comparison response models and shared endpoint/client helpers. Reuse
existing metric explanations, CSV display-name formatting, image viewers, report
downloads, job navigation, and dropdown selection patterns. Extract reusable
pieces from the existing image viewers where their data contracts permit it.

## 8. Delivery phases

| Phase                                 | Deliverable                                                                                              | Release gate                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1 — Unified saved workspace           | One setup and library, source adapters, preflight, persisted policy, full confusion counts and coverage  | Existing evaluation requests remain compatible; summary-only evidence cannot receive a verified winner |
| 2 — Dataset and image investigation   | Per-CSV/card matrix, deltas, exclusions, paginated disagreement viewer                                   | Every count and image drilldown reconciles to the same declared cohort                                 |
| 3 — Operating-point decisions         | Common thresholds, validation-derived target-FAR mode, per-dataset acceptance checks, reviewed export    | Thresholds remain frozen for test assessment and provenance survives reload                            |
| 4 — Automation and review integration | Explicit missing-evaluation jobs, linked Grad-CAM, notebook comparison references, uncertainty reporting | No implicit GPU work; dependency, cancellation, and retention behavior tested                          |

**Recommended first release: phases 1 and 2.** This delivers the main improvement
without making automated inference or threshold optimization a prerequisite.

## 9. Acceptance criteria

- A user can choose a baseline and at least two candidates, save the comparison,
  refresh, and reopen the same evidence and policy.
- Existing checkpoint summaries remain accessible in clearly labeled summary-only mode.
- A compatible saved inference job can be reused without rerunning the model.
- Checkpoint-linked jobs with conflicting actual provenance are rejected as evidence.
- Full sample counts, failures, exclusions, TP/TN/FP/FN, FAR and FRR are visible.
- CSV/card drilldowns reconcile with their declared cohort and unique-sample totals.
- Missing, single-class, and conflicting-label cases cannot produce misleading zeroes or winners.
- Clicking a regression count shows the images responsible for that regression.
- Coverage and threshold changes create a new result revision; old exports remain interpretable.
- Large sample tables are paginated and images load on demand.
- Missing/deleted source jobs and images degrade gracefully without silently recomputing history.
- API tests cover cohort alignment, duplicates, policy compatibility, metric correctness,
  concurrent edits, source deletion, and authorization. Browser tests mock the backend
  and cover setup, preflight, matrix drilldown, image navigation, and reopening results.

## 10. Decisions for review

Suggested defaults are provided so implementation can begin after the scope is accepted:

1. **Scope:** phases 1 and 2 first; threshold optimization and orchestration later.
2. **Default decision rule:** satisfy configured FAR and coverage criteria, then
   compare FRR with dataset/card regression checks.
3. **Evidence entry:** registered checkpoints and saved training checkpoints,
   with evaluation/inference jobs attached explicitly.
4. **Primary view:** dataset-by-model matrix; overall summary above it.
5. **Missing evidence:** retain descriptive comparison, but require verified row-level
   evidence for ranking and image disagreements.
6. **Persistence:** comparison metadata in SQLite; reproducible evidence in artifacts.

The outcome should be a page that explains a decision: **what improved, what got
worse, on which datasets and images, under which thresholds, and with what evidence.**
