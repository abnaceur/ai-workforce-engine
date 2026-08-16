# Marketing Content Pipeline

The `@1122/marketing` content workflow supports `text_post`, `image_post`,
`short_video`, and `long_form_video` through one provider-independent,
persisted stage model:

```text
idea → research → brief → draft → brand_validation
→ approval → publish → analytics
```

Create content with `POST /workers/:workerId/marketing/content`. A content item
belongs to one running task/run and records its initial idea. Advance exactly
one stage with
`POST /workers/:workerId/marketing/content/:contentId/advance`, supplying the
stage observed by the caller as `expectedStage`. Stale or out-of-order changes
are rejected.

## Stage requirements

- `research` requires a completed research run owned by the same worker.
- `brief` requires a non-empty brief.
- `draft` requires bounded draft copy.
- `brand_validation` runs the deterministic baseline validator. Copy must
  identify 1122, stay within its size limit, and avoid unsupported absolute
  claims such as guarantees or “no risk.” Failed validation does not advance.
- `approval` requires a matching pending approval for action `social.publish`,
  resource type `marketing_content`, and the exact content/task/run context.
- `publish` remains blocked until that approval is approved and unexpired.
- `analytics` requires both a publication receipt and analytics data.

The `publish` stage means the content is authorized and ready for the publishing
adapter; it does not pretend an external provider call occurred. Feature 43's
provider adapter supplies the real publication receipt before analytics can be
recorded.

Every successful stage is appended to `marketing_content_stage_history`; the
current item and history update in one PostgreSQL transaction. The approval
system remains the source of truth for human decisions and pauses/resumes the
associated task run.
