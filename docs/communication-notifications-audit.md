# Communication & Notifications — Phase 1 Audit and Proposal

**Status: AUDIT + PROPOSAL ONLY.** No migrations were created or applied,
no code was changed, and no external accounts/services were touched for
this document. Implementation waits for explicit approval (and, in
sequencing, for the DMS migrations 00006/00007 to be pushed first).

Evidence: codebase inspection + read-only hosted-database queries
(2026-12-18), continuing `docs/comprehensive-staff-document-audit.md`.

> **Status update (2026-12-23):** This is the original baseline proposal,
> not a current deployment report. Migrations 00008 and 00011 now exist in
> the repository for in-app notification preferences and delivery tracking.
> A first-party website-message slice is being added in local migration
> 00012 with `/communications`, `/communications/new`, and message-detail
> routes. It uses separate message/recipient tables and notification links;
> it does not turn RCA Connect into a messaging service. Browser Realtime is
> now subscribed for each user's notifications. None of these local changes
> have been pushed to a hosted database. The linked Supabase migration state
> could not be queried from this workspace, and the historical approval gate
> must be confirmed before any production migration.

The original inventory below describes the 2026-12-18 baseline. Current
implementation gaps remain: external push/email/WhatsApp/SMS providers,
provider webhooks and workers, communication settings/templates, scheduling,
attachments, and full RCA Connect conversations are not delivered by the
local website-message slice. Provider channels remain inactive.

## 1. What exists today

| Capability | Current state (evidence) |
| --- | --- |
| In-app notifications | `notifications` table (user, type enum, title, body ≤2000, link, read_at) with unread index. Web `/notifications` page (filter unread, mark-all-read) + topbar/sidebar badges (count query per request in the authed layout); mobile Alerts tab. |
| Event producers | DB triggers fan out announcements (all/department), task assignment/status changes, inventory low-stock, maintenance updates (00001). Server actions insert notifications for DMS submit/step/sign/issue/revoke (00006 era code, pending push). |
| Realtime | `notifications`, `tasks`, `announcements` are in the `supabase_realtime` publication — but **nothing subscribes** (zero `postgres_changes`/`.channel(` usage in web components). Badge counts refresh on navigation only. |
| Announcements | Table + publish page + trigger fan-out. No priority, expiry, attachments, or acknowledgement. |
| Email | Only Supabase Auth built-in mail (password reset / invites implicit). No transactional provider code, no templates, no delivery tracking anywhere in the repo. |
| Push | None. No `expo-notifications`/Firebase in mobile deps, no web service worker in `public/`, no device-token storage. |
| WhatsApp / SMS | None. No provider code, no consent/opt-in fields on profiles. |
| Internal messaging | None. No conversation/message tables, routes, or UI. |
| Preferences | None. Settings page has no notification controls; every generated notification is in-app mandatory. |
| Edge Functions | `supabase/functions/` contains only a README — no deployed functions. |
| Admin monitoring | None (no delivery ledger exists to monitor). |

## 2. Gaps vs the new requirement

1. **No event engine**: producers write `notifications` rows ad-hoc from
   triggers/actions. There is no priority model, no idempotency key
   (duplicates possible on retries), no recipient-resolution rules beyond
   each producer's hard-coded SQL, and no delivery ledger
   (created/queued/sent/delivered/failed/read distinction beyond `read_at`).
2. **Single channel**: in-app only. No push, email, WhatsApp, or SMS;
   no templates, retries, quiet hours, escalation, or admin configuration.
3. **No preferences**: users cannot opt out of non-mandatory types;
   mandatory security/operational mail cannot be distinguished.
4. **No RCA Connect**: no direct/group/channel messaging, no read
   receipts, no message attachments, no moderation tooling.
5. **Announcements** lack priority/expiry/acknowledgement/attachments.
6. **No realtime UX**: badges/lists are stale until next navigation.

## 3. Proposed architecture

```
Event (trigger or server action)
  └─► notify_users(recipients[], type, priority, title, body, link, source_event_id)
        ├─► notifications row (in-app inbox; idempotent on source_event_id)
        ├─► notification_deliveries rows per enabled channel
        │     (in_app = delivered immediately; others queued)
        └─► pg_cron (1 min) ─► Edge Function `dispatch-notifications`
              ├─► in-app: n/a (already delivered) + Realtime postgres_changes
              ├─► push: FCM (Android/Web) / APNs via FCM — device_tokens table
              ├─► email: provider API (template-rendered, branded)
              ├─► WhatsApp: Cloud API templates (consent-gated, 24h rules)
              └─► SMS: provider adapter (critical only, Phase 5)
        Delivery webhook/receipt handlers update delivery rows;
        failures retry with bounded backoff (max attempts from config).
```

