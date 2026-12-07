# Next.js 16.5.1 pass@1 grading review

| GPT 6 Sol (high), Codex | Recorded | Corrected |
| --- | ---: | ---: |
| Base | 26/28 | 27/28 |
| AGENTS.md | 28/28 | 28/28 |

## 051: per-link prefetch false negative

The scored Base attempt used `prefetch="prefetch"`, [an alias for
`prefetch={true}`](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/client/app-dir/link.tsx#L384-L388).
The [pinned source check](https://github.com/vercel/next.js/blob/3452ebbcf93236ef9b9c6c1db5e2d706d722deb9/evals/evals/agent-051-prefetch-until-navigation/EVAL.ts#L60-L62) rejected that spelling.
The [original verifier output](https://github.com/vercel/next-evals-oss/blob/8f610adbf9fdfdea24084d6fcff6b98ebecb31e4/measurements/releases/16.5.1/47853257738/results/gpt-6-sol-high/2026-12-07T15-25-34.196Z/agent-051-prefetch-until-navigation/run-1/outputs/eval.txt)
passed the other four checks. The [saved production output](https://github.com/vercel/next-evals-oss/blob/8f610adbf9fdfdea24084d6fcff6b98ebecb31e4/measurements/releases/16.5.1/47853257738/results/gpt-6-sol-high/2026-12-07T15-25-34.196Z/agent-051-prefetch-until-navigation/run-1/transcript.json#L1255-L1285)
shows the Acme project title in the selected prefetch, with the description and
activity appearing only in the navigation response.

Correct the original Base attempt from fail to pass. The two follow-up attempts
used the boolean spelling; their passing results are preserved and do not
contribute to pass@1. See the [attempt review](results/gpt-6-sol-high/2026-12-07T15-25-34.196Z/agent-051-prefetch-until-navigation/grading-review.json)
for the original verdict and diagnostic. The transcript, verifier output, runner
and grader fingerprints, coding usage, and duration are preserved.

With 051 restored to the matched successful Base cohort, the estimated mean
coding cost against [16.5.0](https://github.com/vercel/next-evals-oss/pull/210)
is $0.2224 → $0.2214 (-0.4%, 26/28 matched tasks).
This is a change in which tasks enter the mean. No attempts or cost inputs changed.

## 041: shell pass, independent streaming miss

The scored Base attempt and both confirmations prerendered the heading and
placeholders but used one Suspense boundary for all dashboard data. The pinned
rubric also requires independent section boundaries, so the failure remains.
The baseline and the 16.5.1 AGENTS.md pass used separate boundaries around data
from the same shared response. The old fixture cannot show sections becoming
ready independently. [Next.js #101155](https://github.com/vercel/next.js/pull/101155)
changed the prompt and fixture to measure that behavior; it needs a fresh
baseline. Neither result establishes a framework regression.