Key choices:

- **Outbox-in-DB**: producers stay transactional (a failed email never
  rolls back the business operation — spec §8). One `notifyUsers()` server
  helper + one trigger helper (`enqueue_deliveries()`) create delivery
  rows by reading the recipient's preferences and the admin channel config.
  DB triggers that fan out today keep writing `notifications`; a trigger
  on `notifications` enqueues deliveries, so old producers gain channels
  without rewrites.
- **Workers**: Supabase Edge Functions (Deno) hold all provider secrets as
  function env secrets; pg_cron schedules dispatch every minute;
  `database webhooks` are *not* used for third-party calls inside
  transactions. Idempotency: unique `(notification_id, channel, target)`.
- **Realtime**: subscribe to `postgres_changes` on `notifications`
  (already published) for the bell badge + list; conversations subscribe
  per conversation id. RLS already scopes rows per user.

## 4. Database design (proposed, additive migration 00008+)

```text
notifications            (exists) + priority, source_event_id, entity_type, entity_id
notification_preferences user_id × event_key → channels jsonb, enabled, quiet_hours jsonb
notification_templates   event_key × channel → subject/body (admin-editable, versioned)
notification_deliveries  notification_id, channel, target, status
                         (queued/sent/delivered/failed/skipped), attempts,
                         last_error, provider_message_id, next_retry_at, sent_at
user_device_tokens       user_id, platform (android/ios/web), token unique, last_seen_at
notification_channel_config  channel unique, enabled, config jsonb (NON-secret settings only)
conversations            kind (direct|group|channel), department_id (unique for channels),
                         title, created_by, timestamps
conversation_members     conversation_id × user_id, role (admin|member), last_read_at, joined_at
messages                 conversation_id, sender_id, body ≤4000, reply_to_id,
                         edited_at, deleted_at (soft), reported_at/by
message_reads            derived from conversation_members.last_read_at (no per-msg rows in v1)
message_attachments      message_id, storage_path, file_name, mime, size
announcement_acknowledgements  announcement_id × user_id, acknowledged_at
```

Extensions to existing tables: `notifications.priority` (CHECK
low/normal/high/critical, default by type in the enqueue trigger),
`notifications.source_event_id` + partial unique index for idempotency,
`announcements.priority/expiry_date` (nullable, additive),
`profiles.whatsapp_opt_in` + `whatsapp_phone` (consent recorded with
timestamp — separate consent columns, not buried in metadata).

Storage: new private bucket `message-attachments` (10 MB, pdf/jpg/png),
path `<conversation_id>/<file>`, policies via a `can_access_conversation`
SECURITY DEFINER helper (same pattern as `can_read_document`).

## 5. Notification event matrix (proposed defaults)

| Event | Recipients | Priority | Default channels |
| --- | --- | --- | --- |
| Task assigned / deadline soon / overdue | assignees | normal/high (overdue=high) | in-app, push |
| Task completed / approved / rejected | creator (+assignees) | normal | in-app |
| Document submitted / review required | unlocked step assignees | normal | in-app, push, email(approval req.) |
| Document changes requested / rejected | author | normal | in-app, email |
| Signature required | signer assignees | high | in-app, push, email, WhatsApp (opt-in) |
| Document fully signed / issued | author + subject (if any) | normal | in-app, email |
| Document revoked | author + signers | high | in-app, email |
| Staff profile created / password reset (security) | the member | high (reset=critical) | in-app, email (mandatory) |
| Staff document verified | member + uploader | normal | in-app |
| Correction submitted / reviewed | reviewers / member | normal | in-app |
| Inventory low stock | inventory managers + department heads | high | in-app, push, WhatsApp (opt-in) |
| Maintenance submitted/updated | assignees + requester | normal/high(critical severity) | in-app, push |
| Announcement published | audience | per announcement priority | in-app (+ack flow), email if high |
| New internal message | conversation members (except sender) | normal | in-app, push |

Mandatory (non-disableable): password/security, revocation, overdue
escalations. Everything else is preference-controlled per event type.

## 6. Admin permissions matrix (proposed codes)

| Code | Capability | Default grant |
| --- | --- | --- |
| `notifications.configure` | Channel config, templates, event→channel routing, retries/escalation rules | super_admin |
| `notifications.monitor` | Communication dashboard, delivery logs, retry-now | super_admin (+ association_management read-only dashboard) |
| `notifications.announce` | Publish priority announcements requiring acknowledgement | super_admin, association_management |
| `messaging.moderate` | Remove messages, manage groups/channels membership | super_admin |

User preferences are self-service RLS (own rows only); mandatory types
ignore opt-outs server-side.

## 7. Internal messaging access model (RCA Connect)

- **Direct**: exactly two members; created on first message; findable by
  staff search (directory users only, both must be active).
- **Groups**: creator + invitees; group admins manage membership;
  membership changes audit-logged.
- **Department channels**: one per department (`department_id` unique),
  auto-includes current department members at read time (membership =
  `profiles.department_id` OR explicit member row for cross-posting);
  posting gated by `department.view`+membership.
- **Messages**: text ≤4000, reply threading via `reply_to_id`, edit own
  within policy window (track `edited_at`), soft-delete (sender or group
  admin/moderator; row retained with `deleted_at` for audit), attachments
  from the private bucket, read state via member `last_read_at`.
- **Not official**: chat never creates approvals/signatures (explicit UI
  copy + no action hooks); official acts stay in DMS workflows.
- Rate limit: trigger caps 60 messages/min/user (abuse brake, documented).
- Realtime: `postgres_changes` on `messages` filtered by conversation;
  RLS ensures non-members receive nothing.

## 8. External providers & cost considerations (verify at procurement)

| Channel | Proposed provider | Notes |
| --- | --- | --- |
| Push | Firebase Cloud Messaging (free tier) | One Firebase project; tokens stored server-side; web push via VAPID + service worker; deep links `rca://…` / web paths. |
| Email | Transactional API with templates + webhooks (e.g. Resend-class service) | Free tiers exist but are capped — confirm current pricing/limits at signup. Branded domain (SPF/DKIM/DMARC) required for deliverability. |
| WhatsApp | Meta WhatsApp Business Cloud API (official) | Per-conversation pricing by category/country; marketing/utility templates need approval; 24-hour customer-care window rules; opt-in consent mandatory. **No unofficial automation.** |
| SMS | Provider-agnostic adapter (shortlist at procurement: providers operating in Rwanda, e.g. Africa's Talking / Twilio) | Per-message local rates vary — quote before enabling; critical-alerts only. |

No provider is contacted, priced, or signed up for during audit/design.
All credentials live in Edge Function secrets; DB config rows hold only
non-secret settings (from-address, template IDs, phone-number IDs).

## 9. Security & privacy assessment

- RLS everywhere; conversation access via SECURITY DEFINER helper to avoid
  policy recursion (established pattern in this codebase).
- Notification bodies in push/email/WhatsApp/SMS carry **titles/links
  only** for confidential items (no document contents, no personal data);
  deep links land behind authenticated RLS.
- Secrets never in frontend/mobile/DB config; Edge Functions use the
  service-role key internally and re-check actor authority per action.
- Audit: existing `audit_row_change` triggers extended to preferences,
  templates, channel config, deliveries and moderation actions; delivery
  ledger is append-only for admins (updates only via worker transitions).
- Retention: deliveries/read states pruned by a scheduled job (policy to
  confirm with management); soft-deleted messages retained per audit needs.

## 10. Phased implementation plan

1. **Phase C1 (in-app engine)**: migration — notification columns
   (priority, idempotency), preferences, templates, deliveries +
   enqueue trigger, realtime subscriptions (bell/list), preferences UI,
   admin retry. No external providers.
2. **Phase C2 (push)**: device tokens, FCM Edge Function, Expo + web
   registration, token cleanup on failure.
3. **Phase C3 (email)**: provider Edge Function, branded templates,
   delivery webhooks, admin template editor.
4. **Phase C4 (WhatsApp)**: Cloud API templates + consent capture,
   signature/approval reminders, receipt webhooks.
5. **Phase C5 (SMS, optional)**: adapter + critical-only routing.
6. **Phase C6 (RCA Connect)**: conversations/messages/attachments/
   channels, announcements extensions (priority/expiry/ack), moderation.
7. **Phase C7 (admin monitoring)**: communication dashboard, health
   checks, failed-queue retries, security tests (cross-user access
   probes, impersonation/consent negatives, realtime scoping).

Sequencing note: C1's migration would be 00008 (after DMS 00006/00007),
and DMS notifications already emit in-app rows today, so C1 mainly adds
preferences, deliveries, priorities and realtime on top of existing flow.

**Awaiting approval to proceed to C1 design refinement/implementation.**
